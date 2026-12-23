// 説明文の書式を、安全に(innerHTMLを使わずに)表示する
//   {表示文字,link=https://...}  リンク
//   {{文字}} または **文字**      太字
//   # / ## / ###  行頭に付けると見出し(大きい文字)
const CSS = ".rich .h1{font-size:1.6em;font-weight:900;line-height:1.4;margin:.4em 0 .2em}.rich .h2{font-size:1.35em;font-weight:900;line-height:1.4;margin:.3em 0 .2em}.rich .h3{font-size:1.15em;font-weight:700;margin:.2em 0}.rich .gap{height:.6em}.rich{word-break:break-word}";
function ensureStyle() {
  if (document.getElementById("rich-style")) return;
  const st = document.createElement("style"); st.id = "rich-style"; st.textContent = CSS; document.head.append(st);
}
function inline(text, parent) {
  const U = "[\\w\\-.~:/?#\\[\\]@!$&'()*+,;=%]";   // URLに使える文字(日本語などは含めない)
  const re = new RegExp("\\{\\{([\\s\\S]+?)\\}\\}|\\*\\*([\\s\\S]+?)\\*\\*|\\{([^{}]+?),\\s*link=([^{}\\s]+?)\\s*\\}|(https?://" + U + "+)|((?:[a-z0-9-]+\\.)+(?:com|net|org|jp|io|gg|me|co|app|dev|tv|xyz|info|ly|to|cc|gl)(?![\\w-])(?:/" + U + "*)?)", "gi");
  let last = 0, m;
  while ((m = re.exec(text))) {
    if (m.index > last) parent.append(text.slice(last, m.index));
    if (m[5] !== undefined || m[6] !== undefined) {   // 文中のURL・ドメインは、押すと開けるリンクにする
      if (m[6] !== undefined && m.index > 0 && /[@\w.\/-]/.test(text[m.index - 1])) parent.append(m[0]);   // メールアドレスなどの途中は、リンクにしない
      else {
        let u = m[5] !== undefined ? m[5] : m[6];
        const trail = (u.match(/[.,!?;:)\]]+$/) || [""])[0];   // 文末の句読点や閉じかっこは、リンクに含めない
        u = u.slice(0, u.length - trail.length);
        const a = document.createElement("a"); a.href = m[5] !== undefined ? u : "https://" + u; a.textContent = u; a.target = "_blank"; a.rel = "noopener noreferrer";
        parent.append(a); if (trail) parent.append(trail);
      }
    } else if (m[1] !== undefined || m[2] !== undefined) {
      const b = document.createElement("strong"); inline(m[1] ?? m[2], b); parent.append(b);
    } else if (/^https?:\/\//i.test(m[4])) {
      const a = document.createElement("a"); a.href = m[4]; a.textContent = m[3]; a.target = "_blank"; a.rel = "noopener noreferrer"; parent.append(a);
    } else parent.append(m[0]);
    last = re.lastIndex;
  }
  if (last < text.length) parent.append(text.slice(last));
}
export function renderRich(text, root) {
  ensureStyle(); root.classList.add("rich"); root.replaceChildren();
  for (const line of String(text || "").split(/\r?\n/)) {
    const d = document.createElement("div"), h = line.match(/^(#{1,3})\s+(.*)$/);
    if (h) { d.className = "h" + h[1].length; inline(h[2], d); }
    else if (!line.trim()) d.className = "gap";
    else inline(line, d);
    root.append(d);
  }
}
// 連絡先 → 開けるリンクに変換(Rouletterならサイト内DM、メールならそのまま文字、TikTok IDなら https://www.tiktok.com/@ID、Telegramなら https://t.me/ID)
export function contactEl(contact, receive) {
  if (receive === "rouletter") { const s = document.createElement("span"); s.textContent = "Rouletter(サイト内DM)"; return s; }
  if (receive === "discord" || receive === "chatter") { const s = document.createElement("span"); s.textContent = (receive === "discord" ? "Discord" : "Chatter") + "(認証したアカウント)"; return s; }
  contact = contact || "";
  const isMail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact);
  if (isMail) { const s = document.createElement("span"); s.textContent = contact; return s; }
  const id = contact.replace(/^@/, "");
  const tg = receive === "telegram";
  const a = document.createElement("a"); a.href = (tg ? "https://t.me/" : "https://www.tiktok.com/@") + encodeURIComponent(id);
  a.textContent = (tg ? "Telegram @" : "TikTok @") + id + " を開く"; a.target = "_blank"; a.rel = "noopener noreferrer"; return a;
}

// 文中の最初のURL(http(s):// か、.com などのドメイン)を返す。無ければ ""。リンクのプレビューを作るために使う
export function firstUrl(text) {
  const U = "[\\w\\-.~:/?#\\[\\]@!$&'()*+,;=%]";
  const re = new RegExp("https?://" + U + "+|(?:[a-z0-9-]+\\.)+(?:com|net|org|jp|io|gg|me|co|app|dev|tv|xyz|info|ly|to|cc|gl)(?![\\w-])(?:/" + U + "*)?", "gi");
  for (const m of String(text || "").matchAll(re)) {
    const isHttp = /^https?:/i.test(m[0]);
    if (!isHttp && m.index > 0 && /[@\w.\/-]/.test(text[m.index - 1])) continue;   // メールアドレスなどの途中は、除く
    const u = m[0].replace(/[.,!?;:)\]]+$/, "");
    return isHttp ? u : "https://" + u;
  }
  return "";
}
