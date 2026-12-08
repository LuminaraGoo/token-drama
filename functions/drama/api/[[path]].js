// Cloudflare Pages Function: luminarago.xyz/drama/api/*
// The CoinGecko key lives in the Pages project secrets (CG_API_KEY), never in the browser.
import { handleApi } from '../../../lib/handler.mjs';

export async function onRequestGet({ request, env, waitUntil }) {
  const cache = caches.default;
  const hit = await cache.match(request);
  if (hit) return hit;
  const { status, body } = await handleApi(request.url, { SUBREQUEST_BUDGET: 44, ...env });
  const res = new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': status === 200 ? 'public, max-age=600' : 'no-store' },
  });
  if (status === 200) waitUntil(cache.put(request, res.clone()));
  return res;
}
