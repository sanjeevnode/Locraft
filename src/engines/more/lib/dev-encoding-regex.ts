// The find-and-extract tools: escape, split, extract and replace with regular expressions.
// Pure functions. On the page they run in a worker (dev-encoding-regex-worker.ts), so a pattern that backtracks
// for ever can be stopped without freezing the tab; tests call them directly.
import type { TextResult } from '../../text';

const fmtN = (n: number) => n.toLocaleString('en-US');
type Message = NonNullable<TextResult['message']>;
const bad = (title: string, text?: string): TextResult => ({ message: { tone: 'danger', title, text } });

/** At most this many matches are listed, and at most this many counted. */
export const LIST_LIMIT = 10_000;
export const COUNT_LIMIT = 1_000_000;
export const SPLIT_LIMIT = 1_000_000;
/** A replacement result may not grow past this (in characters): $` and $' can multiply a text. */
export const OUTPUT_LIMIT = 20_000_000;

// ---------- compiling ----------

export type Compiled = { ok: true; re: RegExp } | { ok: false; title: string; text: string };
/** A RegExp from a pattern and the flags someone typed (unknown letters and repeats are dropped), plus `add`. */
export function compile(pattern: string, flags: string, add = ''): Compiled {
  const set = [...new Set((flags + add).replace(/[^dgimsuyv]/g, ''))].join('');
  try {
    return { ok: true, re: new RegExp(pattern, set) };
  } catch (e) {
    const msg = String((e as Error).message || e);
    const reason = msg.replace(/^Invalid regular expression: \/[\s\S]*\/[a-z]*: /, '').replace(/^Invalid flags supplied to RegExp constructor '([a-z]*)'$/, 'The flags $1 cannot be used together.');
    return { ok: false, title: 'This pattern is not valid', text: `${reason.charAt(0).toUpperCase()}${reason.slice(1)}${/[.!?]$/.test(reason) ? '' : '.'}` };
  }
}

/** Names of the capturing groups in order (null for unnamed ones). */
export function groupNames(source: string): (string | null)[] {
  const names: (string | null)[] = [];
  let inClass = false;
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (c === '\\') { i++; continue; }
    if (inClass) { if (c === ']') inClass = false; continue; }
    if (c === '[') { inClass = true; continue; }
    if (c !== '(') continue;
    if (source[i + 1] !== '?') { names.push(null); continue; }
    const m = /^\(\?<([^>=!][^>]*)>/.exec(source.slice(i, i + 200));
    if (m) names.push(m[1]);
  }
  return names;
}
/** How many capturing groups a RegExp has: an empty alternative always matches, so the result has every group. */
export const groupCount = (re: RegExp) => new RegExp(`${re.source}|`, re.flags.replace(/[gy]/g, '')).exec('')!.length - 1;

/**
 * A match on one line of a list, or in one table cell: tabs and line breaks written as \t, \r and \n. Backslashes stay
 * as they are, so a match such as C:\Users reads the same in the table, the list and the download.
 */
export const cell = (s: string) => s.replace(/\t/g, '\\t').replace(/\r/g, '\\r').replace(/\n/g, '\\n');
const oneLine = cell;

// ---------- Regex Escape ----------

/** Escapes . * + ? ^ $ { } ( ) | [ ] and \ so text matches literally (valid with and without the u flag). */
export const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A pattern as a JavaScript /…/ literal: slashes and line breaks escaped, so it fits on one line. */
export function asLiteral(pattern: string, flags = ''): string {
  const body = pattern.replace(/\\[\s\S]|\//g, (m) => (m === '/' ? '\\/' : m)).replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t')
    .replace(/\u{2028}/gu, '\\u2028').replace(/\u{2029}/gu, '\\u2029');
  return `/${body || '(?:)'}/${flags}`;
}
/** A pattern as `new RegExp("…", "flags")`, with the string quoted for JavaScript. */
export const asConstructor = (pattern: string, flags = '') => `new RegExp(${JSON.stringify(pattern)}${flags ? `, ${JSON.stringify(flags)}` : ''})`;

/** Each line escaped and joined with |, longest first so the longest alternative wins. Blank and repeated lines are skipped. */
export function escapeLines(text: string): { pattern: string; count: number } {
  const lines = [...new Set(text.replace(/\r\n?/g, '\n').split('\n').filter((l) => l !== ''))];
  lines.sort((a, b) => b.length - a.length);
  return { pattern: lines.map(escapeRegex).join('|'), count: lines.length };
}

// ---------- jobs ----------

export type SplitKeep = 'drop' | 'end' | 'own';
export type RegexJob =
  | { op: 'split'; input: string; pattern: string; flags: string; keep: SplitKeep; dropEmpty: boolean; trim: boolean }
  | { op: 'extract'; input: string; pattern: string; flags: string; as: 'auto' | 'lines' | 'table'; unique: boolean }
  | { op: 'replace'; input: string; find: string; replace: string; mode: 'text' | 'regex'; matchCase: boolean; whole: boolean };

export function runJob(job: RegexJob): TextResult {
  if (job.op === 'split') return split(job);
  if (job.op === 'extract') return extract(job);
  return replace(job);
}

function split(job: Extract<RegexJob, { op: 'split' }>): TextResult {
  const { input } = job;
  if (!input) return {};
  if (!job.pattern) return { message: { tone: 'info', title: 'Type a pattern to split on', text: 'For example \\s*,\\s* for commas, or \\n\\s*\\n for blank lines.' } };
  const c = compile(job.pattern, job.flags, 'g');
  if (!c.ok) return bad(c.title, c.text);
  const parts: string[] = [];
  let last = 0, splits = 0, capped = false;
  for (const m of input.matchAll(c.re)) {
    // As String.split does: an empty match where the last part ended, or at the very end, does not split.
    if (m[0] === '' && (m.index === last || m.index >= input.length)) continue;
    if (splits >= SPLIT_LIMIT) { capped = true; break; }
    const piece = input.slice(last, m.index);
    if (job.keep === 'end') parts.push(piece + m[0]);
    else { parts.push(piece); if (job.keep === 'own' && m[0]) parts.push(m[0]); }
    last = m.index + m[0].length;
    splits++;
  }
  parts.push(input.slice(last));
  let out = job.trim ? parts.map((p) => p.trim()) : parts;
  const before = out.length;
  if (job.dropEmpty) out = out.filter((p) => p !== '');
  const message: Message | undefined = capped
    ? { tone: 'warning', title: `Split at the first ${fmtN(SPLIT_LIMIT)} matches`, text: 'The rest of the text is in the last line.' }
    : splits === 0 ? { tone: 'info', title: 'The pattern does not match', text: 'The text stays in one piece.' } : undefined;
  return {
    stats: [['Parts', fmtN(out.length)], ['Splits', fmtN(splits)], ...(before !== out.length ? [['Empty dropped', fmtN(before - out.length)] as [string, string]] : [])],
    output: out.join('\n'), outputName: 'parts.txt', message,
  };
}

function extract(job: Extract<RegexJob, { op: 'extract' }>): TextResult {
  const { input } = job;
  if (!input) return {};
  if (!job.pattern) return { message: { tone: 'info', title: 'Type a pattern to find', text: 'For example \\d+ for numbers, or [\\w.+-]+@[\\w-]+\\.[\\w.]+ for email addresses.' } };
  const c = compile(job.pattern, job.flags, 'g');
  if (!c.ok) return bad(c.title, c.text);
  const re = c.re;
  const groups = groupCount(re);
  const names = groupNames(re.source);
  const header = Array.from({ length: groups }, (_, i) => (names.length === groups && names[i] ? names[i]! : `Group ${i + 1}`));
  const table = job.as === 'table' || (job.as === 'auto' && groups > 0);

  type Hit = { text: string; line: number; col: number; groups: string[] };
  const hits: Hit[] = [];
  const counts = new Map<string, { hit: Hit; n: number }>();
  let total = 0, countCapped = false, empty = 0;
  // Line numbers are counted as matches go by, so the whole scan stays one pass.
  let line = 1, lineStart = 0, nextBreak = input.indexOf('\n');
  for (const m of input.matchAll(re)) {
    if (m[0] === '') { if (++empty > COUNT_LIMIT) break; continue; }
    total++;
    while (nextBreak !== -1 && nextBreak < m.index) { line++; lineStart = nextBreak + 1; nextBreak = input.indexOf('\n', lineStart); }
    const take = () => ({ text: m[0], line, col: m.index - lineStart + 1, groups: m.slice(1).map((g) => g ?? '') });
    if (job.unique) {
      const key = table ? [m[0], ...m.slice(1).map((g) => g ?? '')].join('\u{0}') : m[0];
      const seen = counts.get(key);
      if (seen) seen.n++; else if (counts.size < COUNT_LIMIT) counts.set(key, { hit: take(), n: 1 });
    } else if (hits.length < LIST_LIMIT) hits.push(take());
    if (total >= COUNT_LIMIT) { countCapped = true; break; }
  }
  if (!total) {
    return { stats: [['Matches', '0']], message: { tone: 'info', title: empty ? 'The pattern only matches empty text here' : 'No matches', text: empty ? 'Empty matches are not listed. Use + instead of * to require at least one character.' : 'Check the pattern and the flags. Add i to ignore upper and lower case.' } };
  }
  const uniques = [...counts.values()];
  const listed = job.unique ? uniques.slice(0, LIST_LIMIT) : hits;
  const shownCount = job.unique ? uniques.length : total;
  let output: string;
  if (table) {
    const head = job.unique ? ['Match', ...header, 'Times'] : ['#', 'Line', 'Column', 'Match', ...header];
    const body = job.unique
      ? (listed as { hit: Hit; n: number }[]).map(({ hit, n }) => [cell(hit.text), ...hit.groups.map(cell), String(n)].join('\t'))
      : (listed as Hit[]).map((h, i) => [String(i + 1), String(h.line), String(h.col), cell(h.text), ...h.groups.map(cell)].join('\t'));
    output = [head.join('\t'), ...body].join('\n');
  } else {
    output = (job.unique ? (listed as { hit: Hit }[]).map(({ hit }) => hit.text) : (listed as Hit[]).map((h) => h.text)).map(oneLine).join('\n');
  }
  const more = countCapped ? `more than ${fmtN(COUNT_LIMIT)}` : fmtN(shownCount);
  const message: Message | undefined = shownCount > LIST_LIMIT || countCapped
    ? { tone: 'warning', title: `Listed the first ${fmtN(LIST_LIMIT)} of ${more} ${job.unique ? 'different matches' : 'matches'}`, text: 'The rest are left out. Make the pattern narrower to see them.' }
    : undefined;
  return {
    stats: [
      ['Matches', countCapped ? `${fmtN(COUNT_LIMIT)}+` : fmtN(total)],
      ...(job.unique ? [['Different', fmtN(uniques.length)] as [string, string]] : []),
      ...(groups ? [['Groups', fmtN(groups)] as [string, string]] : []),
    ],
    output, outputName: table ? 'matches.tsv' : 'matches.txt', message,
  };
}

type Piece = string | { ref: 'all' | 'before' | 'after' } | { group: number } | { name: string };
/** A replacement such as "$2, $1" or "$<last>" split into text and references once, for speed with many matches. */
export function parseTemplate(tpl: string, groups: number, named: boolean, escapes: boolean): Piece[] {
  const out: Piece[] = [];
  let text = '';
  const flush = () => { if (text) { out.push(text); text = ''; } };
  const re = /\$([$&`']|<([^>]*)>|(\d{1,2}))|\\([ntr\\])/g;
  let last = 0;
  for (const m of tpl.matchAll(re)) {
    text += tpl.slice(last, m.index);
    last = m.index + m[0].length;
    const [all, sym, name, num, esc] = m;
    if (esc !== undefined) { text += escapes ? ({ n: '\n', t: '\t', r: '\r', '\\': '\\' } as Record<string, string>)[esc] : all; continue; }
    if (sym === '$') { text += '$'; continue; }
    if (sym === '&' || sym === '`' || sym === "'") { flush(); out.push({ ref: sym === '&' ? 'all' : sym === '`' ? 'before' : 'after' }); continue; }
    if (name !== undefined) { if (named) { flush(); out.push({ name }); } else text += all; continue; }
    // $nn is a two-digit group when it exists, else a one-digit group followed by a digit; $0 is text.
    const two = Number(num);
    if (num.length === 2 && two >= 1 && two <= groups) { flush(); out.push({ group: two }); continue; }
    const one = Number(num[0]);
    if (one >= 1 && one <= groups) { flush(); out.push({ group: one }); text += num.slice(1); continue; }
    text += all;
  }
  text += tpl.slice(last);
  flush();
  return out;
}

function replace(job: Extract<RegexJob, { op: 'replace' }>): TextResult {
  const { input } = job;
  if (!input) return {};
  if (!job.find) return { message: { tone: 'info', title: 'Type what to find', text: job.mode === 'regex' ? 'Then what to put in its place. Use $1 or $<name> for groups, and \\n for a new line.' : 'Then what to put in its place.' } };
  const WORD = String.raw`[\p{L}\p{N}\p{M}_]`;
  let re: RegExp;
  const ci = job.matchCase ? '' : 'i';
  if (job.mode === 'text') {
    const src = escapeRegex(job.find);
    re = new RegExp(job.whole ? `(?<!${WORD})${src}(?!${WORD})` : src, `gu${ci}`);
  } else {
    // With the u flag first (letters beyond ASCII, whole words in any script); without it if the pattern needs that.
    const wrapped = job.whole ? `(?<!${WORD})(?:${job.find})(?!${WORD})` : job.find;
    const u = compile(wrapped, `gmu${ci}`);
    if (u.ok) re = u.re;
    else {
      const plain = compile(job.whole ? `\\b(?:${job.find})\\b` : job.find, `gm${ci}`);
      if (!plain.ok) return bad(plain.title, plain.text);
      re = plain.re;
    }
  }
  const groups = job.mode === 'regex' ? groupCount(re) : 0;
  const pieces: Piece[] = job.mode === 'regex' ? parseTemplate(job.replace, groups, groupNames(re.source).some(Boolean), true) : [job.replace];
  const literal = pieces.length <= 1 && typeof (pieces[0] ?? '') === 'string' ? (pieces[0] as string | undefined) ?? '' : null;
  const out: string[] = [];
  let last = 0, count = 0, size = 0;
  for (const m of input.matchAll(re)) {
    const before = input.slice(last, m.index);
    let rep: string;
    if (literal !== null) rep = literal;
    else {
      rep = '';
      for (const p of pieces) {
        if (typeof p === 'string') rep += p;
        else if ('ref' in p) rep += p.ref === 'all' ? m[0] : p.ref === 'before' ? input.slice(0, m.index) : input.slice(m.index + m[0].length);
        else if ('group' in p) rep += m[p.group] ?? '';
        else rep += m.groups?.[p.name] ?? '';
      }
    }
    size += before.length + rep.length;
    if (size > OUTPUT_LIMIT) return bad('The result would be too large', `It passes ${fmtN(OUTPUT_LIMIT / 1_000_000)} million characters. $\` and $' copy the text around every match, so use them on shorter texts.`);
    out.push(before, rep);
    last = m.index + m[0].length;
    count++;
  }
  out.push(input.slice(last));
  const hint = job.matchCase ? ' Check the spelling, or turn off Match case.' : job.whole ? ' Check the spelling, or turn off Whole words only.' : ' Check the spelling.';
  return {
    stats: [['Replacements', fmtN(count)]],
    output: out.join(''), outputName: 'replaced.txt',
    message: count ? undefined : { tone: 'info', title: 'Nothing found', text: `No match for ${job.mode === 'regex' ? 'this pattern' : `"${job.find.length > 40 ? `${job.find.slice(0, 40)}…` : job.find}"`}.${hint}` },
  };
}
