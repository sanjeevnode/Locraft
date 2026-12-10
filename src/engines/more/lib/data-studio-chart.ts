// Batch data-studio: CSV Charts. Groups and adds up the data, picks round axis ticks, thins very long series, and
// lays the chart out as a list of simple shapes. The page draws the shapes as SVG with the theme's chart colours;
// the download writes the same shapes as an SVG file with the colours filled in. Pure functions, unit tested.
import { cellValue, compactNum, fmtNum, formatDate, isDateType, isNumeric, plural, type ColumnKind, type Table } from './data-studio';
import { niceStep } from './data-studio-profile';

export type ChartKind = 'bar' | 'line' | 'area' | 'pie' | 'scatter';
export type Agg = 'sum' | 'count' | 'mean';
export type ChartOrder = 'data' | 'value' | 'label';
/** `slots` (one per y column, 0 to 5) fixes each column's colour; without it columns are coloured in order. */
export interface ChartSpec { kind: ChartKind; x: number; ys: number[]; agg: Agg; order: ChartOrder; slots?: number[] }

/** Points drawn at most; longer data is thinned, and the chart says so. */
export const MAX_POINTS = 10_000;
/** Bars at most: the largest groups are kept. */
export const MAX_BARS = 50;
/** Pie slices with their own colour; the rest are added up as "Other". */
export const MAX_SLICES = 6;
/**
 * Series at most. The site has three chart colours (--chart-1 to --chart-3, checked for colour-blind separation);
 * series 4 to 6 reuse them with stripes (bars, slices) or dashes (lines), so no two series look the same.
 */
export const MAX_SERIES = 6;
/** Dots cannot carry stripes or dashes, so a scatter chart shows the three plain colours only. */
export const MAX_SCATTER_SERIES = 3;

export type XKind = 'category' | 'number' | 'date';

export interface Prepared {
  kind: ChartKind;
  xKind: XKind;
  xName: string;
  /** "Sum of Revenue", "Rows", "Revenue". */
  yLabel: string;
  /** The default title: "Sum of Revenue by Region". */
  title: string;
  series: string[];
  /** The colour of each series. It follows the column, so taking one column away does not repaint the others. */
  paints: Paint[];
  /** Category charts: the labels and one value per series and label (null: nothing to add up). */
  categories?: string[];
  values?: (number | null)[][];
  /** Lines over numbers or dates, and scatter charts: points per series, sorted by x for lines. */
  points?: { x: number; y: number }[][];
  /** For dates on the x axis: show times too. */
  xTime?: boolean;
  /** Pie: the last slice is "Other". */
  other?: boolean;
  notes: string[];
  error?: string;
}

const AGG_LABEL: Record<Agg, string> = { sum: 'Sum of', count: 'Count of', mean: 'Average' };
const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

/** How to read the x column: as words, numbers or dates. */
export function xKindOf(kind: ColumnKind): XKind {
  return isNumeric(kind.type) ? 'number' : isDateType(kind.type) ? 'date' : 'category';
}

/**
 * Largest-Triangle-Three-Buckets: keeps `limit` of the points (always the first and last) so the line keeps
 * its peaks and dips. Points must be sorted by x.
 */
export function lttb(points: { x: number; y: number }[], limit: number): { x: number; y: number }[] {
  const n = points.length;
  if (limit >= n) return points;
  if (limit < 3) return stride(points, limit);
  const out = [points[0]];
  const every = (n - 2) / (limit - 2);
  let a = 0;
  for (let i = 0; i < limit - 2; i++) {
    const start = Math.floor(i * every) + 1, end = Math.floor((i + 1) * every) + 1;
    const nextStart = end, nextEnd = Math.min(n, Math.floor((i + 2) * every) + 1);
    let ax = 0, ay = 0;
    for (let j = nextStart; j < nextEnd; j++) { ax += points[j].x; ay += points[j].y; }
    const len = Math.max(1, nextEnd - nextStart);
    ax /= len; ay /= len;
    let best = start, area = -1;
    for (let j = start; j < end; j++) {
      const s = Math.abs((points[a].x - ax) * (points[j].y - points[a].y) - (points[a].x - points[j].x) * (ay - points[a].y));
      if (s > area) { area = s; best = j; }
    }
    out.push(points[best]);
    a = best;
  }
  out.push(points[n - 1]);
  return out;
}

/** Every k-th item, so `limit` are left, evenly spread from first to last. */
export function stride<T>(items: T[], limit: number): T[] {
  if (items.length <= limit) return items;
  const out: T[] = [];
  const step = items.length / limit;
  for (let i = 0; i < limit; i++) out.push(items[Math.floor(i * step)]);
  return out;
}

/** Groups rows by the x cell and adds up each y column. */
function group(table: Table, kinds: ColumnKind[], spec: ChartSpec, ys: number[]) {
  const xk = kinds[spec.x];
  const keys: string[] = [];
  const at = new Map<string, number>();
  const sums: number[][] = ys.map(() => []);
  const ns: number[][] = ys.map(() => []);
  const rows: number[] = [];
  const skipped = ys.map(() => 0);
  for (const r of table.rows) {
    const key = (r[spec.x] ?? '').trim() || '(blank)';
    let g = at.get(key);
    if (g === undefined) { g = keys.length; at.set(key, g); keys.push(key); rows.push(0); sums.forEach((s) => s.push(0)); ns.forEach((s) => s.push(0)); }
    rows[g]++;
    if (spec.agg === 'count') continue;
    ys.forEach((c, s) => {
      const cell = (r[c] ?? '').trim();
      if (!cell) return;
      const v = cellValue(kinds[c], cell);
      if (v === null) { skipped[s]++; return; }
      sums[s][g!] += v; ns[s][g!]++;
    });
  }
  const values = spec.agg === 'count' ? [rows.slice()] : ys.map((_, s) => sums[s].map((sum, g) => (ns[s][g] ? (spec.agg === 'mean' ? sum / ns[s][g] : sum) : null)));
  return { keys, values, skipped, xk };
}

/** Turns the table and the choices into what the chart shows, with notes on anything left out. */
export function prepareChart(table: Table, kinds: ColumnKind[], spec: ChartSpec): Prepared {
  const xName = table.columns[spec.x] ?? '';
  const numericYs = spec.ys.filter((c) => isNumeric(kinds[c]?.type ?? 'text'));
  const pieLike = spec.kind === 'pie';
  const usesY = spec.kind === 'scatter' || spec.agg !== 'count';
  const cap = spec.kind === 'scatter' ? MAX_SCATTER_SERIES : MAX_SERIES;
  const ys = (pieLike ? numericYs.slice(0, 1) : numericYs).slice(0, cap);
  const xKind = spec.kind === 'bar' || spec.kind === 'pie' ? 'category' : xKindOf(kinds[spec.x]);
  const yName = (c: number) => table.columns[c];
  const yLabel = !usesY ? 'Rows' : ys.length === 1 ? (spec.kind === 'scatter' ? yName(ys[0]) : `${AGG_LABEL[spec.agg]} ${yName(ys[0])}`) : spec.kind === 'scatter' ? 'Value' : spec.agg === 'sum' ? 'Sum' : 'Average';
  // Each column keeps its colour slot; a scatter chart has only the three plain colours, so it uses them in order.
  const paints: Paint[] = !usesY ? ['s0'] : spec.kind === 'scatter' ? ys.map((_, i) => SERIES[i])
    : ys.map((c, i) => SERIES[Math.max(0, Math.min(MAX_SERIES - 1, spec.slots?.[spec.ys.indexOf(c)] ?? i))]);
  const base: Prepared = {
    kind: spec.kind, xKind, xName, yLabel, series: [], paints, notes: [],
    title: !usesY ? `Rows by ${xName}` : ys.length === 1 ? `${yLabel} by ${xName}` : `${ys.map(yName).join(', ')} by ${xName}`,
    xTime: kinds[spec.x]?.type === 'datetime',
  };
  if (!table.rows.length) return { ...base, error: 'There are no rows to chart.' };
  if (usesY && !ys.length) {
    return { ...base, error: numericYs.length || kinds.some((k) => isNumeric(k.type)) ? 'Choose a column of numbers to plot.' : 'This file has no columns of numbers. Choose Count rows to chart how many rows each value has.' };
  }
  if (!pieLike && usesY && numericYs.length > cap) base.notes.push(`Only the first ${cap} columns are drawn${spec.kind === 'scatter' ? ', one per chart colour' : ''}.`);
  const notNumbers = spec.ys.filter((c) => !numericYs.includes(c));
  if (usesY && notNumbers.length) base.notes.push(`Left out ${notNumbers.map((c) => table.columns[c]).join(', ')}: ${notNumbers.length === 1 ? 'it is not a column' : 'they are not columns'} of numbers.`);
  if (pieLike && spec.agg !== 'count' && spec.ys.length > 1) base.notes.push('A pie chart shows one column: the first one chosen.');

  // Scatter: one point per row.
  if (spec.kind === 'scatter') {
    if (xKind === 'category') return { ...base, error: `A scatter chart needs numbers or dates across the bottom, and ${xName} is text. Choose another X column, or use a bar chart.` };
    const per = Math.floor(MAX_POINTS / ys.length);
    let badX = 0;
    const points = ys.map(() => [] as { x: number; y: number }[]);
    const skipped = ys.map(() => 0);
    for (const r of table.rows) {
      const xv = cellValue(kinds[spec.x], r[spec.x] ?? '');
      if (xv === null) { if ((r[spec.x] ?? '').trim()) badX++; continue; }
      ys.forEach((c, s) => {
        const cell = (r[c] ?? '').trim();
        if (!cell) return;
        const v = cellValue(kinds[c], cell);
        if (v === null) skipped[s]++; else points[s].push({ x: xv, y: v });
      });
    }
    const total = points.reduce((t, p) => t + p.length, 0);
    const shown = points.map((p) => stride(p, per));
    if (total > MAX_POINTS) base.notes.push(`Showing ${shown.reduce((t, p) => t + p.length, 0).toLocaleString('en-US')} of ${total.toLocaleString('en-US')} points, taken evenly through the file.`);
    noteSkipped(base, table, ys, skipped, badX, xName);
    if (!total) return { ...base, error: 'No row has both an X value and a number to plot.' };
    return { ...base, series: ys.map(yName), points: shown };
  }

  const { keys, values, skipped } = group(table, kinds, spec, usesY ? ys : []);
  const series = usesY ? ys.map(yName) : ['Rows'];
  noteSkipped(base, table, usesY ? ys : [], skipped, 0, xName);

  // Lines and areas over numbers or dates: one point per x value, in order.
  if ((spec.kind === 'line' || spec.kind === 'area') && xKind !== 'category') {
    const xs = keys.map((k) => cellValue(kinds[spec.x], k));
    const bad = xs.filter((v) => v === null).length;
    if (bad) base.notes.push(`Left out ${plural(bad, 'row group')} whose ${xName} is not a ${xKind === 'date' ? 'date' : 'number'}.`);
    const per = Math.floor(MAX_POINTS / series.length);
    let total = 0;
    const points = values.map((vals) => {
      const pts: { x: number; y: number }[] = [];
      vals.forEach((v, g) => { if (v !== null && xs[g] !== null) pts.push({ x: xs[g]!, y: v }); });
      pts.sort((a, b) => a.x - b.x);
      total += pts.length;
      return pts;
    });
    const shown = points.map((p) => lttb(p, per));
    if (total > MAX_POINTS) base.notes.push(`Showing ${shown.reduce((t, p) => t + p.length, 0).toLocaleString('en-US')} of ${total.toLocaleString('en-US')} points. The thinning keeps every peak and dip that shows at this size.`);
    if (!total) return { ...base, series, error: 'There is nothing to plot: no row has both values.' };
    return { ...base, series, points: shown };
  }

  // Bars, pies, and lines over words: one value per group.
  let order = keys.map((_, i) => i);
  const lead = values[0];
  const byValue = (a: number, b: number) => (lead[b] ?? -Infinity) - (lead[a] ?? -Infinity);
  const byLabel = (a: number, b: number) => {
    if (xKindOf(kinds[spec.x]) !== 'category') {
      const va = cellValue(kinds[spec.x], keys[a]), vb = cellValue(kinds[spec.x], keys[b]);
      if (va !== null && vb !== null) return va - vb;
    }
    return collator.compare(keys[a], keys[b]);
  };

  if (spec.kind === 'pie') {
    if (lead.some((v) => v !== null && v < 0)) return { ...base, series, error: 'A pie chart cannot show totals below zero. Try a bar chart.' };
    order = order.filter((g) => (lead[g] ?? 0) > 0).sort(byValue);
    if (!order.length) return { ...base, series, error: 'Every total is zero, so there is nothing to divide into slices.' };
    let other = false;
    let rest = 0;
    if (order.length > MAX_SLICES) {
      for (const g of order.slice(MAX_SLICES)) rest += lead[g] ?? 0;
      base.notes.push(`The ${order.length - MAX_SLICES} smallest of ${order.length} groups are added up as Other.`);
      order = order.slice(0, MAX_SLICES);
      other = true;
    }
    const categories = order.map((g) => keys[g]);
    const vals = order.map((g) => lead[g]);
    if (other) { categories.push('Other'); vals.push(rest); }
    return { ...base, series, categories, values: [vals], other };
  }

  const limit = spec.kind === 'bar' ? MAX_BARS : MAX_POINTS;
  if (order.length > limit) {
    if (spec.kind === 'bar') {
      const keep = new Set([...order].sort(byValue).slice(0, limit));
      order = order.filter((g) => keep.has(g));
      base.notes.push(`Showing the ${limit} largest of ${keys.length.toLocaleString('en-US')} groups.`);
    } else {
      order = stride(order, limit);
      base.notes.push(`Showing ${limit.toLocaleString('en-US')} of ${keys.length.toLocaleString('en-US')} points, taken evenly through the file.`);
    }
  }
  if (spec.order === 'value') order.sort(byValue);
  else if (spec.order === 'label') order.sort(byLabel);
  return { ...base, xKind: 'category', series, categories: order.map((g) => keys[g]), values: values.map((v) => order.map((g) => v[g])) };
}

function noteSkipped(p: Prepared, table: Table, ys: number[], skipped: number[], badX: number, xName: string) {
  ys.forEach((c, s) => { if (skipped[s]) p.notes.push(`Skipped ${plural(skipped[s], 'cell')} in ${table.columns[c]} that ${skipped[s] === 1 ? 'is' : 'are'} not a number.`); });
  if (badX) p.notes.push(`Skipped ${plural(badX, 'row')} whose ${xName} could not be read.`);
}

// ---------- axes ----------

/** Round ticks covering lo..hi: about `target` of them, on a 1, 2, 2.5 or 5 step. */
export function niceTicks(lo: number, hi: number, target = 5, whole = false): { lo: number; hi: number; ticks: number[] } {
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return { lo: 0, hi: 1, ticks: [0, 1] };
  if (lo === hi) { const d = lo === 0 ? 1 : Math.abs(lo) * 0.1; lo -= d; hi += d; }
  let step = niceStep((hi - lo) / target);
  // Counts and other whole numbers get whole ticks: 0, 1, 2 rather than 0, 0.5, 1.
  if (whole && step % 1) step = Math.ceil(step);
  // Round each tick to the step's own decimals (not to significant digits), so ticks on large numbers with a
  // small range (1,000,000,000,000,001 to …003) stay apart.
  const decimals = Math.min(20, Math.max(0, 1 - Math.floor(Math.log10(step))));
  const round = (v: number) => Number(v.toFixed(decimals));
  const a = round(Math.floor(lo / step) * step), b = round(Math.ceil(hi / step) * step);
  const ticks: number[] = [];
  for (let i = 0; i <= 200; i++) { const v = round(a + i * step); if (v > b + step / 2) break; ticks.push(v); }
  return { lo: a, hi: b, ticks };
}

const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const H = 3_600_000, D = 24 * H;
const UNITS: { ms: number; months?: number }[] = [
  { ms: H }, { ms: 3 * H }, { ms: 6 * H }, { ms: 12 * H }, { ms: D }, { ms: 2 * D }, { ms: 7 * D }, { ms: 14 * D },
  { ms: 30 * D, months: 1 }, { ms: 61 * D, months: 2 }, { ms: 91 * D, months: 3 }, { ms: 182 * D, months: 6 },
  { ms: 365 * D, months: 12 }, { ms: 730 * D, months: 24 }, { ms: 1826 * D, months: 60 }, { ms: 3652 * D, months: 120 },
  { ms: 7305 * D, months: 240 }, { ms: 18262 * D, months: 600 }, { ms: 36525 * D, months: 1200 },
];

/** Ticks on calendar boundaries (hours, days, weeks, months, years) and how to label them. */
export function dateTicks(lo: number, hi: number, target = 6): { ticks: number[]; label: (ms: number) => string } {
  if (hi <= lo) return { ticks: [lo], label: (ms) => formatDate(ms) };
  const unit = UNITS.find((u) => (hi - lo) / u.ms <= target) ?? UNITS[UNITS.length - 1];
  const ticks: number[] = [];
  if (unit.months) {
    const d = new Date(lo);
    let y = d.getUTCFullYear(), m = d.getUTCMonth();
    // Start at the first boundary on or after lo, on a multiple of the step.
    let total = y * 12 + m;
    total = Math.ceil(total / unit.months) * unit.months;
    if (Date.UTC(Math.floor(total / 12), total % 12, 1) < lo) total += unit.months;
    for (; ticks.length < 100; total += unit.months) {
      y = Math.floor(total / 12); m = total % 12;
      const t = Date.UTC(y, m, 1);
      if (t > hi) break;
      ticks.push(t);
    }
    const yearly = unit.months % 12 === 0;
    return { ticks, label: (ms) => { const dd = new Date(ms); return yearly ? String(dd.getUTCFullYear()) : `${MONTH[dd.getUTCMonth()]} ${dd.getUTCFullYear()}`; } };
  }
  const first = Math.ceil(lo / unit.ms) * unit.ms;
  for (let t = first; t <= hi && ticks.length < 100; t += unit.ms) ticks.push(t);
  const daily = unit.ms >= D;
  return {
    ticks,
    label: (ms) => {
      const dd = new Date(ms);
      const day = `${dd.getUTCDate()} ${MONTH[dd.getUTCMonth()]}`;
      return daily ? day : `${day} ${String(dd.getUTCHours()).padStart(2, '0')}:00`;
    },
  };
}

// ---------- layout ----------

/** Colour roles: text, grid lines, surface, series 0 to 5, and Other. Series 3 to 5 are 0 to 2 with stripes or dashes. */
export type Paint = 'ink' | 'muted' | 'grid' | 'axis' | 'surface' | 's0' | 's1' | 's2' | 's3' | 's4' | 's5' | 'other';
export const SERIES: Paint[] = ['s0', 's1', 's2', 's3', 's4', 's5'];
/** The colours a scene needs, as real values: everything but the striped series, which reuse s0 to s2. */
export type Palette = Record<Exclude<Paint, 's3' | 's4' | 's5'>, string>;
const STRIPED: Partial<Record<Paint, Paint>> = { s3: 's0', s4: 's1', s5: 's2' };
/** True for series drawn with stripes (fills) or dashes (lines). */
export const isStriped = (p: Paint) => p in STRIPED;
/** The plain colour behind a paint. */
export const baseOf = (p: Paint): Exclude<Paint, 's3' | 's4' | 's5'> => (STRIPED[p] ?? p) as Exclude<Paint, 's3' | 's4' | 's5'>;
/** Dashes for lines of series 4 to 6. */
export const DASH = '6 4';

export type Shape =
  | { k: 'path'; d: string; fill?: Paint; stroke?: Paint; width?: number; opacity?: number }
  | { k: 'line'; x1: number; y1: number; x2: number; y2: number; stroke: Paint }
  | { k: 'circle'; cx: number; cy: number; r: number; fill: Paint; ring?: boolean; opacity?: number }
  | { k: 'text'; x: number; y: number; text: string; fill: Paint; size: number; anchor?: 'start' | 'middle' | 'end'; weight?: number; mono?: boolean };

/** Where each value sits, so the page can show a tooltip for the nearest one. */
export type Hit =
  | { k: 'bands'; xs: number[]; band: number; top: number; bottom: number }
  | { k: 'points'; pts: { x: number; y: number; s: number; i: number }[] }
  | { k: 'slices'; cx: number; cy: number; r: number; angles: [number, number][] };

export interface Scene { width: number; height: number; shapes: Shape[]; hit?: Hit; plot: { left: number; top: number; right: number; bottom: number } }

/** About how wide text is, in pixels, without a page to measure it in. */
export function textWidth(s: string, size: number, mono = false): number {
  if (mono) return s.length * size * 0.6;
  let w = 0;
  for (const ch of s) w += /[il.,:;'|!]/.test(ch) ? 0.28 : /[mwMW@]/.test(ch) ? 0.85 : /[A-Z]/.test(ch) ? 0.66 : /\d/.test(ch) ? 0.58 : 0.53;
  return w * size;
}

/** Cuts text to fit a width, ending in "…". */
export function fitText(s: string, width: number, size: number): string {
  if (textWidth(s, size) <= width) return s;
  let out = s;
  while (out.length > 1 && textWidth(`${out}…`, size) > width) out = out.slice(0, -1);
  return out.length > 1 ? `${out.trimEnd()}…` : '';
}

const r1 = (n: number) => Math.round(n * 10) / 10;

/** A bar with a 4px round end away from the baseline and a square end on it. */
export function barPath(x: number, y0: number, w: number, y1: number): string {
  const up = y1 <= y0;
  const h = Math.abs(y0 - y1);
  const r = Math.min(4, w / 2, h);
  const xr = x + w;
  if (up) return `M${r1(x)},${r1(y0)}V${r1(y1 + r)}Q${r1(x)},${r1(y1)} ${r1(x + r)},${r1(y1)}H${r1(xr - r)}Q${r1(xr)},${r1(y1)} ${r1(xr)},${r1(y1 + r)}V${r1(y0)}Z`;
  return `M${r1(x)},${r1(y0)}V${r1(y1 - r)}Q${r1(x)},${r1(y1)} ${r1(x + r)},${r1(y1)}H${r1(xr - r)}Q${r1(xr)},${r1(y1)} ${r1(xr)},${r1(y1 - r)}V${r1(y0)}Z`;
}

/** A value for a tooltip or a table: grouped digits, or a date. */
export function showX(p: Prepared, v: number | string): string {
  if (typeof v === 'string') return v;
  return p.xKind === 'date' ? formatDate(v, Boolean(p.xTime)) : fmtNum(v);
}

interface LegendItem { name: string; paint: Paint }

/** Legend rows: swatch and name, wrapped to the width. Lines get a short line (dashed for series 4 to 6). Returns the height used. */
function legend(shapes: Shape[], items: LegendItem[], x: number, y: number, width: number, lines = false): number {
  let cx = x, cy = y;
  const key = lines ? 18 : 10;
  for (const it of items) {
    const label = fitText(it.name, Math.min(240, width - key - 14), 12);
    const w = key + 6 + textWidth(label, 12) + 20;
    if (cx > x && cx + w > x + width) { cx = x; cy += 20; }
    if (lines) shapes.push({ k: 'path', d: `M${cx},${cy - 4}h${key}`, stroke: it.paint, width: 2 });
    else shapes.push({ k: 'path', d: `M${cx},${cy - 9}h10v10h-10Z`, fill: it.paint });
    shapes.push({ k: 'text', x: cx + key + 6, y: cy, text: label, fill: 'ink', size: 12 });
    cx += w;
  }
  return cy - y + 20;
}

/**
 * Lays the chart out at a size: title, legend, axes with round ticks, then the bars, lines, areas, slices or dots.
 * Bars are at most 24px wide with a 2px gap between neighbours; lines are 2px; dots have a ring of the surface colour.
 */
export function layoutChart(p: Prepared, width: number, height: number, title: string): Scene {
  const shapes: Shape[] = [];
  const pad = 16;
  let top = pad + 4;
  if (title) { shapes.push({ k: 'text', x: pad, y: top + 12, text: fitText(title, width - pad * 2, 16), fill: 'ink', size: 16, weight: 600 }); top += 28; }
  const scene: Scene = { width, height, shapes, plot: { left: 0, top: 0, right: 0, bottom: 0 } };
  if (p.error) return scene;

  if (p.kind === 'pie') return layoutPie(p, scene, top);

  const multi = p.series.length > 1;
  if (multi) top += legend(shapes, p.series.map((name, i) => ({ name, paint: p.paints[i] })), pad, top + 12, width - pad * 2, p.kind === 'line' || p.kind === 'area') + 4;

  // The y axis: from zero for bars and areas.
  const all: number[] = [];
  if (p.values) for (const s of p.values) for (const v of s) if (v !== null) all.push(v);
  if (p.points) for (const s of p.points) for (const pt of s) all.push(pt.y);
  let lo = Infinity, hi = -Infinity;
  for (const v of all) { if (v < lo) lo = v; if (v > hi) hi = v; }
  if (!all.length) { lo = 0; hi = 1; }
  if (p.kind === 'bar' || p.kind === 'area') { lo = Math.min(0, lo); hi = Math.max(0, hi); }
  const yt = niceTicks(lo, hi, height < 300 ? 4 : 5, all.every(Number.isInteger));
  const yLabels = yt.ticks.map(compactNum);
  const yw = Math.max(...yLabels.map((s) => textWidth(s, 11, true)));
  // The axis name sits above the axis, on its own line.
  shapes.push({ k: 'text', x: pad, y: top + 14, text: fitText(p.yLabel, width - pad * 2, 12), fill: 'muted', size: 12, weight: 600 });
  top += 26;
  const left = pad + yw + 8, right = width - pad, bottom = height - 48;
  scene.plot = { left, top, right, bottom };
  const plotH = Math.max(40, bottom - top);
  const y = (v: number) => bottom - ((v - yt.lo) / (yt.hi - yt.lo || 1)) * plotH;
  yt.ticks.forEach((t, i) => {
    const yy = Math.round(y(t)) + 0.5;
    shapes.push({ k: 'line', x1: left, y1: yy, x2: right, y2: yy, stroke: t === 0 ? 'axis' : 'grid' });
    shapes.push({ k: 'text', x: left - 8, y: yy + 4, text: yLabels[i], fill: 'muted', size: 11, anchor: 'end', mono: true });
  });
  shapes.push({ k: 'text', x: (left + right) / 2, y: height - 10, text: fitText(p.xName, right - left, 12), fill: 'muted', size: 12, anchor: 'middle', weight: 600 });

  if (p.categories && p.values) layoutBands(p, scene, y, yt.lo);
  else if (p.points) layoutPoints(p, scene, y, yt.lo);
  return scene;
}

function layoutBands(p: Prepared, scene: Scene, y: (v: number) => number, floor: number) {
  const { shapes, plot } = scene;
  const cats = p.categories!, vals = p.values!;
  const n = cats.length, w = plot.right - plot.left;
  const band = w / Math.max(1, n);
  const xs = cats.map((_, i) => plot.left + band * (i + 0.5));
  const zero = y(Math.max(0, floor));
  // Category labels: as many as fit without touching, each cut to its share of the width.
  const widest = Math.max(...cats.map((c) => textWidth(c, 11)));
  const room = Math.max(28, Math.min(widest + 8, 140));
  const every = Math.max(1, Math.ceil(room / band));
  cats.forEach((c, i) => {
    if (i % every) return;
    shapes.push({ k: 'text', x: xs[i], y: plot.bottom + 18, text: fitText(c, band * every - 6, 11), fill: 'muted', size: 11, anchor: 'middle' });
  });
  if (p.kind === 'bar') {
    const s = vals.length;
    const gap = 2;
    const bw = Math.max(1, Math.min(24, (band * 0.8 - gap * (s - 1)) / s));
    const groupW = bw * s + gap * (s - 1);
    vals.forEach((series, si) => series.forEach((v, i) => {
      if (v === null) return;
      const x = xs[i] - groupW / 2 + si * (bw + gap);
      shapes.push({ k: 'path', d: barPath(x, zero, bw, y(v)), fill: p.paints[si] });
    }));
  } else {
    // Lines (and areas) through the groups, in order.
    vals.forEach((series, si) => drawLine(scene, series.map((v, i) => (v === null ? null : { x: xs[i], y: y(v) })), p.paints[si], p.kind === 'area' ? zero : null, n <= 40));
  }
  scene.hit = { k: 'bands', xs, band, top: plot.top, bottom: plot.bottom };
}

function drawLine(scene: Scene, pts: ({ x: number; y: number } | null)[], paint: Paint, areaBase: number | null, dots: boolean) {
  // Gaps (null) break the line into runs.
  const runs: { x: number; y: number }[][] = [[]];
  for (const pt of pts) { if (pt) runs[runs.length - 1].push(pt); else if (runs[runs.length - 1].length) runs.push([]); }
  for (const run of runs) {
    if (!run.length) continue;
    const d = run.map((pt, i) => `${i ? 'L' : 'M'}${r1(pt.x)},${r1(pt.y)}`).join('');
    if (areaBase !== null && run.length > 1) scene.shapes.push({ k: 'path', d: `${d}L${r1(run[run.length - 1].x)},${r1(areaBase)}L${r1(run[0].x)},${r1(areaBase)}Z`, fill: paint, opacity: 0.14 });
    scene.shapes.push({ k: 'path', d, stroke: paint, width: 2 });
    if (dots || run.length === 1) for (const pt of run) scene.shapes.push({ k: 'circle', cx: r1(pt.x), cy: r1(pt.y), r: 4, fill: paint, ring: true });
  }
}

function layoutPoints(p: Prepared, scene: Scene, y: (v: number) => number, floor: number) {
  const { shapes, plot } = scene;
  let lo = Infinity, hi = -Infinity;
  for (const s of p.points!) for (const pt of s) { if (pt.x < lo) lo = pt.x; if (pt.x > hi) hi = pt.x; }
  let ticks: number[], label: (v: number) => string;
  if (p.xKind === 'date') {
    if (lo === hi) { lo -= D; hi += D; }
    const dt = dateTicks(lo, hi, Math.max(2, Math.floor((plot.right - plot.left) / 96)));
    ticks = dt.ticks; label = dt.label;
  } else {
    if (lo === hi) { lo -= 1; hi += 1; }
    const nt = niceTicks(lo, hi, Math.max(2, Math.floor((plot.right - plot.left) / 80)));
    // Dots get round ends to the axis; a line runs exactly from its first point to its last.
    if (p.kind === 'scatter') { lo = nt.lo; hi = nt.hi; }
    ticks = nt.ticks; label = compactNum;
  }
  const x = (v: number) => plot.left + ((v - lo) / (hi - lo || 1)) * (plot.right - plot.left);
  for (const t of ticks) {
    const xx = Math.round(x(t)) + 0.5;
    if (xx < plot.left - 1 || xx > plot.right + 1) continue;
    shapes.push({ k: 'line', x1: xx, y1: plot.bottom, x2: xx, y2: plot.bottom + 4, stroke: 'axis' });
    shapes.push({ k: 'text', x: xx, y: plot.bottom + 18, text: label(t), fill: 'muted', size: 11, anchor: 'middle', mono: p.xKind === 'number' });
  }
  const zero = y(Math.max(0, floor));
  const hits: { x: number; y: number; s: number; i: number }[] = [];
  p.points!.forEach((series, si) => {
    const pts = series.map((pt) => ({ x: x(pt.x), y: y(pt.y) }));
    if (p.kind === 'scatter') {
      // Dots of 10px with a ring when there is room; smaller and see-through when there are many.
      const r = series.length > 2000 ? 2.5 : series.length > 300 ? 3 : 5;
      for (const pt of pts) shapes.push({ k: 'circle', cx: r1(pt.x), cy: r1(pt.y), r, fill: p.paints[si], ring: r >= 4, opacity: series.length > 300 ? 0.7 : 1 });
    } else {
      drawLine(scene, pts, p.paints[si], p.kind === 'area' ? zero : null, series.length <= 40);
    }
    pts.forEach((pt, i) => hits.push({ x: pt.x, y: pt.y, s: si, i }));
  });
  scene.hit = { k: 'points', pts: hits };
}

function layoutPie(p: Prepared, scene: Scene, top: number): Scene {
  const { shapes, width, height } = scene;
  const vals = p.values![0].map((v) => v ?? 0);
  const total = vals.reduce((a, b) => a + b, 0);
  const pad = 16;
  const side = width >= 560;
  const items = p.categories!.map((name, i) => ({ name: `${name}  ${pct(vals[i], total)}`, paint: (p.other && i === vals.length - 1 ? 'other' : SERIES[i]) as Paint }));
  let r: number, cx: number, cy: number;
  if (side) {
    r = Math.max(40, Math.min((height - top - pad) / 2, (width - pad * 2) * 0.32));
    cx = pad + r + 8; cy = top + (height - top - pad) / 2 + 4;
    let ly = cy - (items.length * 24) / 2 + 12;
    for (const it of items) {
      shapes.push({ k: 'path', d: `M${cx + r + 32},${ly - 9}h10v10h-10Z`, fill: it.paint });
      shapes.push({ k: 'text', x: cx + r + 48, y: ly, text: fitText(it.name, width - (cx + r + 48) - pad, 13), fill: 'ink', size: 13 });
      ly += 24;
    }
  } else {
    const legendTop = height - pad - Math.ceil(items.length / 2) * 20;
    r = Math.max(40, Math.min((legendTop - top - 16) / 2, width / 2 - pad));
    cx = width / 2; cy = top + r + 4;
    items.forEach((it, i) => {
      const lx = pad + (i % 2) * ((width - pad * 2) / 2), ly = legendTop + Math.floor(i / 2) * 20 + 12;
      shapes.push({ k: 'path', d: `M${lx},${ly - 9}h10v10h-10Z`, fill: it.paint });
      shapes.push({ k: 'text', x: lx + 16, y: ly, text: fitText(it.name, (width - pad * 2) / 2 - 24, 12), fill: 'ink', size: 12 });
    });
  }
  const angles: [number, number][] = [];
  let a = -Math.PI / 2;
  vals.forEach((v, i) => {
    const b = a + (v / total) * Math.PI * 2;
    angles.push([a, b]);
    const paint = items[i].paint;
    if (vals.length === 1) {
      shapes.push({ k: 'path', d: `M${r1(cx - r)},${r1(cy)}a${r1(r)},${r1(r)} 0 1,0 ${r1(r * 2)},0a${r1(r)},${r1(r)} 0 1,0 ${r1(-r * 2)},0Z`, fill: paint });
    } else {
      const large = b - a > Math.PI ? 1 : 0;
      const d = `M${r1(cx)},${r1(cy)}L${r1(cx + r * Math.cos(a))},${r1(cy + r * Math.sin(a))}A${r1(r)},${r1(r)} 0 ${large},1 ${r1(cx + r * Math.cos(b))},${r1(cy + r * Math.sin(b))}Z`;
      shapes.push({ k: 'path', d, fill: paint, stroke: 'surface', width: 2 });
    }
    a = b;
  });
  scene.hit = { k: 'slices', cx, cy, r, angles };
  scene.plot = { left: cx - r, top: cy - r, right: cx + r, bottom: cy + r };
  return scene;
}

/** A share as a percentage: 34%, 0.5%, under 0.1%. */
export function pct(v: number, total: number): string {
  if (!total) return '0%';
  const p = (v / total) * 100;
  if (p > 0 && p < 0.1) return 'under 0.1%';
  return `${p >= 10 ? Math.round(p) : Math.round(p * 10) / 10}%`;
}

// ---------- SVG file ----------

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The stripes for series 4 to 6: the colour at 45°, over a faint wash of it. */
export const STRIPE = { size: 6, line: 3, wash: 0.3 };

/** The scene as a standalone SVG file, with real colours (the page's theme at the moment of download). */
export function sceneToSvg(scene: Scene, colors: Palette, fonts = { sans: 'Instrument Sans, system-ui, sans-serif', mono: 'JetBrains Mono, ui-monospace, monospace' }): string {
  const c = (p: Paint) => colors[baseOf(p)];
  const fill = (p: Paint) => (isStriped(p) ? `url(#stripe-${p})` : c(p));
  const used = new Set(scene.shapes.flatMap((s) => (s.k === 'path' && s.fill && isStriped(s.fill) ? [s.fill] : [])));
  const out: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${scene.width}" height="${scene.height}" viewBox="0 0 ${scene.width} ${scene.height}">`,
  ];
  if (used.size) {
    out.push('<defs>');
    for (const p of used) {
      out.push(`<pattern id="stripe-${p}" patternUnits="userSpaceOnUse" width="${STRIPE.size}" height="${STRIPE.size}" patternTransform="rotate(45)"><rect width="${STRIPE.size}" height="${STRIPE.size}" fill="${c(p)}" fill-opacity="${STRIPE.wash}"/><rect width="${STRIPE.line}" height="${STRIPE.size}" fill="${c(p)}"/></pattern>`);
    }
    out.push('</defs>');
  }
  out.push(`<rect width="100%" height="100%" fill="${colors.surface}"/>`);
  for (const s of scene.shapes) {
    if (s.k === 'path') {
      const stroke = s.stroke ? ` stroke="${c(s.stroke)}" stroke-width="${s.width ?? 1}" stroke-linejoin="round" stroke-linecap="round"${isStriped(s.stroke) && !s.fill ? ` stroke-dasharray="${DASH}"` : ''}` : '';
      out.push(`<path d="${s.d}" fill="${s.fill ? fill(s.fill) : 'none'}"${s.opacity !== undefined ? ` fill-opacity="${s.opacity}"` : ''}${stroke}/>`);
    } else if (s.k === 'line') {
      out.push(`<line x1="${s.x1}" y1="${s.y1}" x2="${s.x2}" y2="${s.y2}" stroke="${c(s.stroke)}" stroke-width="1" shape-rendering="crispEdges"/>`);
    } else if (s.k === 'circle') {
      out.push(`<circle cx="${s.cx}" cy="${s.cy}" r="${s.r}" fill="${c(s.fill)}"${s.opacity !== undefined && s.opacity < 1 ? ` fill-opacity="${s.opacity}"` : ''}${s.ring ? ` stroke="${colors.surface}" stroke-width="2"` : ''}/>`);
    } else {
      out.push(`<text x="${r1(s.x)}" y="${r1(s.y)}" fill="${c(s.fill)}" font-family="${esc(s.mono ? fonts.mono : fonts.sans)}" font-size="${s.size}"${s.weight ? ` font-weight="${s.weight}"` : ''}${s.anchor && s.anchor !== 'start' ? ` text-anchor="${s.anchor}"` : ''}>${esc(s.text)}</text>`);
    }
  }
  out.push('</svg>');
  return out.join('\n');
}
