// Markdown helpers for the TOC generator, link extractor and formatter. Every function takes the marked
// module as an argument, so marked is loaded only when a Markdown tool runs (and tests pass it in directly).
import type { Token, Tokens } from 'marked';

export type MarkedModule = typeof import('marked');

/** Windows and old Mac line endings become \n, as marked does. */
export const normalize = (s: string) => s.replace(/\r\n?/g, '\n');

/** YAML front matter at the very top (--- … --- or …). It is not Markdown, so it is set aside. */
export function splitFrontMatter(s: string): { head: string; body: string } {
  const m = /^---[ \t]*\n(?:[^\n]*\n)*?(?:---|\.\.\.)[ \t]*(?:\n|$)/.exec(s);
  return m ? { head: m[0], body: s.slice(m[0].length) } : { head: '', body: s };
}

/** Offsets where each line starts, and a lookup from an offset to its line number (from 1). */
export function lineIndex(s: string): (offset: number) => number {
  const starts = [0];
  for (let i = s.indexOf('\n'); i !== -1; i = s.indexOf('\n', i + 1)) starts.push(i + 1);
  return (offset) => {
    let lo = 0, hi = starts.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= offset) lo = mid; else hi = mid - 1; }
    return lo + 1;
  };
}

const NAMED: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', copy: '©', reg: '®', trade: '™', hellip: '…', mdash: '—', ndash: '–',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', middot: '·', times: '×', divide: '÷', deg: '°', euro: '€', pound: '£', yen: '¥', cent: '¢',
  sect: '§', para: '¶', laquo: '«', raquo: '»', bull: '•', larr: '←', rarr: '→', uarr: '↑', darr: '↓', hearts: '♥', check: '✓',
};
/** Turns &amp;, &#169; and &#xA9; back into characters. Unknown names stay as written. */
export function decodeEntities(s: string): string {
  if (!s.includes('&')) return s;
  return s.replace(/&(#\d{1,7}|#x[\da-f]{1,6}|[a-z][a-z\d]{1,31});/gi, (m, e: string) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : '�';
    }
    return NAMED[e] ?? NAMED[e.toLowerCase()] ?? m;
  });
}

// ---------- GitHub-style heading anchors ----------

/**
 * GitHub's anchor for a heading (github-slugger): lower case, every character removed except letters, marks,
 * numbers, connector punctuation (such as _), hyphens and spaces, then each space becomes a hyphen.
 */
export const githubSlug = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, '').replace(/ /g, '-');

/** Numbers repeated anchors the way GitHub does: install, install-1, install-2. */
export class Slugger {
  private seen = new Map<string, number>();
  slug(text: string): string {
    const base = githubSlug(text);
    let result = base;
    while (this.seen.has(result)) {
      const n = this.seen.get(base)! + 1;
      this.seen.set(base, n);
      result = `${base}-${n}`;
    }
    this.seen.set(result, 0);
    return result;
  }
}

// ---------- reading inline tokens ----------

/** The text a reader sees (what GitHub builds the anchor from): no formatting, links as their text, no images. */
export function plainText(tokens: Token[] | undefined): string {
  let out = '';
  for (const t of tokens ?? []) {
    switch (t.type) {
      case 'text': out += t.tokens?.length ? plainText(t.tokens) : decodeEntities(t.text); break;
      case 'escape': out += t.text; break;
      case 'codespan': out += decodeEntities(t.text); break;
      case 'image': case 'html': case 'br': case 'checkbox': break;
      default: out += 'tokens' in t && t.tokens ? plainText(t.tokens) : 'text' in t && typeof t.text === 'string' ? decodeEntities(t.text) : '';
    }
  }
  return out;
}

/** Plain text that stays plain inside a Markdown link: brackets, backslashes and emphasis markers escaped. */
export const escapeInline = (s: string) => s
  .replace(/[\\[\]`<*]/g, '\\$&')
  .replace(/(^|[^\p{L}\p{N}\\])_|_(?=$|[^\p{L}\p{N}])/gu, (m, before: string | undefined) => (before !== undefined ? `${before}\\_` : '\\_'));

/** A heading's text for a table of contents: formatting dropped, inline code kept. */
function tocText(tokens: Token[] | undefined): string {
  let out = '';
  for (const t of tokens ?? []) {
    switch (t.type) {
      case 'text': out += t.tokens?.length ? tocText(t.tokens) : escapeInline(decodeEntities(t.text)); break;
      case 'escape': out += escapeInline(t.text); break;
      case 'codespan': out += t.raw; break;
      case 'image': case 'html': case 'br': case 'checkbox': break;
      default: out += 'tokens' in t && t.tokens ? tocText(t.tokens) : '';
    }
  }
  return out;
}

/** Visits every token, depth first, in document order: blocks, list items, inline tokens and table cells. */
export function walkTokens(tokens: Token[], visit: (t: Token, parents: Token[]) => void | 'skip', parents: Token[] = []): void {
  for (const t of tokens) {
    if (visit(t, parents) === 'skip') continue;
    const inner = [...(t.type === 'list' ? (t as Tokens.List).items : []), ...('tokens' in t && t.tokens ? t.tokens : [])];
    if (t.type === 'table') {
      const tb = t as Tokens.Table;
      for (const cell of [...tb.header, ...tb.rows.flat()]) inner.push(...cell.tokens);
    }
    if (inner.length) walkTokens(inner, visit, [...parents, t]);
  }
}

// ---------- table of contents ----------

export interface Heading {
  depth: number;
  /** What a reader sees. */
  text: string;
  /** The text for a list item, with Markdown characters escaped. */
  md: string;
  slug: string;
  /** True when an earlier heading had the same anchor, so this one got -1, -2… */
  repeated: boolean;
}

/** Every heading in the document, with the anchor GitHub gives it. Front matter is skipped. */
export function headingsOf(src: string, m: MarkedModule): Heading[] {
  return headingsIn(m.Lexer.lex(splitFrontMatter(normalize(src)).body));
}

/** The headings in tokens already lexed, so a long document is lexed once. */
export function headingsIn(tokens: Token[]): Heading[] {
  const slugger = new Slugger();
  const out: Heading[] = [];
  walkTokens(tokens, (t) => {
    if (t.type !== 'heading') return undefined;
    const h = t as Tokens.Heading;
    const plain = plainText(h.tokens).trim();
    const slug = slugger.slug(plain);
    out.push({ depth: h.depth, text: plain.replace(/\s+/g, ' '), md: tocText(h.tokens).replace(/\s+/g, ' ').trim(), slug, repeated: slug !== githubSlug(plain) });
    return 'skip';
  });
  return out;
}

export interface TocOptions { min: number; max: number; numbered: boolean; links: boolean }

/** A nested list of the headings between two levels. A skipped level nests one step, never more. */
export function buildToc(headings: Heading[], o: TocOptions): { text: string; listed: number } {
  const lo = Math.min(o.min, o.max), hi = Math.max(o.min, o.max);
  const list = headings.filter((h) => h.depth >= lo && h.depth <= hi && h.text);
  const stack: { depth: number; indent: string; count: number }[] = [];
  let rootCount = 0;
  const lines = list.map((h) => {
    while (stack.length && stack[stack.length - 1].depth >= h.depth) stack.pop();
    const parent = stack[stack.length - 1];
    const indent = parent ? parent.indent : '';
    const n = parent ? ++parent.count : ++rootCount;
    const marker = o.numbered ? `${n}.` : '-';
    stack.push({ depth: h.depth, indent: indent + ' '.repeat(marker.length + 1), count: 0 });
    return `${indent}${marker} ${o.links ? `[${h.md}](#${h.slug})` : h.md}`;
  });
  return { text: lines.join('\n'), listed: lines.length };
}

const TOC_START = /^\s{0,3}<!--\s*toc\s*-->\s*$/i;
const TOC_END = /^\s{0,3}<!--\s*(?:tocstop|\/toc)\s*-->\s*$/i;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;

/** Line numbers (from 0) of lines outside fenced code blocks. */
function linesOutsideFences(lines: string[]): boolean[] {
  const out: boolean[] = [];
  let fence: string | null = null;
  for (const l of lines) {
    const f = FENCE.exec(l)?.[1];
    if (fence) {
      out.push(false);
      if (f && f[0] === fence[0] && f.length >= fence.length && /^ {0,3}[`~]+\s*$/.test(l)) fence = null;
    } else if (f) { out.push(false); fence = f; } else out.push(true);
  }
  return out;
}

/**
 * Puts the table of contents under a <!-- toc --> line. If a <!-- tocstop --> line follows, the old list
 * between them is replaced, so running it again updates the document.
 */
export function insertToc(src: string, toc: string): { text: string; found: boolean; replaced: boolean } {
  const lines = normalize(src).split('\n');
  const outside = linesOutsideFences(lines);
  const start = lines.findIndex((l, i) => outside[i] && TOC_START.test(l));
  if (start < 0) return { text: lines.join('\n'), found: false, replaced: false };
  const end = lines.findIndex((l, i) => i > start && outside[i] && TOC_END.test(l));
  const block = ['', ...(toc ? [toc, ''] : [])];
  if (end > start) return { text: [...lines.slice(0, start + 1), ...block, ...lines.slice(end)].join('\n'), found: true, replaced: true };
  return { text: [...lines.slice(0, start + 1), ...block, '<!-- tocstop -->', ...lines.slice(start + 1)].join('\n'), found: true, replaced: false };
}

// ---------- links ----------

export type LinkKind = 'Link' | 'Reference link' | 'Image' | 'Reference image' | 'Autolink' | 'Bare URL' | 'Email' | 'Definition' | 'HTML link' | 'HTML image' | 'Broken reference';
export interface FoundLink { text: string; url: string; kind: LinkKind; line: number }
export interface Problem { line: number; text: string }
export interface LinkReport { items: FoundLink[]; problems: Problem[]; unused: Problem[] }

/** Reference labels match without regard to case or repeated spaces. */
export const normLabel = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();

const HTML_ATTR = /<(a|img)\b[^>]*?\s(href|src)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"']+))/gi;
const HTML_IDS = /\s(?:id|name)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"']+))/gi;
const REF_RAW = /^!?\[((?:[^\[\]\\]|\\.|\[(?:[^\[\]\\]|\\.)*\])*)\](?:\[((?:[^\[\]\\]|\\.)*)\])?$/s;
const FULL_REF = /(!?)\[((?:[^\[\]\\\n]|\\.)+)\]\[((?:[^\[\]\\\n]|\\.)*)\]/g;

/**
 * Every link, image and reference definition, with its line. Also finds references with no definition,
 * links to headings that do not exist, and definitions nothing uses. Links are not opened.
 */
export function extractLinks(src: string, m: MarkedModule): LinkReport {
  const text = normalize(src);
  const { head, body } = splitFrontMatter(text);
  const tokens = m.Lexer.lex(body);
  const defined = new Set(Object.keys(tokens.links ?? {}).map(normLabel));
  const lineOf = lineIndex(text);
  const items: FoundLink[] = [];
  const problems: Problem[] = [];
  const used = new Set<string>();
  const defs: { label: string; line: number }[] = [];

  // Anchors that exist: heading slugs, plus id and name attributes written in HTML.
  const anchors = new Set(headingsIn(tokens).map((h) => h.slug));
  walkTokens(tokens, (t) => {
    if (t.type === 'html') for (const a of t.raw.matchAll(HTML_IDS)) anchors.add(a[1] ?? a[2] ?? a[3]);
  });

  let base = head.length;
  for (const top of tokens) {
    const start = base;
    base += top.raw.length;
    let cursor = 0;
    /** Where a token's raw text sits: the next match in the top-level block, never before the last one found. */
    const at = (raw: string, leaf: boolean): number => {
      const i = top.raw.indexOf(raw, cursor);
      if (i < 0) return start + cursor;
      cursor = i + (leaf ? raw.length : 1);
      return start + i;
    };
    walkTokens([top], (t) => {
      switch (t.type) {
        case 'link': {
          const l = t as Tokens.Link;
          const line = lineOf(at(l.raw, false));
          const mail = l.href.startsWith('mailto:');
          const kind: LinkKind = l.raw.startsWith('<') ? (mail ? 'Email' : 'Autolink')
            : l.raw.startsWith('[') ? (l.raw.endsWith(']') ? 'Reference link' : 'Link')
            : mail ? 'Email' : 'Bare URL';
          if (kind === 'Reference link') used.add(refLabel(l.raw));
          const label = plainText(l.tokens).replace(/\s+/g, ' ').trim();
          items.push({ text: label, url: l.href, kind, line });
          if (!l.href && kind === 'Link') problems.push({ line, text: `[${label}]() has an empty address.` });
          else if (l.href.startsWith('#') && l.href.length > 1) {
            let frag = l.href.slice(1);
            try { frag = decodeURIComponent(frag); } catch { /* keep as written */ }
            if (!anchors.has(frag) && !anchors.has(frag.toLowerCase())) problems.push({ line, text: `${l.href} matches no heading in this document.` });
          }
          return undefined;
        }
        case 'image': {
          const im = t as Tokens.Image;
          const line = lineOf(at(im.raw, true));
          const ref = im.raw.endsWith(']');
          if (ref) used.add(refLabel(im.raw));
          items.push({ text: im.text, url: im.href, kind: ref ? 'Reference image' : 'Image', line });
          return 'skip';
        }
        case 'def': {
          const d = t as Tokens.Def;
          const line = lineOf(at(d.raw.trimEnd(), true));
          defs.push({ label: d.tag, line });
          items.push({ text: `[${d.tag}]`, url: d.href, kind: 'Definition', line });
          return undefined;
        }
        case 'html': {
          const off = at(t.raw, true);
          for (const a of t.raw.matchAll(HTML_ATTR)) {
            const url = decodeEntities(a[3] ?? a[4] ?? a[5] ?? '');
            items.push({ text: '', url, kind: a[1].toLowerCase() === 'a' ? 'HTML link' : 'HTML image', line: lineOf(off + a.index!) });
          }
          return undefined;
        }
        case 'codespan': case 'escape': case 'br': at(t.raw, true); return undefined;
        case 'code': return 'skip';
        case 'text': {
          if (t.tokens?.length) return undefined;
          const off = at(t.raw, true);
          for (const r of t.raw.matchAll(FULL_REF)) {
            const label = normLabel(r[3] || r[2]);
            if (defined.has(label)) continue;
            const line = lineOf(off + r.index!);
            items.push({ text: r[2], url: '', kind: 'Broken reference', line });
            problems.push({ line, text: `${r[0]} points to [${r[3] || r[2]}], which is not defined.` });
          }
          return undefined;
        }
        default: return undefined;
      }
    });
  }
  const unused = defs.filter((d) => !used.has(normLabel(d.label))).map((d) => ({ line: d.line, text: `[${d.label}]` }));
  return { items, problems, unused };
}

/** The label a reference link uses: [text][label], [text][] (the text) or [text] (the text). */
function refLabel(raw: string): string {
  const r = REF_RAW.exec(raw);
  return r ? normLabel(r[2] || r[1]) : '';
}

// ---------- formatter ----------

export interface FormatOptions {
  bullet: '-' | '*' | '+';
  em: '_' | '*';
  strong: '**' | '__';
  numbers: 'count' | 'same' | 'keep';
  wrap: 'keep' | 'unwrap' | 'wrap';
  width: number;
  breaks: 'backslash' | 'spaces';
}
export const DEFAULT_FORMAT: FormatOptions = { bullet: '-', em: '_', strong: '**', numbers: 'count', wrap: 'keep', width: 80, breaks: 'backslash' };

export type ChangeKind = 'headings' | 'bullets' | 'numbers' | 'emphasis' | 'breaks' | 'trailing' | 'rules' | 'wrapped';
export interface FormatResult {
  text: string;
  changes: Record<ChangeKind, number>;
  /** Top-level blocks left as written, because changing them would have changed how they look. */
  kept: number;
  /** False when even block by block the result rendered differently, so the input came back unchanged. */
  safe: boolean;
}

interface Ctx { o: FormatOptions; m: MarkedModule; changes: Record<ChangeKind, number> }
interface Env { tight: boolean; width: number }

/** HTML compared without its spacing, so a re-wrapped paragraph counts as the same. */
export function sameHtml(a: string, b: string): boolean {
  // Spaces at the start or end of a block are never shown, so they do not count; spaces beside inline tags do.
  const squash = (h: string) => h
    .replace(/\s+(<\/(?:p|li|h[1-6]|td|th|blockquote|ul|ol|table|thead|tbody|tr|div|br)>|<br>)/g, '$1')
    .replace(/(<(?:p|li|h[1-6]|td|th|blockquote|ul|ol|table|thead|tbody|tr|div)(?:\s[^>]*)?>|<br>)\s+/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  return squash(a) === squash(b);
}
const render = (m: MarkedModule, src: string) => m.marked.parse(src, { gfm: true, async: false });

/**
 * Rewrites emphasis markers (*a* to _a_, __b__ to **b**) by rebuilding the inline tokens from their source.
 * Returns the text unchanged when the tokens do not add up to the source.
 */
function rewriteEmphasis(text: string, ctx: Ctx): string {
  const tokens = ctx.m.Lexer.lexInline(text);
  if (tokens.map((t) => t.raw).join('') !== text) return text;
  let n = 0;
  const build = (ts: Token[]): string | null => {
    let out = '';
    for (const t of ts) {
      if ((t.type === 'em' || t.type === 'strong') && t.tokens) {
        const inner = build(t.tokens);
        const innerRaw = t.tokens.map((x) => x.raw).join('');
        const d = (t.raw.length - innerRaw.length) / 2;
        const open = t.raw.slice(0, d), close = t.raw.slice(t.raw.length - d);
        if (inner === null || d < 1 || open !== close || t.raw.slice(d, t.raw.length - d) !== innerRaw || !/^(\*+|_+)$/.test(open)) return null;
        const want = t.type === 'em' && d === 1 ? ctx.o.em : t.type === 'strong' && d === 2 ? ctx.o.strong : open;
        if (want !== open) n++;
        out += want + inner + want;
      } else out += t.raw;
    }
    return out;
  };
  const next = build(tokens);
  if (next === null || next === text) return text;
  // Only keep the change if it renders the same: "snake*case*word" cannot become "snake_case_word".
  if (!sameHtml(ctx.m.marked.parseInline(text, { gfm: true, async: false }), ctx.m.marked.parseInline(next, { gfm: true, async: false }))) return text;
  ctx.changes.emphasis += n;
  return next;
}

/** Atoms a line may break between: words, with code spans and HTML tags kept whole. */
function atoms(s: string): string[] {
  const out: string[] = [];
  let cur = '';
  for (let i = 0; i < s.length;) {
    const c = s[i];
    if (c === '`') {
      const run = /^`+/.exec(s.slice(i))![0];
      const close = s.indexOf(run, i + run.length);
      if (close > 0) { cur += s.slice(i, close + run.length); i = close + run.length; continue; }
      cur += run; i += run.length; continue;
    }
    if (c === '<') {
      const end = s.indexOf('>', i);
      if (end > 0 && /^<\/?[A-Za-z][^<>]*>$/.test(s.slice(i, end + 1))) { cur += s.slice(i, end + 1); i = end + 1; continue; }
    }
    if (c === '\\' && i + 1 < s.length) { cur += s.slice(i, i + 2); i += 2; continue; }
    if (c === ' ' || c === '\t') { if (cur) out.push(cur); cur = ''; i++; continue; }
    cur += c; i++;
  }
  if (cur) out.push(cur);
  return out;
}

/** A line starting with this word could be read as a new block (a list, heading, quote, fence or table). */
const STARTS_BLOCK = /^(?:[-+*]|#{1,6}|\d{1,9}[.)]|=+|-+|_+|\*+|>.*|`{3,}.*|~{3,}.*|\|.*|<.*)$/;

function wrapWords(words: string[], width: number): string[] {
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    if (!cur) { cur = w; continue; }
    if (cur.length + 1 + w.length <= width || STARTS_BLOCK.test(w)) cur += ` ${w}`;
    else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  return lines;
}

/** A paragraph: emphasis markers, hard line breaks, trailing spaces and wrapping. */
function formatParagraph(text: string, ctx: Ctx, env: Env): string {
  const src = rewriteEmphasis(text, ctx);
  const raw = src.split('\n');
  // Each segment ends at a hard line break (two or more spaces, or a backslash, at the end of a line).
  const segs: { lines: string[]; hard: false | 'backslash' | 'spaces' }[] = [{ lines: [], hard: false }];
  // An odd number of backslashes at the end of the text: the last one escapes what follows it.
  const oddSlash = (s: string) => /(?:^|[^\\])(?:\\\\)*\\$/.test(s);
  raw.forEach((line, i) => {
    const last = i === raw.length - 1;
    const trimmed = line.replace(/^[ \t]+/, '');
    const spaces = /[ \t]+$/.exec(trimmed)?.[0] ?? '';
    let l = trimmed.slice(0, trimmed.length - spaces.length);
    const hardSpaces = !last && / {2,}$/.test(trimmed);
    const hardSlash = !last && !spaces && oddSlash(l);
    const seg = segs[segs.length - 1];
    if (!hardSpaces && spaces && !last && oddSlash(l)) {
      // "text\ " keeps its space: without it the backslash would become a line break.
      seg.lines.push(trimmed);
      return;
    }
    if (spaces && !hardSpaces) ctx.changes.trailing++;
    if (hardSlash) l = l.slice(0, -1);
    seg.lines.push(l);
    if (hardSpaces || hardSlash) {
      // A line already ending in a backslash can only break with spaces.
      seg.hard = hardSpaces && oddSlash(l) ? 'spaces' : ctx.o.breaks;
      if ((hardSpaces && seg.hard === 'backslash') || (hardSlash && seg.hard === 'spaces') || (hardSpaces && seg.hard === 'spaces' && spaces !== '  ')) ctx.changes.breaks++;
      segs.push({ lines: [], hard: false });
    }
  });
  const width = Math.max(20, env.width);
  const out: string[] = [];
  for (const seg of segs) {
    if (!seg.lines.length) continue;
    let lines = seg.lines;
    if (ctx.o.wrap !== 'keep') {
      const joined = lines.join(' ');
      lines = ctx.o.wrap === 'unwrap' ? [atoms(joined).join(' ')] : wrapWords(atoms(joined), width);
      if (lines.join('\n') !== seg.lines.join('\n')) ctx.changes.wrapped++;
    }
    if (seg.hard) lines[lines.length - 1] += seg.hard === 'backslash' ? '\\' : '  ';
    out.push(...lines);
  }
  return out.join('\n');
}

function formatHeading(t: Tokens.Heading, ctx: Ctx): string {
  let text = t.text.split('\n').map((l) => l.trim()).join(' ').trim();
  text = rewriteEmphasis(text, ctx);
  // A heading ending in " #" would lose its # as a closing sequence: escape it.
  if (/(^|\s)#+$/.test(text)) text = text.replace(/#$/, '\\#');
  const out = '#'.repeat(t.depth) + (text ? ` ${text}` : '');
  if (out !== t.raw.replace(/\n+$/, '')) ctx.changes.headings++;
  return out;
}

const trimNewlines = (s: string) => s.replace(/\n+$/, '');

/** A fenced code block with no closing fence runs to the end, including its blank lines: keep it all. */
function isOpenFence(raw: string): boolean {
  const lines = trimNewlines(raw).split('\n');
  const open = FENCE.exec(lines[0])?.[1];
  if (!open) return false;
  const last = lines[lines.length - 1];
  const close = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(last)?.[1];
  return lines.length < 2 || !close || close[0] !== open[0] || close.length < open.length;
}

interface Part { type: string; raw: string; out: string }

/** Formats the blocks of one container (the document, a quote or a list item). */
function formatParts(tokens: Token[], ctx: Ctx, env: Env): Part[] {
  const parts: Part[] = [];
  // The bullet of the list just before, if the block before was a bullet list.
  let prevBullet: string | null = null;
  // A task box in a tight list item is its own token: it goes in front of the text after it.
  let box = '';
  for (const t of tokens) {
    let out: string;
    switch (t.type) {
      case 'space': continue;
      case 'checkbox': box = (t as Tokens.Checkbox).checked ? '[x] ' : '[ ] '; continue;
      case 'paragraph': case 'text': out = formatParagraph(trimNewlines((t as Tokens.Paragraph).text), ctx, env); break;
      case 'heading': out = formatHeading(t as Tokens.Heading, ctx); break;
      case 'code': out = isOpenFence(t.raw) && (t as Tokens.Code).codeBlockStyle !== 'indented' ? t.raw : trimNewlines(t.raw); break;
      case 'hr': {
        const raw = t.raw.trim();
        // In a tight list item, "---" straight after text would turn the text into a heading.
        out = env.tight && parts.length ? raw : '---';
        if (out !== raw) ctx.changes.rules++;
        break;
      }
      case 'blockquote': {
        const inner = join(formatParts((t as Tokens.Blockquote).tokens, ctx, { tight: false, width: env.width - 2 }));
        out = inner.split('\n').map((l) => (l ? `> ${l}` : '>')).join('\n');
        break;
      }
      case 'list': {
        const [text, bullet] = formatList(t as Tokens.List, ctx, env, prevBullet);
        out = text;
        prevBullet = bullet;
        break;
      }
      default: out = trimNewlines(t.raw); // tables, HTML, definitions: exactly as written
    }
    parts.push({ type: t.type, raw: box + t.raw, out: box + out });
    box = '';
    if (t.type !== 'list') prevBullet = null;
  }
  if (box) parts.push({ type: 'checkbox', raw: box, out: box.trimEnd() });
  return parts;
}

/** Blocks are separated by one blank line; reference definitions stay together. */
function join(parts: Part[], tight = false): string {
  let out = '';
  parts.forEach((p, i) => {
    if (i) out += tight || (p.type === 'def' && parts[i - 1].type === 'def') ? '\n' : '\n\n';
    out += p.out;
  });
  return out;
}

/** The list as text, and its bullet (null for a numbered list) so the next list can differ from it. */
function formatList(list: Tokens.List, ctx: Ctx, env: Env, prevBullet: string | null): [string, string | null] {
  const start = typeof list.start === 'number' ? list.start : 1;
  // Two bullet lists in a row stay two lists only if their bullets differ.
  const bullet = prevBullet === ctx.o.bullet ? (ctx.o.bullet === '-' ? '*' : '-') : ctx.o.bullet;
  const items = list.items.map((item, i) => {
    const written = /^ *([-+*]|\d{1,9}[.)])/.exec(item.raw)?.[1] ?? '-';
    let marker: string;
    if (list.ordered) {
      const delim = written.slice(-1);
      const n = ctx.o.numbers === 'keep' ? Number(written.slice(0, -1)) : ctx.o.numbers === 'same' ? start : start + i;
      marker = `${n}${delim}`;
      if (marker !== written) ctx.changes.numbers++;
    } else {
      marker = bullet;
      if (marker !== written) ctx.changes.bullets++;
    }
    const pad = ' '.repeat(marker.length + 1);
    const body = join(formatParts(item.tokens, ctx, { tight: !list.loose, width: env.width - pad.length }), !list.loose);
    if (!body) return marker;
    const [first, ...rest] = body.split('\n');
    return [`${marker} ${first}`, ...rest.map((l) => (l ? pad + l : ''))].join('\n');
  });
  return [items.join(list.loose ? '\n\n' : '\n'), list.ordered ? null : bullet];
}

/**
 * Tidies Markdown: # headings, one bullet character, one style of emphasis, numbered lists counted, one blank
 * line around blocks, no trailing spaces, and optional wrapping. Code blocks, tables, HTML and reference
 * definitions are copied exactly. The result is rendered and compared with the input, and any top-level block
 * that would look different is left as it was.
 */
export function formatMarkdown(src: string, opts: Partial<FormatOptions>, m: MarkedModule): FormatResult {
  const o = { ...DEFAULT_FORMAT, ...opts };
  const changes: Record<ChangeKind, number> = { headings: 0, bullets: 0, numbers: 0, emphasis: 0, breaks: 0, trailing: 0, rules: 0, wrapped: 0 };
  const ctx: Ctx = { o, m, changes };
  const text = normalize(src);
  const { head, body } = splitFrontMatter(text);
  const tokens = m.Lexer.lex(body);
  const parts = formatParts(tokens, ctx, { tight: false, width: o.width });
  const finish = (ps: Part[]) => {
    const b = join(ps);
    return head + (b && !b.endsWith('\n') ? `${b}\n` : b);
  };
  const original = render(m, body);
  let out = finish(parts);
  if (sameHtml(original, render(m, splitFrontMatter(out).body))) return { text: out, changes, kept: 0, safe: true };

  // Something renders differently: check block by block, with the reference definitions in reach.
  const defs = parts.filter((p) => p.type === 'def').map((p) => p.out).join('\n');
  const withDefs = (s: string) => (defs ? `${s}\n\n${defs}` : s);
  let kept = 0;
  const fixed = parts.map((p) => {
    const raw = trimNewlines(p.raw);
    if (p.out === raw || sameHtml(render(m, withDefs(raw)), render(m, withDefs(p.out)))) return p;
    kept++;
    return { ...p, out: raw };
  });
  out = finish(fixed);
  if (sameHtml(original, render(m, splitFrontMatter(out).body))) return { text: out, changes, kept, safe: true };
  return { text, changes, kept: parts.length, safe: false };
}
