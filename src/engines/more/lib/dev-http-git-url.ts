// Batch dev-http-git: query strings (read, build, encode) and the URL cleaner's list of tracking parameters.
import { decodeForm, encodeForm } from './dev-http-git';

// ---------- query strings ----------

/** A parameter: value null means a bare flag with no "=" (?debug). */
export type Param = [key: string, value: string | null];
export type QuerySource = 'url' | 'query' | 'lines';
export interface QueryRead {
  source: QuerySource;
  /** Everything before the "?" when the input is a URL. */
  base: string;
  /** The #fragment, kept at the end. */
  hash: string;
  params: Param[];
  /** Pieces whose % codes are broken, kept as typed. */
  broken: string[];
}

const SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i;

/**
 * Reads a pasted URL, a query string (a=1&b=2) or key=value lines. URLs and query strings are decoded;
 * lines are taken as plain text, so "q=1+1" in a line means "1+1".
 */
export function readQuery(input: string): QueryRead {
  const t = input.trim();
  const out: QueryRead = { source: 'lines', base: '', hash: '', params: [], broken: [] };
  if (!t) return out;
  const oneLine = !/\n/.test(t);
  const looksUrl = oneLine && (SCHEME.test(t) || /^www\./i.test(t) || /^[^\s=&?]*\/[^\s=&]*\?/.test(t));
  if (looksUrl || (oneLine && (t.startsWith('?') || /&/.test(t) || /%[0-9a-f]{2}/i.test(t)) && !/\s/.test(t))) {
    let rest = t;
    const h = rest.indexOf('#');
    if (h >= 0) { out.hash = rest.slice(h); rest = rest.slice(0, h); }
    const q = rest.indexOf('?');
    if (looksUrl) { out.source = 'url'; out.base = q >= 0 ? rest.slice(0, q) : rest; rest = q >= 0 ? rest.slice(q + 1) : ''; }
    else { out.source = 'query'; rest = rest.replace(/^\?/, ''); }
    for (const piece of rest.split('&')) {
      if (!piece) continue;
      const eq = piece.indexOf('=');
      const rk = eq < 0 ? piece : piece.slice(0, eq);
      const rv = eq < 0 ? null : piece.slice(eq + 1);
      const k = decodeForm(rk), v = rv === null ? null : decodeForm(rv);
      if (k === null || (rv !== null && v === null)) { out.broken.push(piece); out.params.push([k ?? rk, v ?? rv]); continue; }
      out.params.push([k, v]);
    }
    return out;
  }
  for (const raw of t.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    // key=value, or key: value and key<tab>value as pasted from a table.
    const m = /^([^=]*?)\s*=\s*(.*)$/.exec(line) ?? /^([^:\t]+?)\s*(?::\s|\t)\s*(.*)$/.exec(line);
    if (m) out.params.push([m[1].trim(), m[2]]);
    else out.params.push([line, null]);
  }
  return out;
}

export interface QueryOpts { plus: boolean; sort: boolean; dropEmpty: boolean }

/** Sorts (stable, A to Z by key) and drops empty values, as chosen. */
export function tidyParams(params: Param[], o: Pick<QueryOpts, 'sort' | 'dropEmpty'>): Param[] {
  let p = o.dropEmpty ? params.filter(([k, v]) => k !== '' && v !== '') : params.slice();
  if (o.sort) p = p.map((x, i) => [x, i] as const).sort((a, b) => (a[0][0] < b[0][0] ? -1 : a[0][0] > b[0][0] ? 1 : a[1] - b[1])).map(([x]) => x);
  return p;
}

/** The encoded query string, without the "?". */
export function buildQuery(params: Param[], plus: boolean): string {
  return params.map(([k, v]) => (v === null ? encodeForm(k, plus) : `${encodeForm(k, plus)}=${encodeForm(v, plus)}`)).join('&');
}

// ---------- tracking parameters ----------

/**
 * Parameters that only track where a click came from. Each is the documented click or campaign ID of the
 * service named beside it. Names are compared without regard to case. utm_* (Google Analytics campaign tags)
 * and mtm_* (Matomo campaign tags) are matched by their prefix.
 */
export const TRACKING_GROUPS: [service: string, names: string[]][] = [
  ['Google Ads, Analytics and Shopping', ['gclid', 'gclsrc', 'dclid', 'gbraid', 'wbraid', 'gad_source', 'gad_campaignid', '_ga', '_gl', 'srsltid']],
  ['Meta (Facebook and Instagram)', ['fbclid', 'fb_action_ids', 'fb_action_types', 'fb_ref', 'fb_source', 'igshid', 'igsh']],
  ['Microsoft Ads', ['msclkid']],
  ['TikTok', ['ttclid']],
  ['X (Twitter)', ['twclid', 'ref_src', 'ref_url']],
  ['LinkedIn', ['li_fat_id']],
  ['Yandex', ['yclid', 'ysclid']],
  ['Pinterest', ['epik']],
  ['Snapchat', ['sccid']],
  ['Reddit', ['rdt_cid']],
  ['Mailchimp', ['mc_cid', 'mc_eid']],
  ['HubSpot', ['_hsenc', '_hsmi', '__hssc', '__hstc', '__hsfp', 'hsctatracking']],
  ['Marketo', ['mkt_tok']],
  ['Vero', ['vero_id', 'vero_conv']],
  ['Omeda', ['oly_anon_id', 'oly_enc_id']],
  ['Drip', ['__s']],
  ['Impact (affiliate links)', ['irclid']],
  ['Matomo', ['pk_campaign', 'pk_kwd', 'pk_source', 'pk_medium', 'pk_content']],
  ['Openstat', ['_openstat']],
  ['Wicked Reports', ['wickedid']],
  ['Share links (Spotify, YouTube and others)', ['si', 'ref']],
];
export const TRACKING = new Set(TRACKING_GROUPS.flatMap(([, n]) => n));
export const TRACKING_PREFIXES = ['utm_', 'mtm_'];

export interface CleanOpts { keepUtm: boolean; all: boolean; hash: boolean; extra: string[] }

/** True when a parameter name should go. */
export function isTracking(name: string, o: Pick<CleanOpts, 'keepUtm' | 'extra'>): boolean {
  const n = name.toLowerCase();
  if (n.startsWith('utm_')) return !o.keepUtm;
  return TRACKING.has(n) || n.startsWith('mtm_') || o.extra.includes(n);
}

/** One URL without its tracking parameters. Everything kept is left exactly as written. */
export function cleanUrl(url: string, o: CleanOpts): { url: string; removed: string[] } {
  let rest = url, hash = '';
  const h = rest.indexOf('#');
  if (h >= 0) { hash = rest.slice(h); rest = rest.slice(0, h); }
  const q = rest.indexOf('?');
  const removed: string[] = [];
  if (o.hash && hash) hash = '';
  if (q < 0) return { url: rest + hash, removed };
  const base = rest.slice(0, q);
  // Links copied from HTML source separate parameters with &amp;.
  const sep = rest.includes('&amp;') ? '&amp;' : '&';
  const pieces = rest.slice(q + 1).split(sep);
  const kept: string[] = [];
  for (const piece of pieces) {
    if (!piece) continue;
    const raw = piece.split('=')[0];
    const name = decodeForm(raw) ?? raw;
    if (o.all || isTracking(name, o)) removed.push(name);
    else kept.push(piece);
  }
  return { url: base + (kept.length ? `?${kept.join(sep)}` : '') + hash, removed };
}

const LINK = /\b(?:https?:\/\/|www\.)[^\s<>"'`]+/gi;

/** Trailing punctuation from prose ("see https://x.com/a." or "(https://x.com/b)") is not part of a link. */
function trimLink(s: string): string {
  let u = s;
  // Brackets are counted once, so a link ending in thousands of ")" is still read in one pass.
  const count = (c: string) => { let n = 0; for (const x of s) if (x === c) n++; return n; };
  const opened: Record<string, number> = {}, closed: Record<string, number> = {};
  for (;;) {
    const last = u[u.length - 1];
    if (/[.,;:!?*_]/.test(last)) { u = u.slice(0, -1); continue; }
    const pair = ({ ')': '(', ']': '[', '}': '{' } as Record<string, string>)[last];
    if (!pair) return u;
    opened[pair] ??= count(pair);
    closed[last] ??= count(last);
    if (opened[pair] >= closed[last]) return u;
    closed[last]--;
    u = u.slice(0, -1);
  }
}

export interface CleanResult { text: string; links: number; changed: number; removed: Map<string, number> }

/** Cleans every link in a text (one URL per line, or links inside prose), leaving the rest untouched. */
export function cleanLinks(text: string, o: CleanOpts): CleanResult {
  let links = 0, changed = 0;
  const removed = new Map<string, number>();
  const out = text.replace(LINK, (m) => {
    const link = trimLink(m);
    const tail = m.slice(link.length);
    links++;
    const r = cleanUrl(link, o);
    if (r.url !== link) changed++;
    for (const n of r.removed) removed.set(n, (removed.get(n) ?? 0) + 1);
    return r.url + tail;
  });
  return { text: out, links, changed, removed };
}
