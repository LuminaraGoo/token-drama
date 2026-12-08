// CoinGecko API client.
// With a key: CoinGecko Pro API (Analyst plan) for everything, including the
// Analyst-only endpoints (top traders, top holders, holders chart, wallet trades).
// Without a key: the public GeckoTerminal API (also CoinGecko) for the public
// onchain endpoints only; Analyst-only calls throw LockedError so the page can say so.
import { spend } from './budget.mjs';

const PRO = 'https://pro-api.coingecko.com/api/v3';
const DEMO = 'https://api.coingecko.com/api/v3';
const PUBLIC = 'https://api.geckoterminal.com/api/v2';

const ANALYST_ONLY = [/\/top_traders/, /\/top_holders/, /\/holders_chart/, /\/wallets\//];

export class LockedError extends Error {
  constructor(path) { super(`needs a CoinGecko Analyst key: ${path.split('?')[0]}`); this.locked = true; }
}

export function makeCg(env = {}, budget = null) {
  const key = env.CG_API_KEY || '';
  const plan = (env.CG_API_PLAN || 'pro').toLowerCase();
  const mode = !key ? 'public' : plan === 'demo' ? 'demo' : 'pro';
  const root = mode === 'pro' ? PRO : mode === 'demo' ? DEMO : null;
  const headers = { accept: 'application/json' };
  if (mode === 'pro') headers['x-cg-pro-api-key'] = key;
  if (mode === 'demo') headers['x-cg-demo-api-key'] = key;

  async function fetchJson(url, label) {
    for (let attempt = 0; attempt < 3; attempt++) {
      if (!spend(budget)) throw new Error('request budget used up');
      const res = await fetch(url, { headers });
      if (res.status === 429) { await new Promise((r) => setTimeout(r, 1500 * (attempt + 1))); continue; }
      if (res.status === 404) return null;
      if (res.status === 401 || res.status === 403) throw new LockedError(label);
      if (!res.ok) throw new Error(`CoinGecko ${res.status} on ${label.split('?')[0]}`);
      return res.json();
    }
    throw new Error('CoinGecko rate limit, try again in a minute');
  }

  // onchain endpoints: path starts with /networks/...
  async function get(path) {
    if (mode !== 'pro' && ANALYST_ONLY.some((re) => re.test(path))) throw new LockedError(path);
    return fetchJson((root ? root + '/onchain' : PUBLIC) + path, path);
  }
  // core CoinGecko endpoints (coins, market charts): only with a key
  async function getCore(path) {
    if (!root) throw new LockedError(path);
    return fetchJson(root + path, path);
  }
  return { get, getCore, mode };
}
