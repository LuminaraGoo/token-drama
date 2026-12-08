// Wallet forensics straight from Solana: how old is a wallet, and who funded it.
// Two wallets funded from the same address are very likely the same person.

export function makeRpc(env = {}) {
  const url = env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';
  return async function rpc(method, params) {
    for (let attempt = 0; attempt < 5; attempt++) {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      });
      if (res.status === 429 || res.status >= 500) { await new Promise((r) => setTimeout(r, 1500 * (attempt + 1))); continue; }
      const json = await res.json();
      if (json.error) throw new Error(`Solana RPC ${method}: ${json.error.message}`);
      return json.result;
    }
    throw new Error('Solana RPC rate limit');
  };
}

// Public RPC: 3 pages (3,000 signatures). A dedicated RPC (SOLANA_RPC_URL) goes deeper.
export const maxPages = (env = {}) => (env.SOLANA_RPC_URL ? 15 : 3);

export async function forensics(rpc, address, pages = 3) {
  let before;
  let oldest = null;
  let complete = false;
  let count = 0;
  const sigs = new Set();
  for (let page = 0; page < pages; page++) {
    const batch = await rpc('getSignaturesForAddress', [address, { limit: 1000, ...(before ? { before } : {}) }]);
    count += batch.length;
    for (const s of batch) if (!s.err) sigs.add(s.signature);
    if (batch.length) oldest = batch[batch.length - 1];
    if (batch.length < 1000) { complete = true; break; }
    before = oldest.signature;
  }
  const out = {
    address,
    txCount: count,
    txCountCapped: !complete,
    firstSeen: oldest?.blockTime ? new Date(oldest.blockTime * 1000).toISOString() : null,
    firstSeenExact: complete,
    funder: null,
    fundedSol: null,
  };
  if (complete && oldest) {
    const tx = await rpc('getTransaction', [oldest.signature, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 0 }]);
    const f = findFunding(tx, address);
    if (f) { out.funder = f.source; out.fundedSol = f.lamports / 1e9; }
  }
  // kept off the JSON: only used to find transactions two cast wallets share
  Object.defineProperty(out, 'sigs', { value: sigs, enumerable: false });
  return out;
}

// Everyone the dev wallet sent SOL or this token to, read from the dev's own transactions.
// Only for fresh deployer wallets (up to `maxTx` transactions); a busy wallet is skipped.
export async function devFootprint(rpc, dev, mint, maxTx = 400) {
  const sigs = await rpc('getSignaturesForAddress', [dev, { limit: 1000 }]);
  if (!sigs.length || sigs.length > maxTx) return { checked: false, txCount: sigs.length, sent: new Map() };
  const sent = new Map(); // address -> { sol, tokens, sig }
  const note = (addr, k, v, sig) => {
    if (!addr || addr === dev) return;
    const s = sent.get(addr) || { sol: 0, tokens: 0, sig };
    s[k] += v; sent.set(addr, s);
  };
  let i = 0;
  const ok = sigs.filter((s) => !s.err);
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (i < ok.length) {
      const sig = ok[i++].signature;
      const tx = await rpc('getTransaction', [sig, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 0 }]).catch(() => null);
      if (!tx) continue;
      const keys = tx.transaction.message.accountKeys || [];
      if (!keys.some((k) => k.pubkey === dev && k.signer)) continue; // only what the dev itself signed
      const ixs = [...tx.transaction.message.instructions, ...(tx.meta?.innerInstructions || []).flatMap((x) => x.instructions)];
      for (const ix of ixs) {
        const p = ix.parsed;
        if (ix.program === 'system' && p?.type === 'transfer' && p.info.source === dev) note(p.info.destination, 'sol', Number(p.info.lamports) / 1e9, sig);
      }
      // the token itself: owners whose balance of this mint went up in a tx the dev signed.
      // If the dev got SOL back in the same tx it was a sale into a pool, not a gift: skip.
      const di = keys.findIndex((k) => k.pubkey === dev);
      const devSolDelta = ((tx.meta?.postBalances?.[di] || 0) - (tx.meta?.preBalances?.[di] || 0)) / 1e9;
      if (devSolDelta > 0) continue;
      const pre = new Map((tx.meta?.preTokenBalances || []).filter((b) => b.mint === mint).map((b) => [b.accountIndex, Number(b.uiTokenAmount.uiAmountString)]));
      for (const b of (tx.meta?.postTokenBalances || []).filter((x) => x.mint === mint)) {
        const delta = Number(b.uiTokenAmount.uiAmountString) - (pre.get(b.accountIndex) || 0);
        if (delta > 0 && b.owner !== dev) note(b.owner, 'tokens', delta, sig);
      }
    }
  }));
  return { checked: true, txCount: sigs.length, sent };
}

// Two wallets showing up in one transaction proves little (a fee recipient is in every trade).
// Keep a shared-tx link only when both wallets signed the same transaction: one owner, or a deal.
export async function keepCosigned(rpc, link, maxCheck = 5) {
  let cosigned = 0; let example = null;
  for (const sig of link.shared.slice(0, maxCheck)) {
    const tx = await rpc('getTransaction', [sig, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 0 }]).catch(() => null);
    const signers = new Set((tx?.transaction?.message?.accountKeys || []).filter((k) => k.signer).map((k) => k.pubkey));
    if (signers.has(link.a) && signers.has(link.b)) { cosigned++; example ||= sig; }
  }
  if (!cosigned) return null;
  const { shared, ...rest } = link;
  return { ...rest, why: 'cosigned', count: cosigned, checked: Math.min(maxCheck, shared.length), via: example };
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
