// Builds one "episode": everything the page and the video need for one token.
import { makeCg } from './cg.mjs';
import { makeRpc, forensics, linkWallets } from './solana.mjs';
import { normTrader, normHolder, castFrom, pricePath, holdersPath, storyline } from './story.mjs';

const isMint = (s) => typeof s === 'string' && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s);

async function settle(p, locked, name) {
  try { return await p; } catch (e) { if (e.locked) { locked.push(name); return null; } throw e; }
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k]).catch(() => null); }
  }));
  return out;
}

function candleSpec(ageDays) {
  if (ageDays <= 3) return { tf: 'hour', aggregate: 1 };
  if (ageDays <= 30) return { tf: 'hour', aggregate: 4 };
  return { tf: 'day', aggregate: 1 };
}

// CoinGecko returns about 6 months of candles per call: page back with before_timestamp
// until the first pool was created, so old tokens get their whole story (and their real peak).
async function fetchCandles(cg, mint, pool, spec, createdAtSec) {
  const base = cg.mode === 'pro'
    ? `/networks/solana/tokens/${mint}/ohlcv/${spec.tf}?aggregate=${spec.aggregate}&limit=1000&currency=usd`
    : `/networks/solana/pools/${pool}/ohlcv/${spec.tf}?aggregate=${spec.aggregate}&limit=1000&currency=usd&token=${mint}`;
  const all = new Map();
  let before = null;
  for (let page = 0; page < 8; page++) {
    const res = await cg.get(base + (before ? `&before_timestamp=${before}` : '')).catch(() => null);
    const list = res?.data?.attributes?.ohlcv_list || [];
    if (!list.length) break;
    for (const c of list) all.set(c[0], c);
    const oldest = Math.min(...list.map((c) => c[0]));
    if (createdAtSec && oldest <= createdAtSec + 86400) break;
    if (before && oldest >= before) break;
    before = oldest;
  }
  return [...all.values()];
}

export async function buildEpisode(mint, env = {}) {
  if (!isMint(mint)) throw Object.assign(new Error('that is not a Solana token address'), { status: 400 });
  const cg = makeCg(env);
  const rpc = makeRpc(env);
  const locked = [];
  const N = '/networks/solana';

  const tokenRes = await cg.get(`${N}/tokens/${mint}?include=top_pools`);
  if (!tokenRes?.data) throw Object.assign(new Error('CoinGecko has no Solana token at this address'), { status: 404 });
  const t = tokenRes.data.attributes;
  const pools = (tokenRes.included || []).filter((p) => p.type === 'pool');
  const pool = pools[0];
  const createdAt = pools.map((p) => Date.parse(p.attributes.pool_created_at)).filter(Boolean).sort((a, b) => a - b)[0] || null;
  const ageDays = createdAt ? (Date.now() - createdAt) / 864e5 : 365;
  const spec = candleSpec(ageDays);

  const [info, ohlcv, holdersChart, byPnl, byBuy, byBalance, topHolders] = await Promise.all([
    cg.get(`${N}/tokens/${mint}/info`).catch(() => null),
    pool || cg.mode === 'pro' ? fetchCandles(cg, mint, pool?.attributes.address, spec, createdAt ? createdAt / 1000 : null) : [],
    settle(cg.get(`${N}/tokens/${mint}/holders_chart?days=${ageDays > 30 ? 'max' : 30}`), locked, 'holders chart'),
    settle(cg.get(`${N}/tokens/${mint}/top_traders?traders=50&sort=realized_pnl_usd_desc&include_address_label=true`), locked, 'top traders'),
    settle(cg.get(`${N}/tokens/${mint}/top_traders?traders=50&sort=total_buy_usd_desc&include_address_label=true`), locked, 'top traders'),
    settle(cg.get(`${N}/tokens/${mint}/top_traders?traders=50&sort=token_balance_desc&include_address_label=true`), locked, 'top traders'),
    settle(cg.get(`${N}/tokens/${mint}/top_holders?holders=40&include_pnl_details=true`), locked, 'top holders'),
  ]);

  const ia = info?.data?.attributes || {};
  const price = pricePath(ohlcv);
  const holders = holdersPath(holdersChart?.data?.attributes?.token_holders_list);

  const traderMap = new Map();
  for (const res of [byPnl, byBuy, byBalance]) {
    for (const tr of res?.data?.attributes?.traders || []) traderMap.set(tr.address, normTrader(tr));
  }
  const traders = [...traderMap.values()];
  const holderList = (topHolders?.data?.attributes?.holders || []).map(normHolder);

  const dev = ia.developer_address ? { address: ia.developer_address, holdingPct: ia.developer_holding_percentage } : null;
  const cast = castFrom({ traders, holders: holderList, dev, price, symbol: t.symbol });

  // Solana forensics on the cast: wallet age and funder, then links between them
  const rpcCalls = await mapLimit(cast.map((c) => c.address), 2, (a) => forensics(rpc, a));
  cast.forEach((c, i) => { c.wallet = rpcCalls[i]; });
  const links = linkWallets(rpcCalls.filter(Boolean));
  for (const l of links) for (const c of cast) if (c.address === l.a || c.address === l.b) c.linked = true;

  const { title, beats } = storyline({ symbol: t.symbol, price, holders, cast, links });

  return {
    token: {
      address: mint, name: t.name, symbol: t.symbol,
      image: t.image_url && t.image_url !== 'missing.png' ? t.image_url : null,
      priceUsd: Number(t.price_usd) || null, fdvUsd: Number(t.fdv_usd) || null,
      createdAt: createdAt ? new Date(createdAt).toISOString() : null,
      pool: pool ? { address: pool.attributes.address, name: pool.attributes.name } : null,
      holderCount: ia.holders?.count ?? null,
      top10Pct: ia.holders?.distribution_percentage?.top_10 != null ? Number(ia.holders.distribution_percentage.top_10) : null,
      mintAuthority: ia.mint_authority ?? null, freezeAuthority: ia.freeze_authority ?? null,
      gtScore: ia.gt_score ?? null,
    },
    title, beats, cast, links,
    price: price && { ...price, timeframe: `${spec.aggregate}${spec.tf[0]}` },
    holders,
    tradersSeen: traders.length,
    locked: [...new Set(locked)],
    dataMode: cg.mode,
    generatedAt: new Date().toISOString(),
  };
}

export async function hotTokens(env = {}) {
  const cg = makeCg(env);
  const res = await cg.get('/networks/solana/trending_pools?include=base_token&duration=24h');
  const tokens = new Map((res?.included || []).filter((x) => x.type === 'token').map((x) => [x.id, x.attributes]));
  const out = [];
  const seen = new Set();
  for (const p of res?.data || []) {
    const id = p.relationships?.base_token?.data?.id;
    const tk = tokens.get(id);
    if (!tk || seen.has(tk.address) || /^(SOL|WSOL|USDC|USDT)$/i.test(tk.symbol)) continue;
    seen.add(tk.address);
    out.push({
      address: tk.address, symbol: tk.symbol, name: tk.name,
      image: tk.image_url && tk.image_url !== 'missing.png' ? tk.image_url : null,
      change24h: Number(p.attributes.price_change_percentage?.h24) || 0,
      volume24h: Number(p.attributes.volume_usd?.h24) || 0,
    });
  }
  return out.slice(0, 12);
}
