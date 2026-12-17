// PDF to Word. pdf.js reads the text of each page with its position, size and font, the lines
// drawn on it and its pictures. The helpers below rebuild lines, paragraphs, headings and lists from
// the text, pdftable.ts finds the tables, and docx (MIT) writes the Word file. pdf.js and docx load
// when a conversion starts, and nothing leaves the tab.
import type { PDFPageProxy } from 'pdfjs-dist';
import type { TextItem } from 'pdfjs-dist/types/src/display/api';
import { ToolError } from './errors';
import { MIME, type Progress } from './kit';
import { latticeGrids, mergeRules, streamTables, type Drawing, type Edges, type Fill, type Grid, type Rule } from './pdftable';
import { baseName } from '@/lib/format';

/** A piece of text on a page: points from the top-left corner, `y` is the baseline. */
export interface Bit { str: string; x: number; y: number; w: number; size: number; bold?: boolean; italic?: boolean; rtl?: boolean }
/** A stretch of text in one style. `br` marks a page break inside a paragraph. */
export interface Run { text: string; bold?: boolean; italic?: boolean; br?: boolean }
/** One line of text. `textX` is where the words start, after a list marker if there is one. `bits` are its pieces, left to right, and `spaces` the blank pieces between them. */
export interface Line { text: string; runs: Run[]; x0: number; x1: number; y: number; size: number; textX: number; bits: Bit[]; spaces: Bit[] }
/** A picture on a page, already saved as PNG or JPG. `key` is the same for the same picture drawn again. */
export interface PageImage { x0: number; y0: number; x1: number; y1: number; data: Uint8Array; type: 'png' | 'jpg'; key: string }
/** A page: its lines of text outside any drawn table, the drawn tables, what else is drawn, and its pictures. */
export interface PageText { width: number; height: number; lines: Line[]; grids?: Grid[]; draw?: Drawing; images?: PageImage[] }
export type Kind = 'h1' | 'h2' | 'body' | 'bullet' | 'bullet2' | 'number';
export type Align = 'center' | 'right';
/** A paragraph from `page` to `endPage` (the same page unless it carries on over a page break). `carries` marks the first one of a further column. */
export interface Para { kind: Kind; runs: Run[]; page: number; endPage: number; size: number; align?: Align; top?: number; left?: number; indent?: number; carries?: boolean }
export interface Picture { kind: 'image'; page: number; endPage: number; width: number; height: number; data: Uint8Array; type: 'png' | 'jpg'; top?: number; left?: number; right?: number }
/** A table cell covering `cols` by `rows` of the grid, starting at column `c`. */
export interface Cell { c: number; cols: number; rows: number; blocks: (Para | Picture)[]; edges: Edges; fill?: string }
/** A table: `rows` lists, for each row, the cells that start in it. Widths and heights are in points. */
export interface TableBlock { kind: 'table'; page: number; endPage: number; x0: number; x1: number; widths: number[]; heights: number[]; rows: Cell[][]; top?: number }
export type Block = Para | TableBlock | Picture;
export const isPara = (b: Block): b is Para => b.kind !== 'table' && b.kind !== 'image';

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
  return { text, runs: tidy, x0, x1, y: main.y, size, textX, bits: ordered, spaces: group.filter((b) => !shown(b.str)) };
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

interface Open { kind: Kind; runs: Run[]; size: number; firstX: number; contX: number | null; last: Line; lines: number; maxX1: number; top: number; aligns: (Align | undefined)[] }
/** Where a run of lines sits: the edges its text keeps to, and how one of its lines is aligned. */
interface Box { right: number; cell?: boolean; alignOf?: (line: Line) => Align | undefined }

const percentile = (values: number[], f: number) => { const s = [...values].sort((a, b) => a - b); return s[Math.floor((s.length - 1) * f)]; };

/** The left edge most body text starts at, and the right edge full lines reach. */
function textEdges(lines: Line[], body: number): { left: number; right: number } | null {
  const main = lines.filter((l) => Math.abs(l.size - body) <= 0.5);
  if (!main.length) return null;
  const count = new Map<number, number>();
  for (const l of main) count.set(Math.round(l.x0), (count.get(Math.round(l.x0)) ?? 0) + l.text.length);
  return { left: [...count].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0], right: percentile(main.map((l) => l.x1), 0.9) };
}

/**
 * Turns the lines of every page into paragraphs, headings and list items, with the tables and
 * pictures between them where they stand on the page. Lines join while the gap below stays near
 * the usual line spacing, the size stays the same and there is no indent. Lines clearly larger
 * than the body text, and short, become headings in two tiers.
 */
export function rebuild(input: PageText[], o: { pageBreaks: boolean }): Block[] {
  const pages = dropHeadersFooters(input);
  const all = pages.flatMap((p) => p.lines);
  const body = all.length ? bodySize(all) : 11;
  const lead = lineGaps(pages);
  const headingSize = (l: Line) => l.size >= body * 1.15 && l.size - body >= 1 && l.text.length <= 120 && !l.text.includes('\t') && /[\p{L}\p{N}]/u.test(l.text);
  const top = all.reduce((m, l) => (headingSize(l) ? Math.max(m, l.size) : m), 0);
  const headingOf = (l: Line): Kind | null => (!headingSize(l) ? null : l.size >= body * 1.4 || l.size >= top - 0.5 ? 'h1' : 'h2');
  const edges = textEdges(all, body);

  /** Paragraphs from lines that follow each other down the page (or down a table cell). */
  const flow = (lines: Line[], page: number, box: Box): Para[] => {
    const out: Para[] = [];
    const right = box.right;
    let cur: Open | null = null;
    const flush = () => {
      if (!cur) return;
      // A long run of big text is an introduction or a pull quote, not a heading.
      const long = cur.lines > 3 || textOf(cur.runs).length > 250;
      const align = cur.aligns.every((a) => a && a === cur!.aligns[0]) ? cur.aligns[0] : undefined;
      out.push({ kind: isHeadingKind(cur.kind) && long ? 'body' : cur.kind, runs: cur.runs, page, endPage: page, size: cur.size, top: cur.top, left: cur.firstX, ...(align ? { align } : {}) });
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
    for (const line of lines) {
      const heading = box.cell ? null : headingOf(line);
      let marker = heading ? null : listMarker(line.text);
      // "a." or "- " can also start a wrapped line inside a sentence: then it is not a list item.
      if (marker && (marker.kind === 'number' || /^[-*–]$/.test(marker.label)) && cur && !isHeadingKind(cur.kind) && joins(cur, line, 'body')) marker = null;
      const kind: Kind = heading ?? marker?.kind ?? 'body';
      const align = marker ? undefined : box.alignOf?.(line);
      if (cur && !marker && joins(cur, line, kind)) {
        cur.runs = joinRuns(cur.runs, line.runs);
        if (cur.contX === null) cur.contX = line.x0;
        cur.last = line;
        cur.lines++;
        cur.maxX1 = Math.max(cur.maxX1, line.x1);
        cur.aligns.push(align);
        continue;
      }
      flush();
      let runs = line.runs.map((r) => ({ ...r }));
      if (marker) {
        runs = tidyRuns(dropChars(runs, marker.length));
        if (marker.kind === 'number') runs = tidyRuns([{ text: `${marker.label}\t`, bold: runs[0]?.bold, italic: runs[0]?.italic }, ...runs]);
      }
      cur = { kind, runs, size: line.size, firstX: line.x0, contX: marker ? line.textX : null, last: line, lines: 1, maxX1: line.x1, top: line.y - line.size, aligns: [align] };
    }
    flush();
    return out;
  };

  /** A table from a grid: each cell's text becomes paragraphs of its own. */
  const tableOf = (g: Grid, page: number, images: PageImage[]): TableBlock => {
    const C = g.xs.length - 1;
    const cells = g.slots.map((s) => ({ slot: s, lines: groupLines(s.bits) }));
    // The edges the text of each column keeps to, and how most of its lines sit between them.
    const cols = Array.from({ length: C }, (_, c) => {
      const own = cells.filter((k) => k.slot.c === c && k.slot.cols === 1).flatMap((k) => k.lines);
      if (!own.length) return null;
      const left = Math.min(...own.map((l) => l.x0)), right = Math.max(...own.map((l) => l.x1));
      const at = (l: Line) => ({ left: l.x0 - left <= 1.5, right: right - l.x1 <= 1.5, middle: Math.abs(l.x0 - left - (right - l.x1)) <= 2, in: l.x0 - left, room: right - left });
      const count = (side: 'left' | 'right' | 'middle') => own.filter((l) => at(l)[side]).length;
      const l = count('left'), r = count('right'), m = count('middle');
      // Lines that all reach both edges say nothing: then each cell is judged in its own box.
      const mode: 'left' | 'right' | 'middle' | null = own.length < 2 ? null : m > l && m > r ? 'middle' : l === r ? null : r > l ? 'right' : 'left';
      return { at, mode, left };
    });
    const rows: Cell[][] = Array.from({ length: g.ys.length - 1 }, () => []);
    for (const { slot, lines } of cells) {
      const x0 = g.xs[slot.c], x1 = g.xs[slot.c + slot.cols], w = x1 - x0;
      const col = slot.cols === 1 ? cols[slot.c] : null;
      const alignOf = (l: Line): Align | undefined => {
        const gl = l.x0 - x0, gr = x1 - l.x1;
        const side = col?.mode ? col.at(l) : null;
        // A line on the edge its column keeps to is set like the column.
        if (side && col!.mode && side[col!.mode]) return col!.mode === 'right' ? 'right' : col!.mode === 'middle' ? 'center' : undefined;
        if (g.boxed && Math.abs(gl - gr) <= Math.max(1.5, 0.05 * w) && gl >= 3) return 'center';
        if (side?.middle && !side.left && side.in > 4) return 'center';
        if (side?.right && !side.left && side.in > Math.max(6, 0.3 * side.room)) return 'right';
        return g.boxed && gr < gl - Math.max(6, 0.15 * w) && gr < 0.2 * w ? 'right' : undefined;
      };
      const blocks: (Para | Picture)[] = flow(lines, page, { right: g.boxed ? x1 - 3 : Math.max(...lines.map((l) => l.x1), x0), cell: true, alignOf });
      // Entries set in from the edge their column keeps to (the items under a group label) stay set in.
      if (col?.mode === 'left') for (const b of blocks) if (isPara(b) && !b.align && b.kind === 'body' && (b.left ?? 0) - col.left > 5) b.indent = b.left! - col.left;
      rows[slot.r].push({ c: slot.c, cols: slot.cols, rows: slot.rows, blocks, edges: slot.edges, ...(slot.fill ? { fill: slot.fill } : {}) });
    }
    // A picture inside the table goes into the cell it stands in.
    for (let i = images.length - 1; i >= 0; i--) {
      const m = images[i], cx = (m.x0 + m.x1) / 2, cy = (m.y0 + m.y1) / 2;
      if (cx < g.xs[0] || cx > g.xs[C] || cy < g.ys[0] || cy > g.ys[g.ys.length - 1]) continue;
      let cell: Cell | undefined;
      rows.forEach((row, r) => row.forEach((k) => { if (cx >= g.xs[k.c] && cx <= g.xs[k.c + k.cols] && cy >= g.ys[r] && cy <= g.ys[r + k.rows]) cell = k; }));
      if (!cell) continue;
      (cell as Cell).blocks.unshift(pictureOf(m, page));
      images.splice(i, 1);
    }
    const diffs = (v: number[]) => v.slice(1).map((x, i) => x - v[i]);
    return { kind: 'table', page, endPage: page, x0: g.xs[0], x1: g.xs[C], widths: diffs(g.xs), heights: diffs(g.ys), rows, top: g.ys[0] };
  };
  const pictureOf = (m: PageImage, page: number): Picture => ({ kind: 'image', page, endPage: page, width: m.x1 - m.x0, height: m.y1 - m.y0, data: m.data, type: m.type, top: m.y0 });

  const out: Block[] = [];
  pages.forEach((p, page) => {
    const widths = p.lines.filter((l) => Math.abs(l.size - body) <= 0.5).map((l) => l.x1);
    const right = widths.length ? percentile(widths, 0.9) : p.width;
    const left = edges?.left ?? 0, full = (edges?.right ?? right) - left;
    // A line with the same room on both sides is centred; a short one ending at the right edge is right-aligned.
    const alignOf = (l: Line): Align | undefined => {
      if (!edges) return undefined;
      const gl = l.x0 - left, gr = edges.right - l.x1;
      if (full >= 100 && gl > Math.max(8, 0.06 * full) && gr > 0.04 * full && Math.abs(gl - gr) <= Math.max(3, 0.025 * full)) return 'center';
      // A title is often centred on the page itself, whatever the text under it does.
      if (l.x0 - left > 0.08 * p.width && p.width - l.x1 > 0.08 * p.width && Math.abs((l.x0 + l.x1) / 2 - p.width / 2) <= 0.012 * p.width) return 'center';
      return full >= 100 && gr <= 2.5 && gr > -0.05 * full && gl >= 0.4 * full ? 'right' : undefined;
    };
    const images = [...(p.images ?? [])];
    let streams: ReturnType<typeof streamTables> = [];
    try { streams = streamTables(p.lines, p.draw); } catch { /* the page stays plain text */ }
    const taken = new Set(streams.filter((s) => s.grid).flatMap((s) => s.lines));
    // Text set in columns: the part of the page, above and below where it was found, in which no line runs across the gap between them.
    const regions = streams.filter((s) => s.columns).map((s) => {
      const xs = s.columns!.xs;
      const across = (l: Line) => xs.slice(1, -1).some((x) => l.x0 < x - 2 && l.x1 > x + 2);
      const mine = new Set(s.lines);
      let y0 = Math.min(...s.lines.map((l) => l.y - l.size)), y1 = Math.max(...s.lines.map((l) => l.y));
      const others = p.lines.filter((l) => !mine.has(l));
      for (const l of others.filter((k) => k.y <= y0).reverse()) { if (across(l) || taken.has(l)) break; y0 = Math.min(y0, l.y - l.size); }
      for (const l of others.filter((k) => k.y > y1)) { if (across(l) || taken.has(l)) break; y1 = l.y; }
      const lines = p.lines.filter((l) => !taken.has(l) && l.y - l.size >= y0 - 1 && l.y <= y1 + 1 && (mine.has(l) || !across(l)));
      const column = (x: number) => Math.max(0, xs.slice(1, -1).filter((k) => x >= k).length);
      // Sorts what stands in the columns: the first column from top to bottom, then the next.
      const key = (x: number, y: number) => y0 + (column(x) + (y - y0) / (y1 - y0 + 1)) * 1e-3;
      return { xs, y0, y1, lines, column, key };
    });
    for (const r of regions) for (const l of r.lines) taken.add(l);
    const items: Block[] = flow(p.lines.filter((l) => !taken.has(l)), page, { right, alignOf });
    for (const g of p.grids ?? []) items.push(tableOf(g, page, images));
    for (const s of streams) if (s.grid) items.push(tableOf(s.grid, page, images));
    for (const m of images) items.push({ ...pictureOf(m, page), left: m.x0, right: m.x1 } as Picture);
    for (const r of regions) {
      for (const b of items) {
        const x = b.kind === 'table' ? (b.x0 + b.x1) / 2 : b.kind === 'image' ? ((b.left ?? 0) + (b.right ?? 0)) / 2 : null;
        if (x !== null && (b.top ?? 0) >= r.y0 - 1 && (b.top ?? 0) <= r.y1) b.top = r.key(x, b.top ?? 0);
      }
      const bits = r.lines.flatMap((l) => [...l.bits, ...l.spaces]);
      for (let c = 0; c + 1 < r.xs.length; c++) {
        const lines = groupLines(bits.filter((b) => r.column(b.x + b.w / 2) === c));
        if (!lines.length) continue;
        flow(lines, page, { right: percentile(lines.map((l) => l.x1), 0.9) }).forEach((para, i) => items.push({ ...para, top: r.key(lines[0].x0, para.top ?? 0), ...(c && !i ? { carries: true } : {}) }));
      }
    }
    out.push(...items.map((b, i) => ({ b, i })).sort((a, b) => (a.b.top ?? 0) - (b.b.top ?? 0) || a.i - b.i).map((x) => x.b));
  });

  // A sentence cut by the end of a page or of a column carries on in the same paragraph, over a page break if asked.
  for (let i = out.length - 1; i > 0; i--) {
    const a = out[i - 1], b = out[i];
    if (!isPara(a) || !isPara(b)) continue;
    if ((a.endPage !== b.page || b.carries) && b.kind === 'body' && !isHeadingKind(a.kind) && sameSize(a.size, b.size)
      && !ENDS_SENTENCE.test(textOf(a.runs)) && /^\p{Ll}/u.test(textOf(b.runs))) {
      a.runs = joinRuns(a.runs, b.runs, o.pageBreaks && a.endPage !== b.page);
      a.endPage = b.endPage;
      out.splice(i, 1);
    }
  }
  // Without page breaks, a table that runs over a page end is one table again.
  if (!o.pageBreaks) {
    const text = (row: Cell[]) => row.map((c) => c.blocks.map((k) => (isPara(k) ? textOf(k.runs) : '')).join(' ')).join('|');
    for (let i = out.length - 1; i > 0; i--) {
      const a = out[i - 1], b = out[i];
      if (a.kind !== 'table' || b.kind !== 'table' || a.endPage === b.page) continue;
      if (a.widths.length !== b.widths.length || a.widths.some((w, k) => Math.abs(w - b.widths[k]) > 4)) continue;
      // The header row printed again at the top of the next page is left out.
      const again = b.rows.length > 1 && text(b.rows[0]) === text(a.rows[0]) && b.rows[0].every((c) => c.rows === 1) ? 1 : 0;
      a.rows.push(...b.rows.slice(again));
      a.heights.push(...b.heights.slice(again));
      a.endPage = b.endPage;
      out.splice(i, 1);
    }
  }
  return out.filter((p) => !isPara(p) || p.runs.length);
}

// ---------- reading the PDF ----------

type PdfJs = typeof import('pdfjs-dist');
type PdfDoc = Awaited<ReturnType<PdfJs['getDocument']>['promise']>;
type Styles = Map<string, { bold: boolean; italic: boolean; mono: boolean }>;
type Matrix = number[];
/** A picture as pdf.js hands it over: a bitmap in the browser, or raw pixels. */
export interface RawImage { width: number; height: number; bitmap?: ImageBitmap; data?: Uint8Array | Uint8ClampedArray; kind?: number }
/** Saves a picture as PNG or JPG, no larger than `maxSide` pixels on its longer side. */
export type Encoder = (img: RawImage, maxSide: number) => Promise<{ data: Uint8Array; type: 'png' | 'jpg' } | null>;
export interface ReadOptions { encode?: Encoder }

const MAX_RULES = 20000, MAX_FILLS = 4000, MAX_IMAGES = 400, MAX_IMAGE_BYTES = 60 * 1024 * 1024;

/** The font pdf.js loaded for a text piece. Fonts arrive once the page's drawing commands are read. */
function fontInfo(page: PDFPageProxy, id: string): Promise<{ name?: string; bold?: boolean; italic?: boolean; isMonospace?: boolean } | null> {
  return new Promise((resolve) => {
    const done = (font: unknown) => { clearTimeout(timer); resolve(font && typeof font === 'object' ? font as { name?: string } : null); };
    const timer = setTimeout(done, 2000);
    try { page.commonObjs.get(id, done, () => done(null)); } catch { done(null); }
  });
}

const mul = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];
const at = (m: Matrix, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

interface Placed { x0: number; y0: number; x1: number; y1: number; id?: string; inline?: RawImage }

/**
 * Walks a page's drawing commands for the straight lines, filled rectangles and pictures on it.
 * `base` turns PDF units into points from the top-left. Thin filled rectangles count as lines,
 * since that is how Word, Chrome and LaTeX draw table borders.
 */
export function readDrawing(OPS: Record<string, number>, fnArray: ArrayLike<number>, argsArray: ArrayLike<unknown>, base: Matrix): { draw: Drawing; placed: Placed[] } {
  const h: Rule[] = [], v: Rule[] = [], fills: Fill[] = [], placed: Placed[] = [];
  interface State { ctm: Matrix; fill: string | null; stroke: string | null }
  let state: State = { ctm: [1, 0, 0, 1, 0, 0], fill: '#000000', stroke: '#000000' };
  const stack: State[] = [];
  let annotation = 0;
  const strokes = new Set([OPS.stroke, OPS.closeStroke, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);
  const paints = new Set([OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);
  const closes = new Set([OPS.closeStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);
  const edge = (p: [number, number], q: [number, number], color: string) => {
    const dx = Math.abs(p[0] - q[0]), dy = Math.abs(p[1] - q[1]);
    if (dy <= 0.6 && dx >= 2) { if (h.length < MAX_RULES) h.push({ at: (p[1] + q[1]) / 2, a: Math.min(p[0], q[0]), b: Math.max(p[0], q[0]), color }); }
    else if (dx <= 0.6 && dy >= 2) { if (v.length < MAX_RULES) v.push({ at: (p[0] + q[0]) / 2, a: Math.min(p[1], q[1]), b: Math.max(p[1], q[1]), color }); }
  };
  const shape = (points: [number, number][], closed: boolean, op: number) => {
    if (points.length < 2) return;
    const m = mul(base, state.ctm);
    const pts = points.map(([x, y]) => at(m, x, y));
    if (strokes.has(op) && state.stroke) {
      for (let i = 1; i < pts.length; i++) edge(pts[i - 1], pts[i], state.stroke);
      if (closed || closes.has(op)) edge(pts[pts.length - 1], pts[0], state.stroke);
    }
    if (!paints.has(op) || !state.fill) return;
    const same = (p: [number, number], q: [number, number]) => Math.abs(p[0] - q[0]) < 0.01 && Math.abs(p[1] - q[1]) < 0.01;
    const ring = pts.length > 1 && same(pts[0], pts[pts.length - 1]) ? pts.slice(0, -1) : pts;
    if (ring.length !== 4) return;
    const x0 = Math.min(...ring.map((p) => p[0])), x1 = Math.max(...ring.map((p) => p[0]));
    const y0 = Math.min(...ring.map((p) => p[1])), y1 = Math.max(...ring.map((p) => p[1]));
    // Only rectangles with sides along the page.
    if (!ring.every((p) => (Math.abs(p[0] - x0) < 0.3 || Math.abs(p[0] - x1) < 0.3) && (Math.abs(p[1] - y0) < 0.3 || Math.abs(p[1] - y1) < 0.3))) return;
    const w = x1 - x0, t = y1 - y0;
    if (t <= 3.5 && w >= 2 && w > 2 * t) edge([x0, (y0 + y1) / 2], [x1, (y0 + y1) / 2], state.fill);
    else if (w <= 3.5 && t >= 2 && t > 2 * w) edge([(x0 + x1) / 2, y0], [(x0 + x1) / 2, y1], state.fill);
    else if (w >= 4 && t >= 4 && fills.length < MAX_FILLS) fills.push({ x0, y0, x1, y1, color: state.fill });
  };
  for (let i = 0; i < fnArray.length; i++) {
    const fn = fnArray[i], args = argsArray[i] as unknown[] | null;
    if (fn === OPS.beginAnnotation) { annotation++; continue; }
    if (fn === OPS.endAnnotation) { annotation = Math.max(0, annotation - 1); continue; }
    if (annotation) continue;
    switch (fn) {
      case OPS.save: stack.push({ ...state }); break;
      case OPS.restore: state = stack.pop() ?? state; break;
      case OPS.transform: state = { ...state, ctm: mul(state.ctm, args as Matrix) }; break;
      case OPS.paintFormXObjectBegin: stack.push({ ...state }); if (Array.isArray(args?.[0]) || ArrayBuffer.isView(args?.[0])) state = { ...state, ctm: mul(state.ctm, Array.from(args![0] as Matrix)) }; break;
      case OPS.paintFormXObjectEnd: state = stack.pop() ?? state; break;
      case OPS.setFillRGBColor: state = { ...state, fill: typeof args?.[0] === 'string' ? args[0] : null }; break;
      case OPS.setStrokeRGBColor: state = { ...state, stroke: typeof args?.[0] === 'string' ? args[0] : null }; break;
      case OPS.setFillTransparent: case OPS.setFillColorN: state = { ...state, fill: null }; break;
      case OPS.setStrokeTransparent: case OPS.setStrokeColorN: state = { ...state, stroke: null }; break;
      case OPS.constructPath: {
        const op = args?.[0] as number, data = (args?.[1] as (ArrayLike<number> | null)[] | undefined)?.[0];
        if (!data || (!strokes.has(op) && !paints.has(op))) break;
        // 0 move, 1 line, 2 curve (6 numbers), 3 quadratic curve (4), 4 close. A shape with a curve is left out.
        let pts: [number, number][] = [], curved = false, closed = false;
        const end = () => { if (!curved) shape(pts, closed, op); pts = []; curved = false; closed = false; };
        for (let k = 0; k < data.length;) {
          const c = data[k++];
          if (c === 0) { end(); pts.push([data[k++], data[k++]]); }
          else if (c === 1) pts.push([data[k++], data[k++]]);
          else if (c === 2) { curved = true; k += 6; }
          else if (c === 3) { curved = true; k += 4; }
          else if (c === 4) closed = true;
          else break;
        }
        end();
        break;
      }
      case OPS.paintImageXObject: case OPS.paintInlineImageXObject: {
        const m = mul(base, state.ctm);
        const corners = [at(m, 0, 0), at(m, 1, 0), at(m, 0, 1), at(m, 1, 1)];
        const box = { x0: Math.min(...corners.map((c) => c[0])), y0: Math.min(...corners.map((c) => c[1])), x1: Math.max(...corners.map((c) => c[0])), y1: Math.max(...corners.map((c) => c[1])) };
        if (placed.length >= MAX_IMAGES) break;
        if (typeof args?.[0] === 'string') placed.push({ ...box, id: args[0] });
        else if (args?.[0] && typeof args[0] === 'object') placed.push({ ...box, inline: args[0] as RawImage });
        break;
      }
      default: break;
    }
  }
  return { draw: { h, v, fills }, placed };
}

/** Text typed out with runs of spaces between columns, as one piece: each part gets its own place. */
function splitWide(bit: Bit, mono: boolean): Bit[] {
  if (!/\S(?:\s{3,}|\t+)\S/.test(bit.str)) return [bit];
  const weight = (s: string) => [...s].reduce((n, ch) => n + (/\s/.test(ch) && !mono ? 0.55 : 1), 0);
  const total = weight(bit.str) || 1;
  const out: Bit[] = [];
  let done = 0;
  for (const part of bit.str.split(/(\s{3,}|\t+)/)) {
    const w = weight(part);
    if (part.trim()) out.push({ ...bit, str: part, x: bit.x + (bit.w * done) / total, w: (bit.w * w) / total });
    done += w;
  }
  return out;
}

/** Splits a page's text between the tables drawn with lines and the lines of text around them. */
export function layoutPage(page: { width: number; height: number; bits: Bit[]; draw?: Drawing; images?: PageImage[] }): PageText {
  const draw: Drawing = { h: mergeRules(page.draw?.h ?? []), v: mergeRules(page.draw?.v ?? []), fills: page.draw?.fills ?? [] };
  const bits = page.bits.filter((b) => b.str && b.size > 0 && Number.isFinite(b.x) && Number.isFinite(b.y));
  let found: ReturnType<typeof latticeGrids> = { grids: [], rest: bits };
  try { found = latticeGrids(draw, bits, groupLines); } catch { /* the page stays plain text */ }
  return { width: page.width, height: page.height, lines: groupLines(found.rest), grids: found.grids, draw, images: page.images ?? [] };
}

/** One page: its text, tables and pictures. Fonts are looked up once per document, the first time they are used. */
async function readPage(pdfjs: PdfJs, doc: PdfDoc, n: number, styles: Styles, o: ReadOptions, budget: { bytes: number }): Promise<PageText> {
  const page = await doc.getPage(n);
  const viewport = page.getViewport({ scale: 1 });
  const items = (await page.getTextContent()).items.filter((it): it is TextItem => 'str' in it && it.str.length > 0);
  let ops: { fnArray: ArrayLike<number>; argsArray: ArrayLike<unknown> } | null = null;
  try { ops = await page.getOperatorList(); } catch { /* unreadable drawing: the text stays plain, without tables */ }
  const unknown = [...new Set(items.map((it) => it.fontName))].filter((id) => !styles.has(id));
  if (unknown.length) {
    const fonts = await Promise.all(unknown.map((id) => fontInfo(page, id)));
    unknown.forEach((id, i) => {
      const f = fonts[i], s = fontStyle(f?.name ?? '');
      styles.set(id, { bold: s.bold || !!f?.bold, italic: s.italic || !!f?.italic, mono: !!f?.isMonospace || /mono|courier|consol/i.test(f?.name ?? '') });
    });
  }
  let placed = items.map((it) => pdfjs.Util.transform(viewport.transform, it.transform) as number[]);
  // A page drawn sideways (a wide table turned on a tall page) is turned so most of its text reads across.
  const turns = [0, 0, 0, 0];
  placed.forEach((t, i) => { turns[Math.round(Math.atan2(t[1], t[0]) / (Math.PI / 2)) & 3] += items[i].str.trim().length; });
  const turn = turns.indexOf(Math.max(...turns));
  let { width, height } = viewport;
  let base = viewport.transform as Matrix;
  if (turn) {
    const a = -turn * (Math.PI / 2), cos = Math.round(Math.cos(a)), sin = Math.round(Math.sin(a));
    const corners = [[0, 0], [width, 0], [0, height], [width, height]].map(([x, y]) => [cos * x - sin * y, sin * x + cos * y]);
    const minX = Math.min(...corners.map((c) => c[0])), minY = Math.min(...corners.map((c) => c[1]));
    const turnBy = [cos, sin, -sin, cos, -minX, -minY];
    placed = placed.map((t) => pdfjs.Util.transform(turnBy, t) as number[]);
    base = mul(turnBy, base);
    if (turn % 2) [width, height] = [height, width];
  }
  const bits: Bit[] = [];
  items.forEach((it, i) => {
    const t = placed[i];
    const size = Math.hypot(t[2], t[3]), sx = Math.hypot(t[0], t[1]);
    // Text at another angle and tiny text (margin notes, watermarks, hidden marks) is left out.
    if (size < 1 || !sx || t[0] <= 0 || Math.abs(t[1]) > 0.08 * sx) return;
    const style = styles.get(it.fontName);
    bits.push(...splitWide({ str: it.str, x: t[4], y: t[5], w: it.width * viewport.scale, size, bold: style?.bold, italic: style?.italic, rtl: it.dir === 'rtl' }, !!style?.mono));
  });

  const { draw, placed: pictures } = ops ? readDrawing(pdfjs.OPS as unknown as Record<string, number>, ops.fnArray, ops.argsArray, base) : { draw: { h: [], v: [], fills: [] }, placed: [] };
  const images: PageImage[] = [];
  if (o.encode) {
    const seen = new Set<string>();
    for (const m of pictures) {
      const w = m.x1 - m.x0, t = m.y1 - m.y0;
      // Specks and rules drawn as pictures are skipped, and so is a picture behind the page's text (a scan with its text layer).
      if (w < 12 || t < 12 || budget.bytes <= 0) continue;
      const over = bits.filter((b) => b.x + b.w / 2 > m.x0 && b.x + b.w / 2 < m.x1 && b.y > m.y0 && b.y < m.y1).length;
      if (w * t > 0.5 * width * height && over >= 3) continue;
      const key = m.id ?? `inline-${n}-${images.length}`;
      const spot = `${key}@${Math.round(m.x0)},${Math.round(m.y0)}`;
      if (seen.has(spot)) continue;
      seen.add(spot);
      const img = m.inline ?? await new Promise<RawImage | null>((resolve) => {
        const timer = setTimeout(() => resolve(null), 3000);
        const done = (v: unknown) => { clearTimeout(timer); resolve(v && typeof v === 'object' ? v as RawImage : null); };
        try { (m.id!.startsWith('g_') ? page.commonObjs : page.objs).get(m.id!, done); } catch { done(null); }
      });
      if (!img || !(img.width > 1) || !(img.height > 1)) continue;
      // About 200 pixels per inch at the size the picture is shown.
      const saved = await o.encode(img, Math.min(2000, Math.ceil(Math.max(w, t) * 2.8))).catch(() => null);
      if (!saved) continue;
      budget.bytes -= saved.data.length;
      images.push({ x0: m.x0, y0: m.y0, x1: m.x1, y1: m.y1, data: saved.data, type: saved.type, key });
    }
  }
  page.cleanup();
  return layoutPage({ width, height, bits, draw, images });
}

/** Reads every page of an open PDF. A page that cannot be read is left empty, so the rest still comes across. */
export async function readDoc(pdfjs: PdfJs, doc: PdfDoc, o: ReadOptions, progress: Progress): Promise<{ pages: PageText[]; unreadable: number }> {
  const styles: Styles = new Map();
  const pages: PageText[] = [];
  const budget = { bytes: MAX_IMAGE_BYTES };
  let unreadable = 0;
  for (let n = 1; n <= doc.numPages; n++) {
    try { pages.push(await readPage(pdfjs, doc, n, styles, o, budget)); } catch { unreadable++; pages.push({ width: 0, height: 0, lines: [] }); }
    progress(0.05 + (0.85 * n) / doc.numPages);
  }
  // A picture drawn on most pages is a letterhead or a watermark: it goes, like running headers.
  const count = new Map<string, number>();
  for (const p of pages) for (const key of new Set((p.images ?? []).map((m) => m.key))) count.set(key, (count.get(key) ?? 0) + 1);
  const most = Math.max(3, Math.ceil(pages.length / 2));
  for (const p of pages) if (p.images) p.images = p.images.filter((m) => (count.get(m.key) ?? 0) < most);
  return { pages, unreadable };
}

/** Saves a picture from pdf.js with a canvas: JPG, or PNG when it has see-through parts. */
const encodeInBrowser: Encoder = async (img, maxSide) => {
  const { makeCanvas, encodeCanvas } = await import('./image');
  const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * scale)), t = Math.max(1, Math.round(img.height * scale));
  const { canvas, ctx } = makeCanvas(w, t);
  if (img.bitmap) ctx.drawImage(img.bitmap, 0, 0, w, t);
  else if (img.data) {
    const src = img.data, rgba = new Uint8ClampedArray(img.width * img.height * 4);
    if (img.kind === 3) rgba.set(src.subarray(0, rgba.length));
    else if (img.kind === 2) { for (let p = 0, q = 0; q < rgba.length; p += 3, q += 4) { rgba[q] = src[p]; rgba[q + 1] = src[p + 1]; rgba[q + 2] = src[p + 2]; rgba[q + 3] = 255; } }
    else { // 1 bit per pixel, packed rows
      const rowBytes = Math.ceil(img.width / 8);
      for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
        const q = (y * img.width + x) * 4, value = (src[y * rowBytes + (x >> 3)] >> (7 - (x & 7))) & 1 ? 255 : 0;
        rgba[q] = rgba[q + 1] = rgba[q + 2] = value; rgba[q + 3] = 255;
      }
    }
    const full = makeCanvas(img.width, img.height);
    full.ctx.putImageData(new ImageData(rgba, img.width, img.height), 0, 0);
    ctx.drawImage(full.canvas, 0, 0, w, t);
  } else return null;
  const pixels = ctx.getImageData(0, 0, w, t).data;
  let clear = false;
  for (let i = 3; i < pixels.length; i += 4) if (pixels[i] < 250) { clear = true; break; }
  const blob = await encodeCanvas(canvas, clear ? 'image/png' : 'image/jpeg', clear ? undefined : 0.88);
  return { data: new Uint8Array(await blob.arrayBuffer()), type: clear ? 'png' : 'jpg' };
};

async function readPages(file: File, o: { pictures: boolean }, progress: Progress): Promise<PageText[]> {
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
      // Font names tell bold and italic apart. Pictures are not decoded when they are not wanted.
      fontExtraProperties: true,
      ...(o.pictures ? {} : { maxImageSize: 0 }),
      verbosity: 0,
    } as Parameters<typeof pdfjs.getDocument>[0]).promise;
  } catch (e) {
    if ((e as Error)?.name === 'PasswordException') throw new ToolError('password_protected', `“${file.name}” is password-protected. Remove the password first, then try again.`);
    throw damaged();
  }
  try {
    const { pages, unreadable } = await readDoc(pdfjs, doc, o.pictures ? { encode: encodeInBrowser } : {}, progress);
    if (unreadable && unreadable === pages.length) throw damaged();
    return pages;
  } finally {
    await doc.loadingTask.destroy();
  }
}

// ---------- writing the .docx ----------

/** The page size and margins for the Word file, in points, taken from where the PDF's content sits. */
export interface Setup { width: number; height: number; left: number; right: number; top: number; bottom: number }

export function pageSetup(pages: PageText[]): Setup {
  const used = pages.filter((p) => p.width > 0 && (p.lines.length || p.grids?.length || p.images?.length));
  const first = used[0];
  if (!first) return { width: 595.3, height: 841.9, left: 72, right: 72, top: 72, bottom: 72 };
  const same = used.filter((p) => Math.abs(p.width - first.width) < 2);
  const lines = same.flatMap((p) => p.lines);
  const edges = lines.length ? textEdges(lines, bodySize(lines)) : null;
  const boxes = same.flatMap((p) => [...(p.grids ?? []).map((g) => ({ x0: g.xs[0], x1: g.xs[g.xs.length - 1], y0: g.ys[0], y1: g.ys[g.ys.length - 1] })), ...(p.images ?? [])]);
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  const left = Math.min(edges?.left ?? Infinity, ...lines.map((l) => l.x0), ...boxes.map((b) => b.x0));
  const right = Math.max(edges?.right ?? 0, ...lines.map((l) => l.x1), ...boxes.map((b) => b.x1));
  const top = Math.min(...same.map((p) => Math.min(...p.lines.map((l) => l.y - l.size), ...(p.grids ?? []).map((g) => g.ys[0]), ...(p.images ?? []).map((m) => m.y0))));
  const bottom = Math.max(...same.map((p) => Math.max(...p.lines.map((l) => l.y), ...(p.grids ?? []).map((g) => g.ys[g.ys.length - 1]), ...(p.images ?? []).map((m) => m.y1))));
  return {
    width: first.width, height: first.height,
    left: clamp(left, 24, 0.22 * first.width), right: clamp(first.width - right, 24, 0.22 * first.width),
    top: clamp(top, 30, 72), bottom: clamp(first.height - bottom, 30, 72),
  };
}

const hex = (color: string | undefined, fallback: string) => (/^#[0-9a-f]{6}$/i.test(color ?? '') ? color!.slice(1).toUpperCase() : fallback);
const isDark = (color: string) => { const n = parseInt(hex(color, 'FFFFFF'), 16); return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) < 110; };

export async function writeDocx(blocks: Block[], o: { title: string; pageBreaks: boolean; setup?: Setup }): Promise<Blob> {
  const d = await import('docx');
  const { Document, Packer, Paragraph, TextRun, Tab, PageBreak, HeadingLevel, LevelFormat, AlignmentType, Table, TableRow, TableCell, WidthType, BorderStyle, ShadingType, TableLayoutType, HeightRule, ImageRun, PageOrientation, VerticalAlignTable } = d;
  const setup = o.setup ?? pageSetup([]);
  const twip = (pt: number) => Math.round(pt * 20);
  const content = setup.width - setup.left - setup.right;
  type RunStyle = { size?: number; color?: string };
  const runs = (list: Run[], style: RunStyle = {}) => list.map((r) => (r.br ? new PageBreak() : new TextRun({
    children: r.text.split('\t').flatMap((s, i) => (i ? [new Tab(), s] : [s])).filter((c) => c !== ''),
    bold: r.bold || undefined,
    italics: r.italic || undefined,
    ...style,
  })));
  const alignment = (p: Para) => (p.align === 'center' ? AlignmentType.CENTER : p.align === 'right' ? AlignmentType.RIGHT : undefined);
  type Extra = { pageBreakBefore?: boolean; spacing?: { before?: number; after?: number } };
  const paragraph = (p: Para, extra: Extra, style?: RunStyle) => {
    const base = { children: runs(p.runs, style), alignment: alignment(p), ...(p.indent ? { indent: { left: twip(p.indent) } } : {}), ...extra };
    switch (p.kind) {
      case 'h1': return new Paragraph({ ...base, heading: HeadingLevel.HEADING_1 });
      case 'h2': return new Paragraph({ ...base, heading: HeadingLevel.HEADING_2 });
      case 'bullet': case 'bullet2': return new Paragraph({ ...base, numbering: { reference: 'bullets', level: p.kind === 'bullet2' ? 1 : 0 } });
      case 'number': return new Paragraph({ ...base, style: 'ListParagraph', indent: { left: 720, hanging: 360 } });
      default: return new Paragraph(base);
    }
  };
  // Pictures keep their size on the page, in pixels at 96 to the inch, and never run wider than the space they have.
  const picture = (p: Picture, room: number, extra: Extra) => {
    const scale = Math.min(1, room / p.width);
    return new Paragraph({ ...extra, children: [new ImageRun({ type: p.type, data: p.data, transformation: { width: Math.max(1, Math.round((p.width * scale * 96) / 72)), height: Math.max(1, Math.round((p.height * scale * 96) / 72)) } })] });
  };
  // A paragraph too small to see: it carries a page break before a table, and keeps two tables apart.
  const spacer = (pageBreakBefore: boolean) => new Paragraph({ pageBreakBefore: pageBreakBefore || undefined, spacing: { before: 0, after: 0, line: 20, lineRule: 'exact' }, children: [new TextRun({ text: '', size: 2 })] });
  const PAD = 4;
  const table = (t: TableBlock) => {
    const total = t.x1 - t.x0;
    const scale = Math.min(1, content / total);
    const widths = t.widths.map((w) => Math.max(120, twip(w * scale)));
    const gapLeft = t.x0 - setup.left, gapRight = setup.width - setup.right - t.x1;
    const centred = scale === 1 && gapLeft > 8 && Math.abs(gapLeft - gapRight) <= 0.03 * content;
    const border = (color?: string) => (color ? { style: BorderStyle.SINGLE, size: 4, color: hex(color, '000000') } : { style: BorderStyle.NONE, size: 0, color: 'auto' });
    return new Table({
      layout: TableLayoutType.FIXED,
      columnWidths: widths,
      width: { size: widths.reduce((a, b) => a + b, 0), type: WidthType.DXA },
      alignment: centred ? AlignmentType.CENTER : undefined,
      indent: !centred && scale === 1 && gapLeft > 2 ? { size: twip(Math.min(gapLeft, Math.max(0, content - total))), type: WidthType.DXA } : undefined,
      rows: t.rows.map((row, r) => new TableRow({
        height: { value: twip(Math.max(8, t.heights[r] * 0.92)), rule: HeightRule.ATLEAST },
        children: row.map((cell) => {
          const width = widths.slice(cell.c, cell.c + cell.cols).reduce((a, b) => a + b, 0);
          const dark = !!cell.fill && isDark(cell.fill);
          const children = cell.blocks.map((b, i) => {
            const spacing = { before: 0, after: i < cell.blocks.length - 1 ? 40 : 0 };
            if (!isPara(b)) return picture(b, width / 20 - 2 * PAD, { spacing });
            const size = Math.max(6, Math.min(11, Math.round(b.size * 2) / 2));
            return paragraph(b, { spacing }, { ...(size < 10.5 ? { size: size * 2 } : {}), ...(dark ? { color: 'FFFFFF' } : {}) });
          });
          return new TableCell({
            children: children.length ? children : [new Paragraph({ spacing: { before: 0, after: 0 } })],
            columnSpan: cell.cols > 1 ? cell.cols : undefined,
            rowSpan: cell.rows > 1 ? cell.rows : undefined,
            width: { size: width, type: WidthType.DXA },
            verticalAlign: cell.rows > 1 ? VerticalAlignTable.CENTER : undefined,
            margins: { top: 30, bottom: 30, left: twip(PAD), right: twip(PAD) },
            borders: { top: border(cell.edges.top), bottom: border(cell.edges.bottom), left: border(cell.edges.left), right: border(cell.edges.right) },
            shading: cell.fill ? { type: ShadingType.CLEAR, fill: hex(cell.fill, 'FFFFFF'), color: 'auto' } : undefined,
          });
        }),
      })),
    });
  };

  const children: (InstanceType<typeof Paragraph> | InstanceType<typeof Table>)[] = [];
  blocks.forEach((b, i) => {
    const prev = blocks[i - 1];
    const newPage = o.pageBreaks && i > 0 && b.page !== prev.endPage;
    if (b.kind === 'table') {
      if (newPage || prev?.kind === 'table') children.push(spacer(newPage));
      children.push(table(b));
      if (i === blocks.length - 1) children.push(spacer(false));
    } else if (b.kind === 'image') children.push(picture(b, content, { pageBreakBefore: newPage || undefined }));
    else children.push(paragraph(b, { pageBreakBefore: newPage || undefined, ...(prev?.kind === 'table' && !newPage && b.kind === 'body' ? { spacing: { before: 160 } } : {}) }));
  });
  // The same fonts, sizes, heading styles and bullets as the other Word tools, with some space between paragraphs.
  const wide = setup.width > setup.height;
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
    sections: [{
      properties: {
        page: {
          // docx swaps the two sides itself for a page that is wider than tall.
          size: { width: twip(Math.min(setup.width, setup.height)), height: twip(Math.max(setup.width, setup.height)), orientation: wide ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT },
          margin: { top: twip(setup.top), bottom: twip(setup.bottom), left: twip(setup.left), right: twip(setup.right) },
        },
      },
      children,
    }],
  });
  return new Blob([await Packer.toBlob(doc)], { type: MIME.docx });
}

/** Whether a block has something to read or look at. */
const hasContent = (b: Block): boolean => (b.kind === 'image' ? true : b.kind === 'table' ? b.rows.some((r) => r.some((c) => c.blocks.length)) : /[\p{L}\p{N}]/u.test(textOf(b.runs)));

/** Converts a PDF into a Word document: its text, tables and pictures. */
export async function pdfToDocx(file: File, o: { pageBreaks: boolean; pictures?: boolean }, progress: Progress): Promise<Blob> {
  progress(0.02);
  const pages = await readPages(file, { pictures: o.pictures !== false }, progress);
  const blocks = rebuild(pages, o);
  // Pictures alone are not a document to edit: a scan needs its text read first.
  if (!blocks.some((b) => b.kind !== 'image' && hasContent(b))) throw new ToolError('unsupported_format', NO_TEXT);
  progress(0.93);
  const heading = blocks.find((p): p is Para => p.kind === 'h1');
  const blob = await writeDocx(blocks, { title: heading ? textOf(heading.runs).replace(/\t/g, ' ').slice(0, 200) : baseName(file.name), pageBreaks: o.pageBreaks, setup: pageSetup(pages) });
  progress(1);
  return blob;
}
