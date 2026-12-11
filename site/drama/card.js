// One picture of the whole episode: the cast cards and the verdict, 1600 x 900 (16:9, shows whole in the X feed).
// Every number comes from the episode JSON, the same as on the page.

const W = 1600; const H = 900;
const C = { pink: '#ff5fb0', pink2: '#ffb3d9', lilac: '#b79cff', ink: '#2a1238', paper: '#fff7fc', green: '#12a36b', red: '#e3365b', muted: '#7a5f88' };
const ROLE_COLOR = { dev: '#8a46ff', winner: C.green, bagholder: C.red, whale: '#2c7be5', bot: C.ink, diamond: '#00a3c4', paper: '#ff8a1f' };

const short = (a) => (a ? a.slice(0, 4) + '…' + a.slice(-4) : '');
function usd(n) {
  if (n == null || Number.isNaN(n)) return '?';
  const a = Math.abs(n);
  const s = a >= 1e9 ? (a / 1e9).toFixed(2) + 'B' : a >= 1e6 ? (a / 1e6).toFixed(2) + 'M' : a >= 1e3 ? (a / 1e3).toFixed(1) + 'K' : a >= 1 ? a.toFixed(2) : a === 0 ? '0' : a.toPrecision(2);
  return (n < 0 ? '-$' : '$') + s;
}
const signed = (n) => (n > 0 ? '+' : '') + usd(n);

function rr(g, x, y, w, h, r) { g.beginPath(); g.roundRect(x, y, w, h, r); }
function wrap(g, text, maxW) {
  const words = String(text).split(/\s+/); const lines = []; let line = '';
  for (const w of words) {
    const t = line ? line + ' ' + w : w;
    if (g.measureText(t).width > maxW && line) { lines.push(line); line = w; } else line = t;
  }
  if (line) lines.push(line);
  return lines;
}
function clampLines(g, lines, n, maxW) {
  if (lines.length <= n) return lines;
  const out = lines.slice(0, n); let last = out[n - 1];
  while (last && g.measureText(last + '…').width > maxW) last = last.replace(/\s*\S+$/, '');
  out[n - 1] = last + '…';
  return out;
}

// the same flying kitty as the loading screen, with fills written in, so it can be drawn on a canvas
const KITTY = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 90" width="240" height="180">
<g stroke="#2a1238" stroke-width="3" stroke-linejoin="round" stroke-linecap="round">
<path d="M38 40 Q14 30 4 46 Q18 50 10 64 Q26 58 40 56 Z" fill="#ff5fb0"/>
<ellipse cx="60" cy="56" rx="26" ry="18" fill="#fff"/>
<path d="M84 54 q16 -6 14 -20" fill="none"/>
<circle cx="58" cy="36" r="20" fill="#fff"/>
<path d="M42 26 L40 8 L54 19 Z M74 26 L76 8 L62 19 Z" fill="#fff"/>
<path d="M55 41 q3 3 6 0" fill="none"/>
<path d="M44 70 l-2 9 M56 72 l0 9 M68 71 l2 9" fill="none"/>
</g>
<path d="M44 23 L43 13 L51 19 Z M72 23 L73 13 L65 19 Z" fill="#ffb3d9"/>
<circle cx="51" cy="35" r="3" fill="#2a1238"/><circle cx="65" cy="35" r="3" fill="#2a1238"/>
<circle cx="52" cy="34" r="1" fill="#fff"/><circle cx="66" cy="34" r="1" fill="#fff"/>
<ellipse cx="46" cy="42" rx="4" ry="2.4" fill="#ff9ccc"/><ellipse cx="70" cy="42" rx="4" ry="2.4" fill="#ff9ccc"/>
</svg>`;

function loadImg(src, cors) {
  return new Promise((res) => {
    const im = new Image(); if (cors) im.crossOrigin = 'anonymous';
    im.onload = () => res(im); im.onerror = () => res(null); im.src = src;
  });
}

function background(g) {
  const grd = g.createLinearGradient(0, 0, W, H); grd.addColorStop(0, '#ffd6ec'); grd.addColorStop(1, '#d9ccff');
  g.fillStyle = grd; g.fillRect(0, 0, W, H);
  g.fillStyle = 'rgba(255,255,255,.55)';
  for (let x = 12; x < W; x += 34) for (let y = 12; y < H; y += 34) { g.beginPath(); g.arc(x, y, 1.6, 0, Math.PI * 2); g.fill(); }
  // hearts and sparkles scattered around the edges
  const bits = [['♥', 1430, 60, 34, C.pink], ['✦', 1545, 130, 30, C.lilac], ['♥', 1280, 40, 22, C.lilac], ['✧', 40, 860, 28, C.pink],
    ['♥', 1560, 860, 30, C.pink], ['✦', 760, 30, 22, C.pink], ['✧', 1510, 470, 24, C.lilac], ['♥', 26, 470, 22, C.lilac]];
  g.textAlign = 'center';
  for (const [ch, x, y, s, col] of bits) { g.font = `${s}px "Space Grotesk"`; g.fillStyle = col; g.fillText(ch, x, y); }
  g.textAlign = 'left';
}

function tile(g, x, y, w, h, fill = '#fff') {
  g.fillStyle = C.ink; rr(g, x + 8, y + 8, w, h, 22); g.fill();
  g.fillStyle = fill; rr(g, x, y, w, h, 22); g.fill(); g.lineWidth = 3; g.strokeStyle = C.ink; g.stroke();
}
function pill(g, text, x, y, color) {
  g.font = '34px VT323'; const w = g.measureText(text).width + 24;
  g.fillStyle = color; rr(g, x, y, w, 40, 9); g.fill();
  g.fillStyle = '#fff'; g.fillText(text, x + 12, y + 30);
}

function castTile(g, c, x, y, w, h) {
  tile(g, x, y, w, h);
  pill(g, c.title, x + 22, y + 22, ROLE_COLOR[c.role] || C.ink);
  g.font = '26px VT323'; g.fillStyle = C.muted; g.textAlign = 'right'; g.fillText(short(c.address), x + w - 22, y + 50); g.textAlign = 'left';
  let ty = y + 88;
  const st = c.stats || {};
  if (st.pnl != null && (st.buyUsd || st.sellUsd)) {
    g.font = '46px "Bagel Fat One"'; g.fillStyle = st.pnl >= 0 ? C.green : C.red;
    g.fillText(signed(st.pnl), x + 22, ty + 44); ty += 64;
  }
  g.font = '500 25px "Space Grotesk"'; g.fillStyle = C.ink;
  const maxW = w - 44; const room = Math.floor((y + h - 24 - ty) / 33);
  clampLines(g, wrap(g, c.line, maxW), Math.max(1, room), maxW).forEach((l, i) => g.fillText(l, x + 22, ty + 26 + i * 33));
}

function verdictTile(g, v, x, y, w, h) {
  const grd = g.createLinearGradient(x, y, x + w, y + h); grd.addColorStop(0, '#fff'); grd.addColorStop(1, '#ffe0f0');
  tile(g, x, y, w, h, grd);
  pill(g, 'the verdict', x + 22, y + 22, C.pink);
  let ty = y + 88;
  if (v.big) {
    g.font = '54px "Bagel Fat One"'; g.fillStyle = C.ink; g.fillText(v.big.n, x + 22, ty + 48);
    const bw = g.measureText(v.big.n).width;
    g.font = '20px "Space Grotesk"'; g.fillStyle = C.muted;
    const cap = wrap(g, v.big.label, w - bw - 70).slice(0, 2);
    cap.forEach((l, i) => g.fillText(l, x + 40 + bw, ty + 22 + i * 24 + (cap.length === 1 ? 12 : 0)));
    ty += 70;
  }
  g.font = '500 25px "Space Grotesk"'; g.fillStyle = C.ink;
  for (const b of v.brief.slice(v.big ? 1 : 0)) {
    const lines = wrap(g, b, w - 70).slice(0, 2);
    if (ty + lines.length * 33 > y + h - 12) break;
    g.fillStyle = C.pink; g.fillText('♥', x + 22, ty + 26); g.fillStyle = C.ink;
    lines.forEach((l, i) => g.fillText(l, x + 52, ty + 26 + i * 33));
    ty += lines.length * 33 + 6;
  }
}

// Draws the picture and returns a PNG blob.
export async function episodePicture(ep, v) {
  await Promise.all(['64px "Bagel Fat One"', '34px VT323', '500 25px "Space Grotesk"', '20px "Space Grotesk"'].map((f) => document.fonts.load(f)));
  const [logo, kitty] = await Promise.all([
    ep.token.image ? loadImg(new URL('api/img?u=' + encodeURIComponent(ep.token.image), location.href).href, true) : null,
    loadImg('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(KITTY)),
  ]);
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  background(g);

  // header: logo, kicker, title
  const hx = 60; let tx = hx;
  if (logo) {
    g.save(); g.beginPath(); g.arc(hx + 56, 104, 56, 0, Math.PI * 2); g.clip(); g.drawImage(logo, hx, 48, 112, 112); g.restore();
    g.beginPath(); g.arc(hx + 56, 104, 56, 0, Math.PI * 2); g.lineWidth = 4; g.strokeStyle = C.ink; g.stroke();
    tx = hx + 136;
  }
  g.font = '30px VT323'; g.fillStyle = C.pink; g.fillText('tokendrama.exe · a reality show starring solana wallets', tx, 78);
  g.font = '60px "Bagel Fat One"'; g.fillStyle = C.ink;
  let title = ep.title;
  while (g.measureText(title).width > 1180 - tx && title.length > 10) title = title.slice(0, -2);
  g.fillText(title === ep.title ? title : title + '…', tx, 146);
  if (kitty) { g.save(); g.translate(1395, 18); g.rotate(-0.08); g.drawImage(kitty, 0, 0, 190, 142); g.restore(); }

  // the grid: up to 5 cast cards, then the verdict
  const cast = ep.cast.slice(0, 5);
  const cols = 3; const gx = 60; const gy = 200; const gap = 28;
  const tw = (W - gx * 2 - gap * (cols - 1)) / cols; const th = (H - gy - 80 - gap) / 2;
  const slots = [...cast.map((c) => ({ c })), { v }];
  slots.forEach((s, i) => {
    const x = gx + (i % cols) * (tw + gap); const y = gy + Math.floor(i / cols) * (th + gap);
    if (s.c) castTile(g, s.c, x, y, tw, th); else verdictTile(g, s.v, x, y, tw, th);
  });

  // footer
  g.fillStyle = C.ink; rr(g, gx, H - 58, 330, 42, 21); g.fill();
  g.font = '24px "Bagel Fat One"'; g.fillStyle = '#fff'; g.fillText('luminarago.xyz/drama', gx + 22, H - 29);
  g.font = '20px "Space Grotesk"'; g.fillStyle = C.muted; g.textAlign = 'right';
  g.fillText('data by CoinGecko API · wallets read from Solana · not financial advice', W - gx, H - 30);
  g.textAlign = 'left';

  return new Promise((res) => cv.toBlob(res, 'image/png'));
}

// One picture of a battle: both tokens, the verdict line and every round, 1600 x 900.
// rows: [{ label, a, b, win }] with a/b already formatted the same way as on the page, win = 0 | 1 | 2.
export async function battlePicture(A, B, rows, result) {
  await Promise.all(['64px "Bagel Fat One"', '34px VT323', '500 25px "Space Grotesk"', '700 32px "Space Grotesk"', '20px "Space Grotesk"'].map((f) => document.fonts.load(f)));
  const logoOf = (ep) => (ep.token.image ? loadImg(new URL('api/img?u=' + encodeURIComponent(ep.token.image), location.href).href, true) : null);
  const [la, lb, kitty] = await Promise.all([logoOf(A), logoOf(B), loadImg('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(KITTY))]);
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  background(g);
  g.textAlign = 'center';

  g.font = '30px VT323'; g.fillStyle = C.pink; g.fillText('battle.exe · two solana reality shows, one screen', W / 2, 50);
  if (kitty) { g.save(); g.translate(1400, 20); g.rotate(-0.08); g.drawImage(kitty, 0, 0, 160, 120); g.restore(); }

  const side = (ep, logo, cx) => {
    const cy = 128; const r = 58;
    g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2);
    if (logo) { g.save(); g.clip(); g.drawImage(logo, cx - r, cy - r, r * 2, r * 2); g.restore(); } else { g.fillStyle = C.pink2; g.fill(); }
    g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.lineWidth = 4; g.strokeStyle = C.ink; g.stroke();
    let sym = '$' + String(ep.token.symbol || '?').replace(/^\$/, '');
    g.font = '52px "Bagel Fat One"';
    while (g.measureText(sym).width > 520 && sym.length > 4) sym = sym.slice(0, -1);
    g.fillStyle = C.ink; g.fillText(sym, cx + 3, 243); g.fillStyle = C.pink; g.fillText(sym, cx, 240);
  };
  side(A, la, 430); side(B, lb, 1170);
  g.font = '84px "Bagel Fat One"'; g.fillStyle = C.ink; g.fillText('vs', W / 2 + 4, 194); g.fillStyle = '#fff'; g.fillText('vs', W / 2, 190);

  g.font = '500 25px "Space Grotesk"'; g.fillStyle = C.ink; g.fillText(result, W / 2, 288);

  const x = 60; const w = W - 120; const rh = 50; const gap = 8; let y = 312;
  for (const r of rows) {
    g.fillStyle = C.ink; rr(g, x + 5, y + 5, w, rh, 14); g.fill();
    g.fillStyle = '#fff'; rr(g, x, y, w, rh, 14); g.fill(); g.lineWidth = 3; g.strokeStyle = C.ink; g.stroke();
    g.font = '32px VT323'; g.fillStyle = C.muted; g.fillText(r.label, W / 2, y + 34);
    g.font = '700 30px "Space Grotesk"';
    g.fillStyle = r.win === 1 ? C.pink : C.ink; g.fillText(r.a + (r.win === 1 ? ' ✦' : ''), 330, y + 36);
    g.fillStyle = r.win === 2 ? C.pink : C.ink; g.fillText(r.b + (r.win === 2 ? ' ✦' : ''), W - 330, y + 36);
    y += rh + gap;
  }

  g.textAlign = 'left';
  g.fillStyle = C.ink; rr(g, x, H - 58, 330, 42, 21); g.fill();
  g.font = '24px "Bagel Fat One"'; g.fillStyle = '#fff'; g.fillText('luminarago.xyz/drama', x + 22, H - 29);
  g.font = '20px "Space Grotesk"'; g.fillStyle = C.muted; g.textAlign = 'right';
  g.fillText('✦ = more drama · data by CoinGecko API · not financial advice', W - x, H - 30);
  g.textAlign = 'left';

  return new Promise((res) => cv.toBlob(res, 'image/png'));
}
