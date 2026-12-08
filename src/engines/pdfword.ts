// PDF to Word. pdf.js reads the text of each page with its position, size and font; the helpers
// below rebuild lines, paragraphs, headings and lists from that, and docx (MIT) writes the Word file.
// Only text comes across. pdf.js and docx load when a conversion starts, and nothing leaves the tab.
import type { PDFPageProxy } from 'pdfjs-dist';
import type { TextItem } from 'pdfjs-dist/types/src/display/api';
import { ToolError } from './errors';
import { MIME, type Progress } from './kit';
import { baseName } from '@/lib/format';

/** A piece of text on a page: points from the top-left corner, `y` is the baseline. */
export interface Bit { str: string; x: number; y: number; w: number; size: number; bold?: boolean; italic?: boolean; rtl?: boolean }
/** A stretch of text in one style. `br` marks a page break inside a paragraph. */
export interface Run { text: string; bold?: boolean; italic?: boolean; br?: boolean }
/** One line of text. `textX` is where the words start, after a list marker if there is one. */
export interface Line { text: string; runs: Run[]; x0: number; x1: number; y: number; size: number; textX: number }
export interface PageText { width: number; height: number; lines: Line[] }
export type Kind = 'h1' | 'h2' | 'body' | 'bullet' | 'bullet2' | 'number';
/** A paragraph from `page` to `endPage` (the same page unless it carries on over a page break). */
export interface Para { kind: Kind; runs: Run[]; page: number; endPage: number; size: number }

const NO_TEXT = 'This PDF has no text to copy. It may be a scan: run PDF OCR first, then try again.';

// ---------- fonts ----------

/** Bold and italic from a font name such as "ABCDEF+Calibri-BoldItalic", "MinionPro-It" or "CMBX10". */
export function fontStyle(name: string): { bold: boolean; italic: boolean } {
  const n = name.replace(/^[A-Z]{6}\+/, '');
  return {
    bold: /bold|black|heavy/i.test(n) || /-Medi(?:Ital)?$|^CMBX|^CMB\d/.test(n),
    italic: /italic|oblique/i.test(n) || /Ital$|[-_,](?:[A-Z][a-z]*)?It$|^CM(?:TI|SL|MI|BXTI)\d/.test(n),
  };
}

// ---------- lines ----------

const ASCENT = 0.8, DESCENT = 0.25;
const shown = (s: string) => s.trim().length > 0;
const half = (v: number) => Math.round(v * 2) / 2;
// Characters Word refuses inside its XML. With the u flag, only unpaired surrogates match the last range.
const BAD_XML = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u{FFFE}\u{FFFF}\u{D800}-\u{DFFF}]/gu;

const same = (a: Run, b: Run) => !!a.bold === !!b.bold && !!a.italic === !!b.italic;

function merge(runs: Run[]): Run[] {
  const out: Run[] = [];
  for (const r of runs) {
    const last = out[out.length - 1];
    if (r.br) out.push({ text: '', br: true });
    else if (!r.text) continue;
    else if (last && !last.br && same(last, r)) last.text += r.text;
    else out.push({ text: r.text, ...(r.bold ? { bold: true } : {}), ...(r.italic ? { italic: true } : {}) });
  }
  return out;
}

/** Merges runs of the same style, folds spaces (a tab stays a tab) and trims both ends. Spaces stay out of bold and italic. */
export function tidyRuns(runs: Run[]): Run[] {
  const out: Run[] = [];
  let afterSpace = true;
  for (const r of runs) {
    if (r.br) { out.push({ text: '', br: true }); afterSpace = true; continue; }
    let t = r.text.replace(BAD_XML, '').replace(/[^\S\t]+/g, ' ').replace(/ *\t[\t ]*/g, '\t');
    if (afterSpace) t = t.replace(/^[ \t]+/, '');
    if (!t) continue;
    afterSpace = /[ \t]$/.test(t);
    out.push({ ...r, text: t });
  }
  while (out.length) {
    const last = out[out.length - 1];
    last.text = last.text.replace(/[ \t]+$/, '');
    if (last.text && !last.br) break;
    out.pop();
  }
  const styled = (r: Run) => !r.br && (r.bold || r.italic);
  for (let i = 0; i + 1 < out.length; i++) {
    const a = out[i], b = out[i + 1];
    if (b.br || a.br) continue;
    if (styled(a) && !styled(b) && a.text.endsWith(' ')) { a.text = a.text.slice(0, -1); b.text = ` ${b.text}`; }
    else if (styled(b) && !styled(a) && b.text.startsWith(' ')) { b.text = b.text.slice(1); a.text += ' '; }
  }
  return merge(out);
}

export const textOf = (runs: Run[]) => runs.map((r) => r.text).join('');

const BULLET = /^([•◦▪▫●○■□‣⁃∙➢➤►▶✓✔❖◆◇\u{F000}-\u{F0FF}]|[-*–](?=\s))\s*(?=\S)/u;
const NUMBERED = /^(\(?(?:\d{1,3}|[a-z])\)|\d{1,3}\.(?!\d)|[a-z]\.)\s+(?=\S)/;

/** A bullet (•, ◦, -, *) or a number ("1.", "a)", "(2)") at the start of a line. */
export function listMarker(text: string): { length: number; kind: 'bullet' | 'bullet2' | 'number'; label: string } | null {
  let m = BULLET.exec(text);
  if (m) return { length: m[0].length, kind: /[◦○▫□]/.test(m[1]) ? 'bullet2' : 'bullet', label: m[1] };
  m = NUMBERED.exec(text);
  return m ? { length: m[0].length, kind: 'number', label: m[1] } : null;
}

/** Where the words start once the first `skip` visible characters (a list marker) are passed. */
function startAfter(frags: Bit[], skip: number): number {
  let need = skip;
  for (const f of frags) {
    let i = 0;
    while (i < f.str.length && need > 0) { if (shown(f.str[i])) need--; i++; }
    while (i < f.str.length && !shown(f.str[i])) i++;
    if (i < f.str.length) return f.x + (f.w * i) / f.str.length;
  }
  return frags[0].x;
}

function makeLine(group: Bit[]): Line | null {
  const visible = group.filter((b) => shown(b.str));
  if (!visible.length) return null;
  const chars = (list: Bit[]) => list.reduce((n, b) => n + b.str.trim().length, 0);
  const rtl = chars(visible.filter((b) => b.rtl)) > chars(visible) / 2;
  const frags = [...group].sort((a, b) => (rtl ? b.x - a.x : a.x - b.x));
  const runs: Run[] = [];
  const add = (text: string, b: Bit) => runs.push({ text, bold: b.bold, italic: b.italic });
  let last: Bit | null = null;
  let space = false;
  for (const b of frags) {
    if (!shown(b.str)) { space = true; continue; }
    if (last) {
      // The same text drawn again on top (fake bold, shadows) is kept once.
      if (b.str === last.str && Math.abs(b.x - last.x) < 0.3 * b.size) { runs[runs.length - 1].bold = true; continue; }
      const gap = rtl ? last.x - (b.x + b.w) : b.x - (last.x + last.w);
      const em = Math.max(b.size, last.size);
      if (gap > 2.5 * em) runs[runs.length - 1].text += '\t';
      else if (space || gap > 0.22 * em) runs[runs.length - 1].text += ' ';
    }
    add(b.str, b);
    last = b;
    space = false;
  }
  const tidy = tidyRuns(runs);
  if (!tidy.length) return null;
  const text = textOf(tidy);
  // Size and baseline come from the text that fills most of the line.
  const sizes = new Map<number, number>();
  for (const b of visible) sizes.set(half(b.size), (sizes.get(half(b.size)) ?? 0) + b.str.trim().length);
  const size = [...sizes].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0];
  const main = visible.reduce((a, b) => (b.str.trim().length > a.str.trim().length ? b : a));
  const x0 = Math.min(...visible.map((b) => b.x));
  const x1 = Math.max(...visible.map((b) => b.x + b.w));
  const marker = listMarker(text);
  const ordered = visible.slice().sort((a, b) => a.x - b.x);
  const textX = marker && !rtl ? startAfter(ordered, marker.label.length) : x0;
  return { text, runs: tidy, x0, x1, y: main.y, size, textX };
}

/**
 * Groups text pieces into lines, top to bottom. Pieces share a line when their heights overlap by
 * more than half, so superscripts stay with their line. Each line reads left to right, with a
 * space where the gap is wider than about a quarter of the font size, and a tab for wide gaps.
 */
export function groupLines(input: Bit[]): Line[] {
  const bits = input.filter((b) => b.str && b.size > 0 && Number.isFinite(b.x) && Number.isFinite(b.y)).sort((a, b) => a.y - b.y);
  const groups: Bit[][] = [];
  let band: { top: number; bottom: number; size: number } | null = null;
  for (const b of bits) {
    const top = b.y - ASCENT * b.size, bottom = b.y + DESCENT * b.size;
    if (band) {
      const overlap = Math.min(bottom, band.bottom) - Math.max(top, band.top);
      if (overlap > 0.5 * Math.min(bottom - top, band.bottom - band.top)) {
        groups[groups.length - 1].push(b);
        if (shown(b.str) && b.size > band.size) band = { top, bottom, size: b.size };
        continue;
      }
    }
    groups.push([b]);
    band = { top, bottom, size: b.size };
  }
  return groups.map(makeLine).filter((l): l is Line => l !== null);
}

// ---------- headers, footers and page numbers ----------

const PAGE_NUMBER = /^(?:[Pp]age\s+|[Pp]\.\s*)?[-–—|([]?\s*(?:\d{1,4}|[ivxlc]{1,7})\s*[-–—|)\]]?(?:\s*(?:of|\/)\s*\d{1,4})?$/;
export const isPageNumber = (text: string) => PAGE_NUMBER.test(text.trim());
const ZONE = 0.14;

/**
 * Drops page numbers and text repeated at the same place near the top or bottom of most pages
 * (running headers and footers). If that would leave nothing, the pages are kept as they are.
 */
export function dropHeadersFooters(pages: PageText[]): PageText[] {
  const where = (p: PageText, l: Line) => (l.y < p.height * ZONE ? l.y : l.y > p.height * (1 - ZONE) ? l.y - p.height : null);
  const norm = (t: string) => t.toLowerCase().replace(/\d+/g, '#').replace(/\s+/g, ' ').trim();
  const seen = new Map<string, { page: number; at: number }[]>();
  pages.forEach((p, i) => p.lines.forEach((l) => {
    const at = where(p, l);
    if (at === null) return;
    const key = norm(l.text);
    if (!seen.has(key)) seen.set(key, []);
    seen.get(key)!.push({ page: i, at });
  }));
  const withText = pages.filter((p) => p.lines.length).length;
  const need = Math.max(2, Math.ceil(withText / 2));
  const kept = pages.map((p) => ({
    ...p,
    lines: p.lines.filter((l, i) => {
      const at = where(p, l);
      if (at === null) return true;
      if (isPageNumber(l.text) && (i < 2 || i >= p.lines.length - 2)) return false;
      if (withText < 2) return true;
      const hits = new Set((seen.get(norm(l.text)) ?? []).filter((e) => Math.abs(e.at - at) <= 4).map((e) => e.page));
      return hits.size < need;
    }),
  }));
  return kept.some((p) => p.lines.length) ? kept : pages;
}

// ---------- paragraphs ----------

/** The size most of the text is set in, counted by characters. */
export function bodySize(lines: Line[]): number {
  const count = new Map<number, number>();
  for (const l of lines) count.set(half(l.size), (count.get(half(l.size)) ?? 0) + l.text.length);
  return [...count].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? 11;
}

/** The usual distance between baselines for each text size, from lines that follow each other. */
function lineGaps(pages: PageText[]) {
  const counts = new Map<number, Map<number, number>>();
  for (const p of pages) {
    for (let i = 1; i < p.lines.length; i++) {
      const a = p.lines[i - 1], b = p.lines[i];
      const gap = b.y - a.y;
      if (Math.abs(a.size - b.size) > 0.5 || gap < 0.8 * a.size || gap > 3 * a.size) continue;
      const bySize = counts.get(half(a.size)) ?? new Map<number, number>();
      bySize.set(half(gap), (bySize.get(half(gap)) ?? 0) + 1);
      counts.set(half(a.size), bySize);
    }
  }
  return (size: number) => {
    const bySize = counts.get(half(size));
    if (!bySize) return size * 1.25;
    return [...bySize].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
  };
}

const ENDS_SENTENCE = /[.!?:。！？]['"”’»)\]」』]*$/;
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}。、！？「」『』]/u;
// Dot leaders, as in a table of contents: such lines stand alone.
const LEADER = /(?:\.\s?){5,}|…{3,}|_{5,}/;
const isHeadingKind = (k: Kind) => k === 'h1' || k === 'h2';
// Body text keeps its size; a line mostly in a slightly smaller code font still belongs.
const sameSize = (a: number, b: number) => Math.abs(a - b) <= Math.max(0.5, 0.1 * Math.max(a, b));

/**
 * Joins the next line's runs onto a paragraph, mending words split with a hyphen at the line end.
 * With `pageBreak`, a page break goes between them, before any word cut in two.
 */
export function joinRuns(runs: Run[], next: Run[], pageBreak = false): Run[] {
  const out = runs.map((r) => ({ ...r }));
  let after = next.map((r) => ({ ...r }));
  const last = out[out.length - 1];
  if (!last) return tidyRuns(after);
  let glued = true;
  if (/\u00AD$/.test(last.text)) last.text = last.text.slice(0, -1);
  else if (/[\p{L}\p{N}][-\u2010]$/u.test(last.text)) {
    if (/\p{L}[-\u2010]$/u.test(last.text) && /^\p{Ll}/u.test(textOf(after))) last.text = last.text.slice(0, -1);
  } else {
    // Chinese and Japanese lines join without a space.
    if (!(CJK.test(last.text.slice(-1)) && CJK.test(textOf(after).charAt(0)))) last.text += ' ';
    glued = false;
  }
  if (!pageBreak) return tidyRuns([...out, ...after]);
  const cut = glued ? last.text.search(/\S+$/) : -1;
  if (cut > 0) { after = [{ ...last, text: last.text.slice(cut) }, ...after]; last.text = last.text.slice(0, cut); }
  return tidyRuns([...out, { text: '', br: true }, ...after]);
}

function dropChars(runs: Run[], count: number): Run[] {
  let left = count;
  const out: Run[] = [];
  for (const r of runs) {
    if (left >= r.text.length) { left -= r.text.length; continue; }
    out.push({ ...r, text: r.text.slice(left) });
    left = 0;
  }
  return out;
}

interface Open { kind: Kind; runs: Run[]; size: number; firstX: number; contX: number | null; last: Line; lines: number; maxX1: number }

/**
 * Turns the lines of every page into paragraphs, headings and list items. Lines join while the
 * gap below stays near the usual line spacing, the size stays the same and there is no indent.
 * Lines clearly larger than the body text, and short, become headings in two tiers.
 */
export function rebuild(input: PageText[], o: { pageBreaks: boolean }): Para[] {
  const pages = dropHeadersFooters(input);
  const all = pages.flatMap((p) => p.lines);
  if (!all.length) return [];
  const body = bodySize(all);
  const lead = lineGaps(pages);
  const headingSize = (l: Line) => l.size >= body * 1.15 && l.size - body >= 1 && l.text.length <= 120 && !l.text.includes('\t') && /[\p{L}\p{N}]/u.test(l.text);
  const top = all.reduce((m, l) => (headingSize(l) ? Math.max(m, l.size) : m), 0);
  const headingOf = (l: Line): Kind | null => (!headingSize(l) ? null : l.size >= body * 1.4 || l.size >= top - 0.5 ? 'h1' : 'h2');

  const out: Para[] = [];
  pages.forEach((p, page) => {
    const widths = p.lines.filter((l) => Math.abs(l.size - body) <= 0.5).map((l) => l.x1).sort((a, b) => a - b);
    const right = widths.length ? widths[Math.floor((widths.length - 1) * 0.9)] : p.width;
    let cur: Open | null = null;
    const flush = () => {
      if (!cur) return;
      // A long run of big text is an introduction or a pull quote, not a heading.
      const long = cur.lines > 3 || textOf(cur.runs).length > 250;
      out.push({ kind: isHeadingKind(cur.kind) && long ? 'body' : cur.kind, runs: cur.runs, page, endPage: page, size: cur.size });
      cur = null;
    };
    const joins = (c: Open, line: Line, kind: Kind) => {
      if (/\t/.test(line.text + c.last.text) || LEADER.test(line.text) || LEADER.test(c.last.text)) return false;
      const gap = line.y - c.last.y;
      if (isHeadingKind(c.kind)) return kind === c.kind && Math.abs(line.size - c.size) <= 0.5 && gap > 0.5 * line.size && gap <= 1.7 * line.size;
      if (kind !== 'body' || !sameSize(line.size, c.size)) return false;
      if (gap < 0.6 * line.size || gap > lead(c.size) * 1.3) return false;
      const tol = 0.8 * c.size;
      if (c.contX === null ? line.x0 > c.firstX + tol : Math.abs(line.x0 - c.contX) > tol) return false;
      // A short line closes its paragraph if it ends a sentence; a very short one always does
      // (list items drawn without a bullet character, addresses, lines of a form).
      const ref = c.lines > 1 ? c.maxX1 : right;
      const short = ref - c.last.x1, width = ref - c.last.x0;
      if (ENDS_SENTENCE.test(c.last.text) ? short > Math.max(4 * c.size, 0.15 * width) : short > Math.max(6 * c.size, 0.3 * width)) return false;
      // A bold label on a line of its own.
      if (c.runs.every((r) => r.bold) && !line.runs[0]?.bold) return false;
      return true;
    };
    for (const line of p.lines) {
      const heading = headingOf(line);
      let marker = heading ? null : listMarker(line.text);
      // "a." or "- " can also start a wrapped line inside a sentence: then it is not a list item.
      if (marker && (marker.kind === 'number' || /^[-*–]$/.test(marker.label)) && cur && !isHeadingKind(cur.kind) && joins(cur, line, 'body')) marker = null;
      const kind: Kind = heading ?? marker?.kind ?? 'body';
      if (cur && !marker && joins(cur, line, kind)) {
        cur.runs = joinRuns(cur.runs, line.runs);
        if (cur.contX === null) cur.contX = line.x0;
        cur.last = line;
        cur.lines++;
        cur.maxX1 = Math.max(cur.maxX1, line.x1);
        continue;
      }
      flush();
      let runs = line.runs.map((r) => ({ ...r }));
      if (marker) {
        runs = tidyRuns(dropChars(runs, marker.length));
        if (marker.kind === 'number') runs = tidyRuns([{ text: `${marker.label}\t`, bold: runs[0]?.bold, italic: runs[0]?.italic }, ...runs]);
      }
      cur = { kind, runs, size: line.size, firstX: line.x0, contX: marker ? line.textX : null, last: line, lines: 1, maxX1: line.x1 };
    }
    flush();
  });

  // A sentence cut by the end of a page carries on in the same paragraph, over a page break if asked.
  for (let i = out.length - 1; i > 0; i--) {
    const a = out[i - 1], b = out[i];
    if (a.endPage !== b.page && b.kind === 'body' && !isHeadingKind(a.kind) && sameSize(a.size, b.size)
      && !ENDS_SENTENCE.test(textOf(a.runs)) && /^\p{Ll}/u.test(textOf(b.runs))) {
      a.runs = joinRuns(a.runs, b.runs, o.pageBreaks);
      a.endPage = b.endPage;
      out.splice(i, 1);
    }
  }
  return out.filter((p) => p.runs.length);
}

// ---------- reading the PDF ----------

type PdfJs = typeof import('pdfjs-dist');
type PdfDoc = Awaited<ReturnType<PdfJs['getDocument']>['promise']>;
type Styles = Map<string, { bold: boolean; italic: boolean }>;

/** The font pdf.js loaded for a text piece. Fonts arrive once the page's drawing commands are read. */
function fontInfo(page: PDFPageProxy, id: string): Promise<{ name?: string; bold?: boolean; italic?: boolean } | null> {
  return new Promise((resolve) => {
    const done = (font: unknown) => { clearTimeout(timer); resolve(font && typeof font === 'object' ? font as { name?: string } : null); };
    const timer = setTimeout(done, 2000);
    try { page.commonObjs.get(id, done, () => done(null)); } catch { done(null); }
  });
}

/** The lines of one page. Fonts are looked up once per document, the first time they are used. */
async function readPage(pdfjs: PdfJs, doc: PdfDoc, n: number, styles: Styles): Promise<PageText> {
  const page = await doc.getPage(n);
  const viewport = page.getViewport({ scale: 1 });
  const items = (await page.getTextContent()).items.filter((it): it is TextItem => 'str' in it && it.str.length > 0);
  const unknown = [...new Set(items.map((it) => it.fontName))].filter((id) => !styles.has(id));
  if (unknown.length) {
    try { await page.getOperatorList(); } catch { /* unreadable drawing: the text stays plain */ }
    const fonts = await Promise.all(unknown.map((id) => fontInfo(page, id)));
    unknown.forEach((id, i) => {
      const f = fonts[i], s = fontStyle(f?.name ?? '');
      styles.set(id, { bold: s.bold || !!f?.bold, italic: s.italic || !!f?.italic });
    });
  }
  let placed = items.map((it) => pdfjs.Util.transform(viewport.transform, it.transform) as number[]);
  // A page drawn sideways (a wide table turned on a tall page) is turned so most of its text reads across.
  const turns = [0, 0, 0, 0];
  placed.forEach((t, i) => { turns[Math.round(Math.atan2(t[1], t[0]) / (Math.PI / 2)) & 3] += items[i].str.trim().length; });
  const turn = turns.indexOf(Math.max(...turns));
  let { width, height } = viewport;
  if (turn) {
    const a = -turn * (Math.PI / 2), cos = Math.round(Math.cos(a)), sin = Math.round(Math.sin(a));
    const corners = [[0, 0], [width, 0], [0, height], [width, height]].map(([x, y]) => [cos * x - sin * y, sin * x + cos * y]);
    const minX = Math.min(...corners.map((c) => c[0])), minY = Math.min(...corners.map((c) => c[1]));
    const turnBy = [cos, sin, -sin, cos, -minX, -minY];
    placed = placed.map((t) => pdfjs.Util.transform(turnBy, t) as number[]);
    if (turn % 2) [width, height] = [height, width];
  }
  const bits: Bit[] = [];
  items.forEach((it, i) => {
    const t = placed[i];
    const size = Math.hypot(t[2], t[3]), sx = Math.hypot(t[0], t[1]);
    // Text at another angle and tiny text (margin notes, watermarks, hidden marks) is left out.
    if (size < 1 || !sx || t[0] <= 0 || Math.abs(t[1]) > 0.08 * sx) return;
    const style = styles.get(it.fontName);
    bits.push({ str: it.str, x: t[4], y: t[5], w: it.width * viewport.scale, size, bold: style?.bold, italic: style?.italic, rtl: it.dir === 'rtl' });
  });
  page.cleanup();
  return { width, height, lines: groupLines(bits) };
}

async function readPages(file: File, progress: Progress): Promise<PageText[]> {
  const pdfjs = await import('pdfjs-dist');
  await import('./pdfjs'); // points pdf.js at Locraft's own worker, as for the other PDF tools
  const VENDOR = '/vendor/pdfjs/';
  const damaged = () => new ToolError('damaged_file', `“${file.name}” could not be read as a PDF. It may be damaged.`);
  let doc: PdfDoc;
  try {
    doc = await pdfjs.getDocument({
      data: new Uint8Array(await file.arrayBuffer()),
      standardFontDataUrl: `${VENDOR}standard_fonts/`,
      cMapUrl: `${VENDOR}cmaps/`,
      wasmUrl: `${VENDOR}wasm/`,
      iccUrl: `${VENDOR}iccs/`,
      enableScripting: false,
      // Font names tell bold and italic apart; pictures are skipped, since only text is kept.
      fontExtraProperties: true,
      maxImageSize: 0,
      verbosity: 0,
    } as Parameters<typeof pdfjs.getDocument>[0]).promise;
  } catch (e) {
    if ((e as Error)?.name === 'PasswordException') throw new ToolError('password_protected', `“${file.name}” is password-protected. Remove the password first, then try again.`);
    throw damaged();
  }
  const styles: Styles = new Map();
  const pages: PageText[] = [];
  let unreadable = 0;
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      // A page that cannot be read is left empty, so the rest still comes across.
      try { pages.push(await readPage(pdfjs, doc, n, styles)); } catch { unreadable++; pages.push({ width: 0, height: 0, lines: [] }); }
      progress(0.05 + (0.85 * n) / doc.numPages);
    }
  } finally {
    await doc.loadingTask.destroy();
  }
  if (unreadable && unreadable === pages.length) throw damaged();
  return pages;
}

// ---------- writing the .docx ----------

async function writeDocx(paras: Para[], o: { title: string; pageBreaks: boolean }): Promise<Blob> {
  const { Document, Packer, Paragraph, TextRun, Tab, PageBreak, HeadingLevel, LevelFormat, AlignmentType } = await import('docx');
  const runs = (list: Run[]) => list.map((r) => (r.br ? new PageBreak() : new TextRun({
    children: r.text.split('\t').flatMap((s, i) => (i ? [new Tab(), s] : [s])).filter((c) => c !== ''),
    bold: r.bold || undefined,
    italics: r.italic || undefined,
  })));
  const children = paras.map((p, i) => {
    const base = { children: runs(p.runs), pageBreakBefore: o.pageBreaks && i > 0 && p.page !== paras[i - 1].endPage ? true : undefined };
    switch (p.kind) {
      case 'h1': return new Paragraph({ ...base, heading: HeadingLevel.HEADING_1 });
      case 'h2': return new Paragraph({ ...base, heading: HeadingLevel.HEADING_2 });
      case 'bullet': case 'bullet2': return new Paragraph({ ...base, numbering: { reference: 'bullets', level: p.kind === 'bullet2' ? 1 : 0 } });
      case 'number': return new Paragraph({ ...base, style: 'ListParagraph', indent: { left: 720, hanging: 360 } });
      default: return new Paragraph(base);
    }
  });
  // The same fonts, sizes, heading styles and bullets as the other Word tools, with some space between paragraphs.
  const doc = new Document({
    creator: 'Locraft', title: o.title, description: 'Made with Locraft',
    styles: {
      default: {
        document: { run: { font: 'Calibri', size: 22 }, paragraph: { spacing: { after: 120 } } },
        heading1: { paragraph: { spacing: { before: 240, after: 120 }, keepNext: true } },
        heading2: { paragraph: { spacing: { before: 200, after: 80 }, keepNext: true } },
        listParagraph: { paragraph: { contextualSpacing: true } },
      },
    },
    numbering: {
      config: [{
        reference: 'bullets',
        levels: Array.from({ length: 3 }, (_, l) => ({ level: l, format: LevelFormat.BULLET, text: ['•', '◦', '▪'][l], alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 720 * (l + 1), hanging: 360 } } } })),
      }],
    },
    sections: [{ children }],
  });
  return new Blob([await Packer.toBlob(doc)], { type: MIME.docx });
}

/** Converts a PDF's text into a Word document. */
export async function pdfToDocx(file: File, o: { pageBreaks: boolean }, progress: Progress): Promise<Blob> {
  progress(0.02);
  const pages = await readPages(file, progress);
  if (!pages.some((p) => p.lines.some((l) => /[\p{L}\p{N}]/u.test(l.text)))) throw new ToolError('unsupported_format', NO_TEXT);
  const paras = rebuild(pages, o);
  if (!paras.length) throw new ToolError('unsupported_format', NO_TEXT);
  progress(0.93);
  const heading = paras.find((p) => p.kind === 'h1');
  const blob = await writeDocx(paras, { title: heading ? textOf(heading.runs).replace(/\t/g, ' ').slice(0, 200) : baseName(file.name), pageBreaks: o.pageBreaks });
  progress(1);
  return blob;
}
