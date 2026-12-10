// CSV helpers for the data-csv batch: delimiters, reading (papaparse, loaded on first use), writing with
// correct quoting, column references, and the pure parts of the reports. Unit tested in tests/unit/data-csv.test.ts.

export type Grid = string[][];

// ---------- delimiters and line endings ----------

export const DELIMITERS: [char: string, name: string][] = [[',', 'Comma'], [';', 'Semicolon'], ['\t', 'Tab'], ['|', 'Pipe']];
const PLURAL: Record<string, string> = { ',': 'commas', ';': 'semicolons', '\t': 'tabs', '|': 'pipes' };
/** "Comma", "Tab"… */
export const delimName = (d: string) => DELIMITERS.find(([c]) => c === d)?.[1] ?? `“${d}”`;
/** "commas", "tabs"… for sentences. */
export const delimPlural = (d: string) => PLURAL[d] ?? `“${d}” characters`;

export interface Eol { crlf: number; lf: number; cr: number }
/** Counts each kind of line ending (including any inside quoted cells). */
export function countEol(s: string): Eol {
  let crlf = 0, lf = 0, cr = 0;
  // Text without any carriage return (all pasted text): count the line feeds quickly.
  if (!s.includes('\r')) {
    for (let i = s.indexOf('\n'); i !== -1; i = s.indexOf('\n', i + 1)) lf++;
    return { crlf, lf, cr };
  }
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c === 13) { if (s.charCodeAt(i + 1) === 10) { crlf++; i++; } else cr++; } else if (c === 10) lf++;
  }
  return { crlf, lf, cr };
}
/** "LF", "CRLF", "CR", "Mixed" or "None" (a single line). */
export function eolName(e: Eol): string {
  const kinds = [e.lf && 'LF', e.crlf && 'CRLF', e.cr && 'CR'].filter(Boolean) as string[];
  return kinds.length === 0 ? 'None' : kinds.length === 1 ? kinds[0] : 'Mixed';
}
/** The most common line ending, LF when there is none. */
export function dominantEol(e: Eol): string {
  if (e.crlf > e.lf && e.crlf >= e.cr) return '\r\n';
  if (e.cr > e.lf && e.cr > e.crlf) return '\r';
  return '\n';
}
export const eolLabel = (eol: string) => (eol === '\r\n' ? 'CRLF' : eol === '\r' ? 'CR' : 'LF');

/**
 * Counts the cells of the first records for one delimiter, outside quotes. Empty lines are skipped,
 * and a record cut off at the end of the sample is left out.
 */
function fieldCounts(sample: string, d: string, cut: boolean, max = 200): number[] {
  const counts: number[] = [];
  let fields = 1, inQuotes = false, empty = true;
  for (let i = 0; i < sample.length && counts.length < max; i++) {
    const c = sample[i];
    if (c === '"') { inQuotes = !inQuotes; empty = false; } else if (inQuotes) continue;
    else if (c === d) { fields++; empty = false; } else if (c === '\n' || c === '\r') {
      if (!empty) counts.push(fields);
      if (c === '\r' && sample[i + 1] === '\n') i++;
      fields = 1; empty = true;
    } else empty = false;
  }
  if (!empty && !cut && counts.length < max) counts.push(fields);
  return counts;
}

/** The most common value and how many times it appears. */
export function modeOf(values: number[]): { value: number; count: number } {
  const freq = new Map<number, number>();
  let best = { value: 0, count: 0 };
  for (const v of values) {
    const n = (freq.get(v) ?? 0) + 1;
    freq.set(v, n);
    if (n > best.count || (n === best.count && v > best.value)) best = { value: v, count: n };
  }
  return best;
}

/**
 * Finds the delimiter that splits the first records most consistently into more than one cell:
 * comma, semicolon, tab or pipe. `sure` is false when none of them does (a single column).
 */
export function detectDelimiter(text: string): { delimiter: string; sure: boolean } {
  const LIMIT = 65536;
  const sample = text.length > LIMIT ? text.slice(0, LIMIT) : text;
  let best: { d: string; score: number; width: number } | null = null;
  for (const d of [',', '\t', ';', '|']) {
    const counts = fieldCounts(sample, d, text.length > LIMIT);
    if (!counts.length) continue;
    const m = modeOf(counts);
    if (m.value < 2) continue;
    const score = m.count / counts.length;
    if (!best || score > best.score + 1e-9 || (Math.abs(score - best.score) <= 1e-9 && m.value > best.width)) best = { d, score, width: m.value };
  }
  return best ? { delimiter: best.d, sure: true } : { delimiter: ',', sure: false };
}

// ---------- reading ----------

export interface Sheet {
  /** Every record in file order (a blank line is ['']); blank records at the very end are dropped. */
  rows: Grid;
  delimiter: string;
  /** False when the delimiter was chosen automatically and nothing split the text (one column). */
  sure: boolean;
  /** True when the delimiter was detected rather than chosen. */
  detected: boolean;
  eol: Eol;
  bom: boolean;
  /** The first quote problem the parser met (row numbers count from 1). */
  quoteError?: { row: number; text: string };
  /** A chosen delimiter split nothing, but this one would. */
  better?: string;
}

const BOM = 0xfeff;
/** Line breaks become LF before parsing, so mixed line endings never leave a stray \r in a cell. */
export const normalizeEol = (s: string) => (s.includes('\r') ? s.replace(/\r\n?/g, '\n') : s);

/**
 * Reads delimited text. `delimiter` is 'auto' or the character itself. With `quotes` off the text is split
 * on the delimiter alone, for raw tab-separated data where a quote is just a character.
 */
export async function readCsv(text: string, delimiter = 'auto', quotes = true): Promise<Sheet> {
  const bom = text.charCodeAt(0) === BOM;
  const body = bom ? text.slice(1) : text;
  const eol = countEol(body);
  const norm = normalizeEol(body);
  const found = delimiter === 'auto' ? detectDelimiter(norm) : { delimiter, sure: true };
  let rows: Grid;
  let quoteError: Sheet['quoteError'];
  if (!norm) rows = [];
  else if (!quotes) rows = norm.split('\n').map((l) => l.split(found.delimiter));
  else {
    const Papa = (await import('papaparse')).default;
    const res = Papa.parse<string[]>(norm, { delimiter: found.delimiter, newline: '\n', quoteChar: '"', escapeChar: '"', skipEmptyLines: false });
    rows = res.data;
    const q = res.errors.find((e) => e.type === 'Quotes');
    if (q) quoteError = { row: (q.row ?? 0) + 1, text: q.code === 'MissingQuotes' ? 'A quote is never closed' : 'A closing quote is followed by more text' };
  }
  while (rows.length && isBlank(rows[rows.length - 1])) rows.pop();
  let better: string | undefined;
  if (delimiter !== 'auto' && rows.length && rows.every((r) => r.length === 1)) {
    const guess = detectDelimiter(norm);
    if (guess.sure && guess.delimiter !== found.delimiter) better = guess.delimiter;
  }
  return { rows, delimiter: found.delimiter, sure: found.sure, detected: delimiter === 'auto', eol, bom, quoteError, better };
}

/** A blank line: one empty cell. */
export const isBlank = (r: string[]) => r.length === 1 && r[0] === '';
/** Every cell empty or spaces (",,," counts). */
export const isEmptyRow = (r: string[]) => r.every((c) => c.trim() === '');

/** The widest row. */
export function widthOf(rows: Grid): number {
  let w = 0;
  for (const r of rows) if (r.length > w) w = r.length;
  return w;
}

// ---------- writing ----------

export type Quoting = 'minimal' | 'all' | 'text';
/** A plain number: 12, -3.5, .5, 1e6. Leading zeros count too (they are still digits). */
export const NUMBER = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

/**
 * One cell, in quotes when it has to be: it holds the delimiter, a quote or a line break ('minimal'),
 * always ('all'), or whenever it is not a number ('text'). Quotes inside are doubled.
 */
export function quoteCell(v: string, d = ',', q: Quoting = 'minimal'): string {
  const must = v.includes(d) || v.includes('"') || v.includes('\n') || v.includes('\r');
  if (must || q === 'all' || (q === 'text' && v !== '' && !NUMBER.test(v))) return `"${v.replace(/"/g, '""')}"`;
  return v;
}
export function writeRow(r: string[], d = ',', q: Quoting = 'minimal'): string {
  return r.map((c) => quoteCell(c, d, q)).join(d);
}
export function writeCsv(rows: Grid, d = ',', q: Quoting = 'minimal', eol = '\n'): string {
  return rows.map((r) => writeRow(r, d, q)).join(eol);
}

/** A cell for a table result: tabs and line breaks become spaces, so the table keeps its shape. */
export const tsvCell = (s: string) => s.replace(/[\t\r\n]+/g, ' ');
export const writeTsvTable = (rows: Grid) => rows.map((r) => r.map(tsvCell).join('\t')).join('\n');

// ---------- columns ----------

/** "first_name", "last_name" and 3 more. */
export function nameList(names: string[], max = 8): string {
  const shown = names.slice(0, max).map((n) => `“${n}”`);
  return names.length > max ? `${shown.join(', ')} and ${names.length - max} more` : shown.join(', ');
}

/** Splits "a, b, \"c, d\"" on commas outside double quotes. */
function splitSpec(spec: string): { text: string; quoted: boolean }[] {
  const out: { text: string; quoted: boolean }[] = [];
  let cur = '', inQ = false, quoted = false;
  for (let i = 0; i < spec.length; i++) {
    const c = spec[i];
    if (c === '"') {
      if (inQ && spec[i + 1] === '"') { cur += '"'; i++; } else { inQ = !inQ; quoted = true; }
    } else if (c === ',' && !inQ) { out.push({ text: cur.trim(), quoted }); cur = ''; quoted = false; } else cur += c;
  }
  out.push({ text: cur.trim(), quoted });
  return out.filter((t) => t.text !== '' || t.quoted);
}

export type Picked = { cols: number[]; error?: undefined } | { cols?: undefined; error: string };
/**
 * Reads a list of columns by name or number ("email", "2", "2-4", "\"Last, first\""), in the order given.
 * Names match exactly first, then ignoring case. Returns 0-based indexes.
 */
export function pickColumns(spec: string, header: string[] | null, width: number): Picked {
  const tokens = splitSpec(spec);
  if (!tokens.length) return { error: 'Name at least one column, by name or number.' };
  const cols: number[] = [];
  const names = header?.map((h) => h.trim()) ?? [];
  const range = (n: number) => (n >= 1 && n <= width ? null : width === 1 ? `There is no column ${n}. The data has only 1 column.` : `There is no column ${n}. The columns are numbered 1 to ${width}.`);
  for (const { text, quoted } of tokens) {
    let i = names.indexOf(text);
    if (i === -1) i = names.findIndex((n) => n.toLowerCase() === text.toLowerCase());
    if (i !== -1) { cols.push(i); continue; }
    if (!quoted) {
      const one = /^#?(\d+)$/.exec(text);
      if (one) { const n = Number(one[1]); const e = range(n); if (e) return { error: e }; cols.push(n - 1); continue; }
      const span = /^(\d+)\s*(?:-|–|\.\.)\s*(\d+)$/.exec(text);
      if (span) {
        const a = Number(span[1]), b = Number(span[2]);
        const e = range(a) ?? range(b);
        if (e) return { error: e };
        for (let n = a; a <= b ? n <= b : n >= b; n += a <= b ? 1 : -1) cols.push(n - 1);
        continue;
      }
    }
    return { error: header ? `No column is named “${text}”. The columns are ${nameList(names)}.` : `“${text}” is not a column number. Without a header row, use numbers such as 1, 2 or 2-4.` };
  }
  return { cols };
}

/** Column names for messages and new headers: the header's, or "Column 3". */
export const columnLabel = (header: string[] | null, i: number) => (header?.[i]?.trim() ? header[i].trim() : `Column ${i + 1}`);

// ---------- reading aids ----------

const WIDE = /[\u1100-\u115f\u2e80-\u303e\u3041-\u33ff\u3400-\u4dbf\u4e00-\u9fff\ua000-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6]|[\u{1f300}-\u{1faff}\u{20000}-\u{3fffd}]/u;
const ZERO = /[\p{M}\u200b-\u200f\ufe0f]/u;
/** Columns a string takes in a monospaced font: wide East Asian characters and emoji count as 2. */
export function displayWidth(s: string): number {
  if (/^[\x20-\x7e]*$/.test(s)) return s.length;
  let w = 0;
  for (const ch of s) w += ZERO.test(ch) ? 0 : WIDE.test(ch) ? 2 : 1;
  return w;
}

/** Columns are padded to at most this width; a longer cell runs on, so one long note cannot pad every row. */
export const ALIGN_CAP = 60;

/**
 * Rows as a monospaced text view, each column padded to its widest cell (up to ALIGN_CAP). The delimiter stays
 * right after each cell ("Ana,   Lisbon"); tab-separated rows get two spaces instead. Line breaks inside cells
 * show as ↵ so every row stays on one line. Rows stop once the text would pass `budget` characters.
 */
export function alignView(rows: Grid, delimiter: string, budget = Infinity): { text: string; shown: number } {
  const cells = rows.map((r) => r.map((c) => c.replace(/\r\n|\r|\n/g, '↵')));
  const widths: number[] = [];
  const cw = cells.map((r) => r.map((c, i) => { const w = displayWidth(c); if (Math.min(w, ALIGN_CAP) > (widths[i] ?? 0)) widths[i] = Math.min(w, ALIGN_CAP); return w; }));
  const after = delimiter === '\t' ? '' : delimiter;
  const gap = delimiter === '\t' ? '  ' : ' ';
  const lines: string[] = [];
  let size = 0;
  for (let ri = 0; ri < cells.length; ri++) {
    const r = cells[ri];
    const line = r.map((c, i) => (i === r.length - 1 ? c : c + after + ' '.repeat(Math.max(0, widths[i] - cw[ri][i])) + gap)).join('').trimEnd();
    size += line.length + 1;
    if (size > budget && lines.length) break;
    lines.push(line);
  }
  return { text: lines.join('\n'), shown: lines.length };
}
export const alignRows = (rows: Grid, delimiter: string) => alignView(rows, delimiter).text;

/** A label cut to `max` characters with "…", never through the middle of an emoji. */
export function clip(s: string, max = 60): string {
  if (s.length <= max) return s;
  let head = s.slice(0, max - 1);
  if (/[\ud800-\udbff]$/.test(head)) head = head.slice(0, -1);
  return `${head}…`;
}

/** "a, b, c and 12 more", for rows that name columns; each name is clipped, so one huge header stays readable. */
export function shortList(items: string[], max = 20, sep = ', '): string {
  const shown = items.slice(0, max).map((x) => clip(x));
  return items.length > max ? `${shown.join(sep)} and ${fmtN(items.length - max)} more` : shown.join(sep);
}

/** 2, 3, 4, 7, 9, 10 → "2-4, 7, 9-10", with at most `max` parts before "and N more". */
export function rangesText(nums: number[], max = 500): string {
  const parts: string[] = [];
  let shown = 0;
  for (let i = 0; i < nums.length; i++) {
    let j = i;
    while (j + 1 < nums.length && nums[j + 1] === nums[j] + 1) j++;
    if (parts.length === max) { const rest = nums.length - shown; return `${parts.join(', ')} and ${rest.toLocaleString('en-US')} more`; }
    parts.push(i === j ? String(nums[i]) : `${nums[i]}-${nums[j]}`);
    shown += j - i + 1;
    i = j;
  }
  return parts.join(', ');
}

export const fmtN = (n: number) => n.toLocaleString('en-US');
/** "1 row", "94,340 rows": the count with thousands separators, like the stats beside it. */
export const plural = (n: number, one: string, many = `${one}s`) => `${fmtN(n)} ${n === 1 ? one : many}`;
export const percent = (part: number, whole: number) => {
  if (!whole || !part) return '0%';
  const p = (part / whole) * 100;
  return `${p >= 99.95 && part < whole ? '99.9' : p < 0.05 ? '<0.1' : Number(p.toFixed(1))}%`;
};

// ---------- reports ----------

export interface MissingReport {
  /** Per column: how many cells are missing and in what form ('' for blank, '\0' for no cell at all). */
  columns: { missing: number; found: Map<string, number> }[];
  /** Indexes (into the rows given) of rows with at least one gap. */
  gaps: number[];
  cells: number;
  missing: number;
}
export const NO_CELL = '\u0000';

/**
 * Counts empty cells per column. `markers` are lower-case texts that also mean "missing" (such as na, n/a, null);
 * a blank cell always counts. A row shorter than `width` is missing its last cells.
 */
export function missingValues(rows: Grid, width: number, markers: Set<string>, trim: boolean): MissingReport {
  const columns = Array.from({ length: width }, () => ({ missing: 0, found: new Map<string, number>() }));
  const gaps: number[] = [];
  let missing = 0;
  rows.forEach((r, ri) => {
    let gap = false;
    for (let c = 0; c < width; c++) {
      let key: string | null;
      if (c >= r.length) key = NO_CELL;
      else {
        const v = trim ? r[c].trim() : r[c];
        key = v === '' ? '' : markers.has(v.toLowerCase()) ? v : null;
      }
      if (key === null) continue;
      gap = true; missing++;
      const col = columns[c];
      col.missing++;
      col.found.set(key, (col.found.get(key) ?? 0) + 1);
    }
    if (gap) gaps.push(ri);
  });
  return { columns, gaps, cells: rows.length * width, missing };
}

export interface Duplicates {
  /** For each row: the index of the row it repeats, -1 when it is the first of its kind, -2 for a blank row. */
  dupOf: number[];
  /** For each row: true when it is the last row with its key (for "keep the last copy"). */
  last: boolean[];
  duplicates: number;
  groups: number;
  /** Rows whose key columns are all empty: they are not compared, so they never count as duplicates. */
  noKey: number;
}

/**
 * A row's comparison key: chosen columns (or all), optionally ignoring case and extra spaces. Comparing whole
 * rows, empty cells at the end do not count, so "1," and "1,," match "1". Returns null when every key cell is
 * empty.
 */
export function rowKey(r: string[], cols: number[] | null, width: number, ignoreCase: boolean, ignoreSpace: boolean): string | null {
  const pick = cols ?? Array.from({ length: Math.max(width, r.length) }, (_, i) => i);
  const vals = pick.map((i) => {
    let v = r[i] ?? '';
    if (ignoreSpace) v = v.trim().replace(/\s+/g, ' ');
    if (ignoreCase) v = v.toLowerCase();
    return v;
  });
  if (!cols) while (vals.length && vals[vals.length - 1] === '') vals.pop();
  if (vals.every((v) => v.trim() === '')) return null;
  return vals.join('\u0000');
}

/**
 * Finds rows that repeat an earlier row. Blank rows are left out (-2). With key columns, a row whose keys are
 * all empty is never matched: rows that lack an email are not copies of each other.
 */
export function findDuplicates(rows: Grid, cols: number[] | null, width: number, ignoreCase: boolean, ignoreSpace: boolean): Duplicates {
  const first = new Map<string, number>();
  const lastAt = new Map<string, number>();
  let noKey = 0;
  // null: a blank row; undefined: no key to compare.
  const keys: (string | null | undefined)[] = rows.map((r, i) => {
    if (isEmptyRow(r)) return null;
    const k = rowKey(r, cols, width, ignoreCase, ignoreSpace);
    if (k === null) { noKey++; return undefined; }
    lastAt.set(k, i);
    return k;
  });
  const dupOf: number[] = [];
  const groups = new Set<string>();
  let duplicates = 0;
  keys.forEach((k, i) => {
    if (k === null) { dupOf.push(-2); return; }
    if (k === undefined) { dupOf.push(-1); return; }
    const f = first.get(k);
    if (f === undefined) { first.set(k, i); dupOf.push(-1); } else { dupOf.push(f); duplicates++; groups.add(k); }
  });
  return { dupOf, last: keys.map((k, i) => k === undefined || (k !== null && lastAt.get(k) === i)), duplicates, groups: groups.size, noKey };
}

/** Joins chosen cells with a separator, leaving out empty ones when asked. */
export function joinCells(r: string[], cols: number[], sep: string, skipEmpty: boolean): string {
  const vals = cols.map((c) => r[c] ?? '');
  return (skipEmpty ? vals.filter((v) => v.trim() !== '') : vals).join(sep);
}

/**
 * Rows with chosen columns joined into one new cell. The new cell goes at the end or where the first chosen
 * column was; the originals are kept or removed. Every row is first padded to `width`.
 */
export function mergeRow(r: string[], width: number, cols: number[], merged: string, keep: boolean, place: 'end' | 'first'): string[] {
  const row = r.length < width ? [...r, ...Array<string>(width - r.length).fill('')] : [...r];
  const drop = new Set(keep ? [] : cols);
  let at = Infinity;
  for (const c of cols) if (c < at) at = c;
  const out: string[] = [];
  row.forEach((c, i) => {
    if (place === 'first' && i === at) out.push(merged);
    if (!drop.has(i)) out.push(c);
  });
  if (place === 'end') out.push(merged);
  return out;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/**
 * Splits one cell by a separator. `max` (0 = no limit) caps the parts: the rest stays whole in the last part,
 * or in the first when counting from the end. `collapse` treats repeated separators as one.
 */
export function splitCell(v: string, sep: string, max: number, fromEnd: boolean, collapse: boolean, trim: boolean, cap = 100): string[] {
  let s = trim ? v.trim() : v;
  if (!sep || !s) return [s];
  const unit = escapeRe(sep);
  if (collapse) s = s.replace(new RegExp(`^(?:${unit})+|(?:${unit})+$`, 'g'), '');
  const re = new RegExp(collapse ? `(?:${unit})+` : unit, 'g');
  let cuts: [number, number][] = [];
  for (let m = re.exec(s); m; m = re.exec(s)) { cuts.push([m.index, m.index + m[0].length]); if (!m[0].length) re.lastIndex++; }
  const limit = Math.min(max > 0 ? max : cap, cap);
  if (cuts.length > limit - 1) cuts = fromEnd ? cuts.slice(cuts.length - (limit - 1)) : cuts.slice(0, limit - 1);
  const parts: string[] = [];
  let from = 0;
  for (const [a, b] of cuts) { parts.push(s.slice(from, a)); from = b; }
  parts.push(s.slice(from));
  return trim ? parts.map((p) => p.trim()) : parts;
}
