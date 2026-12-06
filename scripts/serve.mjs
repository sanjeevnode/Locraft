// Serves the built site the way Vercel does (clean URLs, the 404 page, the headers in vercel.json)
// and runs api/index.js for /api/*. Used by the browser tests, and to try the admin area locally:
//   npm run build && npm run serve        (settings come from .env, if there is one)
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.wasm': 'application/wasm',
  '.xml': 'application/xml', '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json',
  '.traineddata': 'application/octet-stream', '.gz': 'application/gzip', '.mp4': 'video/mp4',
};

/** vercel.json "source" patterns, like /fonts/(.*), as regular expressions. */
function headerRules() {
  const cfg = JSON.parse(readFileSync(join(ROOT, 'vercel.json'), 'utf8'));
  return (cfg.headers ?? []).map((h) => ({
    re: new RegExp(`^${h.source.replace(/[.+?^${}[\]\\]/g, '\\$&').replace(/\\\(\.\*\\\)|\(\.\*\)/g, '(.*)')}$`),
    headers: h.headers,
  }));
}

/** Node request → web Request, for handlers written as fetch(request). */
export async function toRequest(req, base) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v);
  const body = ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks);
  return new Request(new URL(req.url, base), { method: req.method, headers, body });
}

/** web Response → Node response. */
export async function sendResponse(res, response, extra = {}) {
  const headers = { ...extra };
  response.headers.forEach((v, k) => { headers[k] = v; });
  res.writeHead(response.status, headers);
  res.end(Buffer.from(await response.arrayBuffer()));
}

export async function startServer({ port = 4329, dist = join(ROOT, 'dist') } = {}) {
  const rules = headerRules();
  const { handle } = await import('../api/index.js');
  const headersFor = (path) => Object.assign({}, ...rules.filter((r) => r.re.test(path)).flatMap((r) => r.headers.map((h) => ({ [h.key]: h.value }))));

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const path = decodeURIComponent(url.pathname);
    try {
      if (path === '/api' || path.startsWith('/api/')) {
        return await sendResponse(res, await handle(await toRequest(req, `http://${req.headers.host}`)), headersFor(path));
      }
      // Clean URLs: /privacy → privacy.html; /x.html and /x/ redirect like Vercel.
      if (/\.html$|.\/$/.test(path)) {
        res.writeHead(308, { Location: path.replace(/(index)?\.html$|\/$/, '') || '/' });
        return res.end();
      }
      const safe = normalize(path).replace(/^(\.\.[/\\])+/, '');
      const candidates = safe === '/' ? ['index.html'] : [safe, `${safe}.html`, join(safe, 'index.html')];
      const file = candidates.map((c) => join(dist, c)).find((f) => existsSync(f) && statSync(f).isFile());
      if (!file) {
        res.writeHead(404, { 'Content-Type': TYPES['.html'], ...headersFor(path) });
        return res.end(readFileSync(join(dist, '404.html')));
      }
      res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', ...headersFor(path) });
      res.end(req.method === 'HEAD' ? undefined : readFileSync(file));
    } catch (e) {
      res.writeHead(500);
      res.end(String(e?.message || e));
    }
  });
  await new Promise((resolve) => server.listen(port, resolve));
  return { url: `http://localhost:${server.address().port}`, close: () => new Promise((r) => server.close(r)) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (existsSync(join(ROOT, '.env'))) process.loadEnvFile(join(ROOT, '.env'));
  const { url } = await startServer({ port: Number(process.env.PORT) || 4321 });
  console.log(`Locraft at ${url} (admin: ${url}/admin)`);
}
