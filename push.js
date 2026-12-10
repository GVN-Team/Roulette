// Web Push(通知の送信)に必要な暗号処理。外部ライブラリなしで、WebCryptoだけで動く。
//  - encryptPayload: 通知の中身を暗号化する(RFC 8291 / aes128gcm)
//  - vapidAuthHeader: 「このサーバーから送った」という署名(VAPID, RFC 8292)を作る
const enc = new TextEncoder();

export const b64url = (buf) => {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = ""; for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
export const fromB64url = (s) => {
  s = s.replace(/-/g, "+").replace(/_/g, "/"); while (s.length % 4) s += "=";
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
};
const concat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let p = 0; for (const x of a) { o.set(x, p); p += x.length; } return o; };

async function hkdf(salt, ikm, info, len) {
  const k = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, k, len * 8));
}

// sub: { p256dh, auth }(購読者の鍵)  bytes: 送る内容(UTF-8)  opts: テスト用(送信側の鍵とsaltを固定)
export async function encryptPayload(sub, bytes, opts = {}) {
  const uaPub = fromB64url(sub.p256dh), authSecret = fromB64url(sub.auth);
  if (uaPub.length !== 65 || authSecret.length !== 16) throw new Error("購読情報の鍵の形式が正しくありません");
  const asKp = opts.asKeyPair || await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const asPub = new Uint8Array(await crypto.subtle.exportKey("raw", asKp.publicKey));
  const uaKey = await crypto.subtle.importKey("raw", uaPub, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey }, asKp.privateKey, 256));
  const ikm = await hkdf(authSecret, ecdh, concat(enc.encode("WebPush: info\0"), uaPub, asPub), 32);
  const salt = opts.salt || crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);
  const aes = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aes, concat(bytes, new Uint8Array([2]))));
  const head = new Uint8Array(21 + 65);
  head.set(salt, 0); new DataView(head.buffer).setUint32(16, 4096); head[20] = 65; head.set(asPub, 21);
  const out = concat(head, ct);
  if (opts.debug) opts.debug({ ecdh, ikm, cek, nonce });
  return out;
}

// v: { key(署名用のCryptoKey), pub(公開鍵 base64url) }
export async function vapidAuthHeader(v, endpoint, subject) {
  const aud = new URL(endpoint).origin, exp = Math.floor(Date.now() / 1000) + 12 * 3600;
  const h = b64url(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const p = b64url(enc.encode(JSON.stringify({ aud, exp, sub: subject })));
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, v.key, enc.encode(h + "." + p));
  return "vapid t=" + h + "." + p + "." + b64url(sig) + ", k=" + v.pub;
}
