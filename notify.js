// 利用者側の「通知をオンにする」ボタンの処理(Web Push)
const $ = (id) => document.getElementById(id);
const b64ToU8 = (s) => { s = s.replace(/-/g, "+").replace(/_/g, "/"); while (s.length % 4) s += "="; return Uint8Array.from(atob(s), (c) => c.charCodeAt(0)); };

// ログイン中なら、通知の登録に「本人の証明(IDトークン)」を付けて送る(本人あての通知を届けるため)
let getTok = async () => null;
export function setPushTokenGetter(fn){ getTok = fn; }
// ログインした直後に、すでにオンの通知を本人に結びつける
export async function linkPushToUser(API_URL){
  try {
    if (!API_URL || !("serviceWorker" in navigator) || !("PushManager" in window)) return;
    const reg = await navigator.serviceWorker.getRegistration(), sub = reg && await reg.pushManager.getSubscription(), t = await getTok();
    if (!sub || !t) return;
    await fetch(API_URL + "/api/push/subscribe", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...sub.toJSON(), idToken: t }) });
  } catch (e) { /* 通知の結びつけに失敗しても、他の機能は止めない */ }
}

export async function initPush(API_URL){
  const box = $("notifyBox"); if (!box) return;
  const text = $("notifyText"), btn = $("notifyBtn"), msg = $("notifyMsg");
  const say = (t, k) => { msg.textContent = t || ""; msg.className = "msg " + (k || ""); };
  const ua = navigator.userAgent;
  const isIOS = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const standalone = navigator.standalone === true || (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches);
  const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  if (!API_URL) return;   // 設定が読み込めないときは、通知の欄を出さない
  box.classList.remove("hide");
  if (!supported) {
    text.textContent = isIOS && !standalone
      ? "iPhoneで通知を受け取るには、共有ボタンから「ホーム画面に追加」して、追加したアイコンから開いてください。"
      : "このブラウザは通知に対応していません。";
    btn.classList.add("hide"); return;
  }
  let reg;
  try { reg = await navigator.serviceWorker.register("/sw.js"); await navigator.serviceWorker.ready; }
  catch (e) { text.textContent = "通知の準備に失敗しました: " + e.message; btn.classList.add("hide"); return; }

  const post = async (path, body) => {
    if (path === "/api/push/subscribe") { try { const t = await getTok(); if (t) body = { ...body, idToken: t }; } catch (e) {} }
    return fetch(API_URL + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  };
  const render = async () => {
    const sub = await reg.pushManager.getSubscription();
    btn.disabled = false; btn.classList.remove("hide");
    if (Notification.permission === "denied") { text.textContent = "通知がブロックされています。端末の設定で、このサイトの通知を許可してください。"; btn.classList.add("hide"); return null; }
    if (sub) { text.textContent = "通知はオンです。新しいイベントなどのお知らせが届きます。"; btn.textContent = "通知をオフにする"; btn.dataset.mode = "off"; }
    else { text.textContent = "新しいイベントなどのお知らせを、通知で受け取れます。"; btn.textContent = "通知をオンにする"; btn.dataset.mode = "on"; }
    return sub;
  };
  const existing = await render();
  // 登録の情報が変わっていても届くように、1日に1回、登録をサーバーへ送り直す
  try {
    if (existing && Date.now() - Number(localStorage.getItem("rl:pushSync") || 0) > 864e5) {
      const r = await post("/api/push/subscribe", existing.toJSON());
      if (r.ok) localStorage.setItem("rl:pushSync", String(Date.now()));
    }
  } catch (e) {}

  btn.onclick = async () => {
    btn.disabled = true; say("");
    try {
      if (btn.dataset.mode === "off") {
        const sub = await reg.pushManager.getSubscription();
        if (sub) { await post("/api/push/unsubscribe", { endpoint: sub.endpoint }).catch(() => {}); await sub.unsubscribe(); }
        say("通知をオフにしました。", "ok");
      } else {
        const perm = await Notification.requestPermission();
        if (perm !== "granted") throw new Error("通知が許可されませんでした。端末の設定で、このサイトの通知を許可してください。");
        let key = localStorage.getItem("rl:vapid");
        if (!key) {
          const r = await fetch(API_URL + "/api/push/key");
          if (!r.ok) throw new Error("通知の準備に失敗しました(" + r.status + ")");
          key = (await r.json()).key; localStorage.setItem("rl:vapid", key);
        }
        let sub = await reg.pushManager.getSubscription();
        if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToU8(key) });
        const r = await post("/api/push/subscribe", sub.toJSON());
        if (!r.ok) { await sub.unsubscribe().catch(() => {}); const d = await r.json().catch(() => ({})); throw new Error("登録に失敗しました: " + (d.error || r.status)); }
        localStorage.setItem("rl:pushSync", String(Date.now()));
        say("通知をオンにしました。", "ok");
      }
    } catch (e) { say(e.message || "エラーが発生しました", "err"); console.error(e); }
    await render();
  };
}
