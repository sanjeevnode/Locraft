// Stand-ins for Upstash Redis (REST) and Brevo, so the stats and admin sign-in can be tested
// without real accounts. Only the Redis commands Locraft uses are implemented.
import { createServer } from 'node:http';

function listen(handler) {
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : null;
    const [status, out] = await handler(req, body);
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(out));
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, url: `http://127.0.0.1:${server.address().port}` })));
}

export async function startUpstash(token = 'test-token') {
  /** key → { v, exp } where v is a string, Map (hash), Set or array (list) */
  const data = new Map();
  const live = (k) => { const e = data.get(k); if (e && e.exp && e.exp < Date.now()) { data.delete(k); return undefined; } return e; };
  const run = ([cmd, key, ...a]) => {
    const e = live(key);
    switch (cmd.toUpperCase()) {
      case 'HINCRBY': { const h = e?.v ?? new Map(); h.set(a[0], (Number(h.get(a[0])) || 0) + Number(a[1])); data.set(key, { v: h, exp: e?.exp }); return h.get(a[0]); }
      case 'HGETALL': return e ? [...e.v].flatMap(([f, v]) => [f, String(v)]) : [];
      case 'EXPIRE': if (!e) return 0; e.exp = Date.now() + Number(a[0]) * 1000; return 1;
      case 'GET': return e ? e.v : null;
      case 'SET': {
        const opts = a.slice(1).map(String);
        if (opts.includes('NX') && e) return null;
        const ex = opts.indexOf('EX');
        data.set(key, { v: String(a[0]), exp: ex >= 0 ? Date.now() + Number(opts[ex + 1]) * 1000 : opts.includes('KEEPTTL') ? e?.exp : undefined });
        return 'OK';
      }
      case 'INCR': { const n = (Number(e?.v) || 0) + 1; data.set(key, { v: String(n), exp: e?.exp }); return n; }
      case 'DEL': return data.delete(key) ? 1 : 0;
      case 'LPUSH': { const l = e?.v ?? []; l.unshift(...a.reverse()); data.set(key, { v: l }); return l.length; }
      case 'LTRIM': if (e) e.v = e.v.slice(Number(a[0]), Number(a[1]) + 1); return 'OK';
      case 'LRANGE': return e ? e.v.slice(Number(a[0]), Number(a[1]) + 1) : [];
      case 'SADD': { const s = e?.v ?? new Set(); a.forEach((m) => s.add(m)); data.set(key, { v: s }); return a.length; }
      case 'SREM': { if (!e) return 0; a.forEach((m) => e.v.delete(m)); return a.length; }
      case 'SMEMBERS': return e ? [...e.v] : [];
      default: throw new Error(`mock Redis: ${cmd} not implemented`);
    }
  };
  let calls = 0;
  const writes = []; // each pipeline that added to the daily counters

  const { server, url } = await listen((req, body) => {
    if (req.headers.authorization !== `Bearer ${token}`) return [401, { error: 'Unauthorized' }];
    if (req.url === '/pipeline') { calls += body.length; if (body.some((c) => c[0] === 'HINCRBY')) writes.push(body); return [200, body.map((c) => { try { return { result: run(c) }; } catch (e) { return { error: e.message }; } })]; }
    return [404, { error: 'not found' }];
  });
  return { url, token, data, writes, commands: () => calls, close: () => new Promise((r) => server.close(r)) };
}

export async function startBrevo() {
  const sent = [];
  const { server, url } = await listen((req, body) => {
    if (req.url !== '/v3/smtp/email' || !req.headers['api-key']) return [401, { message: 'unauthorized' }];
    sent.push(body);
    return [201, { messageId: `<${sent.length}@mock>` }];
  });
  /** The last code mailed to an address. */
  const codeFor = (email) => {
    const m = [...sent].reverse().find((s) => s.to?.[0]?.email === email);
    return m ? /\b(\d{6})\b/.exec(m.textContent)?.[1] ?? null : null;
  };
  return { url, sent, codeFor, close: () => new Promise((r) => server.close(r)) };
}

/** Points the api at the stand-ins. */
export function useMocks(upstash, brevo, admins = 'admin@example.test') {
  Object.assign(process.env, {
    UPSTASH_REDIS_REST_URL: upstash.url, UPSTASH_REDIS_REST_TOKEN: upstash.token,
    BREVO_API_URL: brevo.url, BREVO_API_KEY: 'test-key', MAIL_FROM: 'Locraft <locraft@example.test>',
    SESSION_SECRET: 'test-secret-test-secret-test-secret-1234', ADMIN_EMAILS: admins,
  });
}
