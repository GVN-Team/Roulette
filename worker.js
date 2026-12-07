// 管理者ログインAPI: パスワードを照合し、合っていればFirebaseのカスタムトークン(admin権限)を返す
// 必要なシークレット(type: secret): ADMIN_PASSWORD, FIREBASE_SERVICE_ACCOUNT(サービスアカウントのJSONを丸ごと)
// 任意の変数: ALLOWED_ORIGIN(例: https://あなたのサイト.onrender.com)。未設定だと全サイトから呼べる

const enc = new TextEncoder();
const b64url = (buf) => {
  const bytes = buf instanceof ArrayBuffer ? new Uint8Array(buf) : buf;
  let s = ""; for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const json = (obj, status, origin) =>
  new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json", ...cors(origin) } });
const cors = (origin) => ({
  "Access-Control-Allow-Origin": origin,
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Vary": "Origin",
});

async function sameString(a, b) {
  const [ha, hb] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(a)),
    crypto.subtle.digest("SHA-256", enc.encode(b)),
  ]);
  const x = new Uint8Array(ha), y = new Uint8Array(hb);
  let diff = 0; for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

function loadServiceAccount(env) {
  let sa;
  try { sa = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT); }
  catch { throw new Error("FIREBASE_SERVICE_ACCOUNT がJSONとして読めません。ダウンロードしたJSONファイルの中身を丸ごと貼ってください"); }
  if (!sa.client_email || !sa.private_key) throw new Error("JSONに client_email / private_key がありません");
  return sa;
}

async function makeCustomToken(env) {
  const sa = loadServiceAccount(env);
  const pem = sa.private_key.replace(/\\n/g, "\n")
    .replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, "");
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(enc.encode(JSON.stringify({ alg: "RS256", typ: "JWT" })));
  const payload = b64url(enc.encode(JSON.stringify({
    iss: sa.client_email, sub: sa.client_email,
    aud: "https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit",
    iat: now, exp: now + 3600, uid: "admin", claims: { admin: true },
  })));
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, enc.encode(header + "." + payload));
  return header + "." + payload + "." + b64url(sig);
}

export default {
  async fetch(request, env) {
    const origin = env.ALLOWED_ORIGIN || "*";
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin) });
    if (url.pathname !== "/api/admin-login" || request.method !== "POST")
      return json({ error: "not found" }, 404, origin);

    const missing = ["ADMIN_PASSWORD", "FIREBASE_SERVICE_ACCOUNT"].filter((k) => !env[k]);
    if (missing.length) {
      console.error("missing secrets:", missing.join(","));
      return json({ error: "サーバーのシークレット未設定: " + missing.join(", ") }, 500, origin);
    }

    let body;
    try { body = await request.json(); } catch { return json({ error: "invalid json" }, 400, origin); }
    const password = typeof body.password === "string" ? body.password : "";

    if (!(await sameString(password, env.ADMIN_PASSWORD))) {
      await new Promise((r) => setTimeout(r, 1000)); // 総当たり対策の遅延
      return json({ error: "unauthorized" }, 401, origin);
    }
    try {
      return json({ token: await makeCustomToken(env) }, 200, origin);
    } catch (e) {
      console.error("token error:", e && e.message);
      return json({ error: "トークン発行に失敗: " + (e && e.message) }, 500, origin);
    }
  },
};
