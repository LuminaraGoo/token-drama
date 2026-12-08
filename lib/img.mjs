// Token logos come from CoinGecko image hosts without CORS headers, so a canvas that
// draws them can't be recorded. This proxies only those hosts and adds the header.
const ALLOWED = new Set(['coin-images.coingecko.com', 'assets.coingecko.com', 'assets.geckoterminal.com']);

export async function proxyImage(raw) {
  let u;
  try { u = new URL(raw); } catch { return { status: 400 }; }
  if (u.protocol !== 'https:' || !ALLOWED.has(u.hostname)) return { status: 403 };
  const res = await fetch(u.href);
  const type = res.headers.get('content-type') || '';
  if (!res.ok || !type.startsWith('image/')) return { status: 502 };
  return {
    status: 200,
    headers: { 'content-type': type, 'access-control-allow-origin': '*', 'cache-control': 'public, max-age=86400' },
    bytes: new Uint8Array(await res.arrayBuffer()),
  };
}
