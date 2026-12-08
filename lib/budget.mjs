// A count of outgoing HTTP requests for one episode.
// Cloudflare Functions on the free plan allow 50 per visit; the core story is fetched first,
// so when the budget runs out only the extras (deeper wallet history, twists) get shorter.
export const makeBudget = (n) => ({ left: Number.isFinite(n) ? n : Infinity, used: 0 });
export function spend(budget, n = 1) {
  if (!budget) return true;
  if (budget.left < n) return false;
  budget.left -= n; budget.used += n;
  return true;
}
