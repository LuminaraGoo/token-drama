// Offline tests: fixtures follow the response examples in the CoinGecko API docs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { normTrader, normHolder, castFrom, pricePath, holdersPath, storyline, dataTwist } from '../lib/story.mjs';
import { findFunding, linkWallets, groupByFunder } from '../lib/solana.mjs';

const trader = (o) => normTrader({
  address: o.a, label: o.label ?? null, realized_pnl_usd: String(o.r ?? 0), unrealized_pnl_usd: o.u == null ? null : String(o.u),
  total_buy_usd: String(o.buy ?? 0), total_sell_usd: String(o.sell ?? 0), total_buy_count: o.bc ?? 1, total_sell_count: o.sc ?? 0,
  total_buy_token_amount: String(o.bt ?? 100), total_sell_token_amount: String(o.st ?? 0), token_balance: o.bal == null ? null : String(o.bal),
  average_buy_price_usd: o.ab == null ? null : String(o.ab), average_sell_price_usd: o.as == null ? null : String(o.as),
});

const price = pricePath([[100, 1, 1.2, 0.9, 1.1, 0], [200, 1.1, 10, 1, 9, 0], [300, 9, 9.5, 2, 2.5, 0]]);

test('pricePath finds the peak and the low after it, in any candle order', () => {
  const p = pricePath([[300, 9, 9.5, 2, 2.5, 0], [100, 1, 1.2, 0.9, 1.1, 0], [200, 1.1, 10, 1, 9, 0]]);
  assert.equal(p.start, 1); assert.equal(p.ath, 10); assert.equal(p.athAt, 200);
  assert.equal(p.lowAfterAth, 1); assert.equal(p.now, 2.5);
});

test('cast: one wallet per role, bots and pools handled', () => {
  const traders = [
    trader({ a: 'WIN', r: 50000, buy: 1000, sell: 51000, ab: 0.5, as: 8, bt: 2000, st: 2000 }),
    trader({ a: 'LOSE', r: -9000, buy: 12000, sell: 3000, ab: 9, as: 3, bt: 1300, st: 1000, bal: 300 }),
    trader({ a: 'BOT', r: 2000, bc: 5000, sc: 6000 }),
    trader({ a: 'HODL', u: 4000, buy: 3000, bt: 3000, st: 0, bal: 3000, bc: 3 }),
    trader({ a: 'PAPER', r: 100, buy: 100, sell: 200, ab: 1, as: 2, bt: 100, st: 100 }),
    trader({ a: 'POOL', label: 'Raydium Vault', r: 999999 }),
  ];
  const holders = [normHolder({ rank: 1, address: 'BIGPOOL', label: 'Pump.fun AMM', percentage: '30' }), normHolder({ rank: 2, address: 'WHALE', label: 'Wallet 2', percentage: '8.5', value: '120000' })];
  const cast = castFrom({ traders, holders, dev: { address: 'DEV', holdingPct: '2.5' }, price, symbol: 'TEST' });
  const roles = Object.fromEntries(cast.map((c) => [c.role, c.address]));
  assert.equal(roles.dev, 'DEV');
  assert.equal(roles.winner, 'WIN');
  assert.equal(roles.bagholder, 'LOSE');
  assert.equal(roles.whale, 'WHALE');
  assert.equal(roles.bot, 'BOT');
  assert.equal(roles.diamond, 'HODL');
  assert.equal(roles.paper, 'PAPER');
  assert.ok(!cast.some((c) => c.address === 'POOL' || c.address === 'BIGPOOL'));
  assert.equal(new Set(cast.map((c) => c.address)).size, cast.length);
  assert.match(cast.find((c) => c.role === 'paper').line, /peak was \$10\.00/);
});

test('storyline titles follow the price path', () => {
  assert.match(storyline({ symbol: 'X', price, cast: [] }).title, /rise and fall/);
  const top = pricePath([[1, 1, 2, 1, 2, 0], [2, 2, 3, 2, 2.9, 0]]);
  assert.match(storyline({ symbol: 'X', price: top, cast: [] }).title, /still at the top/);
});

test('holders: drop from the peak becomes a beat', () => {
  const h = holdersPath([['2026-11-01T00:00:00Z', 100], ['2026-11-05T00:00:00Z', 900], ['2026-11-09T00:00:00Z', 450]]);
  assert.equal(h.peak, 900); assert.equal(h.now, 450);
  const { beats } = storyline({ symbol: 'X', price, holders: h, cast: [] });
  assert.ok(beats.some((b) => /holders peaked at 900/.test(b.text) && /-50%/.test(b.text)));
});

test('funding: finds the first SOL in, including inner instructions', () => {
  const tx = { transaction: { message: { instructions: [] } }, meta: { innerInstructions: [{ instructions: [
    { program: 'system', parsed: { type: 'transfer', info: { source: 'FUNDER', destination: 'ME', lamports: 5e8 } } },
  ] }] } };
  assert.deepEqual(findFunding(tx, 'ME'), { source: 'FUNDER', lamports: 5e8 });
  assert.equal(findFunding(tx, 'SOMEONE'), null);
});

test('links: shared funder and direct funding', () => {
  const links = linkWallets([
    { address: 'A', funder: 'F' }, { address: 'B', funder: 'F' }, { address: 'C', funder: 'A' }, { address: 'D', funder: null },
  ]);
  assert.ok(links.some((l) => l.why === 'same funder' && l.a === 'A' && l.b === 'B'));
  assert.ok(links.some((l) => l.why === 'funded' && l.a === 'A' && l.b === 'C'));
  assert.equal(links.length, 2);
});

test('links: two cast wallets in the same transaction', () => {
  const a = { address: 'A' }; Object.defineProperty(a, 'sigs', { value: new Set(['s1', 's2', 's3']) });
  const b = { address: 'B' }; Object.defineProperty(b, 'sigs', { value: new Set(['s3', 's9', 's2']) });
  const [l] = linkWallets([a, b]);
  assert.equal(l.why, 'shared tx'); assert.equal(l.count, 2);
  const cast = [{ title: 'the dev', address: 'A' }, { title: 'the whale', address: 'B' }];
  const { beats } = storyline({ symbol: 'X', price, cast, links: [l] });
  assert.match(beats.at(-1).text, /the dev and the whale appear in the same transaction 2 times/);
});

test('plot twist names the roles', () => {
  const cast = [{ role: 'dev', title: 'the dev', address: 'A' }, { role: 'winner', title: 'main character', address: 'B' }];
  const { beats } = storyline({ symbol: 'X', price, cast, links: [{ a: 'A', b: 'B', why: 'same funder', via: 'FFFFFFFFFF' }] });
  assert.match(beats.at(-1).text, /the dev and main character were funded by the same wallet/);
});

test('crowd splits the top traders into people and bots, winners and losers', async () => {
  const { crowd } = await import('../lib/story.mjs');
  const t = (address, pnl, buys = 5, sells = 5, label = null) => ({ address, pnl, buys, sells, label });
  const c = crowd([t('a', 100), t('b', -40), t('c', 0), t('bot', 900, 800, 400), t('pool', 5, 1, 1, 'Raydium pool')]);
  assert.equal(c.traders, 4); assert.equal(c.bots, 1); assert.equal(c.people, 3);
  assert.equal(c.inProfit, 1); assert.equal(c.inLoss, 1); assert.equal(c.profit, 100); assert.equal(c.loss, -40); assert.equal(c.botPnl, 900);
});

test('bundle: 3+ wallets with one first funder, biggest group first, self-funding ignored', () => {
  const w = (address, funder) => ({ address, funder });
  const g = groupByFunder([w('A', 'F'), w('B', 'F'), w('C', 'F'), w('D', 'G'), w('E', 'G'), w('F', 'F'), w('A', 'F'), w('H', null)]);
  assert.equal(g.length, 1);
  assert.equal(g[0].funder, 'F');
  assert.deepEqual(g[0].members.map((x) => x.address), ['A', 'B', 'C']);
});

test('storyline: a bundle becomes the twist and swallows the same-funder pair', () => {
  const members = ['A', 'B', 'C'].map((address, i) => ({ address, pctSupply: 2, firstSeen: new Date(Date.UTC(2026, 0, 1, i)).toISOString(), role: i === 0 ? 'the whale' : null }));
  const links = [
    { a: 'A', b: 'B', why: 'same funder', via: 'FUNDERxxxxxxxxx1' },
    { a: 'FUNDERxxxxxxxxx1', b: 'A', why: 'bundle', via: 'FUNDERxxxxxxxxx1', members },
  ];
  const { beats } = storyline({ symbol: 'T', price: null, holders: null, cast: [], links });
  const tw = beats.filter((b) => b.twist);
  assert.equal(tw.length, 1);
  assert.match(tw[0].text, /3 of the top wallets got their very first SOL from the same wallet/);
  assert.match(tw[0].text, /within 2 hours/);
  assert.match(tw[0].text, /6\.0% of T/);
  assert.match(tw[0].text, /the whale is one of them/);
  assert.equal(tw[0].wallet, 'FUNDERxxxxxxxxx1');
});

test('data twist only when the chain gave none, and only if the numbers say so', () => {
  const crowd = { traders: 10, bots: 2, botPnl: 900000, people: 8, inProfit: 3, inLoss: 5, profit: 300000, loss: -50000 };
  const { beats } = storyline({ symbol: 'T', price: null, holders: null, cast: [], links: [], facts: { crowd } });
  const tw = beats.find((b) => b.twist);
  assert.equal(tw.kind, 'data');
  assert.match(tw.text, /2 bots made \$900\.0K on T.*3 winning humans.*\$300\.0K/);
  // bots earned less than humans, more humans lost: the crowd twist
  assert.match(dataTwist({ symbol: 'T', crowd: { ...crowd, botPnl: 10 } }), /5 of 8 lost money/);
  // nothing true to say: no twist
  assert.equal(dataTwist({ symbol: 'T', crowd: { traders: 3, bots: 0, botPnl: 0, people: 3, inProfit: 3, inLoss: 0, profit: 1, loss: 0 } }), null);
  // a chain twist wins over the numbers
  const withLink = storyline({ symbol: 'T', price: null, holders: null, cast: [], links: [{ a: 'A', b: 'B', why: 'cosigned', via: 'S' }], facts: { crowd } });
  assert.equal(withLink.beats.filter((b) => b.twist).length, 1);
  assert.equal(withLink.beats.find((b) => b.twist).kind, undefined);
});

test('drama score: chain twists beat number twists, big rides add up', async () => {
  const { dramaScore, summary } = await import('../lib/daily.mjs');
  const base = { token: { address: 'M', symbol: 'T' }, title: 't', beats: [], links: [], price: null, crowd: null, holders: null };
  const chain = { ...base, links: [{ why: 'bundle' }], beats: [{ twist: true, text: 'plot twist: x' }] };
  const data = { ...base, beats: [{ twist: true, kind: 'data', text: 'plot twist: y' }], price: { start: 1, ath: 20, now: 2 } };
  assert.equal(dramaScore(chain), 50);
  assert.equal(dramaScore(data), 15 + 10 + 10);
  assert.equal(summary(data).twist, 'y');
  assert.equal(summary(data).kind, 'data');
});

test('wallet season: one token per role, persona from the totals', async () => {
  const { normWalletToken, walletSeason } = await import('../lib/story.mjs');
  const t = (o) => normWalletToken({ address: o.a, symbol: o.a, realized_pnl_usd: String(o.r ?? 0), unrealized_pnl_usd: o.u == null ? null : String(o.u),
    total_buy_usd: String(o.buy ?? 0), total_sell_usd: String(o.sell ?? 0), total_buy_count: o.bc ?? 1, total_sell_count: o.sc ?? 0,
    total_buy_token_amount: String(o.bt ?? 100), total_sell_token_amount: String(o.st ?? 0),
    average_buy_price_usd: o.ab == null ? null : String(o.ab), average_sell_price_usd: o.as == null ? null : String(o.as) });
  const s = walletSeason([
    t({ a: 'WIN', r: 5000, buy: 100, sell: 5100, sc: 2 }),
    t({ a: 'LOSS', r: -900, buy: 1000, sell: 100, sc: 1 }),
    t({ a: 'FREE', r: 300, buy: 0, sell: 300, bc: 0, sc: 1 }),
    t({ a: 'HODL', u: 50, buy: 200, bc: 2, sc: 0 }),
  ]);
  const roles = Object.fromEntries(s.roles.map((r) => [r.role, r.mint]));
  assert.equal(roles.winner, 'WIN'); assert.equal(roles.bagholder, 'LOSS');
  assert.equal(roles.free, 'FREE'); assert.equal(roles.diamond, 'HODL');
  assert.equal(s.persona, 'main character energy');
  assert.equal(s.wins, 3); assert.equal(s.losses, 1);
  // selling below your own price only counts as paper hands at a loss
  const p = walletSeason([t({ a: 'PAPER', r: 500, buy: 100, sell: 600, ab: 1, as: 0.5, bt: 100, st: 100, sc: 1 })]);
  assert.ok(!p.roles.some((r) => r.role === 'paper'));
  // a best episode with no DEX buy says so, not "put in $0"
  assert.match(s.roles.find((r) => r.role === 'winner').line, /put in \$100/);
  const free = walletSeason([t({ a: 'X', r: 900, buy: 0, sell: 900, bc: 0, sc: 1 })]);
  assert.match(free.roles[0].line, /no DEX buy on record/);
});
