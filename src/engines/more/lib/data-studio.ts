// Batch data-studio: the shared core of the hands-on CSV tools. Reading a CSV (Papa Parse, in slices), finding
// the header row, reading numbers and dates in cells, guessing each column's type, and writing CSV back out.
// Pure functions, unit tested; only readCsv touches the browser (File, TextDecoder).
import type { ParseResult, Parser } from 'papaparse';

/** A parsed CSV: unique column names and rows of the same width. Cells are always the text from the file. */
export interface Table { columns: string[]; rows: string[][] }

/** The rows as read, before the header choice. */
export interface CsvRaw {
  rows: string[][];
  /** The separator Papa Parse found. */
  delimiter: string;
  /** Widest row; every row is padded to it. */
  width: number;
  /** Rows that had fewer or more cells than the widest one. */
  ragged: number;
  /** Notes for the person: the text encoding used, an unclosed quote. */
  notes: string[];
  /** The encoding the text was read with. */
  encoding: string;
}

/** A plain reason the file cannot be opened, shown as it is. */
export class CsvError extends Error {}

/** Files up to about 50 MB open; bigger ones would use too much of a phone's memory. */
export const MAX_BYTES = 50 * 1024 * 1024;
export const MAX_COLUMNS = 500;

// ---------- numbers ----------

const NUM = /^([+\-−]?)([$€£¥₹]?)((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\.\d+)(?:[eE]([+-]?\d+))?(%?)$/;

/**
 * A number written in a cell: "1234", "-3.5", "1,234.50", "$12", "€8", "45%" (read as 45), "1e6". Spaces around
 * it are ignored. Anything else (dates, codes, "12 kg") is null.
 */
export function parseNumber(s: string): number | null {
  const t = s.trim();
  if (!t || t.length > 40) return null;
  const m = NUM.exec(t);
  if (!m) return null;
  const sign = m[1] === '-' || m[1] === '−' ? '-' : '';
  const n = Number(`${sign}${m[3].replace(/,/g, '')}${m[4] !== undefined ? `e${m[4]}` : ''}`);
  return Number.isFinite(n) ? n : null;
}

/** Cells that mean "no value" in many exports. */
export const NA = /^(?:na|n\/a|#n\/a|nan|null|none|nil|-|–|—|\?)$/i;
/** True for a trimmed cell such as "N/A" or "null". Every marker is 4 characters or fewer, so longer cells skip the pattern. */
export const isNA = (v: string) => v.length <= 4 && NA.test(v);

// ---------- dates ----------

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const FULL_MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const TIME = String.raw`(?:[T ](\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})?)?`;
const ISO = new RegExp(String.raw`^(\d{4})-(\d{1,2})-(\d{1,2})${TIME}$`, 'i');
const YMD_SLASH = new RegExp(String.raw`^(\d{4})/(\d{1,2})/(\d{1,2})${TIME}$`, 'i');
const YM = /^(\d{4})-(\d{2})$/;
const NUMERIC_DATE = new RegExp(String.raw`^(\d{1,2})([/.-])(\d{1,2})\2(\d{4})${TIME}$`, 'i');
const DAY_MONTH = /^(\d{1,2})(?:st|nd|rd|th)?[ -]([a-z]{3,9})\.?,?[ -](\d{4})$/i;
const MONTH_DAY = /^([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/i;

/** 1 to 12 for a month name or its short form ("Mar", "March", "Sept"), else -1. "Marc" is not a month. */
const monthOf = (name: string) => {
  const m = name.toLowerCase();
  const i = MONTHS.indexOf(m.slice(0, 3));
  if (i < 0) return -1;
  return m.length === 3 || FULL_MONTHS[i] === m || (i === 8 && m === 'sept') ? i + 1 : -1;
};

function utc(y: number, mo: number, d: number, h = 0, mi = 0, s = 0, tz?: string): number | null {
  if (mo < 1 || mo > 12 || d < 1 || h > 23 || mi > 59 || s > 59) return null;
  if (d > new Date(Date.UTC(y, mo, 0)).getUTCDate()) return null;
  let t = Date.UTC(y, mo - 1, d, h, mi, s);
  if (y < 100) t = new Date(t).setUTCFullYear(y);
  if (tz && tz.toUpperCase() !== 'Z') {
    const sign = tz[0] === '-' ? -1 : 1;
    const digits = tz.slice(1).replace(':', '');
    t -= sign * (Number(digits.slice(0, 2)) * 60 + Number(digits.slice(2, 4))) * 60_000;
  }
  return t;
}

/** How a cell looks as a date, before the day/month order is known. */
export interface DateShape { ms: number | null; time: boolean; /** For 03/04/2024: both parts, so a column can decide the order. */ ambiguous?: [number, number]; sep?: string }

/**
 * Reads a date: ISO (2024-03-15, 2024-03-15T10:30:00Z, 2024-03-15 10:30), 2024/03/15, a month (2024-03), 15 Mar 2024,
 * March 15, 2024, and 15/03/2024 or 03/15/2024 (`order` says which; a part above 12 settles it).
 * Returns milliseconds since 1970 in UTC (a time without a zone counts as UTC), or null.
 */
export function parseDate(s: string, order: 'dmy' | 'mdy' = 'mdy'): number | null {
  return dateShape(s, order).ms;
}

export function dateShape(s: string, order: 'dmy' | 'mdy' = 'mdy'): DateShape {
  const t = s.trim();
  if (t.length < 7 || t.length > 40) return { ms: null, time: false };
  let m = ISO.exec(t) ?? YMD_SLASH.exec(t);
  if (m) return { ms: utc(+m[1], +m[2], +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0), m[7]), time: m[4] !== undefined };
  if ((m = YM.exec(t))) return { ms: utc(+m[1], +m[2], 1), time: false };
  if ((m = NUMERIC_DATE.exec(t))) {
    const a = +m[1], b = +m[3];
    const dmy = a > 12 ? true : b > 12 ? false : order === 'dmy';
    const ms = utc(+m[4], dmy ? b : a, dmy ? a : b, +(m[5] ?? 0), +(m[6] ?? 0), +(m[7] ?? 0), m[8]);
    return { ms, time: m[5] !== undefined, ambiguous: [a, b], sep: m[2] };
  }
  if ((m = DAY_MONTH.exec(t))) { const mo = monthOf(m[2]); return { ms: mo > 0 ? utc(+m[3], mo, +m[1]) : null, time: false }; }
  if ((m = MONTH_DAY.exec(t))) { const mo = monthOf(m[1]); return { ms: mo > 0 ? utc(+m[3], mo, +m[2]) : null, time: false }; }
  return { ms: null, time: false };
}

const pad = (n: number) => String(n).padStart(2, '0');
/** 2024-03-15, or 2024-03-15 10:30 with `time`. */
export function formatDate(ms: number, time = false): string {
  const d = new Date(ms);
  const day = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  return time ? `${day} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}` : day;
}

// ---------- column types ----------

export type ColType = 'empty' | 'integer' | 'decimal' | 'date' | 'datetime' | 'boolean' | 'text';
export const TYPE_LABEL: Record<ColType, string> = {
  empty: 'Empty', integer: 'Whole number', decimal: 'Number', date: 'Date', datetime: 'Date and time', boolean: 'True or false', text: 'Text',
};

export interface ColumnKind {
  type: ColType;
  /** For dates written 03/04/2024: which part is the day. */
  order: 'dmy' | 'mdy';
  /** True when no cell settled the day/month order. */
  orderGuessed: boolean;
}

export const isNumeric = (t: ColType) => t === 'integer' || t === 'decimal';
export const isDateType = (t: ColType) => t === 'date' || t === 'datetime';
/** Types whose cells can be ordered as numbers. */
export const isOrdered = (t: ColType) => isNumeric(t) || isDateType(t) || t === 'boolean';

const BOOL = /^(?:true|false|yes|no)$/i;
const TRUE = /^(?:true|yes)$/i;

/**
 * Guesses a column's type from its cells. A column is numbers (or dates) when at least 90% of its filled cells,
 * leaving out "N/A" style markers, read as numbers (or dates). Numbers with a leading zero (00501, 0123) are codes,
 * so the column stays text. `limit` reads an even sample of that many rows instead of all of them.
 */
export function inferColumn(rows: string[][], c: number, limit = Infinity): ColumnKind {
  const step = rows.length > limit ? rows.length / limit : 1;
  let filled = 0, na = 0, nums = 0, ints = 0, dates = 0, times = 0, bools = 0, lead = false;
  let dayFirst = false, monthFirst = false, sepDot = false, sepOther = false;
  for (let f = 0; f < rows.length; f += step) {
    const v = (rows[Math.floor(f)][c] ?? '').trim();
    if (!v) continue;
    filled++;
    if (isNA(v)) { na++; continue; }
    if (BOOL.test(v)) { bools++; continue; }
    const n = parseNumber(v);
    if (n !== null) {
      nums++;
      if (Number.isInteger(n) && !/[.eE%]/.test(v)) ints++;
      if (/^[+\-−]?0\d/.test(v)) lead = true;
      continue;
    }
    const d = dateShape(v);
    if (d.ms !== null || d.ambiguous) {
      dates++;
      if (d.time) times++;
      if (d.ambiguous) {
        if (d.ambiguous[0] > 12) dayFirst = true;
        if (d.ambiguous[1] > 12) monthFirst = true;
        if (d.sep === '.') sepDot = true; else sepOther = true;
      }
    }
  }
  const kind = (type: ColType, order: 'dmy' | 'mdy' = 'mdy', orderGuessed = false): ColumnKind => ({ type, order, orderGuessed });
  if (!filled) return kind('empty');
  const real = filled - na;
  if (real === 0) return kind('text');
  if (bools === real) return kind('boolean');
  if (nums >= real * 0.9 && !lead) return kind(ints === nums ? 'integer' : 'decimal');
  if (dates >= real * 0.9 && !(dayFirst && monthFirst)) {
    const settled = dayFirst || monthFirst;
    const order = dayFirst ? 'dmy' : monthFirst ? 'mdy' : sepDot && !sepOther ? 'dmy' : 'mdy';
    return kind(times > 0 ? 'datetime' : 'date', order, !settled && (sepDot || sepOther));
  }
  return kind('text');
}

/** A cell as a number for sorting, charts and filters: numbers, dates (ms) and true/false (1/0). Null otherwise. */
export function cellValue(kind: ColumnKind, s: string): number | null {
  if (isNumeric(kind.type)) return parseNumber(s);
  if (isDateType(kind.type)) return parseDate(s, kind.order);
  if (kind.type === 'boolean') { const t = s.trim(); return BOOL.test(t) ? (TRUE.test(t) ? 1 : 0) : null; }
  return null;
}

/** A value of the column's kind, written back for people: 1,234.5 or 2024-03-15. */
export function formatValue(kind: ColumnKind, n: number): string {
  if (isDateType(kind.type)) return formatDate(n, kind.type === 'datetime');
  if (kind.type === 'boolean') return n ? 'true' : 'false';
  return fmtNum(n);
}

// ---------- numbers for people ----------

/** 1,234, 1,234.57, 0.123457, 1.23e-7: grouped, with as many decimals as the size of the number needs. */
export function fmtNum(n: number, maxDecimals?: number): string {
  if (!Number.isFinite(n)) return '';
  if (n === 0) return '0';
  const a = Math.abs(n);
  if (a >= 1e15 || a < 1e-6) return n.toExponential(3).replace(/\.?0+e/, 'e');
  const digits = maxDecimals ?? (a >= 1000 ? 2 : a >= 1 ? 4 : 6);
  const s = n.toLocaleString('en-US', { maximumFractionDigits: digits });
  return s === '-0' ? '0' : s;
}

/** 950, 1,200, 12K, 3.4M, 1.2B: for chart axes. Below 10,000 numbers are written in full. */
export function compactNum(n: number): string {
  const a = Math.abs(n);
  if (a < 10_000) return fmtNum(n, 2);
  const [d, unit] = a >= 1e12 ? [1e12, 'T'] : a >= 1e9 ? [1e9, 'B'] : a >= 1e6 ? [1e6, 'M'] : [1e3, 'K'];
  return `${Number((n / d).toFixed(2)).toLocaleString('en-US')}${unit}`;
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

export function formatBytesShort(b: number): string {
  if (b < 1024) return `${b} bytes`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(b < 10 * 1024 ? 1 : 0)} KB`;
  return `${(b / 1024 / 1024).toFixed(b < 10 * 1024 * 1024 ? 1 : 0)} MB`;
}

// ---------- the header row ----------

/**
 * True when the first row looks like column names. Each column votes: a name above numbers or dates is a header;
 * a number above numbers is data. Text columns vote by length (a header of a different length above codes of one
 * length). With no votes, the row is a header when its cells are filled, all different, and not repeated below.
 */
export function detectHeader(rows: string[][]): boolean {
  if (!rows.length) return false;
  const first = rows[0];
  const filled = first.map((c) => c.trim());
  if (rows.length === 1) return filled.every((c) => c && parseNumber(c) === null && parseDate(c) === null);
  const body = rows.slice(1, 201);
  let score = 0;
  for (let c = 0; c < first.length; c++) {
    const h = filled[c];
    if (!h) continue;
    const kind = inferColumn(body, c);
    if (kind.type === 'empty') continue;
    if (kind.type === 'text') {
      if (parseNumber(h) !== null) { score--; continue; }
      // Codes of one length (AB-123, GB) under a name of another length. One row below says nothing about that.
      if (body.length < 3) continue;
      const lengths = new Set(body.map((r) => (r[c] ?? '').trim().length).filter((n) => n > 0));
      if (lengths.size === 1 && !lengths.has(h.length)) score++;
      continue;
    }
    score += cellValue(kind, h) === null && !isNA(h) ? 1 : -1;
  }
  if (score !== 0) return score > 0;
  const unique = new Set(filled.map((c) => c.toLowerCase())).size === filled.length;
  const repeated = filled.some((h, c) => body.some((r) => (r[c] ?? '').trim() === h));
  return filled.every(Boolean) && unique && !repeated;
}

/** Column names from a header row: trimmed, "Column 3" for blanks, "Name (2)" for repeats. */
export function makeColumns(header: string[] | null, width: number): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (let c = 0; c < width; c++) {
    const base = (header?.[c] ?? '').replace(/\s+/g, ' ').trim() || `Column ${c + 1}`;
    let name = base, k = 2;
    while (seen.has(name.toLowerCase())) name = `${base} (${k++})`;
    seen.add(name.toLowerCase());
    out.push(name);
  }
  return out;
}

/** The table for a header choice. Rows are shared with `raw`, not copied. */
export function toTable(raw: Pick<CsvRaw, 'rows' | 'width'>, header: boolean): Table {
  return header
    ? { columns: makeColumns(raw.rows[0] ?? [], raw.width), rows: raw.rows.slice(1) }
    : { columns: makeColumns(null, raw.width), rows: raw.rows };
}

/** Pads every row to the widest one, in place. Returns the width and how many rows were short or long. */
export function normalizeRows(rows: string[][]): { width: number; ragged: number } {
  let width = 0;
  for (const r of rows) if (r.length > width) width = r.length;
  let ragged = 0;
  for (const r of rows) {
    if (r.length === width) continue;
    ragged++;
    while (r.length < width) r.push('');
  }
  return { width, ragged };
}

/** Column types for a table, from an even sample of up to 20,000 rows each. */
export function inferKinds(t: Table): ColumnKind[] {
  return t.columns.map((_, c) => inferColumn(t.rows, c, 20_000));
}

// ---------- writing CSV ----------

/** One CSV cell, quoted when it holds the separator, a quote, a line break, or spaces at either end. */
export function csvCell(v: string, delimiter = ','): string {
  return v.includes(delimiter) || /["\r\n]|^\s|\s$/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

/** A table as CSV text (RFC 4180: CRLF line ends, quotes doubled). */
export function toCsv(columns: string[], rows: ArrayLike<string[]> | string[][], delimiter = ','): string {
  const line = (r: string[]) => r.map((v) => csvCell(v ?? '', delimiter)).join(delimiter);
  const out = new Array<string>(rows.length + 1);
  out[0] = line(columns);
  for (let i = 0; i < rows.length; i++) out[i + 1] = line(rows[i]);
  return `${out.join('\r\n')}\r\n`;
}

/** The file name with a new ending: sales.csv → sales-cleaned.csv. */
export function outName(name: string, suffix: string, ext = 'csv'): string {
  const base = name.replace(/\.[^.]+$/, '') || 'data';
  return `${base}-${suffix}.${ext}`;
}

// ---------- reading a file ----------

/** Why the first bytes are not CSV text, or null when they could be. */
export function notText(bytes: Uint8Array): string | null {
  const b = bytes;
  if (b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04) return 'This is an Excel workbook or a ZIP file, not CSV text. In Excel, use Save As and choose CSV, then open that file.';
  if (b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0) return 'This is an old Excel (.xls) file, not CSV text. In Excel, use Save As and choose CSV, then open that file.';
  if (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) return 'This is a PDF, not CSV text.';
  if ((b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff)) return null; // UTF-16 text
  const n = Math.min(b.length, 8192);
  let odd = 0;
  for (let i = 0; i < n; i++) {
    if (b[i] === 0) return 'This file is not text, so it cannot be read as CSV.';
    if (b[i] < 9 || (b[i] > 13 && b[i] < 32 && b[i] !== 27)) odd++;
  }
  return odd > n * 0.1 ? 'This file is not text, so it cannot be read as CSV.' : null;
}

/** The text encoding to read the file with: UTF-16 by its byte order mark, UTF-8 if valid, else Windows-1252. */
export function sniffEncoding(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return 'utf-16le';
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return 'utf-16be';
  // Cut a character split at the end of the sample, then check the rest is valid UTF-8.
  let end = bytes.length;
  for (let k = 0; k < 4 && end > 0 && (bytes[end - 1] & 0xc0) === 0x80; k++) end--;
  if (end > 0 && bytes[end - 1] >= 0xc0) end--;
  try { new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, end)); return 'utf-8'; } catch { return 'windows-1252'; }
}

const yieldNow = () => new Promise<void>((r) => setTimeout(r, 0));

/** Bytes read from a file at a time. */
const READ_SLICE = 4 << 20;
/** Characters parsed between pauses, so the page can draw and respond. */
const PARSE_CHUNK = 512 << 10;

/**
 * Reads a file as text in slices. A streaming decoder joins characters that a slice boundary cuts in two (Papa
 * Parse's own file reading decodes each slice on its own, which breaks accented letters and emoji at the edges).
 */
export async function fileText(file: Blob, encoding: string, onProgress?: (done: number) => void): Promise<string> {
  const decoder = new TextDecoder(encoding);
  const parts: string[] = [];
  for (let at = 0; at < file.size; at += READ_SLICE) {
    const bytes = new Uint8Array(await file.slice(at, at + READ_SLICE).arrayBuffer());
    parts.push(decoder.decode(bytes, { stream: true }));
    onProgress?.(Math.min(1, (at + READ_SLICE) / file.size));
  }
  parts.push(decoder.decode());
  return parts.join('');
}

/**
 * Reads CSV from a file or pasted text with Papa Parse. The text is parsed in slices with a pause after each, so
 * the page keeps responding and `onProgress` (0 to 1) can show how far it got. The separator is found automatically.
 */
export async function readCsv(src: Blob | string, onProgress?: (done: number) => void): Promise<CsvRaw> {
  const notes: string[] = [];
  let encoding = 'utf-8';
  let text: string;
  if (typeof src !== 'string') {
    if (src.size === 0) throw new CsvError('This file is empty.');
    if (src.size > MAX_BYTES) throw new CsvError(`This file is ${formatBytesShort(src.size)}. These tools open CSV files up to 50 MB.`);
    let head: Uint8Array;
    try { head = new Uint8Array(await src.slice(0, 65536).arrayBuffer()); } catch { throw new CsvError('This file could not be read. It may have been moved or deleted.'); }
    const why = notText(head);
    if (why) throw new CsvError(why);
    encoding = sniffEncoding(head);
    if (encoding === 'windows-1252') notes.push('This file is not UTF-8, so it was read as Windows-1252 (Western European) text.');
    try { text = await fileText(src, encoding, (d) => onProgress?.(d * 0.3)); } catch { throw new CsvError('This file could not be read. It may have been moved or deleted.'); }
    if (encoding === 'utf-8' && text.includes('�')) notes.push('Some characters could not be read as UTF-8 and show as �.');
  } else {
    text = src;
  }
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  if (!text.trim()) throw new CsvError(typeof src === 'string' ? 'There is nothing to read. Paste some CSV first.' : 'This file has no text in it.');
  const Papa = (await import('papaparse')).default;
  const rows: string[][] = [];
  const problems: string[] = [];
  let delimiter = ',';
  let parsed = 0;
  const total = text.length;
  const base = typeof src === 'string' ? 0 : 0.3;
  await new Promise<void>((resolve, reject) => {
    Papa.parse<string[]>(text, {
      skipEmptyLines: true,
      chunkSize: PARSE_CHUNK,
      chunk: (res: ParseResult<string[]>, parser: Parser) => {
        const before = rows.length;
        for (const r of res.data) rows.push(r);
        delimiter = res.meta.delimiter || delimiter;
        for (const e of res.errors) {
          if (e.type === 'Quotes' && !problems.length) problems.push(`A quote mark near row ${(before + (e.row ?? 0) + 1).toLocaleString('en-US')} is never closed, so everything after it may be read as one cell.`);
        }
        parsed += PARSE_CHUNK;
        onProgress?.(base + (1 - base) * Math.min(1, parsed / total));
        // Let the page draw before the next slice.
        if (parsed < total) { parser.pause(); setTimeout(() => parser.resume(), 0); }
      },
      complete: () => resolve(),
      error: (err: Error) => reject(new CsvError(`This text could not be read as CSV: ${err.message}`)),
    });
  });
  await yieldNow();
  if (!rows.length) throw new CsvError('No rows were found.');
  const { width, ragged } = normalizeRows(rows);
  if (width > MAX_COLUMNS) throw new CsvError(`This file has ${width.toLocaleString('en-US')} columns. These tools open files with up to ${MAX_COLUMNS} columns.`);
  if (ragged) notes.push(`${plural(ragged, 'row')} had fewer cells than the widest row, so empty cells were added at their ends.`);
  notes.push(...problems);
  return { rows, delimiter, width, ragged, notes, encoding };
}

/** "Comma", "Tab"…: the separator in words. */
export function delimiterName(d: string): string {
  return ({ ',': 'Comma', '\t': 'Tab', ';': 'Semicolon', '|': 'Pipe', ' ': 'Space' } as Record<string, string>)[d] ?? `“${d}”`;
}

/** Lets the page draw between slices of a long job. */
export const nextFrame = yieldNow;
