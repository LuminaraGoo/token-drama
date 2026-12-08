// "Your season": paste a wallet, see the roles it played across Solana tokens.
// CoinGecko's wallet PnL (one call, up to 300 tokens) + the wallet's own history on Solana.
import { makeCg } from './cg.mjs';
import { makeRpc, forensicsMany, maxPages } from './solana.mjs';
import { makeBudget } from './budget.mjs';
import { normWalletToken, walletSeason } from './story.mjs';

const MONEY = /^(w?SOL|USDC|USDT|USDS|PYUSD|USD1|JitoSOL|mSOL|bSOL|jupSOL|INF)$/i;
const MONEY_MINTS = new Set(['So11111111111111111111111111111111111111112', 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB']);
const isAddr = (s) => typeof s === 'string' && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s);

export async function buildWallet(address, env = {}) {
  if (!isAddr(address)) throw Object.assign(new Error('that is not a Solana address'), { status: 400 });
  const budget = makeBudget(env.SUBREQUEST_BUDGET ? Number(env.SUBREQUEST_BUDGET) : Infinity);
  const cg = makeCg(env, budget);
  const rpc = makeRpc(env, budget);
  const [pnl, found] = await Promise.all([
    cg.get(`/wallets/${address}/pnl?networks=solana&per_page=300`),
    forensicsMany(rpc, [address], Math.min(maxPages(env), 5)).catch(() => []),
  ]);
  const a = pnl?.data?.attributes || {};
  // SOL and stablecoins are money, not shows
  const tokens = (a.token_stats || []).filter((t) => t.network === 'solana' && !MONEY.test(t.symbol || '') && !MONEY_MINTS.has(t.address)).map(normWalletToken);
  const season = walletSeason(tokens);
  // token pictures for the roles: one call for up to 30 tokens
  const mints = season.roles.map((r) => r.mint);
  if (mints.length) {
    const multi = await cg.get(`/networks/solana/tokens/multi/${mints.join(',')}`).catch(() => null);
    const img = new Map((multi?.data || []).map((d) => [d.attributes.address, d.attributes.image_url]));
    for (const r of season.roles) { const u = img.get(r.mint); r.image = u && u !== 'missing.png' ? u : null; }
  }
  return {
    address,
    realized: Number(a.total_realized_pnl_usd) || 0,
    unrealized: Number(a.total_unrealized_pnl_usd) || 0,
    ...season,
    wallet: found[0] || null,
    requests: budget.used,
    generatedAt: new Date().toISOString(),
  };
}
