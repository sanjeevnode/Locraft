// @ts-check
// Anonymous usage counting: turns a batch of events from the browser into a few daily counters,
// and turns daily counters back into the dashboard's numbers. Pure functions, so they are easy to test.
//
// Everything for one day lives in one Redis hash, `s:YYYY-MM-DD`:
//   v            page views            p:/tools/x   views of one page
//   s            visits                u            visitors (counted once a day by the browser)
//   d:phone      visits by device      c:IN         visits by country
//   r:google.com visits by referrer    q:term       searches that found nothing
//   ok:tool      files a tool handled  er:tool      files a tool failed on
// No IP address, cookie or ID is ever stored.
import { CATEGORIES, TOOLS } from './catalog.js';

export const DAY_TTL = 400 * 24 * 3600; // about 13 months
export const dayKey = (/** @type {Date} */ d) => `s:${d.toISOString().slice(0, 10)}`;

const PAGES = new Set(['/', '/about', '/history', '/privacy', '/offline', '/404']);
const BOTS = /bot|crawl|spider|slurp|headless|lighthouse|pingdom|curl|wget|python|httpclient|okhttp|java\//i;

/** Phone, tablet or desktop, from the browser's user-agent. */
export function deviceOf(/** @type {string} */ ua) {
  if (/iPad|Tablet|PlayBook|Silk|Android(?!.*Mobile)/i.test(ua)) return 'tablet';
  if (/Mobi|iPhone|iPod|Android|Windows Phone|Opera Mini/i.test(ua)) return 'phone';
  return 'desktop';
}

export const isBot = (/** @type {string} */ ua) => !ua || BOTS.test(ua);

/** A page path Locraft has, or "/other". Unknown paths never become new counters. */
export function cleanPath(/** @type {unknown} */ p) {
  if (typeof p !== 'string') return '/other';
  const path = p.split(/[?#]/)[0].replace(/\.html$/, '').replace(/\/index$/, '/').replace(/(.)\/$/, '$1') || '/';
  if (PAGES.has(path)) return path;
  const m = /^\/(tools|category)\/([a-z0-9-]{1,80})$/.exec(path);
  if (m && (m[1] === 'tools' ? TOOLS : CATEGORIES).has(m[2])) return path;
  return '/other';
}

/** "www.google.com" → "google.com". Anything that is not a plain domain is dropped. */
export function cleanDomain(/** @type {unknown} */ d) {
  if (typeof d !== 'string') return null;
  const host = d.trim().toLowerCase().replace(/^(www|m|l|lm|mobile)\./, '');
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) && host.length <= 60 ? host : null;
}

/** What someone searched for, shortened and tidied. */
export function cleanTerm(/** @type {unknown} */ t) {
  if (typeof t !== 'string') return null;
  const term = t.toLowerCase().replace(/\s+/g, ' ').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 40);
  return term.length >= 2 ? term : null;
}

const count = (/** @type {unknown} */ n, max = 100) => Math.max(1, Math.min(max, Math.floor(Number(n)) || 1));

/**
 * The counters one batch adds to. Returns null when the batch should be ignored.
 * @param {unknown} body  parsed JSON: { e: [["v", path, {n, s, r}] | ["ok"|"er", tool, files] | ["q", term]] }
 * @param {{ ua: string, country: string | null }} who
 */
export function countBatch(body, who) {
  if (isBot(who.ua)) return null;
  const events = body && typeof body === 'object' && Array.isArray(/** @type {any} */ (body).e) ? /** @type {any[]} */ (/** @type {any} */ (body).e).slice(0, 50) : null;
  if (!events) return null;
  /** @type {Map<string, number>} */
  const add = new Map();
  const inc = (/** @type {string} */ f, n = 1) => add.set(f, (add.get(f) ?? 0) + n);
  let views = 0;
  for (const ev of events) {
    if (!Array.isArray(ev)) continue;
    const [kind, a, b] = ev;
    if (kind === 'v' && views < 30) {
      views++;
      inc('v');
      inc(`p:${cleanPath(a)}`);
      const flags = b && typeof b === 'object' ? b : {};
      if (flags.n) inc('u');
      if (flags.s) {
        inc('s');
        inc(`d:${deviceOf(who.ua)}`);
        if (who.country && /^[A-Z]{2}$/.test(who.country)) inc(`c:${who.country}`);
        const ref = cleanDomain(flags.r);
        if (ref) inc(`r:${ref}`);
      }
    } else if ((kind === 'ok' || kind === 'er') && typeof a === 'string' && TOOLS.has(a)) {
      inc(`${kind}:${a}`, count(b));
    } else if (kind === 'q') {
      const term = cleanTerm(a);
      if (term) inc(`q:${term}`);
    }
  }
  return add.size ? add : null;
}

/** @param {[string, number][]} entries */
const top = (entries, n = 10) => entries.sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0])).slice(0, n).map(([name, value]) => ({ name, value }));

/**
 * Adds up daily hashes into what the dashboard shows.
 * @param {{ date: string, h: Record<string, number> }[]} days  oldest first
 */
export function summarize(days) {
  /** @type {Record<string, Map<string, number>>} */
  const groups = { p: new Map(), d: new Map(), c: new Map(), r: new Map(), q: new Map(), ok: new Map(), er: new Map() };
  const daily = [];
  const totals = { visitors: 0, views: 0, visits: 0, runs: 0, ok: 0, failed: 0 };
  for (const { date, h } of days) {
    let ok = 0, er = 0;
    for (const [field, value] of Object.entries(h)) {
      const i = field.indexOf(':');
      if (i < 0) continue;
      const g = groups[field.slice(0, i)];
      if (!g) continue;
      const name = field.slice(i + 1);
      g.set(name, (g.get(name) ?? 0) + value);
      if (field.startsWith('ok:')) ok += value;
      else if (field.startsWith('er:')) er += value;
    }
    const day = { date, views: h.v ?? 0, visitors: h.u ?? 0, runs: ok + er };
    daily.push(day);
    totals.views += day.views;
    totals.visitors += day.visitors;
    totals.visits += h.s ?? 0;
    totals.ok += ok;
    totals.failed += er;
  }
  totals.runs = totals.ok + totals.failed;
  const slugs = new Set([...groups.ok.keys(), ...groups.er.keys()]);
  for (const path of groups.p.keys()) if (path.startsWith('/tools/')) slugs.add(path.slice(7));
  const tools = [...slugs].map((slug) => {
    const ok = groups.ok.get(slug) ?? 0, failed = groups.er.get(slug) ?? 0;
    return { slug, opens: groups.p.get(`/tools/${slug}`) ?? 0, runs: ok + failed, failed };
  }).sort((a, b) => b.runs - a.runs || b.opens - a.opens || a.slug.localeCompare(b.slug));
  return {
    totals,
    daily,
    tools,
    pages: top([...groups.p], 10),
    devices: ['phone', 'tablet', 'desktop'].map((name) => ({ name, value: groups.d.get(name) ?? 0 })),
    countries: top([...groups.c], 10),
    referrers: top([...groups.r], 10),
    searches: top([...groups.q], 15),
  };
}
