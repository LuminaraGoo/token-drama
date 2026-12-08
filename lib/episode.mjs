// Builds one "episode": everything the page and the video need for one token.
import { makeCg } from './cg.mjs';
import { makeRpc, forensicsMany, linkWallets, maxPages, devFootprint, keepCosigned, groupByFunder, busyWallets } from './solana.mjs';
import { makeBudget } from './budget.mjs';
import { normTrader, normHolder, castFrom, crowd, pricePath, holdersPath, storyline, isPerson } from './story.mjs';

const isMint = (s) => typeof s === 'string' && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s);

async function settle(p, locked, name) {
  try { return await p; } catch (e) { if (e.locked) { locked.push(name); return null; } throw e; }
}

function candleSpec(ageDays) {
  if (ageDays <= 3) return { tf: 'hour', aggregate: 1 };
  if (ageDays <= 30) return { tf: 'hour', aggregate: 4 };
  return { tf: 'day', aggregate: 1 };
}

// CoinGecko returns about 6 months of candles per call: page back with before_timestamp
// until the first pool was created, so old tokens get their whole story (and their real peak).
async function fetchCandles(cg, mint, pool, spec, createdAtSec, coinId) {
  // tokens older than ~6 months with a CoinGecko coin page: the whole daily history in one call
  if (coinId && spec.tf === 'day' && cg.mode === 'pro' && (!createdAtSec || Date.now() / 1000 - createdAtSec > 180 * 86400)) {
    const mc = await cg.getCore(`/coins/${coinId}/market_chart?vs_currency=usd&days=max&interval=daily`).catch(() => null);
    const prices = mc?.prices || [];
    if (prices.length > 30) {
      const vol = new Map((mc.total_volumes || []).map(([t, v]) => [Math.floor(t / 864e5), v]));
      return prices.map(([t, p]) => [Math.floor(t / 1000), p, p, p, p, vol.get(Math.floor(t / 864e5)) || 0]);
    }
  }
  const base = cg.mode === 'pro'
    ? `/networks/solana/tokens/${mint}/ohlcv/${spec.tf}?aggregate=${spec.aggregate}&limit=1000&currency=usd`
    : `/networks/solana/pools/${pool}/ohlcv/${spec.tf}?aggregate=${spec.aggregate}&limit=1000&currency=usd&token=${mint}`;
  const all = new Map();
  let before = null;
  for (let page = 0; page < 3; page++) {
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
  // Cloudflare free plan: 50 outgoing requests per visit. Locally there is no limit.
  const budget = makeBudget(env.SUBREQUEST_BUDGET ? Number(env.SUBREQUEST_BUDGET) : Infinity);
  const cg = makeCg(env, budget);
  const rpc = makeRpc(env, budget);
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
    pool || cg.mode === 'pro' ? fetchCandles(cg, mint, pool?.attributes.address, spec, createdAt ? createdAt / 1000 : null, t.coingecko_coin_id) : [],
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

  // 1) the dev's footprint first: the strongest twist. Who among the top traders and
  //    top holders got SOL or this token straight from a fresh dev wallet.
  const links = [];
  let devTrail = null;
  if (dev?.address) {
    const fp = await devFootprint(rpc, dev.address, mint).catch(() => null);
    if (fp?.checked || fp?.partial) {
      const poolAddrs = new Set(pools.map((p) => p.attributes.address));
      const universe = new Map();
      for (const h of holderList) universe.set(h.address, { kind: 'holder', rank: h.rank, pctSupply: h.pctSupply, label: h.label });
      for (const tr of traders) if (!universe.has(tr.address)) universe.set(tr.address, { kind: 'trader', pnl: tr.pnl, label: tr.label });
      const hits = [];
      for (const [addr, s] of fp.sent) {
        const u = universe.get(addr);
        if (!u || poolAddrs.has(addr) || (u.label && /pool|curve|vault|amm|pump|raydium|meteora|orca/i.test(u.label))) continue;
        const role = cast.find((c) => c.address === addr);
        hits.push({ address: addr, ...u, sol: s.sol, tokens: s.tokens, sig: s.sig, role: role?.title || null });
      }
      devTrail = { checked: !!fp.checked, partial: !!fp.partial, txCount: fp.txCount, hits };
      if (hits.length) links.push({ a: dev.address, b: hits[0].address, why: 'dev sent', hits });
    } else if (fp) devTrail = { checked: false, txCount: fp.txCount };
  }

  // 2) the cast's own wallets: age, activity, first funder (bots skipped: huge history, no story)
  //    (about 12 requests stay aside for the bundle search in step 4)
  const pages = Math.max(1, Math.min(maxPages(env), budget.left - 16));
  const people = cast.filter((c) => c.role !== 'bot');
  const found = await forensicsMany(rpc, people.map((c) => c.address), pages).catch(() => []);
  people.forEach((c, i) => { c.wallet = found[i] || null; });

  // 3) links between cast wallets; a shared tx counts only if both wallets signed it
  const rawLinks = linkWallets(found.filter(Boolean));
  links.push(...rawLinks.filter((l) => l.why !== 'shared tx'));
  const shared = rawLinks.filter((l) => l.why === 'shared tx').slice(0, 3);
  if (shared.length) links.push(...(await keepCosigned(rpc, shared).catch(() => [])));
  // 4) bundles: top holders whose very first SOL came from one wallet. One page of history
  //    each (fresh wallets fit in it), then the funder is checked: an exchange is no twist.
  const castSet = new Set(cast.map((c) => c.address));
  const poolSet = new Set(pools.map((p) => p.attributes.address));
  const room = Math.floor((budget.left - 2) / 2) * 8;
  const holderAddrs = holderList.filter((h) => isPerson(h) && !castSet.has(h.address) && !poolSet.has(h.address))
    .map((h) => h.address).slice(0, Math.min(40, room));
  if (holderAddrs.length >= 3) {
    const hf = (await forensicsMany(rpc, holderAddrs, 1).catch(() => [])).filter(Boolean);
    const groups = groupByFunder([...found.filter(Boolean), ...hf], 3);
    const busy = await busyWallets(rpc, groups.slice(0, 4).map((g) => g.funder)).catch(() => new Set(groups.map((g) => g.funder)));
    const g = groups.find((x) => !busy.has(x.funder));
    if (g) {
      const byAddr = new Map(holderList.map((h) => [h.address, h]));
      const members = g.members.map((w) => {
        const h = byAddr.get(w.address); const c = cast.find((x) => x.address === w.address);
        return { address: w.address, rank: h?.rank ?? null, pctSupply: h?.pctSupply ?? null, role: c?.title || null, firstSeen: w.firstSeenExact ? w.firstSeen : null, sol: w.fundedSol };
      });
      links.push({ a: g.funder, b: members[0].address, why: 'bundle', via: g.funder, members, holdersChecked: holderAddrs.length });
    }
  }
  for (const h of devTrail?.hits || []) { const c = cast.find((x) => x.address === h.address); if (c) c.linked = true; }
  for (const l of links) for (const c of cast) if (c.address === l.a || c.address === l.b || l.members?.some((m) => m.address === c.address)) c.linked = true;

  const cr = crowd(traders);
  const devHoldingPct = dev?.holdingPct != null ? Number(dev.holdingPct) : null;
  const { title, beats } = storyline({ symbol: t.symbol, price, holders, cast, links, facts: { crowd: cr, holderList, devHoldingPct } });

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
    title, beats, cast, links, devTrail,
    price: price && { ...price, timeframe: `${spec.aggregate}${spec.tf[0]}` },
    holders,
    tradersSeen: traders.length,
    crowd: cr,
    devHoldingPct,
    locked: [...new Set(locked)],
    dataMode: cg.mode,
    requests: budget.used,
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
