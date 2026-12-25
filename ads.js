// 広告(自分のサイトの紹介)。管理画面の「広告」で登録した内容を、ページの下に表示する。読めないときは何も出さない
const URL_ADS = "https://firestore.googleapis.com/v1/projects/roulette-gvn/databases/(default)/documents/ads?pageSize=20&key=AIzaSyBUjjNiLy0ucpkozK5LWJMqzJWB3WAB7gQ";
const make = (tag, css, text) => { const e = document.createElement(tag); e.style.cssText = css; if (text) e.textContent = text; return e; };
const https = (s) => typeof s === "string" && s.startsWith("https://");
try {
  const docs = (await (await fetch(URL_ADS)).json()).documents || [];
  const ads = docs.map((d) => Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, v.stringValue]))).filter((a) => a.title && https(a.url));
  if (ads.length) {
    const box = make("aside", "max-width:520px;margin:16px auto 32px;padding:0 16px;display:grid;gap:10px");
    box.append(make("div", "font-size:12px;opacity:.7", "広告"));
    for (const a of ads) {
      const link = make("a", "display:grid;gap:8px;padding:12px;border:1px solid rgba(128,128,128,.4);border-radius:12px;color:inherit;text-decoration:none");
      link.href = a.url; link.target = "_blank"; link.rel = "noopener";
      if (https(a.image)) { const img = make("img", "display:block;width:100%;aspect-ratio:16/9;object-fit:contain;background:#000;border-radius:8px"); img.src = a.image; img.alt = ""; link.append(img); }
      const text = make("div", "min-width:0;overflow-wrap:anywhere");
      text.append(make("b", "display:block", a.title), make("span", "display:block;font-size:13px;opacity:.8", a.desc || ""), make("span", "display:block;margin-top:4px;font-size:12px;opacity:.7", "↗\uFE0E " + a.url));
      link.append(text); box.append(link);
    }
    document.body.append(box);
  }
} catch (e) { console.warn("広告を読めませんでした", e); }
