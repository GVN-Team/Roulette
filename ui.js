// 画面の「見た目を描く」部分と、前回の内容を端末に保存(localStorage)する仕組み。
// 先に保存済みの内容をすぐ描いて、そのあと最新の内容に差し替える。
import { renderRich } from "/rich.js";
const $ = id => document.getElementById(id);

export const store = {
  get(k){ try { return JSON.parse(localStorage.getItem(k)); } catch(e){ return null; } },
  fresh(k){ const v = store.get(k); return v && v.t && Date.now() - v.t < 7 * 864e5 ? v : null; }, // 7日より古い保存は使わない
  set(k, v){ try { localStorage.setItem(k, JSON.stringify(v)); } catch(e){} },
  del(k){ try { localStorage.removeItem(k); } catch(e){} },
  delPrefix(p){ try { Object.keys(localStorage).filter(k => k.startsWith(p)).forEach(k => localStorage.removeItem(k)); } catch(e){} },
};

export function currentLink(){
  const q = new URLSearchParams(location.search); let l = q.get("link");
  if (!l && (q.get("discord") || q.get("chatter"))) { try { l = sessionStorage.getItem("eventLink"); } catch(e){} }
  return l;
}

export const plain = t => String(t || "").split(/\r?\n/).map(l => l.trim()).find(l => l)
  ?.replace(/^#+\s*/, "").replace(/\{([^{}]+?),\s*link=[^{}]+\}/g, "$1").replace(/\{\{|\}\}|\*\*/g, "").slice(0, 60) || "";

export function setMsg(text, kind){ const m = $("msg"); m.textContent = text; m.className = "msg " + (kind || ""); }

// ── イベント一覧 ──
let lastList = null;
export function paintList(rows){
  $("evTitle").textContent = "開催中のイベント";
  $("evErr").textContent = rows.length ? "" : "現在開催中のイベントはありません。";
  const key = JSON.stringify(rows);
  if (key === lastList) return; lastList = key;
  const box = $("evDesc"); box.replaceChildren();
  rows.forEach(r => {
    const a = document.createElement("a"); a.className = "evcard"; a.href = "/?link=" + encodeURIComponent(r.id);
    const t = document.createElement("b"); t.textContent = r.title || r.id;
    const d = document.createElement("span"); d.textContent = r.sub || "";
    const go = document.createElement("i"); go.textContent = "応募ページを開く →";
    a.append(t, d, go); box.append(a);
  });
}

// ── イベントのページ ──
export function paintQuota(ev){
  const q = $("quota");
  if (!ev || !(ev.freeLimit > 0) || ev.status !== "open") return q.classList.add("hide");
  q.classList.remove("hide");
  const left = Math.max(0, ev.freeLimit - (ev.freeCount || 0));
  q.textContent = left > 0 ? "無料枠:残り " + left + " 人(定員 " + ev.freeLimit + " 人)" : "無料枠は満員になりました。";
  q.className = "msg " + (left > 0 ? "ok" : "err");
}
let lastEv = null;
export function paintEvent(ev){
  const open = ev.status === "open";
  $("backLink").classList.remove("hide");
  $("evErr").textContent = open ? "" : "このイベントの応募は終了しました。";
  paintQuota(ev);
  $("body").classList.remove("hide");
  // ログイン済みの人に、ログインボタンが一瞬見えないようにする(本当の状態は、確認後に切り替わる)
  if (!open || store.get("rl:auth")) $("loginBox").classList.add("hide");
  const key = JSON.stringify([ev.title, ev.description]);
  if (key !== lastEv) {
    lastEv = key;
    $("evTitle").textContent = ev.title || "";
    renderRich(ev.description || "", $("evDesc"));
    document.title = (ev.title ? ev.title + " | " : "") + "Rouletter - ルーレッター";
  }
}

// ── 応募の状態(応募済み / 応募フォーム / Discord認証) ──
export function paintMe({ entry, verified, chatter, open, full, email }){
  $("formBox").classList.remove("hide");
  $("who").textContent = email || "ログイン中";
  ["formArea","authPick","discordArea","chatterArea","doneArea"].forEach(i => $(i).classList.add("hide"));
  if (entry) {
    $("doneArea").classList.remove("hide");
    const t = entry.type === "paid" ? "有料" : entry.type === "out" ? "除外" : "無料";
    $("doneText").textContent = "応募済みです。名前:" + entry.name + "(" + t + "応募)";
    $("doneSub").textContent = "連絡先:" + entry.contact;
    $("editBtn").classList.toggle("hide", !open);
    return "";
  }
  if (!open) return "closed";
  if (full) return "full";
  // 認証は、DiscordかChatterのどちらか1つ。済んでいれば応募フォーム、まだなら方法を選ばせる
  if (verified || chatter) $("formArea").classList.remove("hide");
  else { $("authPick").classList.remove("hide"); $($("authKind").value === "chatter" ? "chatterArea" : "discordArea").classList.remove("hide"); }
  return "";
}
export const MSG = {
  closed: "このイベントの応募は終了しました。",
  full: "無料枠は満員です。有料応募を希望する場合は、TikTokのDMへ。",
};

// ── ページを開いた瞬間に、前回の内容を描く ──
export function paintFromCache(){
  const link = currentLink();
  if (!link) { const c = store.fresh("rl:list"); if (c && c.rows) paintList(c.rows); return; }
  const c = store.fresh("rl:ev:" + link);
  if (!c || !c.ev) return;
  paintEvent(c.ev);
  const hint = store.get("rl:auth"); if (!hint) return;
  const me = store.get("rl:me:" + link + ":" + hint.uid); if (!me) return;
  const r = paintMe({ entry: me.entry, verified: me.verified, chatter: me.chatter, open: c.ev.status === "open", full: c.ev.freeLimit > 0 && (c.ev.freeCount || 0) >= c.ev.freeLimit, email: hint.email });
  setMsg(r ? MSG[r] : "", r ? "err" : "");
}
