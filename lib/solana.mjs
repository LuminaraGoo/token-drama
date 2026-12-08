// Wallet forensics straight from Solana: how old is a wallet, who funded it,
// who the dev sent money or tokens to, and which cast wallets signed together.
//
// Calls go out as JSON-RPC batches: Cloudflare Functions on the free plan allow
// 50 outgoing requests per visit, and a free RPC plan allows ~10 calls a second.

import { spend } from './budget.mjs';

const BATCH = 8;        // calls per HTTP request
const GAP_MS = 900;     // pause between batches, keeps us under ~10 calls/s
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TX_OPTS = { encoding: 'jsonParsed', maxSupportedTransactionVersion: 0 };

export function makeRpc(env = {}, budget = null) {
  const url = env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';
  let last = 0;

  async function post(body) {
    for (let attempt = 0; attempt < 4; attempt++) {
      const wait = last + GAP_MS - Date.now();
      if (wait > 0) await sleep(wait);
      last = Date.now();
      const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      if (res.status === 429 || res.status >= 500) { await sleep(1200 * (attempt + 1)); continue; }
      return res.json();
    }
    throw new Error('Solana RPC rate limit');
  }

  // many calls → results in the same order (null for a failed call)
  async function batch(calls) {
    const out = new Array(calls.length).fill(null);
    for (let i = 0; i < calls.length; i += BATCH) {
      if (!spend(budget)) break; // out of requests: return what we have
      const chunk = calls.slice(i, i + BATCH);
      const json = await post(chunk.map(([method, params], k) => ({ jsonrpc: '2.0', id: i + k, method, params })));
      for (const r of Array.isArray(json) ? json : [json]) if (r && r.id != null && !r.error) out[r.id] = r.result;
    }
    return out;
  }
  const call = async (method, params) => (await batch([[method, params]]))[0];
  return { batch, call };
}

// Public RPC: 3 pages (3,000 signatures). A dedicated RPC (SOLANA_RPC_URL) goes deeper.
export const maxPages = (env = {}) => (env.SOLANA_RPC_URL ? 10 : 3);

// Age, activity and first funder for several wallets at once, one batch per page round.
export async function forensicsMany(rpc, addresses, pages = 3) {
  const st = addresses.map((address) => ({ address, before: null, oldest: null, complete: false, count: 0, sigs: new Set() }));
  for (let page = 0; page < pages; page++) {
    const open = st.filter((s) => !s.complete);
    if (!open.length) break;
    const res = await rpc.batch(open.map((s) => ['getSignaturesForAddress', [s.address, { limit: 1000, ...(s.before ? { before: s.before } : {}) }]]));
    open.forEach((s, k) => {
      const list = res[k];
      if (!list) { s.failed = true; s.complete = true; return; }
      s.count += list.length;
      for (const x of list) if (!x.err) s.sigs.add(x.signature);
      if (list.length) s.oldest = list[list.length - 1];
      if (list.length < 1000) s.complete = true; else s.before = s.oldest.signature;
    });
    st.filter((s) => !s.complete && page === pages - 1).forEach((s) => { s.capped = true; });
  }
  const firstTxs = st.filter((s) => s.complete && !s.failed && s.oldest);
  const txs = await rpc.batch(firstTxs.map((s) => ['getTransaction', [s.oldest.signature, TX_OPTS]]));
  const funding = new Map(firstTxs.map((s, k) => [s.address, findFunding(txs[k], s.address)]));

  return st.map((s) => {
    if (s.failed) return null;
    const f = funding.get(s.address);
    const out = {
      address: s.address,
      txCount: s.count,
      txCountCapped: !!s.capped,
      firstSeen: s.oldest?.blockTime ? new Date(s.oldest.blockTime * 1000).toISOString() : null,
      firstSeenExact: !s.capped,
      funder: f?.source || null,
      fundedSol: f ? f.lamports / 1e9 : null,
    };
    // kept off the JSON: only used to find transactions two cast wallets share
    Object.defineProperty(out, 'sigs', { value: s.sigs, enumerable: false });
    return out;
  });
}

// Everyone the dev wallet sent SOL or this token to, read from the dev's own transactions.
// Only for fresh deployer wallets (up to `maxTx` transactions); a busy wallet is skipped.
export async function devFootprint(rpc, dev, mint, maxTx = 160) {
  const sigs = await rpc.call('getSignaturesForAddress', [dev, { limit: 1000 }]);
  if (!sigs) return null;
  if (!sigs.length || sigs.length > maxTx) return { checked: false, txCount: sigs.length, sent: new Map() };
  const ok = sigs.filter((s) => !s.err).map((s) => s.signature);
  const txs = await rpc.batch(ok.map((s) => ['getTransaction', [s, TX_OPTS]]));
  const sent = new Map(); // address -> { sol, tokens, sig }
  const note = (addr, k, v, sig) => {
    if (!addr || addr === dev) return;
    const s = sent.get(addr) || { sol: 0, tokens: 0, sig };
    s[k] += v; sent.set(addr, s);
  };
  txs.forEach((tx, idx) => {
    if (!tx) return;
    const sig = ok[idx];
    const keys = tx.transaction.message.accountKeys || [];
    if (!keys.some((k) => k.pubkey === dev && k.signer)) return; // only what the dev itself signed
    const ixs = [...tx.transaction.message.instructions, ...(tx.meta?.innerInstructions || []).flatMap((x) => x.instructions)];
    for (const ix of ixs) {
      const p = ix.parsed;
      if (ix.program === 'system' && p?.type === 'transfer' && p.info.source === dev) note(p.info.destination, 'sol', Number(p.info.lamports) / 1e9, sig);
    }
    // the token itself: owners whose balance of this mint went up in a tx the dev signed.
    // If the dev got SOL back in the same tx it was a sale into a pool, not a gift: skip.
    const di = keys.findIndex((k) => k.pubkey === dev);
    const devSolDelta = ((tx.meta?.postBalances?.[di] || 0) - (tx.meta?.preBalances?.[di] || 0)) / 1e9;
    if (devSolDelta > 0) return;
    const pre = new Map((tx.meta?.preTokenBalances || []).filter((b) => b.mint === mint).map((b) => [b.accountIndex, Number(b.uiTokenAmount.uiAmountString)]));
    for (const b of (tx.meta?.postTokenBalances || []).filter((x) => x.mint === mint)) {
      const delta = Number(b.uiTokenAmount.uiAmountString) - (pre.get(b.accountIndex) || 0);
      if (delta > 0 && b.owner !== dev) note(b.owner, 'tokens', delta, sig);
    }
  });
  const read = txs.filter(Boolean).length;
  return { checked: read === ok.length, partial: read < ok.length, txCount: sigs.length, sent };
}

// Two wallets showing up in one transaction proves little (a fee recipient is in every trade).
// Keep a shared-tx link only when both wallets signed the same transaction: one owner, or a deal.
export async function keepCosigned(rpc, links, maxCheck = 4) {
  const calls = []; const owner = [];
  links.forEach((l, li) => l.shared.slice(0, maxCheck).forEach((sig) => { calls.push(['getTransaction', [sig, TX_OPTS]]); owner.push([li, sig]); }));
  const txs = await rpc.batch(calls);
  const hits = links.map(() => ({ n: 0, example: null }));
  txs.forEach((tx, k) => {
    const [li, sig] = owner[k]; const l = links[li];
    const signers = new Set((tx?.transaction?.message?.accountKeys || []).filter((x) => x.signer).map((x) => x.pubkey));
    if (signers.has(l.a) && signers.has(l.b)) { hits[li].n++; hits[li].example ||= sig; }
  });
  return links.map((l, li) => {
    if (!hits[li].n) return null;
    const { shared, ...rest } = l;
    return { ...rest, why: 'cosigned', count: hits[li].n, via: hits[li].example };
  }).filter(Boolean);
}

// the first SOL transfer into this wallet, including ones nested in inner instructions
export function findFunding(tx, address) {
  if (!tx) return null;
  const all = [
    ...(tx.transaction?.message?.instructions || []),
    ...(tx.meta?.innerInstructions || []).flatMap((i) => i.instructions),
  ];
  for (const ix of all) {
    const p = ix.parsed;
    if (ix.program === 'system' && p && (p.type === 'transfer' || p.type === 'createAccount' || p.type === 'transferWithSeed')) {
      const dest = p.info.destination || p.info.newAccount;
      if (dest === address && p.info.source !== address) return { source: p.info.source, lamports: Number(p.info.lamports) };
    }
  }
  return null;
}

// Group cast wallets that share a funder, or where one funded another.
export function linkWallets(list) {
  const links = [];
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i]; const b = list[j];
      if (!a || !b) continue;
      if (a.funder && a.funder === b.funder) links.push({ a: a.address, b: b.address, why: 'same funder', via: a.funder });
      else if (a.funder === b.address) links.push({ a: b.address, b: a.address, why: 'funded', via: b.address, sol: a.fundedSol });
      else if (b.funder === a.address) links.push({ a: a.address, b: b.address, why: 'funded', via: a.address, sol: b.fundedSol });
      if (a.sigs && b.sigs) {
        const [small, big] = a.sigs.size < b.sigs.size ? [a.sigs, b.sigs] : [b.sigs, a.sigs];
        const shared = [...small].filter((s) => big.has(s));
        if (shared.length) links.push({ a: a.address, b: b.address, why: 'shared tx', count: shared.length, shared, via: shared[0] });
      }
    }
  }
  return links;
}

// Bundles: 3+ wallets whose very first SOL came from one and the same wallet.
// Pure: takes forensics results, returns groups, biggest first.
export function groupByFunder(list, minSize = 3) {
  const by = new Map();
  for (const w of list) {
    if (!w?.funder || w.funder === w.address) continue;
    if (!by.has(w.funder)) by.set(w.funder, []);
    const g = by.get(w.funder);
    if (!g.some((x) => x.address === w.address)) g.push(w);
  }
  return [...by.entries()]
    .filter(([, g]) => g.length >= minSize)
    .map(([funder, members]) => ({ funder, members }))
    .sort((a, b) => b.members.length - a.members.length);
}

// An exchange hot wallet or a big service funds thousands of fresh wallets: that is no twist.
// A wallet with 1,000 transactions inside two days counts as busy.
export async function busyWallets(rpc, addresses) {
  const busy = new Set();
  if (!addresses.length) return busy;
  const res = await rpc.batch(addresses.map((a) => ['getSignaturesForAddress', [a, { limit: 1000 }]]));
  res.forEach((list, k) => {
    if (!list) { busy.add(addresses[k]); return; } // could not check: stay safe
    if (list.length < 1000) return;
    const span = (list[0]?.blockTime || 0) - (list[list.length - 1]?.blockTime || 0);
    if (span < 2 * 86400) busy.add(addresses[k]);
  });
  return busy;
}
