// Turns one episode into a 9:16 video, drawn on a canvas and recorded in the browser.
// Every number on screen comes from the episode JSON: nothing is added here.
import * as music from './music.js?v=17';

const W = 1080; const H = 1350; const FPS = 30; // 4:5, fills the laptop screen and the X feed
const C = {
  pink: '#ff5fb0', pink2: '#ffb3d9', lilac: '#b79cff', ink: '#2a1238', paper: '#fff7fc',
  green: '#12a36b', red: '#e3365b', muted: '#7a5f88', sky1: '#ffd6ec', sky2: '#d9ccff',
};
const ROLE_COLOR = { dev: '#8a46ff', winner: C.green, bagholder: C.red, whale: '#2c7be5', bot: C.ink, diamond: '#00a3c4', paper: '#ff8a1f' };

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const ease = (t) => 1 - Math.pow(1 - clamp(t), 3);
const back = (t) => { t = clamp(t); const c = 1.7; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };
const short = (a) => (a ? a.slice(0, 4) + '…' + a.slice(-4) : '');
function usd(n) {
  if (n == null || Number.isNaN(n)) return '?';
  const a = Math.abs(n);
  const s = a >= 1e9 ? (a / 1e9).toFixed(2) + 'B' : a >= 1e6 ? (a / 1e6).toFixed(2) + 'M' : a >= 1e3 ? (a / 1e3).toFixed(1) + 'K' : a >= 1 ? a.toFixed(2) : a === 0 ? '0' : a.toPrecision(2);
  return (n < 0 ? '-$' : '$') + s;
}

// ---------- scene plan ----------
export function planScenes(ep) {
  const scenes = [];
  let t = 0;
  const add = (kind, dur, data = {}) => { scenes.push({ kind, start: t, dur, ...data }); t += dur; };
  add('intro', 3.4);
  if (ep.price?.candles?.length) add('plot', 6.2);
  const cast = ep.cast.slice(0, 5);
  cast.forEach((c, i) => add('cast', 2.9, { c, i, n: cast.length }));
  ep.beats.filter((b) => b.twist).slice(0, 2).forEach((b) => add('twist', 4.2, { b }));
  add('outro', 3.2);
  return { scenes, total: t };
}

// ---------- drawing helpers ----------
function rr(g, x, y, w, h, r) { g.beginPath(); g.roundRect(x, y, w, h, r); }
function wrap(g, text, maxW) {
  const words = String(text).split(/\s+/); const lines = []; let line = '';
  for (const w of words) {
    const test = line ? line + ' ' + w : w;
    if (g.measureText(test).width > maxW && line) { lines.push(line); line = w; } else line = test;
  }
  if (line) lines.push(line);
  return lines;
}
function bg(g, t) {
  const grd = g.createLinearGradient(0, 0, 0, H);
  grd.addColorStop(0, C.sky1); grd.addColorStop(1, C.sky2);
  g.fillStyle = grd; g.fillRect(0, 0, W, H);
  g.fillStyle = 'rgba(255,255,255,.6)';
  for (let i = 0; i < 70; i++) {
    const x = (i * 157.3) % W; const y = ((i * 263.7) + t * 18 * (1 + (i % 3))) % H;
    const r = 2 + (i % 3);
    g.globalAlpha = 0.35 + 0.35 * Math.sin(t * 2 + i);
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  g.globalAlpha = 1;
}
function windowFrame(g, x, y, w, h, title) {
  g.fillStyle = C.ink; rr(g, x + 14, y + 14, w, h, 30); g.fill();
  g.fillStyle = C.paper; rr(g, x, y, w, h, 30); g.fill();
  g.lineWidth = 5; g.strokeStyle = C.ink; g.stroke();
  g.save(); rr(g, x, y, w, 86, [30, 30, 0, 0]); g.clip();
  const bar = g.createLinearGradient(x, 0, x + w, 0); bar.addColorStop(0, C.pink); bar.addColorStop(1, C.lilac);
  g.fillStyle = bar; g.fillRect(x, y, w, 86); g.restore();
  g.beginPath(); g.moveTo(x, y + 86); g.lineTo(x + w, y + 86); g.stroke();
  g.fillStyle = '#fff'; g.font = '52px VT323'; g.textBaseline = 'middle'; g.fillText(title, x + 28, y + 45);
  for (let k = 0; k < 3; k++) { g.beginPath(); g.arc(x + w - 110 + k * 36, y + 43, 12, 0, Math.PI * 2); g.fillStyle = '#fff'; g.fill(); g.lineWidth = 4; g.stroke(); }
  g.textBaseline = 'alphabetic';
}
function stroked(g, text, x, y, size, fill, shadow = true) {
  g.font = `${size}px "Bagel Fat One"`; g.lineJoin = 'round';
  if (shadow) { g.fillStyle = C.ink; g.fillText(text, x + size * 0.06, y + size * 0.06); }
  g.lineWidth = size * 0.05; g.strokeStyle = C.ink; g.strokeText(text, x, y);
  g.fillStyle = fill; g.fillText(text, x, y);
}
function pill(g, text, x, y, color, size = 52) {
  g.font = `${size}px VT323`; const w = g.measureText(text).width + 40;
  g.fillStyle = color; rr(g, x, y, w, size + 18, 14); g.fill();
  g.fillStyle = '#fff'; g.textBaseline = 'middle'; g.fillText(text, x + 20, y + (size + 18) / 2 + 2); g.textBaseline = 'alphabetic';
  return w;
}
function footer(g) {
  g.font = '500 30px "Space Grotesk"'; g.fillStyle = C.muted; g.textAlign = 'center';
  g.fillText('data by CoinGecko API · wallets read from Solana · not financial advice', W / 2, H - 52);
  g.textAlign = 'left';
}

// ---------- scenes (1080 x 1350) ----------
function drawIntro(g, s, lt, ep, img) {
  const p = ease(lt / 0.7);
  const y = 110 + (1 - p) * 200;
  g.globalAlpha = clamp(lt / 0.4);
  windowFrame(g, 80, y, W - 160, 930, 'tokendrama.exe');
  g.font = '46px VT323'; g.fillStyle = C.pink; g.fillText('a reality show starring solana wallets', 140, y + 160);
  const pop = back((lt - 0.3) / 0.6);
  g.save(); g.translate(140, y + 360); g.scale(pop, pop);
  stroked(g, 'token', 0, 0, 180, C.pink); stroked(g, 'drama', 0, 195, 180, C.pink);
  g.restore();
  g.globalAlpha = clamp((lt - 1.1) / 0.5);
  const iy = y + 660;
  if (img) {
    g.save(); g.beginPath(); g.arc(220, iy + 60, 80, 0, Math.PI * 2); g.clip(); g.drawImage(img, 140, iy - 20, 160, 160); g.restore();
    g.beginPath(); g.arc(220, iy + 60, 80, 0, Math.PI * 2); g.lineWidth = 6; g.strokeStyle = C.ink; g.stroke();
  }
  g.fillStyle = C.ink; g.font = '60px "Bagel Fat One"';
  const lines = wrap(g, ep.title, img ? 580 : 780).slice(0, 3);
  lines.forEach((l, i) => g.fillText(l, img ? 340 : 140, iy + 40 + i * 78));
  g.globalAlpha = clamp((lt - 1.8) / 0.5);
  g.font = '500 38px "Space Grotesk"'; g.fillStyle = C.muted;
  g.fillText('who really made money on $' + String(ep.token.symbol).replace(/^\$/, '') + '?', 140, y + 1030);
  g.globalAlpha = 1;
}

function drawPlot(g, s, lt, ep) {
  const x = 70; const y = 100; const w = W - 140; const h = 1110;
  g.globalAlpha = clamp(lt / 0.3);
  windowFrame(g, x, y, w, h, 'the plot');
  const cs = ep.price.candles;
  const cx = x + 50; const cy = y + 160; const cw = w - 100; const ch = 380;
  const t0 = cs[0][0]; const t1 = cs[cs.length - 1][0];
  const lo = Math.min(...cs.map((c) => c[3])); const hi = Math.max(...cs.map((c) => c[2]));
  const logScale = hi / Math.max(lo, 1e-18) > 20; const f = logScale ? Math.log : (v) => v;
  const X = (t) => cx + ((t - t0) / Math.max(1, t1 - t0)) * cw;
  const Y = (v) => cy + (1 - (f(v) - f(lo)) / Math.max(1e-12, f(hi) - f(lo))) * ch;
  const reveal = ease((lt - 0.3) / 3.0);
  const n = Math.max(2, Math.floor(cs.length * reveal));
  const pts = cs.slice(0, n);
  const grd = g.createLinearGradient(0, cy, 0, cy + ch); grd.addColorStop(0, 'rgba(255,95,176,.4)'); grd.addColorStop(1, 'rgba(255,95,176,0)');
  g.beginPath(); pts.forEach((c, i) => (i ? g.lineTo(X(c[0]), Y(c[4])) : g.moveTo(X(c[0]), Y(c[4]))));
  g.lineTo(X(pts[pts.length - 1][0]), cy + ch); g.lineTo(X(t0), cy + ch); g.closePath(); g.fillStyle = grd; g.fill();
  g.beginPath(); pts.forEach((c, i) => (i ? g.lineTo(X(c[0]), Y(c[4])) : g.moveTo(X(c[0]), Y(c[4]))));
  g.strokeStyle = C.pink; g.lineWidth = 8; g.lineJoin = 'round'; g.lineCap = 'round'; g.stroke();
  const p = ep.price;
  if (pts[pts.length - 1][0] >= p.athAt) {
    const k = back((lt - 0.3 - 3.0 * ((p.athAt - t0) / Math.max(1, t1 - t0))) / 0.5);
    g.save(); g.translate(X(p.athAt), Y(p.ath)); g.scale(k, k);
    g.fillStyle = C.ink; g.beginPath(); g.arc(0, 0, 16, 0, Math.PI * 2); g.fill(); g.restore();
    g.globalAlpha = clamp(k);
    g.font = '700 42px "Space Grotesk"'; g.fillStyle = C.ink;
    const lab = 'peak ' + usd(p.ath); const lw = g.measureText(lab).width;
    g.fillText(lab, clamp(X(p.athAt) - lw / 2, cx, cx + cw - lw), Math.max(Y(p.ath) - 32, cy - 14));
    g.globalAlpha = 1;
  }
  const beats = ep.beats.filter((b) => !b.twist).slice(0, 4);
  g.font = '500 40px "Space Grotesk"';
  let by = cy + ch + 56;
  beats.forEach((b, i) => {
    const a = clamp((lt - 1.2 - i * 0.9) / 0.4);
    if (a <= 0) return;
    const lines = wrap(g, b.text, cw - 60).slice(0, 2);
    const bh = 34 + lines.length * 54;
    if (by + bh > y + h - 26) return; // only what fits inside the window
    g.globalAlpha = a;
    g.fillStyle = '#fff'; rr(g, cx, by + (1 - a) * 30, cw, bh, 20); g.fill(); g.lineWidth = 4; g.strokeStyle = C.ink; g.stroke();
    g.fillStyle = C.ink; lines.forEach((l, k) => g.fillText(l, cx + 28, by + (1 - a) * 30 + 58 + k * 54));
    by += bh + 18;
  });
  g.globalAlpha = 1;
}

function drawCast(g, s, lt, ep) {
  const c = s.c; const st = c.stats || {};
  g.font = '96px "Bagel Fat One"'; g.fillStyle = C.ink;
  g.fillText('the cast', 90, 190);
  g.font = '48px VT323'; g.fillStyle = C.muted; g.fillText(`${s.i + 1} / ${s.n}`, W - 190, 180);
  const p = back(lt / 0.55);
  const x = 90; const y = 250; const w = W - 180; const h = 920;
  g.save(); g.translate(W / 2, y + h / 2); g.rotate((1 - p) * -0.12); g.scale(0.85 + 0.15 * p, 0.85 + 0.15 * p); g.translate(-W / 2, -(y + h / 2));
  g.globalAlpha = clamp(lt / 0.25);
  g.fillStyle = C.ink; rr(g, x + 16, y + 16, w, h, 36); g.fill();
  g.fillStyle = '#fff'; rr(g, x, y, w, h, 36); g.fill(); g.lineWidth = 6; g.strokeStyle = C.ink; g.stroke();
  pill(g, c.title, x + 50, y + 46, ROLE_COLOR[c.role] || C.ink, 76);
  g.font = '52px VT323'; g.fillStyle = C.muted; g.fillText('wallet ' + short(c.address), x + 55, y + 205);
  let ty = y + 290;
  if (st.pnl != null && (st.buyUsd || st.sellUsd)) {
    const k = ease((lt - 0.4) / 1.0);
    g.font = '130px "Bagel Fat One"'; g.fillStyle = st.pnl >= 0 ? C.green : C.red;
    g.fillText((st.pnl >= 0 ? '+' : '') + usd(st.pnl * k), x + 50, ty + 100);
    ty += 170;
  }
  // facts row first, so the text knows where to stop
  const facts = [];
  const wl = c.wallet;
  if (wl?.firstSeen && wl.firstSeenExact) {
    const d = (Date.now() - Date.parse(wl.firstSeen)) / 864e5;
    facts.push(d < 1 ? 'wallet made today' : d < 60 ? `wallet ${Math.floor(d)}d old` : `wallet ${Math.floor(d / 30)}mo old`);
  }
  if (wl?.funder) facts.push('funded by ' + short(wl.funder));
  if (c.linked) facts.push('linked to the cast');
  const fy = y + h - 110;
  g.globalAlpha = clamp((lt - 0.6) / 0.4);
  g.font = '500 48px "Space Grotesk"'; g.fillStyle = C.ink;
  const room = Math.max(1, Math.floor(((facts.length ? fy - 30 : y + h - 40) - (ty + 40)) / 64) + 1);
  wrap(g, c.line, w - 110).slice(0, room).forEach((l, i) => g.fillText(l, x + 55, ty + 40 + i * 64));
  let fx = x + 55;
  g.font = '38px "Space Grotesk"';
  for (const f of facts) {
    const fw = g.measureText(f).width + 44;
    if (fx + fw > x + w - 40) break;
    const dark = f === 'linked to the cast';
    g.fillStyle = dark ? C.ink : C.paper; rr(g, fx, fy, fw, 62, 31); g.fill(); g.lineWidth = 3; g.strokeStyle = C.ink; g.stroke();
    g.fillStyle = dark ? '#fff' : C.ink; g.fillText(f, fx + 22, fy + 44); fx += fw + 14;
  }
  g.restore(); g.globalAlpha = 1;
}

function drawTwist(g, s, lt) {
  g.fillStyle = C.ink; g.fillRect(0, 0, W, H);
  const flick = lt < 0.5 && Math.floor(lt * 20) % 2 === 0;
  if (!flick) {
    const k = back(lt / 0.6);
    g.save(); g.translate(W / 2, 400); g.scale(k, k); g.textAlign = 'center';
    stroked(g, 'plot', 0, -50, 180, C.pink, false); stroked(g, 'twist', 0, 150, 180, C.pink, false);
    g.restore(); g.textAlign = 'left';
  }
  const text = s.b.text.replace(/^plot twist:\s*/i, '');
  const shown = Math.floor(text.length * clamp((lt - 0.8) / 1.8));
  g.font = '600 54px "Space Grotesk"'; g.fillStyle = '#fff';
  wrap(g, text.slice(0, shown), W - 200).slice(0, 6).forEach((l, i) => g.fillText(l, 100, 760 + i * 78));
}

function drawOutro(g, s, lt) {
  const k = back(lt / 0.6);
  g.save(); g.translate(W / 2, 480); g.scale(k, k); g.textAlign = 'center';
  stroked(g, 'who really', 0, -140, 120, C.pink); stroked(g, 'made money', 0, 10, 120, C.pink); stroked(g, 'on your coin?', 0, 160, 120, C.pink);
  g.restore();
  g.globalAlpha = clamp((lt - 0.6) / 0.5);
  g.textAlign = 'center';
  g.fillStyle = C.ink; rr(g, 160, 790, W - 320, 140, 40); g.fill();
  g.font = '62px "Bagel Fat One"'; g.fillStyle = '#fff'; g.fillText('luminarago.xyz/drama', W / 2, 882);
  g.font = '500 44px "Space Grotesk"'; g.fillStyle = C.ink; g.fillText('paste any Solana token', W / 2, 1020);
  g.textAlign = 'left'; g.globalAlpha = 1;
}

export function drawFrame(g, plan, t, ep, img) {
  bg(g, t);
  const s = plan.scenes.find((x) => t >= x.start && t < x.start + x.dur) || plan.scenes[plan.scenes.length - 1];
  const lt = t - s.start;
  const fadeOut = clamp((s.start + s.dur - t) / 0.25);
  g.save(); g.globalAlpha = 1;
  if (s.kind === 'intro') drawIntro(g, s, lt, ep, img);
  else if (s.kind === 'plot') drawPlot(g, s, lt, ep);
  else if (s.kind === 'cast') drawCast(g, s, lt, ep);
  else if (s.kind === 'twist') drawTwist(g, s, lt);
  else drawOutro(g, s, lt);
  g.restore();
  if (s.kind !== 'twist') footer(g);
  if (fadeOut < 1 && s !== plan.scenes[plan.scenes.length - 1]) { g.fillStyle = `rgba(255,255,255,${(1 - fadeOut) * 0.9})`; g.fillRect(0, 0, W, H); }
}

// ---------- recording ----------
const MIMES_AV = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'];
const MIMES = ['video/mp4;codecs=avc1.640028', 'video/mp4;codecs=avc1.42E01E', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'];

async function loadImage(src) {
  if (!src) return null;
  return new Promise((res) => {
    const im = new Image(); im.crossOrigin = 'anonymous';
    im.onload = () => res(im); im.onerror = () => res(null);
    im.src = new URL('api/img?u=' + encodeURIComponent(src), location.href).href;
  });
}

async function prepare(ep, canvas) {
  await Promise.all(['230px "Bagel Fat One"', '52px VT323', '500 44px "Space Grotesk"', '700 44px "Space Grotesk"'].map((f) => document.fonts.load(f)));
  if (!ep._img) ep._img = loadImage(ep.token.image);
  const img = await ep._img;
  canvas.width = W; canvas.height = H;
  return { g: canvas.getContext('2d'), plan: planScenes(ep), img };
}

// Play in the page's screen. Returns stop(). Only one playback per canvas at a time.
export async function playEpisode(ep, canvas, onEnd, { withMusic = true } = {}) {
  canvas._stop?.();
  const { g, plan, img } = await prepare(ep, canvas);
  if (withMusic) await music.preload();
  let stopped = false;
  if (withMusic) music.play({ length: plan.total });
  const t0 = performance.now();
  const tick = () => {
    if (stopped) return;
    const t = (performance.now() - t0) / 1000;
    drawFrame(g, plan, Math.min(t, plan.total - 0.01), ep, img);
    if (t < plan.total) requestAnimationFrame(tick); else onEnd?.();
  };
  requestAnimationFrame(tick);
  canvas._stop = () => { if (!stopped && withMusic) music.stop(); stopped = true; };
  return canvas._stop;
}

export async function recordEpisode(ep, canvas, onProgress) {
  canvas._stop?.();
  const { g, plan, img } = await prepare(ep, canvas);
  const ok = (m) => window.MediaRecorder && MediaRecorder.isTypeSupported(m);
  const sound = (await music.unlock()) && music.recordTrack();
  const mime = (sound && MIMES_AV.find(ok)) || MIMES.find(ok);
  if (!mime) throw new Error('this browser cannot record video. try Chrome on a computer');
  const stream = canvas.captureStream(FPS);
  if (sound) stream.addTrack(sound);
  await music.preload();
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 10_000_000, audioBitsPerSecond: 160_000 });
  const chunks = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const done = new Promise((r) => { rec.onstop = r; });
  drawFrame(g, plan, 0, ep, img);
  rec.start(250);
  if (sound) await music.play({ length: plan.total });
  const t0 = performance.now();
  await new Promise((resolve) => {
    const tick = () => {
      const t = (performance.now() - t0) / 1000;
      drawFrame(g, plan, Math.min(t, plan.total), ep, img);
      onProgress?.(Math.min(1, t / plan.total));
      if (t < plan.total + 0.3) requestAnimationFrame(tick); else resolve();
    };
    requestAnimationFrame(tick);
  });
  rec.stop(); await done;
  music.stop(0.05);
  const type = mime.split(';')[0];
  return { blob: new Blob(chunks, { type }), ext: type === 'video/mp4' ? 'mp4' : 'webm', seconds: plan.total };
}
