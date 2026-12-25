// ななにールーレット バックエンド(Cloudflare Worker)
//  1. POST /api/admin-login          管理者パスワードを照合し、Firebaseの管理者トークンを返す
//  2. POST /api/discord/start        Googleログイン済みか確認し、Discord認証ページのURLを返す
//  3. GET  /api/discord/callback     Discordから戻ってきた人が指定サーバーに参加しているか確認し、結果をFirestoreに保存
//  4. Chatter認証(Discordと同じ形のOAuth)
//       POST /api/chatter/start       Googleログイン済みか確認し、Chatterの認証ページのURLを返す
//       GET  /api/chatter/callback    Chatterから戻ってきた人が「登録済みの通常アカウント」か確認し、結果をFirestoreに保存
//  5. Web Push(通知)
//       GET  /api/push/key            通知の登録に使う公開鍵を返す(鍵は初回に自動で作られ、Firestoreに保存される)
//       POST /api/push/subscribe      通知の登録を保存
//       POST /api/push/unsubscribe    通知の登録を解除
//       POST /api/push/count          登録者数(管理者のみ)
//       POST /api/push/send           通知を送る(管理者のみ。20件ずつ送るので、呼び出し側が続きを繰り返し呼ぶ)
//
// シークレット(type: secret): ADMIN_PASSWORD, FIREBASE_SERVICE_ACCOUNT(JSON丸ごと), DISCORD_CLIENT_SECRET, CHATTER_CLIENT_SECRET
// 変数(普通の変数でOK):        DISCORD_CLIENT_ID, ALLOWED_ORIGIN(フロントのURL。例 https://xxxx.onrender.com)
//                              (任意) CHATTER_CLIENT_ID … 未設定ならコード内の値(184207557044426150)を使う
//                              (任意) VAPID_SUBJECT … 通知の送り主として名乗る連絡先(mailto:… か https://…)。未設定なら ALLOWED_ORIGIN を使う

import { encryptPayload, vapidAuthHeader } from "./push.js";

const GUILD_ID = "1545048902032556173";
const CHATTER_AUTH_URL = "https://gvn-org-chat.onrender.com/main/authorize";
const CHATTER_API = "https://chatter-login.sabug7405-f72.workers.dev";
const chatterClientId = (env) => env.CHATTER_CLIENT_ID || "184207557044426150";
// ChatterのAPIは、同じCloudflareアカウントの別Workerなので、URLで直接呼ぶと404(エラー1042)になる。
// wrangler.jsonc の「サービスバインディング(CHATTER)」経由で呼ぶ。(バインディングが無ければ、URLで呼ぶ)
const chatterFetch = (env, path, init) => env.CHATTER && env.CHATTER.fetch ? env.CHATTER.fetch(CHATTER_API + path, init) : fetch(CHATTER_API + path, init);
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
  "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization", "Vary": "Origin",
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
async function verifyIdTokenPayload(sa, token) {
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
  return payload;
}
const verifyIdToken = async (sa, token) => (await verifyIdTokenPayload(sa, token)).sub;

// 改ざん防止つきの state(誰の認証かを Discord 往復の間だけ持ち運ぶ)
async function hmac(env, data) {
  const key = await crypto.subtle.importKey("raw", enc.encode("state:" + (env.DISCORD_CLIENT_SECRET || env.CHATTER_CLIENT_SECRET)), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64url(await crypto.subtle.sign("HMAC", key, enc.encode(data)));
}

// Firestore(REST)にサービスアカウントとして書き込む
async function firestoreToken(sa, scope = "https://www.googleapis.com/auth/datastore") {
  const now = Math.floor(Date.now() / 1000);
  const assertion = await signJwt(sa, { iss: sa.client_email, scope, aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 });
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

// uidから、登録されているメールアドレスを調べる(Firebase Authentication。管理画面のブラックリスト用)
async function lookupEmails(sa, uids) {
  const at = await firestoreToken(sa, "https://www.googleapis.com/auth/identitytoolkit"), emails = {};
  for (let i = 0; i < uids.length; i += 100) {
    const r = await fetch("https://identitytoolkit.googleapis.com/v1/projects/" + sa.project_id + "/accounts:lookup", {
      method: "POST", headers: { Authorization: "Bearer " + at, "Content-Type": "application/json" }, body: JSON.stringify({ localId: uids.slice(i, i + 100) }) });
    if (!r.ok) throw httpErr(502, "メールアドレスの取得に失敗しました(" + r.status + ")");
    for (const u of (await r.json()).users || []) emails[u.localId] = u.email || (u.providerUserInfo || []).map((p) => p.email).find(Boolean) || "";
  }
  return emails;
}

// kind: "discord" か "chatter"。<kind>Links(1つのアカウントを複数のGoogleアカウントで使い回せないようにする)と、<kind>Verified(認証済みの印)に保存する
async function saveVerified(sa, uid, who, kind = "discord") {
  const at = await firestoreToken(sa), auth = { Authorization: "Bearer " + at, "Content-Type": "application/json" };
  const link = await fetch(fsUrl(sa, kind + "Links/" + who.id) + "?currentDocument.exists=false", { method: "PATCH", headers: auth, body: JSON.stringify(fsDoc({ uid, username: who.username, createdAt: new Date() })) });
  if (link.status === 409 || link.status === 400) {
    const cur = await fetch(fsUrl(sa, kind + "Links/" + who.id), { headers: auth });
    const cd = cur.ok ? await cur.json() : null;
    if (!cd || cd.fields?.uid?.stringValue !== uid) return "linked_other";
  } else if (!link.ok) throw new Error("Firestore書き込み失敗(" + link.status + "): " + (await link.text()).slice(0, 150));
  const ver = await fetch(fsUrl(sa, kind + "Verified/" + uid), { method: "PATCH", headers: auth, body: JSON.stringify(fsDoc({ [kind + "Id"]: who.id, username: who.username, verifiedAt: new Date() })) });
  if (!ver.ok) throw new Error("Firestore書き込み失敗(" + ver.status + "): " + (await ver.text()).slice(0, 150));
  return "ok";
}

// ── Web Push ──
const PUSH_HOSTS = [".googleapis.com", ".mozilla.com", ".push.apple.com", ".notify.windows.com"];   // 正規の通知サービスだけ許可(悪用防止)
const fsBase = (sa) => `https://firestore.googleapis.com/v1/projects/${sa.project_id}/databases/(default)/documents`;
const sha256hex = async (str) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(str))), (b) => b.toString(16).padStart(2, "0")).join("");
const httpErr = (status, message) => Object.assign(new Error(message), { status });

// 通知用の署名鍵(VAPID)。初回に自動で作ってFirestoreの config/vapid に保存する(サーバーからだけ読み書きできる)
let vapidMem = null;
async function getVapid(sa, at) {
  if (vapidMem) return vapidMem;
  const auth = { Authorization: "Bearer " + at, "Content-Type": "application/json" }, u = fsUrl(sa, "config/vapid");
  let r = await fetch(u, { headers: auth });
  if (r.status === 404) {
    const kp = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
    const jwk = JSON.stringify(await crypto.subtle.exportKey("jwk", kp.privateKey));
    const pub = b64url(await crypto.subtle.exportKey("raw", kp.publicKey));
    const w = await fetch(u + "?currentDocument.exists=false", { method: "PATCH", headers: auth, body: JSON.stringify(fsDoc({ jwk, publicKey: pub, createdAt: new Date() })) });
    if (!w.ok) r = await fetch(u, { headers: auth });   // 同時に別の処理が先に作っていた
    else r = null;
    if (r === null) { vapidMem = { key: await crypto.subtle.importKey("jwk", JSON.parse(jwk), { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]), pub }; return vapidMem; }
  }
  if (!r.ok) throw new Error("通知用の鍵の読み込みに失敗(" + r.status + ")");
  const f = (await r.json()).fields;
  vapidMem = { key: await crypto.subtle.importKey("jwk", JSON.parse(f.jwk.stringValue), { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]), pub: f.publicKey.stringValue };
  return vapidMem;
}

async function requireAdmin(request, sa) {
  const m = (request.headers.get("Authorization") || "").match(/^Bearer (.+)$/);
  if (!m) throw httpErr(401, "管理者のログインが必要です");
  let payload;
  try { payload = await verifyIdTokenPayload(sa, m[1]); } catch (e) { throw httpErr(401, e.message); }
  if (payload.admin !== true) throw httpErr(403, "管理者権限がありません");
}

function validEndpoint(ep) {
  if (typeof ep !== "string" || ep.length > 1000 || !/^https:\/\//.test(ep)) return false;
  let host; try { host = new URL(ep).hostname; } catch { return false; }
  return PUSH_HOSTS.some((h) => host.endsWith(h) || host === h.slice(1));
}
function validKeys(k) {
  try { return fromB64url(k.p256dh).length === 65 && fromB64url(k.auth).length === 16; } catch { return false; }
}

// 登録の書類(docs)あてに、通知を送る。結果を「sent / removed / failed:…」の一覧で返す
async function deliver(docs, bytes, v, subject, auth) {
  const hdrs = {};
  return await Promise.all(docs.map(async (d) => {
    try {
      const f = d.fields, sub = { endpoint: f.endpoint.stringValue, p256dh: f.p256dh.stringValue, auth: f.auth.stringValue };
      const o = new URL(sub.endpoint).origin;
      hdrs[o] = hdrs[o] || await vapidAuthHeader(v, sub.endpoint, subject);
      const r = await fetch(sub.endpoint, { method: "POST", body: await encryptPayload(sub, bytes),
        headers: { Authorization: hdrs[o], "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", TTL: "86400", Urgency: "normal" } });
      if (r.status === 404 || r.status === 410) { await fetch("https://firestore.googleapis.com/v1/" + d.name, { method: "DELETE", headers: auth }); return "removed"; }   // 解除済み・無効な登録は削除
      if (r.ok) return "sent";
      console.error("push failed", r.status, (await r.text()).slice(0, 120));
      return "failed:" + r.status;
    } catch (e) { console.error("push error", e && e.message); return "failed:" + (e && e.message); }
  }));
}

async function pushSend(env, sa, request, origin) {
  const b = await request.json().catch(() => ({}));
  const title = typeof b.title === "string" ? b.title.trim() : "", text = typeof b.body === "string" ? b.body.trim() : "";
  const link = typeof b.url === "string" && b.url.startsWith("/") ? b.url : "/";
  if (!title || title.length > 60) throw httpErr(400, "タイトルは1〜60文字で入力してください");
  if (text.length > 200) throw httpErr(400, "本文は200文字以内にしてください");
  if (link.length > 200) throw httpErr(400, "リンクが長すぎます");
  const subject = env.VAPID_SUBJECT || env.ALLOWED_ORIGIN;
  if (!subject) throw httpErr(500, "ALLOWED_ORIGIN(または VAPID_SUBJECT)が未設定です");
  const at = await firestoreToken(sa), v = await getVapid(sa, at), auth = { Authorization: "Bearer " + at };
  const cursor = typeof b.cursor === "string" && b.cursor ? "&pageToken=" + encodeURIComponent(b.cursor) : "";
  const lr = await fetch(fsBase(sa) + "/pushSubs?pageSize=20" + cursor, { headers: auth });
  if (!lr.ok) throw new Error("登録者の読み込みに失敗(" + lr.status + ")");
  const data = await lr.json(), docs = data.documents || [];
  const bytes = enc.encode(JSON.stringify({ title, body: text, url: link }));
  const out = await deliver(docs, bytes, v, subject, auth);
  const failed = out.filter((x) => x.startsWith("failed"));
  return json({ sent: out.filter((x) => x === "sent").length, removed: out.filter((x) => x === "removed").length, failed: failed.length,
    errors: [...new Set(failed)].slice(0, 3), next: data.nextPageToken || null }, 200, origin);
}

// ── 有料モード(パスワード応募) ──
// イベントごとに、パスワードを設定できる。パスワードは、ハッシュにして、サーバーだけが読める場所(eventSecrets)に保存する。
// 応募する人は、パスワードを送って確かめてもらい、合っていれば「解除済み」の印(eventUnlocks)を付けてもらう。応募のルールは、その印がないと、応募を断る。
// 間違えた回数は、1人・1イベントにつき、1時間に5回まで(総当たりを防ぐ)。パスワードを変えると、前の印は使えなくなる(pwver が変わる)
const PW_ITER = 20000, PW_TRIES = 5, PW_WINDOW_MS = 3600000;
const toHex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
async function hashPassword(pw, saltHex) {
  const key = await crypto.subtle.importKey("raw", enc.encode(pw), "PBKDF2", false, ["deriveBits"]);
  return toHex(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: Uint8Array.from(saltHex.match(/../g).map((h) => parseInt(h, 16))), iterations: PW_ITER }, key, 256));
}
async function ctEqual(a, b) {   // 時間でばれない比較
  const [x, y] = (await Promise.all([a, b].map((v) => crypto.subtle.digest("SHA-256", enc.encode(String(v)))))).map((d) => new Uint8Array(d));
  let diff = 0; for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}
const validEventId = (id) => typeof id === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(id);
const must = (r, what) => { if (!r.ok) throw httpErr(502, what + "に失敗しました(" + r.status + ")"); };
async function setEventPassword(sa, eventId, enabled, password) {
  if (!validEventId(eventId)) throw httpErr(400, "bad request");
  const at = await firestoreToken(sa), auth = { Authorization: "Bearer " + at, "Content-Type": "application/json" }, evUrl = fsUrl(sa, "events/" + eventId);
  if (!(await fetch(evUrl, { headers: auth })).ok) throw httpErr(404, "イベントが見つかりません");
  if (enabled) {
    if (typeof password !== "string" || password.length < 4 || password.length > 64) throw httpErr(400, "パスワードは、4〜64文字で入力してください");
    const salt = toHex(crypto.getRandomValues(new Uint8Array(16))), hash = await hashPassword(password, salt), pwver = toHex(crypto.getRandomValues(new Uint8Array(8)));
    must(await fetch(fsUrl(sa, "eventSecrets/" + eventId), { method: "PATCH", headers: auth, body: JSON.stringify(fsDoc({ salt, hash, iter: String(PW_ITER), pwver, updatedAt: new Date() })) }), "パスワードの保存");
    must(await fetch(evUrl + "?updateMask.fieldPaths=passwordRequired&updateMask.fieldPaths=pwver", { method: "PATCH", headers: auth, body: JSON.stringify({ fields: { passwordRequired: { booleanValue: true }, pwver: { stringValue: pwver } } }) }), "イベントの更新");
  } else {
    must(await fetch(evUrl + "?updateMask.fieldPaths=passwordRequired", { method: "PATCH", headers: auth, body: JSON.stringify({ fields: { passwordRequired: { booleanValue: false } } }) }), "イベントの更新");
    await fetch(fsUrl(sa, "eventSecrets/" + eventId), { method: "DELETE", headers: auth });
  }
  return { ok: true };
}
async function unlockEvent(sa, uid, eventId, password) {
  if (!validEventId(eventId) || typeof password !== "string" || !password || password.length > 64) throw httpErr(400, "パスワードを入力してください");
  const at = await firestoreToken(sa), auth = { Authorization: "Bearer " + at, "Content-Type": "application/json" };
  const er = await fetch(fsUrl(sa, "events/" + eventId), { headers: auth });
  if (!er.ok) throw httpErr(404, "イベントが見つかりません");
  const ef = (await er.json()).fields || {};
  if (!(ef.passwordRequired && ef.passwordRequired.booleanValue === true)) return { ok: true, required: false };
  const sr = await fetch(fsUrl(sa, "eventSecrets/" + eventId), { headers: auth });
  if (!sr.ok) throw httpErr(500, "パスワードが設定されていません。運営にお問い合わせください");
  const sf = (await sr.json()).fields || {}, str = (o, k) => (o[k] && o[k].stringValue) || "";
  const tryId = eventId + "__" + uid, tr = await fetch(fsUrl(sa, "unlockTries/" + tryId), { headers: auth });
  const tf = tr.ok ? (await tr.json()).fields || {} : {};
  const since = tf.since && tf.since.timestampValue ? Date.parse(tf.since.timestampValue) : 0, fresh = Date.now() - since >= PW_WINDOW_MS;
  let count = fresh ? 0 : Number(str(tf, "count") || "0");
  if (count >= PW_TRIES) throw httpErr(429, "パスワードを間違えた回数が多いため、しばらく入力できません。1時間ほど空けて、もう一度お試しください");
  if (!(await ctEqual(await hashPassword(password, str(sf, "salt")), str(sf, "hash")))) {
    count++;
    await fetch(fsUrl(sa, "unlockTries/" + tryId), { method: "PATCH", headers: auth, body: JSON.stringify(fsDoc({ count: String(count), since: fresh ? new Date() : new Date(since) })) });
    throw httpErr(401, "パスワードが違います(あと" + Math.max(0, PW_TRIES - count) + "回)");
  }
  must(await fetch(fsUrl(sa, "eventUnlocks/" + tryId), { method: "PATCH", headers: auth, body: JSON.stringify(fsDoc({ uid, eventId, pwver: str(sf, "pwver"), at: new Date() })) }), "確認の記録");
  await fetch(fsUrl(sa, "unlockTries/" + tryId), { method: "DELETE", headers: auth });
  return { ok: true, required: true };
}

// 当選者などに、認証botから、DiscordのDMを送る(管理者のみ。自販機パネルの形)
async function sendDiscordDm(env, sa, uid, text) {
  if (typeof uid !== "string" || !/^[A-Za-z0-9]{10,64}$/.test(uid) || typeof text !== "string" || !text.trim() || text.length > 3800) throw httpErr(400, "bad request");
  if (!env.DISCORD_BOT_TOKEN) return { ok: false, reason: "DISCORD_BOT_TOKEN が未設定です" };
  const at = await firestoreToken(sa), vr = await fetch(fsUrl(sa, "discordVerified/" + uid), { headers: { Authorization: "Bearer " + at } });
  const discordId = vr.ok ? (((await vr.json()).fields || {}).discordId || {}).stringValue || "" : "";
  if (!discordId) return { ok: false, reason: "Discordで認証していない人です" };
  const bh = { Authorization: "Bot " + env.DISCORD_BOT_TOKEN, "Content-Type": "application/json" };
  const cr = await fetch("https://discord.com/api/users/@me/channels", { method: "POST", headers: bh, body: JSON.stringify({ recipient_id: discordId }) });
  if (!cr.ok) return { ok: false, reason: "DMを送れません(相手がDMを許可していない、など)" };
  const ch = await cr.json();
  const mr = await fetch("https://discord.com/api/channels/" + ch.id + "/messages", { method: "POST", headers: bh, body: JSON.stringify({ embeds: [{ description: text, color: 0x5865f2 }], allowed_mentions: { parse: [] } }) });
  return mr.ok ? { ok: true } : { ok: false, reason: "送信に失敗しました(" + mr.status + ")" };
}

// ── 連携の解除: Discordの「認証済みのアプリ」から許可を取り消した人の扱い ──
// Discordが、取り消されたときに知らせてくれる(Webhook Events の APPLICATION_DEAUTHORIZED)。受け取ったら:
//   ①その人の応募を、すべて取り消す ②Discordの認証と許可証を消す ③解除の回数を数え、合計5回でブラックリストに入れる(Discordのアカウント単位。二度と応募できない)
const UNLINK_LIMIT = 5;
async function verifyDiscordSig(request, body, publicKey) {   // Discordの署名(Ed25519)の確認。署名のない・合わない呼び出しは断る
  const sig = request.headers.get("X-Signature-Ed25519"), ts = request.headers.get("X-Signature-Timestamp");
  if (!sig || !ts || !publicKey || !/^[0-9a-f]+$/i.test(sig) || !/^[0-9a-f]+$/i.test(publicKey)) return false;
  const hex = (h) => Uint8Array.from(h.match(/../g).map((b) => parseInt(b, 16)));
  for (const alg of [{ name: "Ed25519" }, { name: "NODE-ED25519", namedCurve: "NODE-ED25519" }]) {
    try {
      const key = await crypto.subtle.importKey("raw", hex(publicKey), alg, false, ["verify"]);
      return await crypto.subtle.verify(alg.name, key, hex(sig), enc.encode(ts + body));
    } catch (e) { /* 次の書き方を試す */ }
  }
  return false;
}
async function isBlacklistedDiscord(env, discordId) {
  const sa = loadServiceAccount(env), at = await firestoreToken(sa);
  const r = await fetch(fsUrl(sa, "blacklist/d_" + discordId), { headers: { Authorization: "Bearer " + at } });
  return r.ok;
}
// その人(uid)の応募を、すべて消す。無料の応募なら、イベントの無料枠の数も1つ戻す
async function cancelEntries(sa, auth, uid) {
  const qr = await fetch(fsBase(sa) + ":runQuery", { method: "POST", headers: auth,
    body: JSON.stringify({ structuredQuery: { from: [{ collectionId: "entries" }], where: { fieldFilter: { field: { fieldPath: "uid" }, op: "EQUAL", value: { stringValue: uid } } }, limit: 100 } }) });
  if (!qr.ok) throw new Error("entries query " + qr.status);
  let n = 0;
  for (const row of await qr.json()) {
    const d = row.document; if (!d) continue;
    const f = d.fields || {}, type = (f.type && f.type.stringValue) || "free", eid = (f.eventId && f.eventId.stringValue) || "";
    const dr = await fetch("https://firestore.googleapis.com/v1/" + d.name, { method: "DELETE", headers: auth });
    if (!dr.ok) continue;
    n++;
    if (type === "free" && eid) {
      await fetch(fsBase(sa) + ":commit", { method: "POST", headers: auth, body: JSON.stringify({ writes: [{
        update: { name: fsBase(sa).replace("https://firestore.googleapis.com/v1/", "") + "/events/" + eid }, updateMask: { fieldPaths: [] }, currentDocument: { exists: true },
        updateTransforms: [{ fieldPath: "freeCount", increment: { integerValue: "-1" } }] }] }) }).catch(() => {});
    }
  }
  return n;
}
async function handleDeauthorized(env, discordId, stamp) {
  if (!/^\d{5,25}$/.test(discordId || "") || !env.FIREBASE_SERVICE_ACCOUNT) return;
  const sa = loadServiceAccount(env), at = await firestoreToken(sa), auth = { Authorization: "Bearer " + at, "Content-Type": "application/json" };
  const put = (path, fields) => fetch(fsUrl(sa, path), { method: "PATCH", headers: auth, body: JSON.stringify(fsDoc(fields)) });
  const lr = await fetch(fsUrl(sa, "discordLinks/" + discordId), { headers: auth });
  const uid = lr.ok ? ((((await lr.json()).fields || {}).uid) || {}).stringValue || "" : "";   // このDiscordと結びついているサイトのアカウント
  if (!uid) return;   // 結びついていないDiscord(連携アカウントの変更で外した人など)は、数えない
  const cr = await fetch(fsUrl(sa, "unlinkCounts/" + discordId), { headers: auth });
  const cf = cr.ok ? (await cr.json()).fields || {} : {};
  if (stamp && cf.lastEvent && cf.lastEvent.stringValue === stamp) return;   // 同じ通知が、2回届いたとき
  const sr = await fetch(fsUrl(sa, "accountStatus/" + uid), { headers: auth });
  const sf = sr.ok ? (await sr.json()).fields || {} : {};
  // 違反点数: Discordのアカウントごとの回数と、サイトのアカウントごとの点数の、大きいほうに1を足す(連携アカウントを変えても、点数は引き継がれる)
  const count = Math.max(Number((cf.count && cf.count.stringValue) || "0"), Number((sf.points && sf.points.stringValue) || "0")) + 1;
  const blacklisted = count >= UNLINK_LIMIT;
  await put("unlinkCounts/" + discordId, { discordId, uid, count: String(count), lastEvent: stamp || "", lastAt: new Date() });
  await fetch(fsUrl(sa, "accountStatus/" + uid) + "?" + ["points", "limit", "blacklisted", "lastAt"].map((k) => "updateMask.fieldPaths=" + k).join("&"),
    { method: "PATCH", headers: auth, body: JSON.stringify(fsDoc({ points: String(count), limit: String(UNLINK_LIMIT), blacklisted: blacklisted ? "1" : "0", lastAt: new Date() })) });   // 本人が設定画面で見る「アカウントの状態」
  if (blacklisted) {   // 5点: ブラックリスト(Discordのアカウントと、サイトのアカウントの両方)
    await put("blacklist/d_" + discordId, { kind: "discord", discordId, uid, count: String(count), createdAt: new Date() });
    await put("blacklist/u_" + uid, { kind: "uid", discordId, uid, count: String(count), createdAt: new Date() });
  }
  await cancelEntries(sa, auth, uid);   // すべての応募を取り消し
  await fetch(fsUrl(sa, "discordVerified/" + uid), { method: "DELETE", headers: auth });   // 認証を無効に(応募するには、やり直しが必要)
  await fetch(fsUrl(sa, "discordTokens/" + uid), { method: "DELETE", headers: auth });     // 許可証も消す
  const text = "### ⚠️Discordの連携が解除されました\n違反点数 " + count + "/" + UNLINK_LIMIT + "\nすべての応募を取り消しました。\n" + (blacklisted ? "違反点数が" + UNLINK_LIMIT + "/" + UNLINK_LIMIT + "に達したため、今後は応募できません。" : "違反点数が" + UNLINK_LIMIT + "/" + UNLINK_LIMIT + "になると、二度と応募できません。");
  await fetch(fsBase(sa) + "/dms", { method: "POST", headers: auth, body: JSON.stringify(fsDoc({ uid, kind: "violation", text, createdAt: new Date() })) });   // 本人のDMに知らせる
}

// 連携アカウントの変更(本人が設定画面から)。いまの連携を外す(連携の解除=違反としては数えない。応募もそのまま)。新しいアカウントで、もう一度認証してもらう
const CHANGE_COOLDOWN_MS = 3600000;
async function changeLinkedAccount(sa, uid, kind) {
  if (kind !== "discord" && kind !== "chatter") throw httpErr(400, "bad request");
  const at = await firestoreToken(sa), auth = { Authorization: "Bearer " + at, "Content-Type": "application/json" };
  if ((await fetch(fsUrl(sa, "blacklist/u_" + uid), { headers: auth })).ok) throw httpErr(403, "このアカウントでは、変更できません");
  const st = await fetch(fsUrl(sa, "accountStatus/" + uid), { headers: auth });
  const sf = st.ok ? (await st.json()).fields || {} : {};
  const last = sf.lastChange && sf.lastChange.timestampValue ? Date.parse(sf.lastChange.timestampValue) : 0;
  if (Date.now() - last < CHANGE_COOLDOWN_MS) throw httpErr(429, "連携アカウントの変更は、1時間に1回までです。しばらくしてから、お試しください。");
  const vr = await fetch(fsUrl(sa, kind + "Verified/" + uid), { headers: auth });
  const id = vr.ok ? (((await vr.json()).fields || {})[kind + "Id"] || {}).stringValue || "" : "";
  if (id) await fetch(fsUrl(sa, kind + "Links/" + id), { method: "DELETE", headers: auth });   // そのアカウントは、ほかの人が使えるようになる(違反の回数は、消えない)
  await fetch(fsUrl(sa, kind + "Verified/" + uid), { method: "DELETE", headers: auth });
  if (kind === "discord") await fetch(fsUrl(sa, "discordTokens/" + uid), { method: "DELETE", headers: auth });
  await fetch(fsUrl(sa, "accountStatus/" + uid) + "?updateMask.fieldPaths=lastChange", { method: "PATCH", headers: auth, body: JSON.stringify(fsDoc({ lastChange: new Date() })) });
  return { ok: true };
}

// ── サーバーの見張り: Discord認証した人がサーバーから抜けていないか確認し、抜けていたら、本人が許可した guilds.join で参加し直させる ──
// 本人の「更新用の許可証(refresh_token)」を、サーバーからだけ読み書きできる discordTokens に保存して使う(画面・他の人からは読めない)。
// 管理画面「サーバー監視」でオンにしたときだけ動く。1人あたりの再参加は、上限まで(超えたらやめる)。許可を取り消した人・BANされた人は、追加し直せない
const WATCH_BATCH = 15, WATCH_FAR = new Date("2100-01-01T00:00:00Z");
async function saveDiscordToken(sa, uid, discordId, refreshToken) {
  const at = await firestoreToken(sa);
  const r = await fetch(fsUrl(sa, "discordTokens/" + uid), { method: "PATCH", headers: { Authorization: "Bearer " + at, "Content-Type": "application/json" },
    body: JSON.stringify(fsDoc({ uid, discordId, refreshToken, rejoins: "0", state: "ok", lastCheck: new Date(0), savedAt: new Date() })) });   // 認証し直したら、回数と状態をリセット
  if (!r.ok) throw new Error("discordTokens 保存失敗(" + r.status + ")");
}
// 1人分の確認: サーバーにいるか調べ、抜けていたら(上限まで)参加し直させる。code: in / rejoined / limit / revoked / blocked / error
async function watchOne(env, auth, d, maxRejoin) {
  const g = d.fields || {}, str = (k) => (g[k] && g[k].stringValue) || "", who = "…" + String(str("discordId")).slice(-4);
  const state = str("state");
  if (state !== "ok") return { code: state || "error", note: who + ": 見張り対象外(" + state + ")" };   // 追加し直せない人は、見張らない
  const docUrl = "https://firestore.googleapis.com/v1/" + d.name;
  const save = (fields) => fetch(docUrl + "?" + Object.keys(fields).map((k) => "updateMask.fieldPaths=" + k).join("&"), { method: "PATCH", headers: auth, body: JSON.stringify(fsDoc(fields)) });
  const stop = (s) => save({ state: s, lastCheck: WATCH_FAR });
  try {
    const mr = await fetch("https://discord.com/api/guilds/" + GUILD_ID + "/members/" + str("discordId"), { headers: { Authorization: "Bot " + env.DISCORD_BOT_TOKEN } });
    if (mr.status === 200) { await save({ lastCheck: new Date() }); return { code: "in", checked: true, note: who + ": サーバーにいます" }; }
    if (mr.status !== 404) { await save({ lastCheck: new Date() }); return { code: "error", checked: true, failed: true, note: who + ": 確認できませんでした(Discordのエラー " + mr.status + ")" }; }   // 一時的なエラーなど: 次の回にもう一度
    const n = Number(str("rejoins") || "0");
    if (n >= maxRejoin) { await stop("limit"); return { code: "limit", checked: true, note: who + ": 抜けています。上限(" + maxRejoin + "回)に達したため、追加し直しません" }; }
    const rr = await fetch("https://discord.com/api/oauth2/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: env.DISCORD_CLIENT_ID, client_secret: env.DISCORD_CLIENT_SECRET, grant_type: "refresh_token", refresh_token: str("refreshToken") }) });
    const nt = await rr.json().catch(() => ({}));
    if (!rr.ok || !nt.access_token) { await stop("revoked"); return { code: "revoked", checked: true, note: who + ": 抜けています。許可が取り消されているため、追加し直せません" }; }   // 本人が許可を取り消した
    const jr = await fetch("https://discord.com/api/guilds/" + GUILD_ID + "/members/" + str("discordId"), { method: "PUT",
      headers: { Authorization: "Bot " + env.DISCORD_BOT_TOKEN, "Content-Type": "application/json" }, body: JSON.stringify({ access_token: nt.access_token }) });
    if (jr.status === 201 || jr.status === 204) {
      await save({ refreshToken: nt.refresh_token || str("refreshToken"), rejoins: String(n + 1), lastCheck: new Date(), lastRejoin: new Date() });
      return { code: "rejoined", checked: true, rejoined: true, note: who + ": 抜けていたので、追加し直しました" };
    }
    console.error("rejoin failed", jr.status); await stop("blocked");
    return { code: "blocked", checked: true, failed: true, note: who + ": 追加し直せませんでした(Discordのエラー " + jr.status + "。BANされている、など)" };
  } catch (e) { console.error("watchOne", e && e.message); return { code: "error", checked: true, failed: true, note: who + ": エラー(" + (e && e.message) + ")" }; }
}
async function watchMembers(env) {
  if (!env.FIREBASE_SERVICE_ACCOUNT || !env.DISCORD_BOT_TOKEN || !env.DISCORD_CLIENT_ID || !env.DISCORD_CLIENT_SECRET) return { enabled: false, reason: "必要な設定が足りません(DISCORD_BOT_TOKEN・DISCORD_CLIENT_ID・DISCORD_CLIENT_SECRET)" };
  const sa = loadServiceAccount(env), at = await firestoreToken(sa), auth = { Authorization: "Bearer " + at, "Content-Type": "application/json" };
  const sr = await fetch(fsUrl(sa, "adminSettings/memberWatch"), { headers: auth });
  if (!sr.ok) return { enabled: false, reason: "「サーバー監視」の設定が、まだ保存されていません(画面で、オンにして保存してください)" };
  const sf = (await sr.json()).fields || {};
  if (!(sf.on && sf.on.booleanValue === true)) return { enabled: false, reason: "「サーバー監視」が、オフです" };
  const maxRejoin = Math.max(1, Math.min(10, Number((sf.maxRejoin && (sf.maxRejoin.integerValue ?? sf.maxRejoin.doubleValue)) || 3)));
  const qr = await fetch(fsBase(sa) + ":runQuery", { method: "POST", headers: auth,
    body: JSON.stringify({ structuredQuery: { from: [{ collectionId: "discordTokens" }], orderBy: [{ field: { fieldPath: "lastCheck" }, direction: "ASCENDING" }], limit: WATCH_BATCH } }) });   // いちばん長く確認していない人から
  if (!qr.ok) { console.error("discordTokens query", qr.status); return { enabled: true, checked: 0, rejoined: 0, failed: 0, notes: ["見張る人の一覧を取得できませんでした(" + qr.status + ")"] }; }
  let checked = 0, rejoined = 0, failed = 0; const notes = [], docs = (await qr.json()).filter((r) => r.document);
  if (!docs.length) notes.push("見張る人が、まだいません。認証したときに許可証が保存された人だけが、対象です(この機能を入れたあとに、Discord認証をした人。設定の「再認証」でも保存されます)");
  for (const row of docs) {
    const r = await watchOne(env, auth, row.document, maxRejoin);
    notes.push(r.note); if (r.checked) checked++; if (r.rejoined) rejoined++; if (r.failed) failed++;
  }
  await fetch(fsUrl(sa, "adminSettings/memberWatch") + "?updateMask.fieldPaths=lastRun&updateMask.fieldPaths=lastChecked&updateMask.fieldPaths=lastRejoined&updateMask.fieldPaths=lastFailed",
    { method: "PATCH", headers: auth, body: JSON.stringify(fsDoc({ lastRun: new Date(), lastChecked: String(checked), lastRejoined: String(rejoined), lastFailed: String(failed) })) });
  return { enabled: true, checked, rejoined, failed, notes };
}
// 本人がサイトを開いたとき・設定を開いたときに、その人だけ、すぐ確認して参加し直させる(10分ごとの見張りを待たなくてよい)
async function selfRejoin(env, sa, uid) {
  if (!env.DISCORD_BOT_TOKEN || !env.DISCORD_CLIENT_ID || !env.DISCORD_CLIENT_SECRET) return { status: "off" };
  const at = await firestoreToken(sa), auth = { Authorization: "Bearer " + at, "Content-Type": "application/json" };
  const sr = await fetch(fsUrl(sa, "adminSettings/memberWatch"), { headers: auth });
  const sf = sr.ok ? (await sr.json()).fields || {} : {};
  if (!(sf.on && sf.on.booleanValue === true)) return { status: "off" };
  const dr = await fetch(fsUrl(sa, "discordTokens/" + uid), { headers: auth });
  if (!dr.ok) return { status: "no_token" };   // この機能を入れる前に認証した人。「再認証」で許可を取り直す
  const maxRejoin = Math.max(1, Math.min(10, Number((sf.maxRejoin && (sf.maxRejoin.integerValue ?? sf.maxRejoin.doubleValue)) || 3)));
  const r = await watchOne(env, auth, await dr.json(), maxRejoin);
  return { status: r.code };
}

// 参加させた直後に、ボットから本人へDMを送る(自販機パネルの形。相手がDMを許可していないと届かない)
async function sendJoinDm(env, sa, uid, discordId) {
  const at = await firestoreToken(sa), auth = { Authorization: "Bearer " + at };
  const get = async (p) => { const r = await fetch(fsUrl(sa, p), { headers: auth }); return r.ok ? (await r.json()).fields || {} : null; };
  const chatterLinked = !!(await get("chatterVerified/" + uid));
  const points = Number((((await get("accountStatus/" + uid)) || {}).points || {}).stringValue || "0");
  let description, color;
  if (chatterLinked && points > 0) {   // Chatterは連携済みで、Discordの連携を解除した記録がある人
    description = "アプリとの連携が解除されていたため違反点数を+1しました。\nすでにChatterとの連携は完了しているため、応募を続けてください。\n違反点数 " + points + "/" + UNLINK_LIMIT; color = 0xed1a3d;
  } else if (chatterLinked) {
    description = "Rouletterの応募のため、サーバーに参加しました。\nサイトに戻って、応募を進めてください。\nこのメッセージへの返信は不要です。"; color = 0x57f287;
  } else {
    description = "Rouletterの応募のため、サーバーに参加しました。\nサイトに戻って、認証(Chatter)と応募を進めてください。\nこのメッセージへの返信は不要です。"; color = 0x57f287;
  }
  const bh = { Authorization: "Bot " + env.DISCORD_BOT_TOKEN, "Content-Type": "application/json" };
  const cr = await fetch("https://discord.com/api/users/@me/channels", { method: "POST", headers: bh, body: JSON.stringify({ recipient_id: discordId }) });
  if (!cr.ok) return false;
  const ch = await cr.json();
  const mr = await fetch("https://discord.com/api/channels/" + ch.id + "/messages", { method: "POST", headers: bh, body: JSON.stringify({ embeds: [{ description, color }], allowed_mentions: { parse: [] } }) });
  return mr.ok;
}

// ── /add: 認証済みの人を、コマンドを実行したサーバーに、まとめて追加する ──
// 認証のときに保存した許可証(discordTokens)を使い、本人が許可した「サーバーに参加させる」で追加する。許可証は、このアプリ(Roulette GVNのDiscordアプリ)に結びついているので、このアプリのボットでしか使えない。
// 使えるのは、変数 ADD_ADMIN_IDS(DiscordのユーザーID。カンマ区切り)に入れた人だけ。実行すると「仕事」(addJobs)を作り、毎分の自動実行が、10人ずつ進める(Cloudflare無料プランの「1回の実行の通信は50回まで」に収めるため)
const ADD_BATCH = 10;
const ADD_CMD = { name: "add", description: "認証済みの人を、このサーバーに全員追加します", type: 1, default_member_permissions: "8", dm_permission: false };
const NO_BOT_MSG = "ボットがこのサーバーにいないか、「招待を作成」の権限がありません。ボットを追加し直して、権限を確認してください";
async function registerCommands(env) {
  if (!env.DISCORD_BOT_TOKEN || !env.DISCORD_CLIENT_ID) return { ok: false, status: 0, reason: "DISCORD_BOT_TOKEN・DISCORD_CLIENT_ID が未設定です" };
  const r = await fetch("https://discord.com/api/v10/applications/" + env.DISCORD_CLIENT_ID + "/commands", { method: "PUT", headers: { Authorization: "Bot " + env.DISCORD_BOT_TOKEN, "Content-Type": "application/json" }, body: JSON.stringify([ADD_CMD]) });
  return { ok: r.ok, status: r.status, inviteUrl: "https://discord.com/oauth2/authorize?client_id=" + env.DISCORD_CLIENT_ID + "&permissions=1&integration_type=0&scope=bot%20applications.commands" };
}
const jobNum = (f, k) => Number((f[k] && f[k].stringValue) || "0");
const addText = (j, head) => (head ? head + "\n" : "") + "処理済み " + j.done + "人(追加 " + j.added + " ・ すでにいた " + j.already + " ・ 許可が取り消されていた " + j.revoked + " ・ 追加できなかった " + j.failed + ")";
async function handleAddCommand(env, it) {
  const reply = (data) => ({ type: 4, data: { flags: 64, allowed_mentions: { parse: [] }, ...data } });   // 実行した人にだけ見える返事
  const allowed = String(env.ADD_ADMIN_IDS || "").split(",").map((s) => s.trim()).filter(Boolean);
  const me = it.member && it.member.user && it.member.user.id;
  if (!allowed.length) return reply({ content: "変数 ADD_ADMIN_IDS が未設定のため、使えません。" });
  if (!me || !allowed.includes(me)) return reply({ content: "このコマンドは、運営だけが使えます。" });
  if (!it.guild_id || !env.FIREBASE_SERVICE_ACCOUNT) return reply({ content: "サーバーの中で、実行してください。" });
  const sa = loadServiceAccount(env), at = await firestoreToken(sa), auth = { Authorization: "Bearer " + at, "Content-Type": "application/json" };
  const jobUrl = fsUrl(sa, "addJobs/" + it.guild_id), cur = await fetch(jobUrl, { headers: auth });
  const cf = cur.ok ? (await cur.json()).fields || {} : {};
  if (cf.status && cf.status.stringValue === "running") {   // すでに進んでいるときは、新しく始めない
    const j = { done: jobNum(cf, "done"), added: jobNum(cf, "added"), already: jobNum(cf, "already"), revoked: jobNum(cf, "revoked"), failed: jobNum(cf, "failed") };
    return reply({ embeds: [{ title: "追加の途中です", description: addText(j, "このサーバーへの追加は、すでに進んでいます。"), color: 0xfee75c }] });
  }
  await fetch(jobUrl, { method: "PATCH", headers: auth, body: JSON.stringify(fsDoc({ guildId: it.guild_id, appId: it.application_id || env.DISCORD_CLIENT_ID, token: it.token || "", requestedBy: me, status: "running", done: "0", added: "0", already: "0", revoked: "0", failed: "0", cursor: "", reason: "", createdAt: new Date(), updatedAt: new Date() })) });
  return reply({ embeds: [{ title: "認証済みの人を、追加します", description: "このサーバーに、認証済みの人を、順に追加します(1分に最大" + ADD_BATCH + "人ずつ)。進み具合は、このメッセージに出ます。終わると、DMでもお知らせします。\n許可証がない人(許可証の保存を始める前に認証して、そのままの人)は、追加できません。", color: 0x57f287 }] });
}
async function botDm(env, discordId, embeds) {
  const bh = { Authorization: "Bot " + env.DISCORD_BOT_TOKEN, "Content-Type": "application/json" };
  const cr = await fetch("https://discord.com/api/users/@me/channels", { method: "POST", headers: bh, body: JSON.stringify({ recipient_id: discordId }) });
  if (!cr.ok) return false;
  const ch = await cr.json();
  return (await fetch("https://discord.com/api/channels/" + ch.id + "/messages", { method: "POST", headers: bh, body: JSON.stringify({ embeds, allowed_mentions: { parse: [] } }) })).ok;
}
async function processAddJobs(env) {   // 毎分: 進んでいる「仕事」を、10人ずつ進める
  if (!env.FIREBASE_SERVICE_ACCOUNT || !env.DISCORD_BOT_TOKEN || !env.DISCORD_CLIENT_ID || !env.DISCORD_CLIENT_SECRET) return;
  const sa = loadServiceAccount(env), at = await firestoreToken(sa), auth = { Authorization: "Bearer " + at, "Content-Type": "application/json" };
  const qr = await fetch(fsBase(sa) + ":runQuery", { method: "POST", headers: auth,
    body: JSON.stringify({ structuredQuery: { from: [{ collectionId: "addJobs" }], where: { fieldFilter: { field: { fieldPath: "status" }, op: "EQUAL", value: { stringValue: "running" } } }, limit: 1 } }) });
  if (!qr.ok) return;
  for (const row of await qr.json()) if (row.document) await runAddJob(env, sa, auth, row.document);
}
async function runAddJob(env, sa, auth, d) {
  const f = d.fields || {}, str = (k) => (f[k] && f[k].stringValue) || "";
  const j = { guildId: str("guildId"), appId: str("appId"), token: str("token"), requestedBy: str("requestedBy"), done: jobNum(f, "done"), added: jobNum(f, "added"), already: jobNum(f, "already"), revoked: jobNum(f, "revoked"), failed: jobNum(f, "failed") };
  const batch = Math.max(1, Math.min(25, Number(env.ADD_BATCH) || ADD_BATCH));
  const q = { from: [{ collectionId: "discordTokens" }], orderBy: [{ field: { fieldPath: "__name__" }, direction: "ASCENDING" }], limit: batch };
  if (str("cursor")) q.startAt = { values: [{ referenceValue: str("cursor") }], before: false };   // 前回の続きから
  const qr = await fetch(fsBase(sa) + ":runQuery", { method: "POST", headers: auth, body: JSON.stringify({ structuredQuery: q }) });
  if (!qr.ok) return;   // 次の回に、もう一度
  const docs = (await qr.json()).filter((x) => x.document).map((x) => x.document), bot = { Authorization: "Bot " + env.DISCORD_BOT_TOKEN };
  const member = "https://discord.com/api/v10/guilds/" + j.guildId + "/members/";
  let status = "running", reason = "", cursor = str("cursor");
  for (const t of docs) {
    cursor = t.name;
    const g = t.fields || {}, s = (k) => (g[k] && g[k].stringValue) || "", tokUrl = "https://firestore.googleapis.com/v1/" + t.name;
    const mark = (fields) => fetch(tokUrl + "?" + Object.keys(fields).map((k) => "updateMask.fieldPaths=" + k).join("&"), { method: "PATCH", headers: auth, body: JSON.stringify(fsDoc(fields)) });
    j.done++;
    if (s("state") === "revoked") { j.revoked++; continue; }   // 許可を取り消した人は、追加できない
    try {
      const mr = await fetch(member + s("discordId"), { headers: bot });
      if (mr.status === 200) { j.already++; continue; }
      const mj = mr.status === 404 ? await mr.json().catch(() => ({})) : {};
      if (mj.code === 10004) { status = "error"; reason = NO_BOT_MSG; j.done--; break; }   // ボットがこのサーバーにいない
      if (mr.status !== 404) { j.failed++; continue; }
      const rr = await fetch("https://discord.com/api/oauth2/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ client_id: env.DISCORD_CLIENT_ID, client_secret: env.DISCORD_CLIENT_SECRET, grant_type: "refresh_token", refresh_token: s("refreshToken") }) });
      const nt = await rr.json().catch(() => ({}));
      if (!rr.ok || !nt.access_token) { j.revoked++; await mark({ state: "revoked", lastCheck: WATCH_FAR }); continue; }
      if (nt.refresh_token) await mark({ refreshToken: nt.refresh_token });   // 更新用の許可証は、使うたびに新しくなるので、保存し直す
      const pr = await fetch(member + s("discordId"), { method: "PUT", headers: { ...bot, "Content-Type": "application/json" }, body: JSON.stringify({ access_token: nt.access_token }) });
      if (pr.status === 201) j.added++;
      else if (pr.status === 204) j.already++;
      else {
        const pj = await pr.json().catch(() => ({}));
        if ([10004, 50001, 50013].includes(pj.code)) { status = "error"; reason = NO_BOT_MSG; break; }
        j.failed++;   // BANされている、など
      }
    } catch (e) { j.failed++; console.error("runAddJob", e && e.message); }
  }
  if (status === "running" && docs.length < batch) status = "done";   // 最後まで来た
  const fin = status !== "running";
  const embed = status === "done" ? { title: "追加が終わりました ✅", description: addText(j, "") + "\n許可証がない人は、追加できません。", color: 0x57f287 }
    : status === "error" ? { title: "追加を止めました ⚠️", description: reason + "\n" + addText(j, ""), color: 0xed1a3d }
    : { title: "追加しています…", description: addText(j, "認証済みの人を、順に追加しています。"), color: 0xfee75c };
  if (j.appId && j.token) await fetch("https://discord.com/api/v10/webhooks/" + j.appId + "/" + j.token + "/messages/@original", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ embeds: [embed] }) }).catch(() => {});
  await fetch("https://firestore.googleapis.com/v1/" + d.name + "?" + ["done", "added", "already", "revoked", "failed", "cursor", "status", "reason", "updatedAt"].concat(fin ? ["token"] : []).map((k) => "updateMask.fieldPaths=" + k).join("&"),
    { method: "PATCH", headers: auth, body: JSON.stringify(fsDoc({ done: String(j.done), added: String(j.added), already: String(j.already), revoked: String(j.revoked), failed: String(j.failed), cursor, status, reason, updatedAt: new Date(), ...(fin ? { token: "" } : {}) })) });
  if (fin && j.requestedBy) await botDm(env, j.requestedBy, [embed]).catch(() => {});   // 終わったら、実行した人にDMでも知らせる
}

// ── リンクのプレビュー(タイトル・説明・画像)の取得。管理者だけが呼べる ──
// 内部のアドレス・IPアドレスの直指定・ポート指定は断る。転送(リダイレクト)も、行き先を毎回確かめる
function safePublicUrl(u) {
  let x; try { x = new URL(u); } catch { return null; }
  if (x.protocol !== "https:" && x.protocol !== "http:") return null;
  const h = x.hostname.toLowerCase();
  if (x.username || x.password || (x.port && x.port !== "80" && x.port !== "443")) return null;
  if (!h.includes(".") || h.startsWith("[") || /^\d+(\.\d+){3}$/.test(h) || /^\d+$/.test(h) || h === "localhost" || /\.(local|localhost|internal|lan|home|corp|arpa)$/.test(h)) return null;
  return x;
}
const decodeEntities = (s) => String(s).replace(/&(#x?[0-9a-f]+|amp|lt|gt|quot|apos|nbsp);/gi, (m, e) => {
  const t = e.toLowerCase();
  if (t === "amp") return "&"; if (t === "lt") return "<"; if (t === "gt") return ">"; if (t === "quot") return '"'; if (t === "apos") return "'"; if (t === "nbsp") return " ";
  const n = t[1] === "x" ? parseInt(t.slice(2), 16) : parseInt(t.slice(1), 10);
  return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
});
function metaOf(html) {
  const o = {};
  for (const m of html.match(/<meta\b[^>]*>/gi) || []) {
    const k = (/(?:property|name)\s*=\s*["']([^"']+)["']/i.exec(m) || [])[1], c = /content\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(m) || [];
    const v = c[1] !== undefined ? c[1] : c[2];
    if (k && v !== undefined && o[k.toLowerCase()] === undefined) o[k.toLowerCase()] = decodeEntities(v).trim();
  }
  const t = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  if (t) o._title = decodeEntities(t[1]).replace(/\s+/g, " ").trim();
  return o;
}
async function fetchPreview(raw) {
  let cur = safePublicUrl(raw);
  if (!cur) throw httpErr(400, "このURLは、プレビューに使えません");
  for (let i = 0; i < 4; i++) {
    const r = await fetch(cur.href, { redirect: "manual", signal: AbortSignal.timeout(6000), headers: { "User-Agent": "Mozilla/5.0 (compatible; RouletterLinkPreview/1.0)", Accept: "text/html,application/xhtml+xml" } });
    const loc = r.headers.get("location");
    if (r.status >= 300 && r.status < 400 && loc) {
      const nx = safePublicUrl(new URL(loc, cur).href);
      if (!nx) throw httpErr(400, "転送先が、プレビューに使えないURLです");
      cur = nx; continue;
    }
    if (!r.ok) throw httpErr(502, "相手のページを取得できませんでした(" + r.status + ")");
    if (!/text\/html|application\/xhtml/i.test(r.headers.get("content-type") || "")) throw httpErr(415, "ページではないため、プレビューを作れません");
    const reader = r.body.getReader(), chunks = []; let n = 0;   // 先頭の300KBまでだけ読む
    while (n < 300000) { const { done, value } = await reader.read(); if (done) break; chunks.push(value); n += value.length; }
    reader.cancel().catch(() => {});
    const buf = new Uint8Array(n); let off = 0; for (const c of chunks) { buf.set(c, off); off += c.length; }
    const cs = (/charset=([\w-]+)/i.exec(r.headers.get("content-type") || "") || [])[1] || (/<meta[^>]+charset=["']?([\w-]+)/i.exec(new TextDecoder("latin1").decode(buf.subarray(0, 2048))) || [])[1] || "utf-8";
    let html; try { html = new TextDecoder(cs).decode(buf); } catch { html = new TextDecoder("utf-8").decode(buf); }
    const m = metaOf(html);
    const abs = (v) => { try { const u = new URL(v, cur); return u.protocol === "https:" || u.protocol === "http:" ? u.href : ""; } catch { return ""; } };
    return {
      url: cur.href, site: (m["og:site_name"] || cur.hostname.replace(/^www\./, "")).slice(0, 60),
      title: (m["og:title"] || m["twitter:title"] || m._title || "").slice(0, 120),
      description: (m["og:description"] || m["twitter:description"] || m.description || "").slice(0, 200),
      image: abs(m["og:image"] || m["twitter:image"] || ""),
    };
  }
  throw httpErr(400, "転送が多すぎます");
}

// ── 当選ロール: 認証bot(Verify Checker)に、ロールの付与・剥奪を頼む ──
// 変数 VERIFY_BOT_URL(認証botのWorkerのURL)と、シークレット ROLE_API_KEY(認証botと同じ合言葉)が必要
function verifyBot(env, path, body) {
  if (!env.ROLE_API_KEY) throw httpErr(500, "ROLE_API_KEY が未設定です");
  const init = { method: "POST", headers: { "Content-Type": "application/json", "X-Api-Key": env.ROLE_API_KEY }, body: JSON.stringify(body || {}) };
  // 同じアカウントのWorkerどうしは、URL経由だとCloudflareに弾かれる(エラー1042・404)ことがあるので、直接つなぐ(サービスバインディング VERIFY)
  if (env.VERIFY) return env.VERIFY.fetch("https://verify-bot" + path, init);
  if (!env.VERIFY_BOT_URL) throw httpErr(500, "VERIFY_BOT_URL が未設定です(またはサービスバインディング VERIFY がありません)");
  return fetch(env.VERIFY_BOT_URL.replace(/\/+$/, "") + path, init);
}
// 当選者(uid)に、管理画面で設定したロールを付ける。外すまでの期間があれば、外す予定(roleGrants)も残す
async function grantWinRole(env, sa, uid) {
  const at = await firestoreToken(sa), auth = { Authorization: "Bearer " + at };
  const sr = await fetch(fsUrl(sa, "adminSettings/winRole"), { headers: auth });
  if (!sr.ok) return { status: "off" };
  const f = (await sr.json()).fields || {};
  const on = f.on && f.on.booleanValue === true, roleId = (f.roleId && f.roleId.stringValue) || "";
  const days = Number((f.days && (f.days.integerValue ?? f.days.doubleValue)) || 0);
  if (!on || !roleId) return { status: "off" };
  const vr = await fetch(fsUrl(sa, "discordVerified/" + uid), { headers: auth });
  const discordId = vr.ok ? (((await vr.json()).fields || {}).discordId || {}).stringValue || "" : "";
  if (!discordId) return { status: "no_discord" };   // Discordで認証していない人には、付けられない
  const r = await verifyBot(env, "/api/role/grant", { userId: discordId, roleId });
  if (!r.ok) return { status: "failed", code: r.status };
  if (days > 0) {
    await fetch(fsUrl(sa, "roleGrants/" + uid + "_" + roleId), { method: "PATCH", headers: { ...auth, "Content-Type": "application/json" },
      body: JSON.stringify(fsDoc({ uid, discordId, roleId, revokeAt: new Date(Date.now() + days * 86400000) })) });   // 同じ人がまた当選したら、外す日を延ばす
  }
  return { status: "granted", days };
}
// 外す日が来たロールを、まとめて外す(1時間ごとに呼ばれる)
async function revokeDue(env) {
  if (!env.FIREBASE_SERVICE_ACCOUNT || !env.VERIFY_BOT_URL || !env.ROLE_API_KEY) return;
  const sa = loadServiceAccount(env), at = await firestoreToken(sa), auth = { Authorization: "Bearer " + at };
  const qr = await fetch(fsBase(sa) + ":runQuery", { method: "POST", headers: { ...auth, "Content-Type": "application/json" },
    body: JSON.stringify({ structuredQuery: { from: [{ collectionId: "roleGrants" }], where: { fieldFilter: { field: { fieldPath: "revokeAt" }, op: "LESS_THAN_OR_EQUAL", value: { timestampValue: new Date().toISOString() } } }, limit: 50 } }) });
  if (!qr.ok) { console.error("roleGrants query", qr.status); return; }
  for (const row of await qr.json()) {
    const d = row.document; if (!d) continue;
    const f = d.fields || {};
    try {
      const r = await verifyBot(env, "/api/role/revoke", { userId: f.discordId && f.discordId.stringValue, roleId: f.roleId && f.roleId.stringValue });
      if (r.ok || r.status === 404) await fetch("https://firestore.googleapis.com/v1/" + d.name, { method: "DELETE", headers: auth });   // 外せた(または、すでにサーバーにいない)ので、予定を消す
      else console.error("role revoke failed", r.status);   // 失敗したら、予定を残して、次の回にもう一度試す
    } catch (e) { console.error("role revoke error", e && e.message); }
  }
}

export default {
  async scheduled(event, env, ctx) {
    // 毎分=「/add」の追加を進める / 10分ごと=サーバーの見張り / 毎時0分=期限が来た当選ロールを外す(wrangler.jsonc の crons と合わせる)
    const job = event.cron === "* * * * *" ? processAddJobs(env) : event.cron === "*/10 * * * *" ? watchMembers(env) : revokeDue(env);
    ctx.waitUntil(job.catch((e) => console.error("scheduled", event.cron, e && e.message)));
  },
  async fetch(request, env, ctx) {
    const url = new URL(request.url), origin = env.ALLOWED_ORIGIN || "*";
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin) });
    const redirectUri = url.origin + "/api/discord/callback";

    try {
      // ── Discordからの知らせ(許可を取り消した人)。Discordの署名がある呼び出しだけ受け付ける ──
      if (url.pathname === "/api/discord/events" && request.method === "POST") {
        const raw = await request.text();
        if (!(await verifyDiscordSig(request, raw, env.DISCORD_PUBLIC_KEY))) return new Response("bad signature", { status: 401 });
        let ev = {}; try { ev = JSON.parse(raw); } catch (e) {}
        if (ev.type === 1 && ev.event && ev.event.type === "APPLICATION_DEAUTHORIZED") {
          const user = ev.event.data && ev.event.data.user;
          const job = handleDeauthorized(env, user && user.id, ev.event.timestamp).catch((e) => console.error("deauthorized", e && e.message));
          if (ctx && ctx.waitUntil) ctx.waitUntil(job); else await job;
        }
        return new Response(null, { status: 204 });   // 接続確認(PING)にも、これで答える
      }
      // ── サーバー監視の確認(管理者のみ): 状態の一覧・いますぐ1回確認 ──
      if (url.pathname === "/api/watch/status" && request.method === "POST") {
        if (!env.FIREBASE_SERVICE_ACCOUNT) return json({ error: "サーバーのシークレット未設定: FIREBASE_SERVICE_ACCOUNT" }, 500, origin);
        const sa = loadServiceAccount(env); await requireAdmin(request, sa);
        const at = await firestoreToken(sa);
        const qr = await fetch(fsBase(sa) + ":runQuery", { method: "POST", headers: { Authorization: "Bearer " + at, "Content-Type": "application/json" },
          body: JSON.stringify({ structuredQuery: { from: [{ collectionId: "discordTokens" }], select: { fields: [{ fieldPath: "state" }] }, limit: 1000 } }) });
        if (!qr.ok) return json({ error: "一覧を取得できませんでした(" + qr.status + ")" }, 502, origin);
        const c = { total: 0, ok: 0, limit: 0, revoked: 0, blocked: 0 };
        for (const row of await qr.json()) { if (!row.document) continue; c.total++; const s = ((row.document.fields || {}).state || {}).stringValue || "ok"; if (s in c) c[s]++; }
        return json(c, 200, origin);
      }
      if (url.pathname === "/api/watch/run" && request.method === "POST") {
        if (!env.FIREBASE_SERVICE_ACCOUNT) return json({ error: "サーバーのシークレット未設定: FIREBASE_SERVICE_ACCOUNT" }, 500, origin);
        await requireAdmin(request, loadServiceAccount(env));
        return json(await watchMembers(env), 200, origin);
      }
      // ── サーバーから抜けていたら、その場で参加し直させる(本人) ──
      if (url.pathname === "/api/account/rejoin" && request.method === "POST") {
        if (!env.FIREBASE_SERVICE_ACCOUNT) return json({ error: "サーバーのシークレット未設定: FIREBASE_SERVICE_ACCOUNT" }, 500, origin);
        const sa = loadServiceAccount(env), b = await request.json().catch(() => ({}));
        const uid = await verifyIdToken(sa, b.idToken);
        return json(await selfRejoin(env, sa, uid), 200, origin);
      }
      // ── Discordのスラッシュコマンド(/add)。Discordの署名がある呼び出しだけ受け付ける ──
      if (url.pathname === "/api/discord/interactions" && request.method === "POST") {
        const raw = await request.text();
        if (!(await verifyDiscordSig(request, raw, env.DISCORD_PUBLIC_KEY))) return new Response("bad signature", { status: 401 });
        let it = {}; try { it = JSON.parse(raw); } catch (e) {}
        if (it.type === 1) return json({ type: 1 }, 200, origin);   // 接続確認
        if (it.type === 2 && it.data && it.data.name === "add") return json(await handleAddCommand(env, it), 200, origin);
        return json({ type: 4, data: { content: "未対応の操作です。", flags: 64 } }, 200, origin);
      }
      if (url.pathname === "/api/blacklist/emails" && request.method === "POST") {   // ブラックリストの人のメールアドレス(管理者のみ)
        if (!env.FIREBASE_SERVICE_ACCOUNT) return json({ error: "サーバーのシークレット未設定: FIREBASE_SERVICE_ACCOUNT" }, 500, origin);
        const sa = loadServiceAccount(env); await requireAdmin(request, sa);
        const b = await request.json().catch(() => ({}));
        const uids = (Array.isArray(b.uids) ? b.uids : []).filter((x) => typeof x === "string" && x && x.length <= 128).slice(0, 500);
        return json({ emails: await lookupEmails(sa, uids) }, 200, origin);
      }
      if (url.pathname === "/api/discord/register-commands" && request.method === "POST") {   // /add の登録(管理者のみ)
        if (!env.FIREBASE_SERVICE_ACCOUNT) return json({ error: "サーバーのシークレット未設定: FIREBASE_SERVICE_ACCOUNT" }, 500, origin);
        await requireAdmin(request, loadServiceAccount(env));
        return json(await registerCommands(env), 200, origin);
      }
      // ── 有料モード(パスワード応募)・Discord DM ──
      if (url.pathname === "/api/event/password" && request.method === "POST") {   // パスワードの設定・解除(管理者のみ)
        if (!env.FIREBASE_SERVICE_ACCOUNT) return json({ error: "サーバーのシークレット未設定: FIREBASE_SERVICE_ACCOUNT" }, 500, origin);
        const sa = loadServiceAccount(env); await requireAdmin(request, sa);
        const b = await request.json().catch(() => ({}));
        return json(await setEventPassword(sa, b.eventId, b.enabled === true, b.password), 200, origin);
      }
      if (url.pathname === "/api/event/unlock" && request.method === "POST") {   // 応募する人が、パスワードを確かめてもらう(本人)
        if (!env.FIREBASE_SERVICE_ACCOUNT) return json({ error: "サーバーのシークレット未設定: FIREBASE_SERVICE_ACCOUNT" }, 500, origin);
        const sa = loadServiceAccount(env), b = await request.json().catch(() => ({}));
        const uid = await verifyIdToken(sa, b.idToken);
        return json(await unlockEvent(sa, uid, b.eventId, b.password), 200, origin);
      }
      if (url.pathname === "/api/dm/discord" && request.method === "POST") {   // DiscordのDM(管理者のみ)
        if (!env.FIREBASE_SERVICE_ACCOUNT) return json({ error: "サーバーのシークレット未設定: FIREBASE_SERVICE_ACCOUNT" }, 500, origin);
        const sa = loadServiceAccount(env); await requireAdmin(request, sa);
        const b = await request.json().catch(() => ({}));
        return json(await sendDiscordDm(env, sa, b.uid, b.text), 200, origin);
      }
      // ── 連携アカウントの変更(本人) ──
      if (url.pathname === "/api/account/unlink" && request.method === "POST") {
        if (!env.FIREBASE_SERVICE_ACCOUNT) return json({ error: "サーバーのシークレット未設定: FIREBASE_SERVICE_ACCOUNT" }, 500, origin);
        const sa = loadServiceAccount(env), b = await request.json().catch(() => ({}));
        const uid = await verifyIdToken(sa, b.idToken);
        return json(await changeLinkedAccount(sa, uid, b.kind), 200, origin);
      }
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
        const st = b64url(enc.encode(JSON.stringify({ uid, k: "discord", exp: Math.floor(Date.now() / 1000) + 600 })));
        const state = st + "." + (await hmac(env, st));
        const authUrl = "https://discord.com/oauth2/authorize?" + new URLSearchParams({ client_id: env.DISCORD_CLIENT_ID, response_type: "code", redirect_uri: redirectUri, scope: env.DISCORD_BOT_TOKEN ? "identify guilds guilds.join" : "identify guilds", state });   // ボットのトークンがあるときだけ、サーバーへの自動参加(guilds.join)も求める
        return json({ url: authUrl }, 200, origin);
      }

      // ── Discord認証: 戻り ──
      if (url.pathname === "/api/discord/callback" && request.method === "GET") {
        if (!env.ALLOWED_ORIGIN) return new Response("ALLOWED_ORIGIN が未設定です", { status: 500 });
        const back = (r, reason) => Response.redirect(env.ALLOWED_ORIGIN + "/?discord=" + r + (reason ? "&reason=" + encodeURIComponent(String(reason).slice(0, 120)) : ""), 302);
        if (url.searchParams.get("error")) return back("denied");
        const [st, sig] = (url.searchParams.get("state") || "").split(".");
        if (!st || !sig || !(await sameString(sig, await hmac(env, st)))) return back("error", "state不正");
        const { uid, exp, k } = JSON.parse(dec.decode(fromB64url(st)));
        if (k && k !== "discord") return back("error", "state不正");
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
        if (await isBlacklistedDiscord(env, me.id)) return back("error", "このDiscordアカウントでは、応募できません。");   // 連携の解除が5回に達したアカウント
        if (!guilds.some((g) => g.id === GUILD_ID)) {
          if (!env.DISCORD_BOT_TOKEN) return back("not_member");
          // 未参加なら、本人が許可した guilds.join でサーバーに参加させる(201=参加させた / 204=すでに参加)
          const jr = await fetch("https://discord.com/api/guilds/" + GUILD_ID + "/members/" + me.id, {
            method: "PUT", headers: { Authorization: "Bot " + env.DISCORD_BOT_TOKEN, "Content-Type": "application/json" },
            body: JSON.stringify({ access_token: tk.access_token }),
          });
          if (jr.status !== 201 && jr.status !== 204) { console.error("discord join", jr.status, await jr.text()); return back("error", "サーバーに参加できませんでした(" + jr.status + ")。手動で参加してからやり直してください。"); }
          if (jr.status === 201) { try { await sendJoinDm(env, loadServiceAccount(env), uid, me.id); } catch (e) { console.error("discord join dm", e && e.message); } }
        }
        const result = await saveVerified(loadServiceAccount(env), uid, { id: me.id, username: me.username }, "discord");
        if (result === "ok" && tk.refresh_token && env.DISCORD_BOT_TOKEN) {   // 抜けたときに参加し直せるよう、更新用の許可証を、サーバーだけが読める場所に保存
          try { await saveDiscordToken(loadServiceAccount(env), uid, me.id, tk.refresh_token); } catch (e) { console.error("save discord token", e && e.message); }
        }
        return back(result);
      }
      // ── Chatter認証: 開始 ──
      if (url.pathname === "/api/chatter/start" && request.method === "POST") {
        const missing = ["CHATTER_CLIENT_SECRET", "FIREBASE_SERVICE_ACCOUNT", "ALLOWED_ORIGIN"].filter((k) => !env[k]);
        if (missing.length) return json({ error: "サーバーの設定が足りません: " + missing.join(", ") }, 500, origin);
        const { idToken } = await request.json().catch(() => ({}));
        const uid = await verifyIdToken(loadServiceAccount(env), idToken);
        const st = b64url(enc.encode(JSON.stringify({ uid, k: "chatter", exp: Math.floor(Date.now() / 1000) + 600 })));
        const state = st + "." + (await hmac(env, st));
        const authUrl = CHATTER_AUTH_URL + "?" + new URLSearchParams({ client_id: chatterClientId(env), redirect_uri: url.origin + "/api/chatter/callback", response_type: "code", scope: "identify", state });
        return json({ url: authUrl }, 200, origin);
      }

      // ── Chatter認証: 戻り ──
      if (url.pathname === "/api/chatter/callback" && request.method === "GET") {
        if (!env.ALLOWED_ORIGIN) return new Response("ALLOWED_ORIGIN が未設定です", { status: 500 });
        const back = (r, reason) => Response.redirect(env.ALLOWED_ORIGIN + "/?chatter=" + r + (reason ? "&reason=" + encodeURIComponent(String(reason).slice(0, 120)) : ""), 302);
        if (url.searchParams.get("error")) return back("denied");
        const [st, sig] = (url.searchParams.get("state") || "").split(".");
        if (!st || !sig || !(await sameString(sig, await hmac(env, st)))) return back("error", "state不正");
        const { uid, exp, k } = JSON.parse(dec.decode(fromB64url(st)));
        if (k !== "chatter") return back("error", "state不正");
        if (exp < Math.floor(Date.now() / 1000)) return back("expired");

        const tr = await chatterFetch(env, "/oauth/token", {
          method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ grant_type: "authorization_code", code: url.searchParams.get("code") || "", redirect_uri: url.origin + "/api/chatter/callback", client_id: chatterClientId(env), client_secret: env.CHATTER_CLIENT_SECRET || "" }),
        });
        const ttxt = await tr.text(); let tk = {}; try { tk = JSON.parse(ttxt); } catch {}
        if (!tr.ok) { console.error("chatter token", tr.status, ttxt.slice(0, 200)); return back("error", "Chatterトークン取得失敗(" + tr.status + "): " + (tk.error_description || tk.error || ttxt.replace(/\s+/g, " ").slice(0, 80))); }
        const ur = await chatterFetch(env, "/oauth/userinfo", { headers: { Authorization: "Bearer " + tk.access_token } });
        if (!ur.ok) { const t = await ur.text(); console.error("chatter userinfo", ur.status, t.slice(0, 200)); return back("error", "Chatter情報の取得失敗(" + ur.status + "): " + t.replace(/\s+/g, " ").slice(0, 80)); }
        const me = await ur.json();
        if (me.registered !== true) return back("not_registered");   // 登録済みの通常アカウントだけ通す(ゲストなどは不可)
        const id = String(me.id ?? me.chatter_id ?? "");
        if (!id) return back("error", "ChatterのIDを取得できませんでした");
        return back(await saveVerified(loadServiceAccount(env), uid, { id, username: me.username || me.chatter_id || "" }, "chatter"));
      }

      // ── Web Push ──
      if (url.pathname === "/api/link-preview" && request.method === "POST") {   // リンクのプレビュー(管理者のみ。DMを送るときに、管理画面が使う)
        if (!env.FIREBASE_SERVICE_ACCOUNT) return json({ error: "サーバーのシークレット未設定: FIREBASE_SERVICE_ACCOUNT" }, 500, origin);
        await requireAdmin(request, loadServiceAccount(env));
        const b = await request.json().catch(() => ({}));
        if (typeof b.url !== "string" || b.url.length > 500) return json({ error: "bad request" }, 400, origin);
        return json(await fetchPreview(b.url), 200, origin);
      }
      if (url.pathname === "/api/role/roles" && request.method === "POST") {   // 管理画面の「付けるロール」の選択肢(管理者のみ)
        if (!env.FIREBASE_SERVICE_ACCOUNT) return json({ error: "サーバーのシークレット未設定: FIREBASE_SERVICE_ACCOUNT" }, 500, origin);
        await requireAdmin(request, loadServiceAccount(env));
        const r = await verifyBot(env, "/api/role/list", {});
        if (!r.ok) return json({ error: "ロール一覧を取得できませんでした(認証botの設定を確認してください: " + r.status + " " + (await r.text().catch(() => "")).slice(0, 120) + ")" }, 502, origin);
        return json(await r.json(), 200, origin);
      }
      if (url.pathname === "/api/role/grant" && request.method === "POST") {   // 当選者にロールを付ける(管理者のみ)
        if (!env.FIREBASE_SERVICE_ACCOUNT) return json({ error: "サーバーのシークレット未設定: FIREBASE_SERVICE_ACCOUNT" }, 500, origin);
        const sa = loadServiceAccount(env);
        await requireAdmin(request, sa);
        const b = await request.json().catch(() => ({}));
        if (typeof b.uid !== "string" || !/^[A-Za-z0-9]{10,64}$/.test(b.uid)) return json({ error: "bad request" }, 400, origin);
        return json(await grantWinRole(env, sa, b.uid), 200, origin);
      }
      if (url.pathname.startsWith("/api/push/")) {
        if (!env.FIREBASE_SERVICE_ACCOUNT) return json({ error: "サーバーのシークレット未設定: FIREBASE_SERVICE_ACCOUNT" }, 500, origin);
        const sa = loadServiceAccount(env);
        if (url.pathname === "/api/push/key" && request.method === "GET") {
          const v = await getVapid(sa, await firestoreToken(sa));
          return json({ key: v.pub }, 200, origin);
        }
        if (url.pathname === "/api/push/subscribe" && request.method === "POST") {
          const b = await request.json().catch(() => ({})), k = b.keys || {};
          if (!validEndpoint(b.endpoint) || !validKeys(k)) return json({ error: "通知の登録情報が正しくありません" }, 400, origin);
          const at = await firestoreToken(sa);
          let uid = "";   // ログイン中なら、通知の登録を本人(uid)に結びつける(本人あての通知を送るため)
          if (typeof b.idToken === "string" && b.idToken) { try { uid = await verifyIdToken(sa, b.idToken); } catch (e) { uid = ""; } }
          const mask = ["endpoint", "p256dh", "auth", "updatedAt", ...(uid ? ["uid"] : [])].map((f) => "updateMask.fieldPaths=" + f).join("&");   // ログインしていない登録で、結びつけを消さない
          const r = await fetch(fsUrl(sa, "pushSubs/" + await sha256hex(b.endpoint)) + "?" + mask, { method: "PATCH", headers: { Authorization: "Bearer " + at, "Content-Type": "application/json" },
            body: JSON.stringify(fsDoc({ endpoint: b.endpoint, p256dh: k.p256dh, auth: k.auth, updatedAt: new Date(), ...(uid ? { uid } : {}) })) });
          if (!r.ok) throw new Error("登録の保存に失敗(" + r.status + ")");
          return json({ ok: true }, 200, origin);
        }
        if (url.pathname === "/api/push/unsubscribe" && request.method === "POST") {
          const b = await request.json().catch(() => ({}));
          if (typeof b.endpoint !== "string" || b.endpoint.length > 1000) return json({ error: "bad request" }, 400, origin);
          const at = await firestoreToken(sa);
          await fetch(fsUrl(sa, "pushSubs/" + await sha256hex(b.endpoint)), { method: "DELETE", headers: { Authorization: "Bearer " + at } });
          return json({ ok: true }, 200, origin);
        }
        if (url.pathname === "/api/push/count" && request.method === "POST") {
          await requireAdmin(request, sa);
          const at = await firestoreToken(sa);
          const r = await fetch(fsBase(sa) + ":runAggregationQuery", { method: "POST", headers: { Authorization: "Bearer " + at, "Content-Type": "application/json" },
            body: JSON.stringify({ structuredAggregationQuery: { structuredQuery: { from: [{ collectionId: "pushSubs" }] }, aggregations: [{ alias: "n", count: {} }] } }) });
          if (!r.ok) throw new Error("登録者数の取得に失敗(" + r.status + ")");
          const j = await r.json();
          return json({ count: Number(j[0]?.result?.aggregateFields?.n?.integerValue || 0) }, 200, origin);
        }
        if (url.pathname === "/api/push/user" && request.method === "POST") {   // 特定の1人あての通知(管理者のみ。お問い合わせへの返信など)
          await requireAdmin(request, sa);
          const b = await request.json().catch(() => ({}));
          const uid = typeof b.uid === "string" && /^[A-Za-z0-9]{10,64}$/.test(b.uid) ? b.uid : "";
          const title = typeof b.title === "string" ? b.title.trim() : "", text = typeof b.body === "string" ? b.body.trim() : "";
          const link = typeof b.url === "string" && b.url.startsWith("/") && b.url.length <= 200 ? b.url : "/";
          if (!uid || !title || title.length > 60 || text.length > 200) return json({ error: "宛先・タイトル・本文が正しくありません" }, 400, origin);
          const subject = env.VAPID_SUBJECT || env.ALLOWED_ORIGIN;
          if (!subject) throw httpErr(500, "ALLOWED_ORIGIN(または VAPID_SUBJECT)が未設定です");
          const at = await firestoreToken(sa), v = await getVapid(sa, at), auth = { Authorization: "Bearer " + at };
          const qr = await fetch(fsBase(sa) + ":runQuery", { method: "POST", headers: { ...auth, "Content-Type": "application/json" },
            body: JSON.stringify({ structuredQuery: { from: [{ collectionId: "pushSubs" }], where: { fieldFilter: { field: { fieldPath: "uid" }, op: "EQUAL", value: { stringValue: uid } } }, limit: 10 } }) });
          if (!qr.ok) throw new Error("通知の宛先の検索に失敗(" + qr.status + ")");
          const rows = (await qr.json()).filter((x) => x.document).map((x) => x.document);
          const out = await deliver(rows, enc.encode(JSON.stringify({ title, body: text, url: link })), v, subject, auth);
          return json({ found: rows.length, sent: out.filter((x) => x === "sent").length }, 200, origin);
        }
        if (url.pathname === "/api/push/send" && request.method === "POST") {
          await requireAdmin(request, sa);
          return await pushSend(env, sa, request, origin);
        }
      }
      return json({ error: "not found" }, 404, origin);
    } catch (e) {
      console.error("error:", url.pathname, e && e.message);
      if ((url.pathname === "/api/discord/callback" || url.pathname === "/api/chatter/callback") && env.ALLOWED_ORIGIN)
        return Response.redirect(env.ALLOWED_ORIGIN + "/?" + (url.pathname.includes("chatter") ? "chatter" : "discord") + "=error&reason=" + encodeURIComponent(String(e.message).slice(0, 120)), 302);
      return json({ error: (e && e.message) || "原因不明" }, (e && e.status) || 500, origin);
    }
  },
};
