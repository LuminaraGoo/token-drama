// One small music engine for the page: the vibes.mp3 player, the episode video and the mp4 recording.
// Tracks are CC0 (public domain), see MUSIC-SOURCES.md in the repo.

export const TRACKS = [
  { id: 'slice-of-life', title: 'slice of life', artist: 'Kevin MacLeod', mood: 'sitcom energy' },
  { id: 'coins', title: 'coins', artist: 'HoliznaCC0', mood: 'lo-fi, counting bags' },
  { id: 'strawberry', title: 'the strawberry', artist: 'Komiku', mood: '8-bit cute' },
  { id: 'la-mer', title: 'la mer est toujours aussi loin', artist: 'Monplaisir', mood: 'main character walk' },
];

let ctx = null; let master = null; let dest = null;
let src = null; let srcGain = null;
let current = Number(localStorage.getItem('td-track') || 0) % TRACKS.length;
let playing = false;
let startedAt = 0; let trackLen = 0;
let endsAt = null; // audio-clock time the video music fades out, if any
const buffers = new Map();
const listeners = new Set();

const emit = () => listeners.forEach((f) => f(state()));
export const onChange = (f) => { listeners.add(f); f(state()); return () => listeners.delete(f); };
export const state = () => ({ track: TRACKS[current], index: current, playing, locked: !ctx || ctx.state !== 'running' });

function audio() {
  if (!ctx) {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain(); master.gain.value = 0.8; master.connect(ctx.destination);
    dest = ctx.createMediaStreamDestination(); master.connect(dest);
    ctx.onstatechange = emit;
  }
  return ctx;
}

// Call from a click: browsers only allow sound after the visitor touched the page.
export async function unlock() {
  const c = audio();
  if (c.state !== 'running') await c.resume().catch(() => {});
  emit();
  return c.state === 'running';
}

async function buffer(i) {
  const id = TRACKS[i].id;
  if (!buffers.has(id)) {
    buffers.set(id, fetch(new URL(`music/${id}.mp3`, import.meta.url)).then((r) => r.arrayBuffer()).then((b) => audio().decodeAudioData(b)));
  }
  return buffers.get(id);
}
export const preload = (i = current) => buffer(i).catch(() => null);

export function stop(fade = 0.4) {
  if (src) {
    const s = src; const gn = srcGain; const t = ctx.currentTime;
    gn.gain.cancelScheduledValues(t); gn.gain.setValueAtTime(gn.gain.value, t); gn.gain.linearRampToValueAtTime(0, t + fade);
    setTimeout(() => { try { s.stop(); } catch {} }, fade * 1000 + 50);
  }
  src = null; srcGain = null; playing = false; endsAt = null; emit();
}

// Starts the current track from its beginning. With `length` it fades out at the end (for the video).
export async function play({ length = null } = {}) {
  const c = audio();
  const buf = await buffer(current).catch(() => null);
  stop(0.15);
  if (!buf) return false;
  const s = c.createBufferSource(); s.buffer = buf; s.loop = true;
  const gn = c.createGain(); const t = c.currentTime;
  gn.gain.setValueAtTime(0, t); gn.gain.linearRampToValueAtTime(1, t + 0.08);
  if (length) { gn.gain.setValueAtTime(1, t + Math.max(0.1, length - 1.2)); gn.gain.linearRampToValueAtTime(0, t + length); }
  s.connect(gn); gn.connect(master); s.start();
  if (length) s.stop(t + length + 0.05);
  s.onended = () => { if (src === s) { src = null; playing = false; endsAt = null; emit(); } };
  startedAt = t; trackLen = buf.duration;
  src = s; srcGain = gn; playing = true; endsAt = length ? t + length : null; emit();
  return c.state === 'running';
}

export async function setTrack(i, { keepPlaying = true } = {}) {
  current = (i + TRACKS.length) % TRACKS.length;
  localStorage.setItem('td-track', String(current));
  const was = playing; const left = endsAt ? endsAt - ctx.currentTime : null;
  emit();
  if (was && keepPlaying) await play(left ? { length: left } : {});
}

// Audio track for MediaRecorder: whatever the page plays is also recorded.
export function recordTrack() { audio(); return dest.stream.getAudioTracks()[0] || null; }

// Where the current track is, in seconds, for the player's progress bar.
export function progress() {
  if (!playing || !ctx || !trackLen) return { t: 0, dur: trackLen || 45 };
  return { t: (ctx.currentTime - startedAt) % trackLen, dur: trackLen };
}
