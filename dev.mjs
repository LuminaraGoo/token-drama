// Local dev: node dev.mjs → http://localhost:8787/drama/
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleApi } from './lib/handler.mjs';
import { proxyImage } from './lib/img.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const env = { ...process.env };
const envFile = path.join(root, '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
    if (m && !env[m[1]]) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

const SITE = path.join(root, 'site');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };
const port = Number(env.PORT) || 8787;

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${port}`);
  if (url.pathname === '/drama/api/img') {
    const img = await proxyImage(url.searchParams.get('u') || '');
    res.writeHead(img.status, img.headers || {});
    return res.end(img.bytes ? Buffer.from(img.bytes) : undefined);
  }
  if (url.pathname.startsWith('/drama/api/')) {
    const { status, body } = await handleApi(url.href, { SUBREQUEST_BUDGET: 44, ...env }); // same limit as Cloudflare
    res.writeHead(status, { 'content-type': 'application/json' });
    return res.end(JSON.stringify(body));
  }
  if (url.pathname === '/' ) { res.writeHead(302, { location: '/drama/' }); return res.end(); }
  let file = path.join(SITE, decodeURIComponent(url.pathname));
  if (file.endsWith(path.sep) || url.pathname.endsWith('/')) file = path.join(file, 'index.html');
  if (!file.startsWith(SITE) || !fs.existsSync(file)) { res.writeHead(404); return res.end('not found'); }
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
}).listen(port, () => console.log(`token drama: http://localhost:${port}/drama/  (data: ${env.CG_API_KEY ? 'CoinGecko Pro key' : 'public, no key'})`));
