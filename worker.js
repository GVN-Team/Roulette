// ななにールーレット バックエンド(Cloudflare Worker)
//  1. POST /api/admin-login          管理者パスワードを照合し、Firebaseの管理者トークンを返す
//  2. POST /api/discord/start        Googleログイン済みか確認し、Discord認証ページのURLを返す
//  3. GET  /api/discord/callback     Discordから戻ってきた人が指定サーバーに参加しているか確認し、結果をFirestoreに保存
//
// シークレット(type: secret): ADMIN_PASSWORD, FIREBASE_SERVICE_ACCOUNT(JSON丸ごと), DISCORD_CLIENT_SECRET
// 変数(普通の変数でOK):        DISCORD_CLIENT_ID, ALLOWED_ORIGIN(フロントのURL。例 https://xxxx.onrender.com)

const GUILD_ID = "1545048902032556173";
const enc = new TextEncoder(), dec = new TextDecoder();
const RS = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };

const b64url = (buf) => {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = ""; for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const fromB64url = (s) => {
  s = s.replace(/-/g, "+").replace(/_/g, "/"); while (s.length % 4) s += "=";
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
};
const cors = (origin) => ({
  "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type", "Vary": "Origin",
});
const json = (obj, status, origin) =>
  new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json", ...cors(origin) } });

async function sameString(a, b) {
  const [x, y] = (await Promise.all([a, b].map((v) => crypto.subtle.digest("SHA-256", enc.encode(v))))).map((d) => new Uint8Array(d));
  let diff = 0; for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

function loadServiceAccount(env) {
  let sa;
  try { sa = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT); }
  catch { throw new Error("FIREBASE_SERVICE_ACCOUNT がJSONとして読めません。ダウンロードしたJSONファイルの中身を丸ごと貼ってください"); }
  if (!sa.client_email || !sa.private_key || !sa.project_id) throw new Error("JSONに client_email / private_key / project_id がありません");
  return sa;
}

async function signJwt(sa, payload) {
  const pem = sa.private_key.replace(/\\n/g, "\n").replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, "");
  const key = await crypto.subtle.importKey("pkcs8", Uint8Array.from(atob(pem), (c) => c.charCodeAt(0)), RS, false, ["sign"]);
  const h = b64url(enc.encode(JSON.stringify({ alg: "RS256", typ: "JWT" })));
  const p = b64url(enc.encode(JSON.stringify(payload)));
  return h + "." + p + "." + b64url(await crypto.subtle.sign(RS.name, key, enc.encode(h + "." + p)));
}

const makeCustomToken = (sa) => {
  const now = Math.floor(Date.now() / 1000);
  return signJwt(sa, {
    iss: sa.client_email, sub: sa.client_email,
    aud: "https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit",
    iat: now, exp: now + 3600, uid: "admin", claims: { admin: true },
  });
};

// FirebaseのIDトークン(Googleログイン済みの証明)を検証して、uidを返す
async function verifyIdToken(sa, token) {
  const [h, p, s] = String(token || "").split(".");
  if (!s) throw new Error("ログイン情報が正しくありません");
  const header = JSON.parse(dec.decode(fromB64url(h))), payload = JSON.parse(dec.decode(fromB64url(p)));
  const res = await fetch("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com");
  const jwk = (await res.json()).keys.find((k) => k.kid === header.kid);
  if (!jwk) throw new Error("ログイン情報の検証鍵が見つかりません");
  const key = await crypto.subtle.importKey("jwk", jwk, RS, false, ["verify"]);
  const ok = await crypto.subtle.verify(RS.name, key, fromB64url(s), enc.encode(h + "." + p));
  const now = Math.floor(Date.now() / 1000);
  if (!ok || payload.aud !== sa.project_id || payload.iss !== "https://securetoken.google.com/" + sa.project_id || payload.exp < now || !payload.sub)
    throw new Error("ログイン情報が無効か期限切れです。ログインし直してください");
  return payload.sub;
}

// 改ざん防止つきの state(誰の認証かを Discord 往復の間だけ持ち運ぶ)
async function hmac(env, data) {
  const key = await crypto.subtle.importKey("raw", enc.encode("state:" + env.DISCORD_CLIENT_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64url(await crypto.subtle.sign("HMAC", key, enc.encode(data)));
}

// Firestore(REST)にサービスアカウントとして書き込む
async function firestoreToken(sa) {
  const now = Math.floor(Date.now() / 1000);
  const assertion = await signJwt(sa, { iss: sa.client_email, scope: "https://www.googleapis.com/auth/datastore", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 });
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
  });
  const d = await r.json();
  if (!r.ok) throw new Error("Firestoreの認証に失敗: " + (d.error_description || d.error));
  return d.access_token;
}
const fsUrl = (sa, path) => `https://firestore.googleapis.com/v1/projects/${sa.project_id}/databases/(default)/documents/${path}`;
const fsDoc = (obj) => ({ fields: Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, v instanceof Date ? { timestampValue: v.toISOString() } : { stringValue: String(v) }])) });

async function saveVerified(sa, uid, discord) {
  const at = await firestoreToken(sa), auth = { Authorization: "Bearer " + at, "Content-Type": "application/json" };
  // 1つのDiscordアカウントを複数のGoogleアカウントで使い回せないようにする
  const link = await fetch(fsUrl(sa, "discordLinks/" + discord.id) + "?currentDocument.exists=false", { method: "PATCH", headers: auth, body: JSON.stringify(fsDoc({ uid, username: discord.username, createdAt: new Date() })) });
  if (link.status === 409 || link.status === 400) {
    const cur = await fetch(fsUrl(sa, "discordLinks/" + discord.id), { headers: auth });
    const cd = cur.ok ? await cur.json() : null;
    if (!cd || cd.fields?.uid?.stringValue !== uid) return "linked_other";
  } else if (!link.ok) throw new Error("Firestore書き込み失敗(" + link.status + "): " + (await link.text()).slice(0, 150));
  const ver = await fetch(fsUrl(sa, "discordVerified/" + uid), { method: "PATCH", headers: auth, body: JSON.stringify(fsDoc({ discordId: discord.id, username: discord.username, verifiedAt: new Date() })) });
  if (!ver.ok) throw new Error("Firestore書き込み失敗(" + ver.status + "): " + (await ver.text()).slice(0, 150));
  return "ok";
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url), origin = env.ALLOWED_ORIGIN || "*";
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin) });
    const redirectUri = url.origin + "/api/discord/callback";

    try {
      // ── 管理者ログイン ──
      if (url.pathname === "/api/admin-login" && request.method === "POST") {
        const missing = ["ADMIN_PASSWORD", "FIREBASE_SERVICE_ACCOUNT"].filter((k) => !env[k]);
        if (missing.length) return json({ error: "サーバーのシークレット未設定: " + missing.join(", ") }, 500, origin);
        const body = await request.json().catch(() => ({}));
        if (!(await sameString(typeof body.password === "string" ? body.password : "", env.ADMIN_PASSWORD))) {
          await new Promise((r) => setTimeout(r, 1000)); // 総当たり対策の遅延
          return json({ error: "unauthorized" }, 401, origin);
        }
        return json({ token: await makeCustomToken(loadServiceAccount(env)) }, 200, origin);
      }

      // ── Discord認証: 開始 ──
      if (url.pathname === "/api/discord/start" && request.method === "POST") {
        const missing = ["DISCORD_CLIENT_ID", "DISCORD_CLIENT_SECRET", "FIREBASE_SERVICE_ACCOUNT", "ALLOWED_ORIGIN"].filter((k) => !env[k]);
        if (missing.length) return json({ error: "サーバーの設定が足りません: " + missing.join(", ") }, 500, origin);
        const { idToken } = await request.json().catch(() => ({}));
        const uid = await verifyIdToken(loadServiceAccount(env), idToken);
        const st = b64url(enc.encode(JSON.stringify({ uid, exp: Math.floor(Date.now() / 1000) + 600 })));
        const state = st + "." + (await hmac(env, st));
        const authUrl = "https://discord.com/oauth2/authorize?" + new URLSearchParams({ client_id: env.DISCORD_CLIENT_ID, response_type: "code", redirect_uri: redirectUri, scope: "identify guilds", state });
        return json({ url: authUrl }, 200, origin);
      }

      // ── Discord認証: 戻り ──
      if (url.pathname === "/api/discord/callback" && request.method === "GET") {
        if (!env.ALLOWED_ORIGIN) return new Response("ALLOWED_ORIGIN が未設定です", { status: 500 });
        const back = (r, reason) => Response.redirect(env.ALLOWED_ORIGIN + "/?discord=" + r + (reason ? "&reason=" + encodeURIComponent(String(reason).slice(0, 120)) : ""), 302);
        if (url.searchParams.get("error")) return back("denied");
        const [st, sig] = (url.searchParams.get("state") || "").split(".");
        if (!st || !sig || !(await sameString(sig, await hmac(env, st)))) return back("error", "state不正");
        const { uid, exp } = JSON.parse(dec.decode(fromB64url(st)));
        if (exp < Math.floor(Date.now() / 1000)) return back("expired");

        const tr = await fetch("https://discord.com/api/oauth2/token", {
          method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ client_id: env.DISCORD_CLIENT_ID, client_secret: env.DISCORD_CLIENT_SECRET, grant_type: "authorization_code", code: url.searchParams.get("code") || "", redirect_uri: redirectUri }),
        });
        const tk = await tr.json();
        if (!tr.ok) { console.error("discord token", JSON.stringify(tk)); return back("error", "Discordトークン取得失敗: " + (tk.error_description || tk.error)); }
        const h = { Authorization: "Bearer " + tk.access_token };
        const [gr, ur] = await Promise.all([fetch("https://discord.com/api/users/@me/guilds", { headers: h }), fetch("https://discord.com/api/users/@me", { headers: h })]);
        if (!gr.ok || !ur.ok) return back("error", "Discord情報の取得失敗(" + gr.status + "/" + ur.status + ")");
        const guilds = await gr.json(), me = await ur.json();
        if (!guilds.some((g) => g.id === GUILD_ID)) return back("not_member");
        const result = await saveVerified(loadServiceAccount(env), uid, { id: me.id, username: me.username });
        return back(result);
      }
      return json({ error: "not found" }, 404, origin);
    } catch (e) {
      console.error("error:", url.pathname, e && e.message);
      if (url.pathname === "/api/discord/callback" && env.ALLOWED_ORIGIN)
        return Response.redirect(env.ALLOWED_ORIGIN + "/?discord=error&reason=" + encodeURIComponent(String(e.message).slice(0, 120)), 302);
      return json({ error: (e && e.message) || "原因不明" }, 500, origin);
    }
  },
};
