// "Drama of the day": every episode built today is scored and kept in Cloudflare KV
// (one key per token per day, the summary lives in the key's metadata so one list() reads them all).
import { buildEpisode, hotTokens } from './episode.mjs';

const CHAIN = { bundle: 50, 'dev sent': 45, funded: 35, 'same funder': 30, cosigned: 25, 'shared tx': 10 };
export const today = (d = new Date()) => d.toISOString().slice(0, 10);

// how juicy an episode is: chain twists first, then a twist from the numbers, then the price ride
export function dramaScore(ep) {
  let score = Math.max(0, ...(ep.links || []).map((l) => CHAIN[l.why] || 0));
  if (!score && ep.beats?.some((b) => b.twist && b.kind === 'data')) score = 15;
  const p = ep.price;
  if (p?.ath && p.start) {
    if (p.now / p.ath - 1 <= -0.7) score += 10;
    const run = p.ath / p.start;
    if (run >= 10) score += 10;
    if (run >= 100) score += 5;
  }
  const c = ep.crowd;
  if (c?.bots && c.botPnl > c.profit) score += 5;
  const h = ep.holders;
  if (h && h.peak && h.now / h.peak <= 0.7) score += 5;
  return score;
}

export function summary(ep) {
  const tw = ep.beats?.find((b) => b.twist);
  const m = {
    mint: ep.token.address, sym: ep.token.symbol, title: ep.title,
    twist: tw ? tw.text.replace(/^plot twist:\s*/i, '').slice(0, 220) : null,
    kind: tw ? (tw.kind === 'data' ? 'data' : 'chain') : null,
    score: dramaScore(ep), img: ep.token.image || null, at: ep.generatedAt,
  };
  if (JSON.stringify(m).length > 1000) m.img = null; // KV metadata holds 1 KB
  return m;
}

export async function recordEpisode(kv, ep) {
  if (!kv || !ep?.token) return;
  const m = summary(ep);
  await kv.put(`ep:${today()}:${m.mint}`, '', { metadata: m, expirationTtl: 3 * 86400 });
}

async function listDay(kv, day) {
  const res = await kv.list({ prefix: `ep:${day}:`, limit: 1000 });
  return res.keys.map((k) => k.metadata).filter(Boolean);
}

// today's best episode plus a few runners-up; yesterday's if today has nothing yet
export async function dailyPick(kv) {
  if (!kv) return { day: today(), top: null, more: [] };
  let day = today();
  let list = await listDay(kv, day);
  if (!list.length) { day = today(new Date(Date.now() - 864e5)); list = await listDay(kv, day); }
  list.sort((a, b) => b.score - a.score || String(b.at).localeCompare(String(a.at)));
  return { day, top: list[0] || null, more: list.slice(1, 6), seen: list.length };
}

// Runs after the response: builds one trending token nobody rolled today yet,
// so the pick covers the whole trending list within a couple of hours.
export async function warmOne(env) {
  const kv = env.DRAMA; if (!kv) return;
  const done = new Set((await listDay(kv, today())).map((m) => m.mint));
  const hot = await hotTokens(env).catch(() => []);
  const next = hot.find((t) => !done.has(t.address));
  if (!next) return;
  const ep = await buildEpisode(next.address, { ...env, SUBREQUEST_BUDGET: 40 });
  await recordEpisode(kv, ep);
}
