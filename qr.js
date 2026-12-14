// QRコードを作る(外部ライブラリなし)。誤り訂正レベルは H(いちばん強い。約30%が汚れたり隠れても読める)。
// 真ん中に、背景が透明なRのアイコン(SVG)を重ねたQRを、SVGの文字列として返す。

// ── 誤り訂正(H)の表。バージョン1〜15まで(URLが約220文字まで) ──
const ECC_PER_BLOCK = [-1, 17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24];
const NUM_BLOCKS    = [-1, 1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18];
const MAX_VERSION = 15;

const bit = (x, i) => ((x >>> i) & 1) !== 0;

function alignPositions(ver) {
  if (ver === 1) return [];
  const n = Math.floor(ver / 7) + 2, size = ver * 4 + 17;
  const step = Math.ceil((ver * 4 + 4) / (n * 2 - 2)) * 2;
  const r = [6];
  for (let pos = size - 7; r.length < n; pos -= step) r.splice(1, 0, pos);
  return r;
}
function rawDataModules(ver) {
  let r = (16 * ver + 128) * ver + 64;
  if (ver >= 2) { const n = Math.floor(ver / 7) + 2; r -= (25 * n - 10) * n - 55; if (ver >= 7) r -= 36; }
  return r;
}
const dataCodewords = (ver) => Math.floor(rawDataModules(ver) / 8) - ECC_PER_BLOCK[ver] * NUM_BLOCKS[ver];

// ── Reed-Solomon(誤り訂正符号) ──
function gfMul(x, y) { let z = 0; for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11D); z ^= ((y >>> i) & 1) * x; } return z; }
function rsDivisor(deg) {
  const r = new Array(deg).fill(0); r[deg - 1] = 1; let root = 1;
  for (let i = 0; i < deg; i++) { for (let j = 0; j < deg; j++) { r[j] = gfMul(r[j], root); if (j + 1 < deg) r[j] ^= r[j + 1]; } root = gfMul(root, 2); }
  return r;
}
function rsRemainder(data, div) {
  const r = new Array(div.length).fill(0);
  for (const b of data) { const f = b ^ r.shift(); r.push(0); div.forEach((c, i) => { r[i] ^= gfMul(c, f); }); }
  return r;
}

function toCodewords(text) {
  const bytes = Array.from(new TextEncoder().encode(text));
  let ver = 1;
  for (; ver <= MAX_VERSION; ver++) {
    const cc = ver < 10 ? 8 : 16;
    if (bytes.length < (1 << cc) && 4 + cc + bytes.length * 8 <= dataCodewords(ver) * 8) break;
  }
  if (ver > MAX_VERSION) throw new Error("URLが長すぎて、QRコードにできません");
  const bits = [], put = (v, n) => { for (let i = n - 1; i >= 0; i--) bits.push((v >>> i) & 1); };
  put(4, 4); put(bytes.length, ver < 10 ? 8 : 16); bytes.forEach((b) => put(b, 8));    // バイトモード
  const cap = dataCodewords(ver) * 8;
  put(0, Math.min(4, cap - bits.length)); put(0, (8 - bits.length % 8) % 8);          // 終端と区切り
  for (let pad = 0xEC; bits.length < cap; pad ^= 0xEC ^ 0x11) put(pad, 8);            // 余りを埋める
  const data = new Array(bits.length / 8).fill(0);
  bits.forEach((b, i) => { data[i >>> 3] |= b << (7 - (i & 7)); });
  return { ver, data };
}

function interleave(ver, data) {
  const nb = NUM_BLOCKS[ver], eccLen = ECC_PER_BLOCK[ver], raw = Math.floor(rawDataModules(ver) / 8);
  const nShort = nb - raw % nb, shortLen = Math.floor(raw / nb), div = rsDivisor(eccLen), blocks = [];
  for (let i = 0, k = 0; i < nb; i++) {
    const len = shortLen - eccLen + (i < nShort ? 0 : 1), dat = data.slice(k, k + len); k += len;
    const ecc = rsRemainder(dat, div); if (i < nShort) dat.push(0);
    blocks.push(dat.concat(ecc));
  }
  const out = [];
  for (let i = 0; i < blocks[0].length; i++) blocks.forEach((blk, j) => { if (i !== shortLen - eccLen || j >= nShort) out.push(blk[i]); });
  return out;
}

// ── 模様を並べる ──
export function qrMatrix(text) {
  const { ver, data } = toCodewords(text), size = ver * 4 + 17;
  const m = Array.from({ length: size }, () => new Array(size).fill(false)), fn = Array.from({ length: size }, () => new Array(size).fill(false));
  const setFn = (x, y, d) => { m[y][x] = d; fn[y][x] = true; };

  for (let i = 0; i < size; i++) { setFn(6, i, i % 2 === 0); setFn(i, 6, i % 2 === 0); }      // タイミング
  const finder = (cx, cy) => { for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) { const d = Math.max(Math.abs(dx), Math.abs(dy)), x = cx + dx, y = cy + dy; if (x >= 0 && x < size && y >= 0 && y < size) setFn(x, y, d !== 2 && d !== 4); } };
  finder(3, 3); finder(size - 4, 3); finder(3, size - 4);                                     // 三隅の大きな四角
  const ap = alignPositions(ver);
  ap.forEach((ax, i) => ap.forEach((ay, j) => {
    if ((i === 0 && j === 0) || (i === 0 && j === ap.length - 1) || (i === ap.length - 1 && j === 0)) return;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) setFn(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }));
  const drawFormat = (mask) => {
    const d = (2 << 3) | mask; let rem = d;                                                    // 2 = 訂正レベルH
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const bits = ((d << 10) | rem) ^ 0x5412;
    for (let i = 0; i <= 5; i++) setFn(8, i, bit(bits, i));
    setFn(8, 7, bit(bits, 6)); setFn(8, 8, bit(bits, 7)); setFn(7, 8, bit(bits, 8));
    for (let i = 9; i < 15; i++) setFn(14 - i, 8, bit(bits, i));
    for (let i = 0; i < 8; i++) setFn(size - 1 - i, 8, bit(bits, i));
    for (let i = 8; i < 15; i++) setFn(8, size - 15 + i, bit(bits, i));
    setFn(8, size - 8, true);
  };
  drawFormat(0);
  if (ver >= 7) {
    let rem = ver; for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1F25);
    const bits = (ver << 12) | rem;
    for (let i = 0; i < 18; i++) { const b = bit(bits, i), a = size - 11 + i % 3, c = Math.floor(i / 3); setFn(a, c, b); setFn(c, a, b); }
  }

  const all = interleave(ver, data);                                                           // データを、ジグザグに置く
  for (let i = 0, right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) for (let j = 0; j < 2; j++) {
      const x = right - j, y = ((right + 1) & 2) === 0 ? size - 1 - vert : vert;
      if (!fn[y][x] && i < all.length * 8) { m[y][x] = bit(all[i >>> 3], 7 - (i & 7)); i++; }
    }
  }

  const MASKS = [(x, y) => (x + y) % 2 === 0, (x, y) => y % 2 === 0, (x) => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
    (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => x * y % 2 + x * y % 3 === 0,
    (x, y) => (x * y % 2 + x * y % 3) % 2 === 0, (x, y) => ((x + y) % 2 + x * y % 3) % 2 === 0];
  const applyMask = (k) => { for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fn[y][x] && MASKS[k](x, y)) m[y][x] = !m[y][x]; };

  const addHist = (run, h) => { if (h[0] === 0) run += size; h.pop(); h.unshift(run); };
  const countPat = (h) => { const n = h[1], core = n > 0 && h[2] === n && h[3] === n * 3 && h[4] === n && h[5] === n; return (core && h[0] >= n * 4 && h[6] >= n ? 1 : 0) + (core && h[6] >= n * 4 && h[0] >= n ? 1 : 0); };
  const endCount = (color, run, h) => { if (color) { addHist(run, h); run = 0; } run += size; addHist(run, h); return countPat(h); };
  const penalty = () => {
    let r = 0;
    for (let pass = 0; pass < 2; pass++) for (let a = 0; a < size; a++) {          // 同じ色が続く / 検出模様に似た並び(横と縦)
      let color = false, run = 0; const h = [0, 0, 0, 0, 0, 0, 0];
      for (let b = 0; b < size; b++) {
        const v = pass === 0 ? m[a][b] : m[b][a];
        if (v === color) { run++; if (run === 5) r += 3; else if (run > 5) r++; }
        else { addHist(run, h); if (!color) r += countPat(h) * 40; color = v; run = 1; }
      }
      r += endCount(color, run, h) * 40;
    }
    for (let y = 0; y < size - 1; y++) for (let x = 0; x < size - 1; x++) { const c = m[y][x]; if (c === m[y][x + 1] && c === m[y + 1][x] && c === m[y + 1][x + 1]) r += 3; }   // 2×2の同色
    let dark = 0; m.forEach((row) => row.forEach((v) => { if (v) dark++; }));
    r += (Math.ceil(Math.abs(dark * 20 - size * size * 10) / (size * size)) - 1) * 10;      // 白黒のバランス
    return r;
  };
  let best = 0, bestP = Infinity;
  for (let k = 0; k < 8; k++) { applyMask(k); drawFormat(k); const p = penalty(); if (p < bestP) { best = k; bestP = p; } applyMask(k); }
  applyMask(best); drawFormat(best);
  return { size, version: ver, mask: best, modules: m };
}

// ── 真ん中のRのアイコン(背景が透明な、ロゴのSVG) ──
const LOGO = {
  fill: "#01E3CB", cx: 526.5, cy: 493.5, w: 521,    // ロゴの中心と幅
  paths: [
    "M266 241H597C691 241 758 310 758 393C760 448 736 487 697 520L649 467C676 445 687 421 687 393C684 343 643 312 597 312H340V746H266Z",
    "M396 410H569L656 507H581L787 746H689Z",
  ],
};

// QRコードを、SVGの文字列で返す。logo:true で、真ん中にRのアイコンを入れる。
export function qrSvg(text, { logo = true, dark = "#14121f", light = "#ffffff", px = 1024 } = {}) {
  const { size: n, modules: m } = qrMatrix(text), quiet = 4, total = n + quiet * 2;
  // 真ん中の「空ける範囲」(奇数マス)。全体の約6%以内に収める(Hなら、これくらいは読み取りに影響しない)
  let clear = 0, c0 = 0;
  if (logo) { clear = Math.round(n * 0.24); if (clear % 2 === 0) clear++; c0 = (n - clear) / 2; }
  const inClear = (x, y) => logo && x >= c0 && x < c0 + clear && y >= c0 && y < c0 + clear;
  let d = "";
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n;) {
      if (!m[y][x] || inClear(x, y)) { x++; continue; }
      let len = 1; while (x + len < n && m[y][x + len] && !inClear(x + len, y)) len++;
      d += `M${x + quiet} ${y + quiet}h${len}v1h-${len}z`; x += len;
    }
  }
  let g = "";
  if (logo) {
    const s = (clear * 0.78) / LOGO.w, mid = total / 2;
    g = `<g fill="${LOGO.fill}" transform="translate(${mid} ${mid}) scale(${s}) translate(${-LOGO.cx} ${-LOGO.cy})">${LOGO.paths.map((p) => `<path d="${p}"/>`).join("")}</g>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="${px}" height="${px}"><rect width="${total}" height="${total}" fill="${light}"/><path fill="${dark}" d="${d}"/>${g}</svg>`;
}
