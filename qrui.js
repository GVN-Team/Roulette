// 応募ページの右上の「QRコード」ボタン。押すと、このページのQRコード(誤り訂正H・真ん中にRのアイコン)を表示して、画像として保存できる。
const $ = (id) => document.getElementById(id);

// SVGの文字列を、PNGの画像にする(1マスがぴったり整数ピクセルになるようにして、くっきり保存する)
async function toPng(svgText, target = 1000) {
  const total = Number(svgText.match(/viewBox="0 0 (\d+)/)[1]), size = total * Math.ceil(target / total);
  const url = URL.createObjectURL(new Blob([svgText], { type: "image/svg+xml;charset=utf-8" }));
  try {
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error("画像の作成に失敗しました")); img.src = url; });
    const c = document.createElement("canvas"); c.width = c.height = size;
    const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, size, size); g.drawImage(img, 0, 0, size, size);
    return await new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("画像の作成に失敗しました"))), "image/png"));
  } finally { URL.revokeObjectURL(url); }
}

export function initQr(getUrl, { loadQr = () => import("/qr.js") } = {}) {
  const btn = $("qrBtn"); if (!btn) return;
  const back = $("qrBack"), sheet = $("qrSheet"), save = $("qrSave");
  let svg = "", url = "";
  const say = (t, k) => { const m = $("qrMsg"); m.textContent = t || ""; m.className = "msg " + (k || ""); };
  const isOpen = () => !sheet.classList.contains("hide");

  function close() {
    if (!isOpen()) return;
    sheet.classList.add("hide"); back.classList.add("hide"); document.body.style.overflow = ""; btn.focus();
  }
  async function open() {
    url = getUrl(); say(""); $("qrUrl").textContent = url; $("qrBox").replaceChildren();
    sheet.classList.remove("hide"); back.classList.remove("hide"); document.body.style.overflow = "hidden"; $("qrClose").focus();
    save.disabled = true;
    try {
      const { qrSvg } = await loadQr();
      svg = qrSvg(url, { logo: true });
      const img = document.createElement("img"); img.alt = "このページのQRコード"; img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
      $("qrBox").replaceChildren(img); save.disabled = false;
    } catch (e) { say(e.message || "QRコードを作れませんでした", "err"); console.error(e); }
  }

  save.onclick = async () => {
    if (!svg) return;
    save.disabled = true; say("");
    try {
      const blob = await toPng(svg);
      const name = "rouletter-" + (new URL(url).searchParams.get("link") || "qr").replace(/[^A-Za-z0-9_-]/g, "_") + ".png";
      const file = new File([blob], name, { type: "image/png" });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file], title: "Rouletter QRコード" }); say("共有の画面で「画像を保存」を選ぶと、写真に保存できます。", "ok"); }
        catch (e) { if (e.name !== "AbortError") throw e; }
      } else {
        const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name;
        document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
        say("保存しました。(ダウンロードに入っています)", "ok");
      }
    } catch (e) { say("保存できませんでした: " + (e.message || e), "err"); console.error(e); }
    save.disabled = false;
  };

  btn.onclick = open; $("qrClose").onclick = close; back.onclick = close;
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
}
