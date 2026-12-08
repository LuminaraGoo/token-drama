// Pure functions: turn CoinGecko numbers into a cast and a storyline.
// Every sentence is built from a number we fetched. Nothing is guessed.

const num = (v) => (v == null || v === '' ? null : Number(v));

export function usd(n) {
  if (n == null || Number.isNaN(n)) return '?';
  const a = Math.abs(n);
  const s = a >= 1e9 ? (a / 1e9).toFixed(2) + 'B' : a >= 1e6 ? (a / 1e6).toFixed(2) + 'M' : a >= 1e3 ? (a / 1e3).toFixed(1) + 'K'
    : a >= 1 ? a.toFixed(2) : a === 0 ? '0' : a.toPrecision(2);
  return (n < 0 ? '-$' : '$') + s;
}
export const signedUsd = (n) => (n > 0 ? '+' : '') + usd(n);
const pct = (n) => (n > 0 ? '+' : '') + n.toFixed(0) + '%';

const NOT_A_PERSON = /pool|raydium|orca|meteora|pump|vault|bonding|curve|amm|\blp\b|jupiter|exchange|binance|okx|bybit|coinbase|kraken|gate|mexc|bitget|kucoin|htx|treasury|burn/i;

export function normTrader(t) {
  const realized = num(t.realized_pnl_usd) || 0;
  const unrealized = num(t.unrealized_pnl_usd) || 0;
  return {
    address: t.address,
    label: t.label || t.name || null,
    type: t.type || null,
    realized, unrealized, pnl: realized + unrealized,
    buyUsd: num(t.total_buy_usd) || 0,
    sellUsd: num(t.total_sell_usd) || 0,
    buys: t.total_buy_count || 0,
    sells: t.total_sell_count || 0,
    buyTokens: num(t.total_buy_token_amount) || 0,
    sellTokens: num(t.total_sell_token_amount) || 0,
    balance: num(t.token_balance),
    avgBuy: num(t.average_buy_price_usd),
    avgSell: num(t.average_sell_price_usd),
  };
}

export function normHolder(h) {
  return {
    address: h.address, rank: h.rank, label: h.label && !/^Wallet \d+$/.test(h.label) ? h.label : null,
    pctSupply: num(h.percentage), value: num(h.value),
    realized: num(h.realized_pnl_usd), unrealized: num(h.unrealized_pnl_usd), avgBuy: num(h.average_buy_price_usd),
  };
}

export const isPerson = (x) => !(x.label && NOT_A_PERSON.test(x.label)) && !(x.type && NOT_A_PERSON.test(x.type));

// Pick up to 6 wallets, one per role, each wallet at most once.
const BOT_TRADES = 1000;
const isBot = (t) => t.buys + t.sells >= BOT_TRADES;

export function castFrom({ traders = [], holders = [], dev = null, price = {}, symbol = 'TOKEN' }) {
  const everyone = traders.filter(isPerson);
  // bots get one role of their own; the human roles are picked from everyone else
  const bots = everyone.filter(isBot);
  const people = everyone.filter((t) => !isBot(t));
  const used = new Set();
  const cast = [];
  const take = (role, who, line, extra = {}) => {
    if (!who || used.has(who.address)) return false;
    used.add(who.address);
    cast.push({ role: role.id, title: role.title, address: who.address, label: who.label || null, line, stats: who, ...extra });
    return true;
  };
  const byAddr = new Map(everyone.map((t) => [t.address, t]));

  // the dev, when CoinGecko knows them
  if (dev?.address) {
    const asTrader = byAddr.get(dev.address);
    const bits = [];
    if (dev.holdingPct != null) {
      const p = Number(dev.holdingPct);
      bits.push(p < 0.05 ? 'holds none of the supply anymore' : `still holds ${p.toFixed(1)}% of supply`);
    }
    if (asTrader && asTrader.sellUsd > 0) bits.push(`sold ${usd(asTrader.sellUsd)} worth`);
    if (asTrader) bits.push(`${signedUsd(asTrader.pnl)} on it so far`);
    take(ROLES.dev, asTrader || { address: dev.address }, bits.length ? `the deployer wallet. ${bits.join(', ')}.` : 'the deployer wallet.');
  }

  const winner = [...people].sort((a, b) => b.pnl - a.pnl)[0];
  if (winner && winner.pnl > 0) {
    take(ROLES.winner, winner, !winner.buyUsd && winner.sellUsd
      ? `no DEX buy on record (in early on the launch curve, or got the tokens sent). then sold ${usd(winner.sellUsd)} worth. the best result on ${symbol}.`
      : winner.buyUsd || winner.sellUsd
      ? `put in ${usd(winner.buyUsd)}, took out ${usd(winner.sellUsd)}${winner.unrealized > 0 ? ` and still holds ${usd(winner.unrealized)} of profit` : ''}. the best result on ${symbol}.`
      : `${signedUsd(winner.pnl)} on ${symbol}, the best result we can see.`);
  }

  const loser = [...people].sort((a, b) => a.pnl - b.pnl)[0];
  if (loser && loser.pnl < 0) {
    take(ROLES.bagholder, loser, `put in ${usd(loser.buyUsd)}${loser.avgBuy ? ` at ${usd(loser.avgBuy)} on average` : ''}. now ${signedUsd(loser.pnl)}.`);
  }

  const whale = holders.filter(isPerson).sort((a, b) => (b.pctSupply || 0) - (a.pctSupply || 0))[0];
  if (whale && whale.pctSupply) {
    take(ROLES.whale, whale, `holds ${whale.pctSupply.toFixed(1)}% of all ${symbol}${whale.value ? `, about ${usd(whale.value)}` : ''}.`);
  }

  const bot = [...bots].sort((a, b) => (b.buys + b.sells) - (a.buys + a.sells))[0];
  if (bot) {
    take(ROLES.bot, bot, `${bot.buys.toLocaleString('en-US')} buys and ${bot.sells.toLocaleString('en-US')} sells, ${signedUsd(bot.pnl)}. nobody clicks that fast.${bots.length > 1 ? ` ${bots.length - 1} more ${bots.length > 2 ? 'bots' : 'bot'} like it in the top traders.` : ''}`);
  }

  const diamond = [...people]
    .filter((t) => t.buys > 0 && t.sellTokens <= t.buyTokens * 0.05 && (t.balance || 0) > 0)
    .sort((a, b) => b.buyUsd - a.buyUsd)[0];
  if (diamond) {
    take(ROLES.diamond, diamond, `bought ${diamond.buys} time${diamond.buys > 1 ? 's' : ''} for ${usd(diamond.buyUsd)} and never sold.${diamond.unrealized ? ` sitting on ${signedUsd(diamond.unrealized)}.` : ''}`);
  }

  if (price.ath) {
    const paper = [...people]
      .filter((t) => t.avgSell && t.sellTokens > 0 && t.avgSell < price.ath * 0.5 && t.sellTokens >= t.buyTokens * 0.9)
      .map((t) => ({ ...t, missed: t.sellTokens * (price.ath - t.avgSell) }))
      .sort((a, b) => b.missed - a.missed)[0];
    if (paper) {
      take(ROLES.paper, paper, `sold everything at ${usd(paper.avgSell)} on average. the peak was ${usd(price.ath)}. at the very top that bag was worth ${usd(paper.missed)} more.`);
    }
  }
  return cast;
}

// The crowd behind the cast: how the top traders did as a group, for the episode's verdict.
export function crowd(traders = []) {
  const everyone = traders.filter(isPerson);
  const bots = everyone.filter(isBot);
  const people = everyone.filter((t) => !isBot(t));
  const won = people.filter((t) => t.pnl > 0); const lost = people.filter((t) => t.pnl < 0);
  const sum = (xs) => xs.reduce((a, t) => a + t.pnl, 0);
  return {
    traders: everyone.length, bots: bots.length, botPnl: sum(bots),
    people: people.length, inProfit: won.length, inLoss: lost.length,
    profit: sum(won), loss: sum(lost),
  };
}

export const ROLES = {
  dev: { id: 'dev', title: 'the dev' },
  winner: { id: 'winner', title: 'main character' },
  bagholder: { id: 'bagholder', title: 'bought the top' },
  whale: { id: 'whale', title: 'the whale' },
  bot: { id: 'bot', title: 'the bot' },
  diamond: { id: 'diamond', title: 'diamond hands' },
  paper: { id: 'paper', title: 'paper hands' },
};

// candles: [[unixSec, o, h, l, c, v], ...] in any order
export function pricePath(candles) {
  if (!candles?.length) return null;
  const cs = [...candles].sort((a, b) => a[0] - b[0]);
  let ath = -Infinity; let athAt = null;
  for (const c of cs) if (c[2] > ath) { ath = c[2]; athAt = c[0]; }
  const after = cs.filter((c) => c[0] >= athAt);
  const lowAfter = Math.min(...after.map((c) => c[3]));
  return {
    start: cs[0][1], startAt: cs[0][0],
    ath, athAt,
    lowAfterAth: lowAfter,
    now: cs[cs.length - 1][4], nowAt: cs[cs.length - 1][0],
    candles: cs,
  };
}

export function holdersPath(list) {
  if (!list?.length) return null;
  const s = list.map(([t, n]) => [Date.parse(t) / 1000, Number(n)]).sort((a, b) => a[0] - b[0]);
  let peak = s[0];
  for (const p of s) if (p[1] > peak[1]) peak = p;
  return { series: s, first: s[0][1], peak: peak[1], peakAt: peak[0], now: s[s.length - 1][1] };
}

const day = (sec) => new Date(sec * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

export function storyline({ symbol, price, holders, cast, links, facts = {} }) {
  const beats = [];
  let title = `the ${symbol} story`;
  if (price) {
    const run = price.ath / price.start;
    const fromTop = (price.now / price.ath - 1) * 100;
    if (fromTop > -20) title = `${symbol}: still at the top`;
    else if (fromTop < -70) title = `the rise and fall of ${symbol}`;
    else if (price.now > price.lowAfterAth * 2) title = `${symbol}: the comeback`;
    else title = `${symbol}: after the party`;
    beats.push({ at: price.startAt, text: `${day(price.startAt)}: ${symbol} trades at ${usd(price.start)}.` });
    if (run >= 1.2) beats.push({ at: price.athAt, text: `${day(price.athAt)}: the peak, ${usd(price.ath)}. that's ${run >= 10 ? run.toFixed(0) : run.toFixed(1)}x from the start.` });
    beats.push({ at: price.nowAt, text: `now: ${usd(price.now)}, ${pct(fromTop)} from the peak.` });
  }
  if (holders && holders.peak > holders.now * 1.05) {
    beats.push({ at: holders.peakAt, text: `holders peaked at ${holders.peak.toLocaleString('en-US')} on ${day(holders.peakAt)}. now ${holders.now.toLocaleString('en-US')} (${pct((holders.now / holders.peak - 1) * 100)}).` });
  } else if (holders) {
    beats.push({ at: holders.series.at(-1)[0], text: `${holders.now.toLocaleString('en-US')} holders and counting, the most it has had.` });
  }
  const rank = { 'dev sent': 0, bundle: 1, funded: 2, 'same funder': 3, cosigned: 4, 'shared tx': 5 };
  const name = (a) => cast.find((c) => c.address === a)?.title || short(a);
  // a pair that is already part of a bundle is the same story told twice
  const bundleFunders = new Set((links || []).filter((l) => l.why === 'bundle').map((l) => l.via));
  const chain = [...(links || [])]
    .filter((l) => l.why === 'bundle' || !(l.why === 'same funder' && bundleFunders.has(l.via)))
    .sort((x, y) => rank[x.why] - rank[y.why]).slice(0, 2);
  for (const twist of chain) {
    if (twist.why === 'bundle') {
      const m = twist.members;
      const pctTotal = m.reduce((s, x) => s + (x.pctSupply || 0), 0);
      const times = m.map((x) => x.firstSeen && Date.parse(x.firstSeen)).filter(Boolean);
      const spanH = times.length === m.length ? (Math.max(...times) - Math.min(...times)) / 36e5 : null;
      const within = spanH == null ? '' : spanH < 1 ? `, all within ${Math.max(1, Math.round(spanH * 60))} minutes` : spanH <= 48 ? `, all within ${Math.round(spanH)} hours` : '';
      const named = m.filter((x) => x.role).map((x) => x.role);
      beats.push({ at: null, twist: true, wallet: twist.via,
        text: `plot twist: ${m.length} of the top wallets got their very first SOL from the same wallet (${short(twist.via)})${within}.${pctTotal >= 0.1 ? ` together they hold ${pctTotal.toFixed(1)}% of ${symbol}.` : ''}${named.length ? ` ${named.join(' and ')} ${named.length > 1 ? 'are' : 'is'} one of them.` : ''} one owner, or one crew.` });
      continue;
    }
    if (twist.why === 'dev sent') {
      const h = twist.hits;
      const holders = h.filter((x) => x.kind === 'holder');
      const what = (x) => [x.sol > 0 && `${x.sol >= 0.01 ? x.sol.toFixed(2) : x.sol.toPrecision(1)} SOL`, x.tokens > 0 && `${symbol}`].filter(Boolean).join(' and ');
      const who = (x) => x.role || (x.kind === 'holder' ? `holder #${x.rank}${x.pctSupply ? ` (${x.pctSupply.toFixed(1)}% of supply)` : ''}` : 'a top trader');
      const first = h.slice(0, 3).map((x) => `${who(x)} got ${what(x)}`).join(', ');
      const pctTotal = holders.reduce((s, x) => s + (x.pctSupply || 0), 0);
      beats.push({ at: null, twist: true, tx: h[0].sig,
        text: `plot twist: the dev wallet sent money or tokens to ${h.length} of the top wallets. ${first}.${holders.length > 1 && pctTotal ? ` together those holders own ${pctTotal.toFixed(1)}% of ${symbol}.` : ''}` });
      continue;
    }
    const text = twist.why === 'same funder'
      ? `plot twist: ${name(twist.a)} and ${name(twist.b)} were funded by the same wallet (${short(twist.via)}).`
      : twist.why === 'funded'
      ? `plot twist: ${name(twist.b)}'s wallet got its very first SOL from ${name(twist.a)}${twist.sol ? ` (${twist.sol >= 0.01 ? twist.sol.toFixed(2) : twist.sol.toPrecision(2)} SOL)` : ''}.`
      : twist.why === 'cosigned'
      ? `plot twist: ${name(twist.a)} and ${name(twist.b)} signed the same transaction together. one owner, or a deal.`
      : `plot twist: ${name(twist.a)} and ${name(twist.b)} appear in the same transaction${twist.count > 1 ? ` ${twist.count} times` : ''}.`;
    beats.push({ at: null, twist: true, text, tx: twist.why === 'cosigned' || twist.why === 'shared tx' ? twist.via : null });
  }
  // no link on chain: the twist comes from the numbers instead (one, the strongest that is true)
  if (!beats.some((b) => b.twist)) {
    const d = dataTwist({ symbol, cast, ...facts });
    if (d) beats.push({ at: null, twist: true, kind: 'data', text: d });
  }
  return { title, beats };
}

// A twist read from CoinGecko's numbers. Every sentence is checked against the data first.
export function dataTwist({ symbol, cast = [], crowd: c = null, holderList = [], devHoldingPct = null }) {
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  if (c && c.bots > 0 && c.botPnl > 0 && c.botPnl > c.profit) {
    return c.inProfit
      ? `plot twist: ${plural(c.bots, 'bot')} made ${usd(c.botPnl)} on ${symbol}. that's more than all ${c.inProfit} winning humans in the top traders put together (${usd(c.profit)}).`
      : `plot twist: ${plural(c.bots, 'bot')} made ${usd(c.botPnl)} on ${symbol}, and not one human in the top traders is up.`;
  }
  const win = cast.find((x) => x.role === 'winner')?.stats;
  if (win && !win.buyUsd && win.sellUsd > 0) {
    return `plot twist: the main character never bought ${symbol} on a DEX. the tokens came another way (the launch curve or a transfer), and they sold ${usd(win.sellUsd)} of them.`;
  }
  const dev = cast.find((x) => x.role === 'dev')?.stats;
  if (devHoldingPct != null && devHoldingPct < 0.05 && dev?.sellUsd > 0) {
    return `plot twist: the dev already cashed out. sold ${usd(dev.sellUsd)} worth and holds 0% now.`;
  }
  const people = holderList.filter(isPerson).sort((a, b) => (b.pctSupply || 0) - (a.pctSupply || 0)).slice(0, 10);
  const top10 = people.reduce((s, h) => s + (h.pctSupply || 0), 0);
  if (people.length === 10 && top10 >= 25) {
    return `plot twist: just 10 wallets (no pools, no exchanges) hold ${top10.toFixed(0)}% of all ${symbol}.`;
  }
  if (c && c.people >= 5 && c.inLoss > c.inProfit) {
    return `plot twist: most of the big human wallets are down. ${c.inLoss} of ${c.people} lost money, ${usd(c.loss)} together.`;
  }
  const paper = cast.find((x) => x.role === 'paper')?.stats;
  if (paper?.missed > 0) {
    return `plot twist: paper hands sold at ${usd(paper.avgSell)}. the top came later, and that bag missed ${usd(paper.missed)}.`;
  }
  return null;
}

export const short = (a) => (a ? a.slice(0, 4) + '…' + a.slice(-4) : '');

// One wallet's "season": its roles across every Solana token CoinGecko has PnL for.
export function normWalletToken(t) {
  const realized = num(t.realized_pnl_usd) || 0;
  const unrealized = num(t.unrealized_pnl_usd);
  return {
    mint: t.address, symbol: t.symbol, name: t.name,
    realized, unrealized, pnl: realized + (unrealized || 0),
    buyUsd: num(t.total_buy_usd) || 0, sellUsd: num(t.total_sell_usd) || 0,
    buys: t.total_buy_count || 0, sells: t.total_sell_count || 0,
    buyTokens: num(t.total_buy_token_amount) || 0, sellTokens: num(t.total_sell_token_amount) || 0,
    avgBuy: num(t.average_buy_price_usd), avgSell: num(t.average_sell_price_usd),
  };
}

export function walletSeason(tokens = []) {
  const used = new Set();
  const roles = [];
  const take = (id, title, t, line) => {
    if (!t || used.has(t.mint)) return;
    used.add(t.mint); roles.push({ role: id, title, mint: t.mint, symbol: t.symbol, name: t.name, line, stats: t });
  };
  const best = [...tokens].sort((a, b) => b.pnl - a.pnl)[0];
  if (best?.pnl > 0) take('winner', 'main character', best, best.buyUsd
    ? `put in ${usd(best.buyUsd)}, took out ${usd(best.sellUsd)}. ${signedUsd(best.pnl)}, your best episode.`
    : `no DEX buy on record, then sold ${usd(best.sellUsd)} of it. ${signedUsd(best.pnl)}, your best episode.`);
  const worst = [...tokens].sort((a, b) => a.pnl - b.pnl)[0];
  if (worst?.pnl < 0) take('bagholder', 'bought the top', worst, `put in ${usd(worst.buyUsd)}${worst.avgBuy ? ` at ${usd(worst.avgBuy)} on average` : ''}. now ${signedUsd(worst.pnl)}.`);
  const free = tokens.filter((t) => !t.buyUsd && t.sellUsd > 0).sort((a, b) => b.sellUsd - a.sellUsd)[0];
  if (free) take('free', 'free bag', free, `never bought it on a DEX, still sold ${usd(free.sellUsd)} of it. launch curve, airdrop or a friend?`);
  const diamond = tokens.filter((t) => t.buys > 0 && !t.sells && t.unrealized != null).sort((a, b) => b.buyUsd - a.buyUsd)[0];
  if (diamond) take('diamond', 'diamond hands', diamond, `bought ${diamond.buys} time${diamond.buys > 1 ? 's' : ''} for ${usd(diamond.buyUsd)} and never sold. ${signedUsd(diamond.unrealized)} on paper.`);
  const paper = tokens.filter((t) => t.avgBuy && t.avgSell && t.avgSell < t.avgBuy * 0.8 && t.sellTokens >= t.buyTokens * 0.9 && t.realized < 0).sort((a, b) => a.realized - b.realized)[0];
  if (paper) take('paper', 'paper hands', paper, `sold it all at ${usd(paper.avgSell)}, below your own ${usd(paper.avgBuy)}. ${signedUsd(paper.realized)}.`);
  const spam = [...tokens].sort((a, b) => (b.buys + b.sells) - (a.buys + a.sells))[0];
  if (spam && spam.buys + spam.sells >= 50) take('clicker', 'cannot stop clicking', spam, `${spam.buys} buys and ${spam.sells} sells on one token. ${signedUsd(spam.pnl)}.`);

  const trades = tokens.reduce((s, t) => s + t.buys + t.sells, 0);
  const net = tokens.reduce((s, t) => s + t.pnl, 0);
  const wins = tokens.filter((t) => t.pnl > 0).length;
  const losses = tokens.filter((t) => t.pnl < 0).length;
  const persona = trades >= 1000 ? 'trades like a bot' : !tokens.length ? 'just an extra' : net >= 0 ? 'main character energy' : 'the bagholder arc';
  return { roles, persona, trades, net, wins, losses, shows: tokens.length };
}
