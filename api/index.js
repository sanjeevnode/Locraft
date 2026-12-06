// @ts-check
// Locraft's only server code: one Vercel function for every /api/* route (vercel.json rewrites
// /api/<route> here). It counts anonymous usage, serves which tools are switched off, and runs
// the admin area. Files people process never come here: the tools run in the browser.
//
//   POST /api/collect            anonymous usage counts (sendBeacon)
//   GET  /api/flags              tools switched off from the admin area (cached by Vercel's CDN)
//   POST /api/admin/code         email a sign-in code to an admin
//   POST /api/admin/login        check the code, set the session cookie
//   POST /api/admin/logout
//   GET  /api/admin/me           who is signed in
//   GET  /api/admin/stats?days=7 the dashboard's numbers
//   GET  /api/admin/tools        which tools are switched off
//   POST /api/admin/tools        switch tools on or off
import { CODE_MINUTES, MAX_TRIES, clearedCookie, codeHash, isAdmin, keyFor, makeSession, missingSettings, newCode, normalEmail, readSession, safeEqual, sessionCookie } from './_lib/auth.js';
import { TOOLS } from './_lib/catalog.js';
import { sendCode } from './_lib/mail.js';
import { pairs, redis, redisConfig } from './_lib/redis.js';
import { DAY_TTL, countBatch, dayKey, summarize } from './_lib/stats.js';

const OFF = 'cfg:off';
const LOG = 'admin:log';

/** @param {unknown} data */
const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers },
});
const empty = () => new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });

const clientIp = (/** @type {Request} */ req) => (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || req.headers.get('x-real-ip') || 'unknown';
const country = (/** @type {Request} */ req) => req.headers.get('x-vercel-ip-country');

async function readBody(/** @type {Request} */ req, max = 8192) {
  const text = await req.text();
  if (text.length > max) return null;
  try { return JSON.parse(text); } catch { return null; }
}

// ---- Anonymous usage ----

// A light brake per server instance (in memory only, nothing stored): at most 30 batches a minute per network.
/** @type {Map<string, { n: number, until: number }>} */
const recent = new Map();
function tooMany(/** @type {string} */ ip, now = Date.now()) {
  if (recent.size > 5000) recent.clear();
  const r = recent.get(ip);
  if (!r || r.until < now) { recent.set(ip, { n: 1, until: now + 60_000 }); return false; }
  return ++r.n > 30;
}

// Each day's counters get an expiry once per server instance, not on every request.
const expiring = new Set();

async function collect(/** @type {Request} */ req) {
  if (!redisConfig() || req.headers.get('dnt') === '1' || req.headers.get('sec-gpc') === '1') return empty();
  if (tooMany(clientIp(req))) return empty();
  const add = countBatch(await readBody(req), { ua: req.headers.get('user-agent') || '', country: country(req) });
  if (!add) return empty();
  const key = dayKey(new Date());
  /** @type {(string | number)[][]} */
  const commands = [...add].map(([field, n]) => ['HINCRBY', key, field, n]);
  if (!expiring.has(key)) commands.push(['EXPIRE', key, DAY_TTL]);
  try {
    await redis(commands);
    expiring.add(key);
  } catch (e) { console.error('collect:', /** @type {Error} */ (e).message); }
  return empty();
}

// ---- Tool switches ----

async function switchedOff() {
  const list = await redis([['SMEMBERS', OFF]]).then(([r]) => r).catch(() => []);
  return (Array.isArray(list) ? list : []).filter((s) => TOOLS.has(s)).sort();
}

async function flags() {
  const off = redisConfig() ? await switchedOff() : [];
  // Vercel's CDN keeps this for a minute, so visitors' pages rarely reach the function or the database.
  return json({ off }, 200, { 'Cache-Control': 'public, max-age=60, s-maxage=60, stale-while-revalidate=300' });
}

// ---- Admin ----

/** Admin calls come from Locraft's own page, as JSON: a form on another site can't make them. */
function crossSite(/** @type {Request} */ req) {
  const origin = req.headers.get('origin');
  if (origin) {
    const host = req.headers.get('x-forwarded-host') || req.headers.get('host');
    try { if (new URL(origin).host !== host) return true; } catch { return true; }
  }
  return req.method === 'POST' && !(req.headers.get('content-type') || '').includes('application/json');
}

const notReady = () => json({ error: 'not_configured', missing: missingSettings() }, 503);

/** Counts an attempt in a fixed window; true when over the limit. */
async function overLimit(/** @type {string} */ key, /** @type {number} */ max, /** @type {number} */ seconds) {
  const [, n] = await redis([['SET', key, 0, 'EX', seconds, 'NX'], ['INCR', key]]);
  return Number(n) > max;
}

async function requestCode(/** @type {Request} */ req) {
  if (missingSettings().length) return notReady();
  const body = await readBody(req);
  const email = normalEmail(body?.email);
  if (!email) return json({ error: 'bad_email' }, 400);
  // The same limits and the same answer whether or not the email is an admin's.
  if (await overLimit(`rl:e:${keyFor('e', email)}`, 3, 900) || await overLimit(`rl:n:${keyFor('n', clientIp(req))}`, 10, 3600)) {
    return json({ error: 'too_many' }, 429);
  }
  if (isAdmin(email)) {
    const code = newCode();
    await redis([['SET', `otp:${keyFor('e', email)}`, JSON.stringify({ h: codeHash(email, code), n: 0 }), 'EX', CODE_MINUTES * 60]]);
    try { await sendCode(email, code, CODE_MINUTES); } catch (e) { console.error('sign-in email:', /** @type {Error} */ (e).message); }
  }
  return json({ ok: true });
}

async function login(/** @type {Request} */ req) {
  if (missingSettings().length) return notReady();
  const body = await readBody(req);
  const email = normalEmail(body?.email);
  const code = typeof body?.code === 'string' ? body.code.replace(/\s+/g, '') : '';
  if (!email || !/^\d{6}$/.test(code)) return json({ error: 'wrong_code' }, 400);
  if (await overLimit(`rl:v:${keyFor('n', clientIp(req))}`, 30, 3600)) return json({ error: 'too_many' }, 429);
  const key = `otp:${keyFor('e', email)}`;
  const [raw] = await redis([['GET', key]]);
  if (!raw) return json({ error: 'expired' }, 401);
  const rec = JSON.parse(raw);
  if (!safeEqual(rec.h, codeHash(email, code))) {
    rec.n = (rec.n || 0) + 1;
    if (rec.n >= MAX_TRIES) { await redis([['DEL', key]]); return json({ error: 'expired' }, 401); }
    await redis([['SET', key, JSON.stringify(rec), 'KEEPTTL']]);
    return json({ error: 'wrong_code', triesLeft: MAX_TRIES - rec.n }, 401);
  }
  if (!isAdmin(email)) { await redis([['DEL', key]]); return json({ error: 'expired' }, 401); }
  await redis([['DEL', key], ['LPUSH', LOG, JSON.stringify({ e: email, t: Date.now(), c: country(req) || null })], ['LTRIM', LOG, 0, 49]]);
  return json({ ok: true, email }, 200, { 'Set-Cookie': sessionCookie(makeSession(email)) });
}

async function stats(/** @type {URL} */ url) {
  const days = Math.min(90, Math.max(1, Number(url.searchParams.get('days')) || 7));
  const now = Date.now();
  const dates = Array.from({ length: days }, (_, i) => new Date(now - (days - 1 - i) * 864e5));
  const out = await redis([...dates.map((d) => ['HGETALL', dayKey(d)]), ['LRANGE', LOG, 0, 9], ['SMEMBERS', OFF]]);
  const summary = summarize(dates.map((d, i) => ({ date: d.toISOString().slice(0, 10), h: pairs(out[i]) })));
  /** @type {string[]} */
  const log = out[days] ?? [];
  const signIns = log.map((s) => { try { return JSON.parse(s); } catch { return null; } }).filter(Boolean).map((r) => ({ email: r.e, at: r.t, country: r.c }));
  return json({ days, ...summary, signIns, off: (out[days + 1] ?? []).filter((/** @type {string} */ s) => TOOLS.has(s)).sort() });
}

async function setTool(/** @type {Request} */ req) {
  const body = await readBody(req);
  const slugs = Array.isArray(body?.slugs) ? body.slugs : [body?.slug];
  if (!slugs.length || !slugs.every((/** @type {unknown} */ s) => typeof s === 'string' && TOOLS.has(s)) || typeof body?.on !== 'boolean') return json({ error: 'bad_request' }, 400);
  await redis([[body.on ? 'SREM' : 'SADD', OFF, ...slugs]]);
  return json({ off: await switchedOff() });
}

async function admin(/** @type {Request} */ req, /** @type {string} */ route, /** @type {URL} */ url) {
  if (crossSite(req)) return json({ error: 'forbidden' }, 403);
  if (route === 'admin/code' && req.method === 'POST') return requestCode(req);
  if (route === 'admin/login' && req.method === 'POST') return login(req);
  if (route === 'admin/logout' && req.method === 'POST') return json({ ok: true }, 200, { 'Set-Cookie': clearedCookie() });
  const email = readSession(req.headers.get('cookie'));
  if (route === 'admin/me' && req.method === 'GET') {
    if (missingSettings().length) return notReady();
    return email ? json({ email }) : json({ error: 'signed_out' }, 401);
  }
  if (!email) return json({ error: 'signed_out' }, 401);
  if (!redisConfig()) return notReady();
  if (route === 'admin/stats' && req.method === 'GET') return stats(url);
  if (route === 'admin/tools' && req.method === 'GET') return json({ off: await switchedOff() });
  if (route === 'admin/tools' && req.method === 'POST') return setTool(req);
  return json({ error: 'not_found' }, 404);
}

/** Which route: from the path (/api/admin/me) or, after Vercel's rewrite, from ?route=admin/me. */
export function routeOf(/** @type {URL} */ url) {
  const path = url.pathname.replace(/^\/api\/?/, '').replace(/\/+$/, '');
  return !path || path === 'index' ? (url.searchParams.get('route') || '').replace(/^\/+|\/+$/g, '') : path;
}

export async function handle(/** @type {Request} */ req) {
  const url = new URL(req.url);
  const route = routeOf(url);
  try {
    if (route === 'collect' && req.method === 'POST') return await collect(req);
    if (route === 'flags' && req.method === 'GET') return await flags();
    if (route.startsWith('admin/')) return await admin(req, route, url);
    return json({ error: 'not_found' }, 404);
  } catch (e) {
    console.error(`api ${route}:`, /** @type {Error} */ (e).message);
    return json({ error: 'server_error' }, 500);
  }
}

export default { fetch: handle };
