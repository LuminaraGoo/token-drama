// Puts the episode title into the link preview, so a shared ?t=MINT link
// shows "the rise and fall of X" on X / Telegram instead of a generic card.
import { makeCg } from '../../lib/cg.mjs';
import { makeBudget } from '../../lib/budget.mjs';

const MINT = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

async function titleFor(mint, origin, env) {
  const cached = await caches.default.match(new Request(`${origin}/drama/api/episode?token=${mint}`));
  if (cached) {
    const ep = await cached.json().catch(() => null);
    if (ep?.title) return { title: ep.title, symbol: ep.token?.symbol };
  }
  try {
    const cg = makeCg(env, makeBudget(2));
    const r = await cg.get(`/networks/solana/tokens/${mint}`);
    const sym = r?.data?.attributes?.symbol;
    if (sym) return { title: `the $${sym} episode`, symbol: sym };
  } catch {}
  return null;
}

class SetContent {
  constructor(value) { this.value = value; }
  element(el) { el.setAttribute('content', this.value); }
}

export async function onRequest({ request, env, next }) {
  const url = new URL(request.url);
  const isPage = request.method === 'GET' && /^\/drama\/?(index\.html)?$/.test(url.pathname);
  const mint = url.searchParams.get('t') || '';
  if (!isPage || !MINT.test(mint)) return next();

  const res = await next();
  const info = await titleFor(mint, url.origin, env).catch(() => null);
  if (!info) return res;
  const title = `${info.title} 🎬 Token Drama`;
  const desc = `who really made money on $${info.symbol}? the cast, the plot and the twist, read from Solana. data by CoinGecko API`;
  return new HTMLRewriter()
    .on('meta[property="og:title"]', new SetContent(title))
    .on('meta[name="twitter:title"]', new SetContent(title))
    .on('meta[property="og:description"]', new SetContent(desc))
    .on('meta[name="twitter:description"]', new SetContent(desc))
    .transform(res);
}
