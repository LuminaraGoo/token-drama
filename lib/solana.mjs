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

const MAX_PAGES = 3; // 3 x 1000 signatures; busier wallets are reported as "older than"

export async function forensics(rpc, address) {
  let before;
  let oldest = null;
  let complete = false;
  let count = 0;
  for (let page = 0; page < MAX_PAGES; page++) {
    const sigs = await rpc('getSignaturesForAddress', [address, { limit: 1000, ...(before ? { before } : {}) }]);
    count += sigs.length;
    if (sigs.length) oldest = sigs[sigs.length - 1];
    if (sigs.length < 1000) { complete = true; break; }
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
  return out;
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
      else if (a.funder === b.address) links.push({ a: b.address, b: a.address, why: 'funded', via: b.address });
      else if (b.funder === a.address) links.push({ a: a.address, b: b.address, why: 'funded', via: a.address });
    }
  }
  return links;
}
