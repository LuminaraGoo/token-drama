// One router for both the Cloudflare Pages Function and the local dev server.
import { buildEpisode, hotTokens } from './episode.mjs';
import { recordEpisode, dailyPick, warmOne } from './daily.mjs';
import { buildWallet } from './wallet.mjs';

const memo = new Map(); // small in-process cache; Cloudflare also caches at the edge
const TTL = 10 * 60 * 1000;

async function cached(key, fn) {
  const hit = memo.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.value;
  const value = await fn();
  memo.set(key, { at: Date.now(), value });
  if (memo.size > 200) memo.delete(memo.keys().next().value);
  return value;
}

// ctx.waitUntil (Cloudflare) lets work go on after the response is sent
export async function handleApi(url, env, ctx = {}) {
  const u = new URL(url);
  const route = u.pathname.replace(/^.*\/api\//, '');
  try {
    if (route === 'episode') {
      const token = (u.searchParams.get('token') || '').trim();
      const body = await cached('ep:' + token, async () => {
        const ep = await buildEpisode(token, env);
        await recordEpisode(env.DRAMA, ep).catch(() => {});
        return ep;
      });
      return { status: 200, body };
    }
    if (route === 'wallet') {
      const addr = (u.searchParams.get('address') || '').trim();
      return { status: 200, body: await cached('w:' + addr, () => buildWallet(addr, env)) };
    }
    if (route === 'daily') {
      const body = await dailyPick(env.DRAMA);
      if (env.DRAMA && ctx.waitUntil) ctx.waitUntil(warmOne(env).catch(() => {}));
      return { status: 200, body };
    }
    if (route === 'hot') return { status: 200, body: await cached('hot', () => hotTokens(env)) };
    return { status: 404, body: { error: 'unknown route' } };
  } catch (e) {
    return { status: e.status || 502, body: { error: e.message } };
  }
}
