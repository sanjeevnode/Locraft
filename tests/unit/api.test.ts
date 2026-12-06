// The server side: anonymous counting, tool switches and admin sign-in, against stand-in services.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanDomain, cleanPath, cleanTerm, countBatch, deviceOf, summarize } from '../../api/_lib/stats.js';
import { makeSession, readSession } from '../../api/_lib/auth.js';
import { parseFrom } from '../../api/_lib/mail.js';
import { handle, routeOf } from '../../api/index.js';
import { startBrevo, startUpstash, useMocks } from '../mocks/services.mjs';

const PHONE = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36';
const DESKTOP = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36';

describe('counting', () => {
  it('reads the device from the user-agent', () => {
    expect(deviceOf(PHONE)).toBe('phone');
    expect(deviceOf(DESKTOP)).toBe('desktop');
    expect(deviceOf('Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)')).toBe('tablet');
    expect(deviceOf('Mozilla/5.0 (Linux; Android 13; SM-X200) AppleWebKit/537.36 Chrome/140.0 Safari/537.36')).toBe('tablet');
  });

  it('only keeps known pages, plain domains and short search terms', () => {
    expect(cleanPath('/tools/jpg-to-png')).toBe('/tools/jpg-to-png');
    expect(cleanPath('/tools/jpg-to-png.html?x=1')).toBe('/tools/jpg-to-png');
    expect(cleanPath('/tools/not-a-tool')).toBe('/other');
    expect(cleanPath('/category/pdf-tools')).toMatch(/^\/(category\/pdf-tools|other)$/);
    expect(cleanPath('/')).toBe('/');
    expect(cleanPath(42)).toBe('/other');
    expect(cleanDomain('www.Google.com')).toBe('google.com');
    expect(cleanDomain('l.facebook.com')).toBe('facebook.com');
    expect(cleanDomain('javascript:alert(1)')).toBeNull();
    expect(cleanTerm('  HEIC   to\tPNG  ')).toBe('heic to png');
    expect(cleanTerm('x')).toBeNull();
    expect(cleanTerm('a'.repeat(80))).toHaveLength(40);
  });

  it('turns a batch into counters, and ignores bots and junk', () => {
    const add = countBatch({ e: [
      ['v', '/tools/jpg-to-png', { n: 1, s: 1, r: 'www.reddit.com' }],
      ['v', '/'],
      ['ok', 'jpg-to-png', 3], ['er', 'jpg-to-png'], ['ok', 'nope', 5],
      ['q', 'Merge Excel'], ['zz', 'x'],
    ] }, { ua: PHONE, country: 'IN' });
    expect(Object.fromEntries(add!)).toEqual({
      v: 2, 'p:/tools/jpg-to-png': 1, 'p:/': 1, u: 1, s: 1, 'd:phone': 1, 'c:IN': 1, 'r:reddit.com': 1,
      'ok:jpg-to-png': 3, 'er:jpg-to-png': 1, 'q:merge excel': 1,
    });
    expect(countBatch({ e: [['v', '/']] }, { ua: 'Mozilla/5.0 HeadlessChrome/140.0', country: null })).toBeNull();
    expect(countBatch({ e: [['v', '/']] }, { ua: 'Googlebot/2.1', country: null })).toBeNull();
    expect(countBatch('nonsense', { ua: DESKTOP, country: null })).toBeNull();
    expect(countBatch({ e: [['ok', 'jpg-to-png', 1e9]] }, { ua: DESKTOP, country: null })!.get('ok:jpg-to-png')).toBe(100);
  });

  it('adds days up for the dashboard', () => {
    const s = summarize([
      { date: '2026-12-01', h: { v: 10, u: 4, s: 5, 'p:/tools/jpg-to-png': 6, 'ok:jpg-to-png': 5, 'er:jpg-to-png': 1, 'd:phone': 3, 'd:desktop': 2, 'c:IN': 4, 'q:merge excel': 2 } },
      { date: '2026-12-02', h: { v: 5, u: 3, s: 3, 'p:/tools/pdf-merger': 2, 'ok:pdf-merger': 2, 'd:phone': 1, 'c:US': 1, 'r:google.com': 2 } },
    ]);
    expect(s.totals).toEqual({ visitors: 7, views: 15, visits: 8, runs: 8, ok: 7, failed: 1 });
    expect(s.daily).toEqual([{ date: '2026-12-01', views: 10, visitors: 4, runs: 6 }, { date: '2026-12-02', views: 5, visitors: 3, runs: 2 }]);
    expect(s.tools[0]).toEqual({ slug: 'jpg-to-png', opens: 6, runs: 6, failed: 1 });
    expect(s.devices).toEqual([{ name: 'phone', value: 4 }, { name: 'tablet', value: 0 }, { name: 'desktop', value: 2 }]);
    expect(s.countries[0]).toEqual({ name: 'IN', value: 4 });
    expect(s.searches).toEqual([{ name: 'merge excel', value: 2 }]);
  });

  it('finds the route behind Vercel\'s rewrite', () => {
    expect(routeOf(new URL('http://x/api/admin/me'))).toBe('admin/me');
    expect(routeOf(new URL('http://x/api/index?route=admin/stats&days=7'))).toBe('admin/stats');
    expect(routeOf(new URL('http://x/api?route=collect'))).toBe('collect');
  });

  it('reads the sender from MAIL_FROM', () => {
    expect(parseFrom('Locraft <locraft@mail.example.com>')).toEqual({ name: 'Locraft', email: 'locraft@mail.example.com' });
    expect(parseFrom('hi@example.com')).toEqual({ name: 'Locraft', email: 'hi@example.com' });
  });
});

describe('server', () => {
  let upstash: Awaited<ReturnType<typeof startUpstash>>;
  let brevo: Awaited<ReturnType<typeof startBrevo>>;
  const saved = { ...process.env };
  const BASE = 'http://localhost:4321';
  const call = (path: string, init: RequestInit & { json?: unknown; cookie?: string } = {}) => {
    const headers = new Headers(init.headers);
    headers.set('host', 'localhost:4321');
    if (init.json !== undefined) headers.set('content-type', 'application/json');
    if (init.cookie) headers.set('cookie', init.cookie);
    return handle(new Request(BASE + path, { ...init, headers, body: init.json !== undefined ? JSON.stringify(init.json) : init.body }));
  };
  const today = () => `s:${new Date().toISOString().slice(0, 10)}`;
  const signIn = async (email = 'admin@example.test') => {
    await call('/api/admin/code', { method: 'POST', json: { email } });
    const res = await call('/api/admin/login', { method: 'POST', json: { email, code: brevo.codeFor(email) } });
    return (res.headers.get('set-cookie') ?? '').split(';')[0];
  };

  beforeAll(async () => {
    upstash = await startUpstash();
    brevo = await startBrevo();
    useMocks(upstash, brevo, 'admin@example.test, second@example.test');
  });
  afterAll(async () => {
    process.env = saved;
    await upstash.close();
    await brevo.close();
  });

  it('counts a batch with a handful of commands, and nothing from bots or Do Not Track', async () => {
    const before = upstash.commands();
    const res = await call('/api/collect', { method: 'POST', headers: { 'user-agent': PHONE, 'x-vercel-ip-country': 'IN', 'content-type': 'text/plain' }, body: JSON.stringify({ e: [['v', '/', { n: 1, s: 1 }], ['ok', 'pdf-merger', 2]] }) });
    expect(res.status).toBe(204);
    expect(upstash.commands() - before).toBeLessThanOrEqual(8);
    const h = upstash.data.get(today())!.v as Map<string, number>;
    expect(h.get('v')).toBe(1);
    expect(h.get('ok:pdf-merger')).toBe(2);
    expect(h.get('c:IN')).toBe(1);
    await call('/api/collect', { method: 'POST', headers: { 'user-agent': PHONE, dnt: '1' }, body: JSON.stringify({ e: [['v', '/']] }) });
    await call('/api/collect', { method: 'POST', headers: { 'user-agent': 'curl/8' }, body: JSON.stringify({ e: [['v', '/']] }) });
    expect(h.get('v')).toBe(1);
  });

  it('sends a code only to admins, and answers everyone the same', async () => {
    const a = await call('/api/admin/code', { method: 'POST', json: { email: 'someone@example.test' } });
    expect(a.status).toBe(200);
    expect(brevo.codeFor('someone@example.test')).toBeNull();
    const b = await call('/api/admin/code', { method: 'POST', json: { email: 'Admin@Example.test' } });
    expect(await b.json()).toEqual(await a.clone().json().catch(() => ({ ok: true })));
    expect(brevo.codeFor('admin@example.test')).toMatch(/^\d{6}$/);
    expect(brevo.sent.at(-1).sender).toEqual({ name: 'Locraft', email: 'locraft@example.test' });
  });

  it('signs in with the right code only, and the code works once', async () => {
    const email = 'second@example.test';
    await call('/api/admin/code', { method: 'POST', json: { email } });
    const code = brevo.codeFor(email)!;
    const wrong = await call('/api/admin/login', { method: 'POST', json: { email, code: code === '000000' ? '111111' : '000000' } });
    expect(wrong.status).toBe(401);
    expect((await wrong.json()).triesLeft).toBe(4);
    const ok = await call('/api/admin/login', { method: 'POST', json: { email, code } });
    expect(ok.status).toBe(200);
    const cookie = ok.headers.get('set-cookie')!;
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Strict/);
    expect(cookie).toMatch(/Path=\/api\/admin/);
    const again = await call('/api/admin/login', { method: 'POST', json: { email, code } });
    expect(again.status).toBe(401);
    const me = await call('/api/admin/me', { cookie: cookie.split(';')[0] });
    expect(await me.json()).toEqual({ email });
  });

  it('drops a code after five wrong tries', async () => {
    const email = 'admin@example.test';
    await upstash.data.clear();
    await call('/api/admin/code', { method: 'POST', json: { email } });
    const code = brevo.codeFor(email)!;
    const bad = code === '123456' ? '654321' : '123456';
    for (let i = 0; i < 5; i++) await call('/api/admin/login', { method: 'POST', json: { email, code: bad } });
    const late = await call('/api/admin/login', { method: 'POST', json: { email, code } });
    expect((await late.json()).error).toBe('expired');
  });

  it('limits code requests per email', async () => {
    await upstash.data.clear();
    const statuses = [];
    for (let i = 0; i < 4; i++) statuses.push((await call('/api/admin/code', { method: 'POST', json: { email: 'admin@example.test' } })).status);
    expect(statuses).toEqual([200, 200, 200, 429]);
  });

  it('keeps the dashboard and tool switches behind sign-in, and refuses other sites', async () => {
    await upstash.data.clear();
    expect((await call('/api/admin/stats?days=7')).status).toBe(401);
    expect((await call('/api/admin/tools', { method: 'POST', json: { slug: 'pdf-merger', on: false } })).status).toBe(401);
    const cookie = await signIn();
    expect((await call('/api/admin/tools', { method: 'POST', json: { slug: 'pdf-merger', on: false }, cookie, headers: { origin: 'https://evil.example' } })).status).toBe(403);
    const form = await call('/api/admin/tools', { method: 'POST', cookie, headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'slug=pdf-merger' });
    expect(form.status).toBe(403);
    const stats = await (await call('/api/admin/stats?days=7', { cookie })).json();
    expect(stats.days).toBe(7);
    expect(stats.daily).toHaveLength(7);
    expect(stats.signIns[0].email).toBe('admin@example.test');
  });

  it('switches tools off and on, and serves the list with a CDN cache', async () => {
    const cookie = await signIn();
    const off = await (await call('/api/admin/tools', { method: 'POST', json: { slug: 'pdf-merger', on: false }, cookie })).json();
    expect(off.off).toEqual(['pdf-merger']);
    expect((await call('/api/admin/tools', { method: 'POST', json: { slug: 'not-a-tool', on: false }, cookie })).status).toBe(400);
    const flags = await call('/api/flags');
    expect(await flags.json()).toEqual({ off: ['pdf-merger'] });
    expect(flags.headers.get('cache-control')).toMatch(/s-maxage=60/);
    await call('/api/admin/tools', { method: 'POST', json: { slug: 'pdf-merger', on: true }, cookie });
    expect(await (await call('/api/flags')).json()).toEqual({ off: [] });
  });

  it('ends the session when the email leaves ADMIN_EMAILS', async () => {
    const token = makeSession('second@example.test');
    expect(readSession(`lc_admin=${token}`)).toBe('second@example.test');
    expect(readSession(`lc_admin=${token}x`)).toBeNull();
    expect(readSession(`lc_admin=${token}`, Date.now() + 8 * 864e5)).toBeNull();
    process.env.ADMIN_EMAILS = 'admin@example.test';
    expect(readSession(`lc_admin=${token}`)).toBeNull();
    process.env.ADMIN_EMAILS = 'admin@example.test, second@example.test';
  });

  it('says which settings are missing, and counts nothing without a database', async () => {
    const keep = process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_URL;
    const res = await call('/api/admin/me');
    expect(res.status).toBe(503);
    expect((await res.json()).missing).toEqual(['UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN']);
    expect((await call('/api/collect', { method: 'POST', body: '{"e":[["v","/"]]}' })).status).toBe(204);
    expect(await (await call('/api/flags')).json()).toEqual({ off: [] });
    process.env.UPSTASH_REDIS_REST_URL = keep;
  });
});
