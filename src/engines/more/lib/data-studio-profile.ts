// Batch data-studio: CSV Analyzer. A profile of every column (type, counts, range, averages, spread, the most common
// values and a histogram) and a summary of the whole table. Pure functions, unit tested.
import {
  isNA, TYPE_LABEL, cellValue, fmtNum, formatDate, formatValue, inferColumn, isDateType, isNumeric, toCsv,
  type ColumnKind, type Table,
} from './data-studio';

export interface Bin { from: number; to: number; count: number }

export interface ColumnProfile {
  name: string;
  index: number;
  kind: ColumnKind;
  /** Filled cells. */
  count: number;
  /** Blank cells (spaces only count as blank). */
  empty: number;
  /** Cells such as "N/A", "null" or "-". */
  missing: number;
  /** Filled cells that do not match the column's type (text in a number column). */
  other: number;
  /** Different filled values. */
  distinct: number;
  min?: number;
  max?: number;
  mean?: number;
  median?: number;
  /** Sample standard deviation (n − 1). */
  std?: number;
  sum?: number;
  /** Shortest and longest text, in characters. */
  minLength?: number;
  maxLength?: number;
  /** Up to five values with their counts, most common first. */
  top: [string, number][];
  histogram?: Bin[];
}

export interface TableProfile {
  rows: number;
  columns: number;
  cells: number;
  emptyCells: number;
  /** Rows that repeat an earlier row exactly. */
  duplicateRows: number;
  profiles: ColumnProfile[];
}

/** 1, 2, 2.5, 5 or 10 times a power of ten: a step that makes round bin edges and axis ticks. */
export function niceStep(raw: number): number {
  if (!(raw > 0) || !Number.isFinite(raw)) return 1;
  const p = 10 ** Math.floor(Math.log10(raw));
  const f = raw / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
}

const DAY = 86_400_000;

/**
 * Equal-width bins over sorted values. Whole numbers with a small range get one bin per value (ratings 1 to 5);
 * other numbers get round edges (0–10, 10–20…), about `target` bins. Each bin holds from ≤ v < to; the last includes to.
 */
export function histogram(sorted: Float64Array, integer: boolean, target = 16, dates = false): Bin[] {
  const n = sorted.length;
  if (!n) return [];
  const min = sorted[0], max = sorted[n - 1];
  if (min === max) return [{ from: min, to: max, count: n }];
  if (integer && max - min <= 30) {
    // One bar per whole number: from and to are the same value.
    const bins: Bin[] = Array.from({ length: max - min + 1 }, (_, i) => ({ from: min + i, to: min + i, count: 0 }));
    for (let i = 0; i < n; i++) bins[sorted[i] - min].count++;
    return bins;
  }
  let step = niceStep((max - min) / target);
  if (dates) step = Math.max(DAY, step);
  if (integer) step = Math.max(1, Math.ceil(step));
  // Edges are rounded to the step's decimals, and a value a rounding error below an edge (0.3 is 2.9999… tenths
  // above 0) counts in the bin that starts at that edge, as it would on paper.
  const decimals = Math.min(20, Math.max(0, 1 - Math.floor(Math.log10(step))));
  const edge = (v: number) => Number(v.toFixed(decimals));
  const start = edge(Math.floor(min / step + 1e-9) * step);
  const count = Math.min(400, Math.max(1, Math.ceil((max - start) / step - 1e-9)));
  const bins: Bin[] = Array.from({ length: count }, (_, i) => ({ from: edge(start + i * step), to: edge(start + (i + 1) * step), count: 0 }));
  for (let i = 0; i < n; i++) bins[Math.max(0, Math.min(count - 1, Math.floor((sorted[i] - start) / step + 1e-9)))].count++;
  return bins;
}

/** The middle value of sorted numbers (the mean of the two middle ones for an even count). */
export function median(sorted: Float64Array): number {
  const n = sorted.length;
  if (!n) return NaN;
  const h = n >> 1;
  return n % 2 ? sorted[h] : (sorted[h - 1] + sorted[h]) / 2;
}

/** Ties between equally common values go to the one that sorts first, so the list is the same every time. */
const before = (a: [string, number], b: [string, number]) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);

/**
 * The `k` most common values, most common first. One pass that keeps a short list, so a column of 500,000
 * different IDs is not sorted whole just to find its top five.
 */
export function topValues(counts: Map<string, number>, k: number): [string, number][] {
  const best: [string, number][] = [];
  for (const e of counts) {
    if (best.length === k && before(e, best[k - 1]) >= 0) continue;
    let i = best.length < k ? best.length : k - 1;
    if (best.length < k) best.push(e); else best[i] = e;
    while (i > 0 && before(best[i], best[i - 1]) < 0) { [best[i], best[i - 1]] = [best[i - 1], best[i]]; i--; }
  }
  return best;
}

/**
 * Profiles one column, a slice of rows at a time, so the page can draw between slices of a large file.
 * Call add() for every row once (in any slices), then result().
 */
export class ColumnProfiler {
  private counts = new Map<string, number>();
  private empty = 0; private missing = 0; private other = 0; private minLength = Infinity; private maxLength = 0;
  private values: Float64Array | null;
  private nv = 0;
  private seen = 0;
  private readonly typed: boolean;
  constructor(total: number, readonly index: number, readonly name: string, readonly kind: ColumnKind) {
    this.typed = kind.type !== 'text' && kind.type !== 'empty';
    this.values = isNumeric(kind.type) || isDateType(kind.type) ? new Float64Array(total) : null;
  }
  add(rows: string[][], from: number, to: number): void {
    const { counts, kind, index: c } = this;
    for (let i = from; i < to; i++) {
      this.seen++;
      const v = (rows[i][c] ?? '').trim();
      if (!v) { this.empty++; continue; }
      counts.set(v, (counts.get(v) ?? 0) + 1);
      const len = v.length;
      if (len < this.minLength) this.minLength = len;
      if (len > this.maxLength) this.maxLength = len;
      if (isNA(v)) { this.missing++; continue; }
      if (!this.typed) continue;
      const n = cellValue(kind, v);
      if (n === null) { this.other++; continue; }
      if (this.values) this.values[this.nv++] = n;
    }
  }
  result(): ColumnProfile {
    const { kind, nv } = this;
    const count = this.seen - this.empty;
    const p: ColumnProfile = {
      name: this.name, index: this.index, kind, count, empty: this.empty, missing: this.missing, other: this.other,
      distinct: this.counts.size, top: topValues(this.counts, 5),
    };
    if (kind.type === 'text' && count) { p.minLength = this.minLength; p.maxLength = this.maxLength; }
    if (this.values && nv) {
      const sorted = this.values.subarray(0, nv).sort();
      let sum = 0;
      for (let i = 0; i < nv; i++) sum += sorted[i];
      const mean = sum / nv;
      let sq = 0;
      for (let i = 0; i < nv; i++) sq += (sorted[i] - mean) ** 2;
      p.min = sorted[0];
      p.max = sorted[nv - 1];
      p.median = median(sorted);
      p.mean = mean;
      if (isNumeric(kind.type)) {
        p.sum = sum;
        p.std = nv > 1 ? Math.sqrt(sq / (nv - 1)) : 0;
      }
      p.histogram = histogram(sorted, kind.type === 'integer' || isDateType(kind.type), 16, isDateType(kind.type));
    }
    return p;
  }
}

/** Profiles one column in one go. */
export function profileColumn(rows: string[][], c: number, name: string, kind: ColumnKind = inferColumn(rows, c)): ColumnProfile {
  const p = new ColumnProfiler(rows.length, c, name, kind);
  p.add(rows, 0, rows.length);
  return p.result();
}

/** Counts blank cells and repeated rows, a slice of rows at a time. */
export class FactsCounter {
  emptyCells = 0;
  duplicateRows = 0;
  /** Rows by a 53-bit hash of their cells; rows with the same hash are compared cell by cell. */
  private seen = new Map<number, string[][]>();
  add(rows: string[][], from: number, to: number): void {
    for (let i = from; i < to; i++) {
      const r = rows[i];
      // Two FNV-1a hashes over the cells, with a separator between cells.
      let a = 0x811c9dc5, b = 0x01000193 ^ r.length;
      for (const v of r) {
        if (!v || !v.trim()) this.emptyCells++;
        for (let k = 0; k < v.length; k++) {
          const ch = v.charCodeAt(k);
          a = Math.imul(a ^ ch, 0x01000193);
          b = Math.imul(b ^ ch, 0x5bd1e995);
        }
        a = Math.imul(a ^ 0x1f, 0x01000193);
        b = Math.imul(b ^ 0x1f, 0x5bd1e995);
      }
      const key = (a >>> 0) * 2097152 + ((b >>> 0) & 0x1fffff);
      const same = this.seen.get(key);
      if (!same) { this.seen.set(key, [r]); continue; }
      if (same.some((s) => s.length === r.length && s.every((v, k) => v === r[k]))) this.duplicateRows++;
      else same.push(r);
    }
  }
  result(): { emptyCells: number; duplicateRows: number } { return { emptyCells: this.emptyCells, duplicateRows: this.duplicateRows }; }
}

/** Counts blank cells and repeated rows across the whole table. */
export function tableFacts(t: Table): { emptyCells: number; duplicateRows: number } {
  const f = new FactsCounter();
  f.add(t.rows, 0, t.rows.length);
  return f.result();
}

/** Profiles a whole table at once (the page uses the same pieces one column at a time). */
export function profileTable(t: Table): TableProfile {
  return {
    rows: t.rows.length, columns: t.columns.length, cells: t.rows.length * t.columns.length, ...tableFacts(t),
    profiles: t.columns.map((name, c) => profileColumn(t.rows, c, name)),
  };
}

/** A value of the column for people (dates as dates). */
export const show = (p: ColumnProfile, n: number | undefined) => (n === undefined || !Number.isFinite(n) ? '' : formatValue(p.kind, n));

/** The spread for people: a number, or a length of time for dates. */
export function showMean(p: ColumnProfile): string {
  if (p.mean === undefined) return '';
  return isDateType(p.kind.type) ? formatDate(p.mean, p.kind.type === 'datetime') : fmtNum(p.mean);
}

/** A figure for the CSV export: plain digits (no grouping commas), or a date. */
function plain(p: ColumnProfile, n: number | undefined): string {
  if (n === undefined || !Number.isFinite(n)) return '';
  if (isDateType(p.kind.type)) return formatDate(n, p.kind.type === 'datetime');
  return String(Number(n.toPrecision(12)));
}

/** The profile as CSV: one row per column. */
export function profileToCsv(tp: TableProfile): string {
  const head = ['Column', 'Type', 'Filled', 'Empty', 'Missing markers', 'Not matching type', 'Distinct', 'Min', 'Max', 'Mean', 'Median', 'Standard deviation', 'Sum', 'Shortest text', 'Longest text', 'Most common values'];
  const rows = tp.profiles.map((p) => [
    p.name, TYPE_LABEL[p.kind.type], String(p.count), String(p.empty), String(p.missing), String(p.other), String(p.distinct),
    plain(p, p.min), plain(p, p.max), plain(p, p.mean), plain(p, p.median), plain(p, p.std), plain(p, p.sum),
    p.minLength === undefined ? '' : String(p.minLength), p.maxLength === undefined ? '' : String(p.maxLength),
    p.top.map(([v, n]) => `${v} (${n})`).join('; '),
  ]);
  return toCsv(head, rows);
}
