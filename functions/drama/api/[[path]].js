// Cloudflare Pages Function: luminarago.xyz/drama/api/*
// The CoinGecko key lives in the Pages project secrets (CG_API_KEY), never in the browser.
import { handleApi } from '../../../lib/handler.mjs';
import { proxyImage } from '../../../lib/img.mjs';

export async function onRequestGet({ request, env, waitUntil }) {
  const cache = caches.default;
  const hit = await cache.match(request);
  if (hit) return hit;
  const url = new URL(request.url);
  let res;
  if (url.pathname.endsWith('/api/img')) {
    const img = await proxyImage(url.searchParams.get('u') || '');
    res = new Response(img.bytes || null, { status: img.status, headers: img.headers || {} });
  } else {
    // 44 of Cloudflare's 50 outgoing requests per visit go to the episode, the rest to the cache
    const { status, body } = await handleApi(request.url, { SUBREQUEST_BUDGET: 44, ...env }, { waitUntil });
    res = new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json', 'cache-control': status === 200 ? 'public, max-age=600' : 'no-store' },
    });
  }
  if (res.status === 200) waitUntil(cache.put(request, res.clone()));
  return res;
}
