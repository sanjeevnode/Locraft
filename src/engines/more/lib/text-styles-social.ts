// Counting a post the way social platforms do. Limits change, and only X publishes its counting rules
// (twitter-text): links count as 23, emoji as 2, and characters outside a few Latin ranges as 2.
import { countGraphemes, graphemes } from './text-styles';

export interface Platform { id: string; name: string; limit: number; count: 'graphemes' | 'x' | 'mastodon' }

/** Limits as of December 2026. They change: the page says so. */
export const PLATFORMS: Platform[] = [
  { id: 'x', name: 'X (Twitter)', limit: 280, count: 'x' },
  { id: 'threads', name: 'Threads', limit: 500, count: 'graphemes' },
  { id: 'bluesky', name: 'Bluesky', limit: 300, count: 'graphemes' },
  { id: 'mastodon', name: 'Mastodon', limit: 500, count: 'mastodon' },
  { id: 'instagram', name: 'Instagram caption', limit: 2200, count: 'graphemes' },
  { id: 'tiktok', name: 'TikTok caption', limit: 2200, count: 'graphemes' },
  { id: 'linkedin', name: 'LinkedIn post', limit: 3000, count: 'graphemes' },
  { id: 'facebook', name: 'Facebook post', limit: 63206, count: 'graphemes' },
  { id: 'youtube-title', name: 'YouTube title', limit: 100, count: 'graphemes' },
  { id: 'youtube-description', name: 'YouTube description', limit: 5000, count: 'graphemes' },
];

// ---------- links, hashtags and mentions ----------

const TLDS = 'com|org|net|edu|gov|io|co|dev|app|ai|me|info|biz|xyz|ly|gg|tv|fm|so|to|sh|site|online|store|blog|news|tech|page|link|social|'
  + 'uk|us|ca|au|nz|in|de|fr|es|it|nl|be|ch|at|se|no|dk|fi|ie|pl|pt|br|mx|ar|jp|kr|cn|hk|sg|za|ng|ke|eu|ru|ua|tr';
const TLD_SET = new Set(TLDS.split('|'));
/**
 * Links with a scheme, links starting www., and runs of letters, digits, dots and hyphens that may be bare
 * domains. Each alternative matches without backtracking, so a long run such as "a.a.a.a…" stays quick; the
 * runs are checked for a common ending in code.
 */
const URL_RE = /\bhttps?:\/\/[^\s<>"]+|\bwww\.[^\s<>"]+|[a-z0-9.-]+/giu;
const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;
const PATH = /\/[^\s<>"]*/y;
/** A bare domain straight after one of these is part of something else, such as an email address. */
const GLUED = /[@\w.-]/;
/** Punctuation at the end of a link belongs to the sentence, not the link. */
const TRAILING = /[.,:;!?'")\]}>*]+$/;

export interface Span { start: number; end: number; text: string }

/** The longest start of a run of labels that is a domain with a common ending ("example.com"), or ''. */
function bareDomain(run: string): string {
  if (!run.includes('.') || run[0] === '.' || run[0] === '-') return '';
  const labels = run.split('.');
  let end = -1;
  for (let i = 0; i < labels.length; i++) {
    if (!LABEL.test(labels[i])) break;
    if (i >= 1 && TLD_SET.has(labels[i].toLowerCase())) end = i;
  }
  return end < 1 ? '' : labels.slice(0, end + 1).join('.');
}

export function findLinks(s: string): Span[] {
  const out: Span[] = [];
  URL_RE.lastIndex = 0;
  for (let m = URL_RE.exec(s); m; m = URL_RE.exec(s)) {
    const index = m.index;
    let text = m[0];
    if (!/^(?:https?:\/\/|www\.)/i.test(text)) {
      // (Checked here rather than with a lookbehind, which older Safari versions cannot read.)
      if (index > 0 && GLUED.test(s[index - 1])) continue;
      const host = bareDomain(text);
      if (!host) continue;
      text = host;
      if (host.length === m[0].length) {
        PATH.lastIndex = index + host.length;
        const path = PATH.exec(s)?.[0];
        if (path) { text += path; URL_RE.lastIndex = index + text.length; }
      }
    }
    // Keep a closing bracket that has its opening one inside the link (Wikipedia-style links).
    const trail = text.match(TRAILING)?.[0] ?? '';
    if (trail) {
      let keep = text.slice(0, text.length - trail.length);
      for (const ch of trail) {
        if (ch === ')' && (keep.match(/\(/g)?.length ?? 0) > (keep.match(/\)/g)?.length ?? 0)) keep += ch;
        else break;
      }
      text = keep;
    }
    if (text.replace(/^(?:https?:\/\/)?(?:www\.)?/i, '').length < 3) continue;
    out.push({ start: index, end: index + text.length, text });
  }
  return out;
}

/** True when the offset falls inside one of the links (sorted by start). A binary search, for long texts. */
function inLink(links: Span[], at: number): boolean {
  let lo = 0, hi = links.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (links[mid].end <= at) lo = mid + 1;
    else if (links[mid].start > at) hi = mid - 1;
    else return true;
  }
  return false;
}

const HASHTAG = /(^|[^\p{L}\p{N}_&/#＃])[#＃]([\p{L}\p{M}\p{N}_]*[\p{L}\p{M}][\p{L}\p{M}\p{N}_]*)/gu;
const MENTION = /(^|[^\p{L}\p{N}_@＠.])[@＠]([A-Za-z0-9_](?:[A-Za-z0-9_.]*[A-Za-z0-9_])?)(@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)?/gu;

/** Hashtags (#word with at least one letter), each as written. Tags inside links are not counted. */
export function findHashtags(s: string, links: Span[] = findLinks(s)): string[] {
  const out: string[] = [];
  for (const m of s.matchAll(HASHTAG)) {
    const at = m.index! + m[1].length;
    if (inLink(links, at)) continue;
    out.push(`#${m[2]}`);
  }
  return out;
}

/** Mentions: @name, or @name@server.social on Mastodon. Email addresses are not mentions. */
export function findMentions(s: string, links: Span[] = findLinks(s)): { text: string; start: number; end: number; local: string }[] {
  const out: { text: string; start: number; end: number; local: string }[] = [];
  for (const m of s.matchAll(MENTION)) {
    const start = m.index! + m[1].length;
    if (inLink(links, start)) continue;
    const text = s.slice(start, start + 1 + m[2].length + (m[3]?.length ?? 0));
    out.push({ text, start, end: start + text.length, local: `@${m[2]}` });
  }
  return out;
}

// ---------- the X (Twitter) count ----------

/** twitter-text v3: code points in these ranges weigh 1; everything else weighs 2. */
const LIGHT: [number, number][] = [[0, 4351], [8192, 8205], [8208, 8223], [8242, 8247]];
const weight = (cp: number) => (LIGHT.some(([a, b]) => cp >= a && cp <= b) ? 1 : 2);
const EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}|⃣/u;
export const LINK_LENGTH = 23;

/**
 * The weighted length X uses: every link counts as 23, every emoji as 2 whatever its length, and each other
 * code point as 1 or 2 by its range. The text is normalised (NFC) first, as X does.
 */
export function xLength(input: string): number {
  const s = input.normalize('NFC');
  const links = findLinks(s);
  let total = 0, at = 0;
  const rest = (from: number, to: number) => {
    for (const g of graphemes(s.slice(from, to))) {
      if (EMOJI.test(g)) { total += 2; continue; }
      for (const c of g) total += weight(c.codePointAt(0)!);
    }
  };
  for (const l of links) { rest(at, l.start); total += LINK_LENGTH; at = l.end; }
  rest(at, s.length);
  return total;
}

/** The X count without looking for emoji, for very long texts: each code point weighs 1 or 2. */
export function xLengthFast(s: string): number {
  const links = findLinks(s);
  let total = links.length * LINK_LENGTH, at = 0;
  const rest = (from: number, to: number) => { for (let i = from; i < to; i++) { const c = s.codePointAt(i)!; if (c > 0xffff) i++; total += weight(c); } };
  for (const l of links) { rest(at, l.start); at = l.end; }
  rest(at, s.length);
  return total;
}

/** Mastodon counts each link as 23 and a remote mention (@name@server) as just @name. */
export function mastodonLength(s: string): number {
  const links = findLinks(s);
  const mentions = findMentions(s, links).filter((m) => m.text !== m.local);
  const cuts = [...links.map((l) => ({ ...l, as: LINK_LENGTH })), ...mentions.map((m) => ({ ...m, as: countGraphemes(m.local) }))].sort((a, b) => a.start - b.start);
  let total = 0, at = 0;
  for (const c of cuts) { if (c.start < at) continue; total += countGraphemes(s.slice(at, c.start)) + c.as; at = c.end; }
  return total + countGraphemes(s.slice(at));
}

/** Code points, for texts too long to split into graphemes quickly. */
export function codePoints(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0xdc00 || c > 0xdfff || i === 0 || s.charCodeAt(i - 1) < 0xd800 || s.charCodeAt(i - 1) > 0xdbff) n++;
  }
  return n;
}
