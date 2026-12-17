// Tables in a PDF page. A PDF has no tables, only text at positions and drawn lines, so they are
// rebuilt in two ways: from the ruling lines where a grid is drawn, and from text that lines up in
// columns where it is not. Everything here is plain geometry in points, measured from the top-left.
import type { Bit, Line } from './pdfword';

/** A straight line drawn on the page: `at` is its y if it runs across (its x if it runs down), from `a` to `b`. */
export interface Rule { at: number; a: number; b: number; color?: string }
/** A filled rectangle, such as the shading behind a header row. */
export interface Fill { x0: number; y0: number; x1: number; y1: number; color: string }
export interface Drawing { h: Rule[]; v: Rule[]; fills: Fill[] }
/** The colour of the border drawn on each side of a cell, where there is one. */
export interface Edges { top?: string; bottom?: string; left?: string; right?: string }
/** One cell: it starts at row `r`, column `c` and covers `rows` by `cols` of the grid. */
export interface Slot { r: number; c: number; rows: number; cols: number; bits: Bit[]; edges: Edges; fill?: string }
/** A table: column edges `xs`, row edges `ys` and its cells. `boxed` when the cells are drawn as boxes. */
export interface Grid { xs: number[]; ys: number[]; slots: Slot[]; boxed: boolean }
/** Text set in columns that read one after the other (a page laid out like a newspaper), not a table. */
export interface Columns { xs: number[]; top: number }
type ToLines = (bits: Bit[]) => Line[];

const MIN_RULE = 5;
const NEAR = 2.5;
const ASCENT = 0.8, DESCENT = 0.25;

// ---------- drawn lines ----------

/** Joins pieces of the same line (cell by cell borders, dashes, double lines) and drops specks. */
export function mergeRules(list: Rule[], tol = 1.5, gap = 2.5): Rule[] {
  const sorted = list.filter((r) => r.b > r.a).sort((p, q) => p.at - q.at);
  const out: Rule[] = [];
  for (let i = 0; i < sorted.length;) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1].at - sorted[i].at <= tol) j++;
    const band = sorted.slice(i, j + 1).sort((p, q) => p.a - q.a);
    let cur: { a: number; b: number; sum: number; len: number; color?: string } | null = null;
    const close = () => { if (cur && cur.b - cur.a >= MIN_RULE) out.push({ at: cur.sum / cur.len, a: cur.a, b: cur.b, color: cur.color }); };
    for (const r of band) {
      const len = r.b - r.a;
      if (cur && r.a <= cur.b + gap) { cur.b = Math.max(cur.b, r.b); cur.sum += r.at * len; cur.len += len; }
      else { close(); cur = { a: r.a, b: r.b, sum: r.at * len, len, color: r.color }; }
    }
    close();
    i = j + 1;
  }
  return out;
}

function cluster(values: number[], tol: number): number[] {
  const groups: number[][] = [];
  for (const v of [...values].sort((a, b) => a - b)) {
    const g = groups[groups.length - 1];
    if (g && v - g[0] <= tol) g.push(v); else groups.push([v]);
  }
  return groups.map((g) => g.reduce((a, b) => a + b, 0) / g.length);
}

/** The line drawn along `at` over at least half of `a`..`b`, as its colour. */
function drawn(rules: Rule[], at: number, a: number, b: number, tol = NEAR): string | undefined {
  for (const r of rules) {
    if (Math.abs(r.at - at) > tol) continue;
    if (Math.min(r.b, b) - Math.max(r.a, a) >= 0.5 * (b - a)) return r.color ?? '#000000';
  }
  return undefined;
}

// ---------- text in rows and columns ----------

interface Ink { x0: number; x1: number }

/** The stretches of text on a line, split where the gap is wider than `join` times the font size. */
function inkRuns(line: Line, join: number): Ink[] {
  const out: Ink[] = [];
  let lastSize = 0;
  for (const b of line.bits) {
    const last = out[out.length - 1];
    if (last && b.x - last.x1 <= join * Math.max(b.size, lastSize)) last.x1 = Math.max(last.x1, b.x + b.w);
    else out.push({ x0: b.x, x1: b.x + b.w });
    lastSize = b.size;
  }
  return out;
}
const fine = (line: Line) => inkRuns(line, 0.7);
const coarse = (line: Line) => inkRuns(line, 2);

const colAt = (xs: number[], x: number) => {
  let c = 0;
  while (c + 2 < xs.length && x >= xs[c + 1]) c++;
  return c;
};
const inked = (b: Bit) => b.str.trim().length > 0;
const topOf = (l: Line) => l.y - ASCENT * l.size;
const bottomOf = (l: Line) => l.y + DESCENT * l.size;

/** The columns a line has text in. A stretch of text lying over a column edge counts for both sides. */
function colsOf(line: Line, xs: number[]): Set<number> {
  const out = new Set<number>();
  for (const run of fine(line)) {
    const from = colAt(xs, run.x0 + 1), to = colAt(xs, Math.max(run.x0 + 1, run.x1 - 1));
    for (let c = from; c <= to; c++) out.add(c);
  }
  return out;
}

/** A gap running down between columns, from `a` to `b`. `x` is where the column edge goes: where the most rows leave room. */
interface River { a: number; b: number; x: number }

/**
 * The gaps that run down through the rows, which is where columns part. A gap counts when nearly
 * every row with more than one stretch of text leaves it empty.
 */
export function rivers(lines: Line[]): River[] {
  const rows = lines.map(fine).filter((r) => r.length);
  const multi = rows.filter((r) => r.length >= 2);
  if (multi.length < 2) return [];
  const lo = Math.min(...rows.map((r) => r[0].x0)), hi = Math.max(...rows.map((r) => r[r.length - 1].x1));
  const need = multi.length <= 4 ? multi.length : Math.ceil(0.8 * multi.length);
  // Each row leaves room before its first stretch of text, after its last, and in the gaps between
  // (which alone say that two cells part there).
  const events: [number, number, number][] = [];
  for (const r of multi) {
    const edges = [lo - 1, ...r.flatMap((k) => [k.x0, k.x1]), hi + 1];
    for (let i = 0; i < edges.length; i += 2) {
      if (edges[i + 1] <= edges[i]) continue;
      const gap = i > 0 && i + 2 < edges.length ? 1 : 0;
      events.push([edges[i], 1, gap]); events.push([edges[i + 1], -1, -gap]);
    }
  }
  events.sort((p, q) => p[0] - q[0] || q[1] - p[1]);
  const out: River[] = [];
  let free = 0, gaps = 0, start: number | null = null;
  // Inside a gap, the column edge goes where the most rows part two cells (a header may reach into the rest of it).
  let best = { n: -1, a: 0, b: 0 }, since = 0;
  for (const [x, d, g] of events) {
    if (start !== null && x > since && (gaps > best.n || (gaps === best.n && x - since > best.b - best.a))) best = { n: gaps, a: since, b: x };
    const before = free;
    free += d; gaps += g;
    since = x;
    if (before < need && free >= need) { start = x; best = { n: -1, a: x, b: x }; }
    else if (before >= need && free < need && start !== null) {
      if (x - start >= 2 && start > lo && x < hi) out.push({ a: start, b: x, x: best.b - best.a >= 1 ? (best.a + best.b) / 2 : (start + x) / 2 });
      start = null;
    }
  }
  // A real column gap has text on both sides of it in at least two rows.
  return out.filter((rv) => multi.filter((r) => r.some((k) => k.x1 <= rv.a + 0.5) && r.some((k) => k.x0 >= rv.b - 0.5)).length >= 2);
}

/** Whether the lines read as wrapped sentences filling their columns, rather than short entries. */
function prose(lines: Line[], xs: number[]): boolean {
  let long = 0, count = 0, chars = 0, pieces = 0;
  for (let c = 0; c + 1 < xs.length; c++) {
    const inCol = lines.map((l) => l.bits.filter((b) => colAt(xs, b.x + b.w / 2) === c)).filter((b) => b.length);
    inCol.forEach((bits, i) => {
      chars += bits.reduce((n, b) => n + b.str.length, 0); pieces++;
      if (i === inCol.length - 1) return;
      count++;
      const width = Math.max(...bits.map((b) => b.x + b.w)) - Math.min(...bits.map((b) => b.x));
      if (width >= 0.75 * (xs[c + 1] - xs[c] - 8)) long++;
    });
  }
  return count >= 2 && long >= 0.5 * count && chars / Math.max(1, pieces) >= 12;
}

interface Row { y0: number; y1: number; lines: Line[]; band: number }

/**
 * Splits the lines between two drawn rules into table rows. With `ruled`, the rules are trusted to
 * mark the rows, so the lines stay together unless they clearly are several rows of short entries.
 */
function splitBand(lines: Line[], xs: number[], ruled: boolean): Line[][] {
  if (lines.length < 2) return [lines];
  const cols = lines.map((l) => colsOf(l, xs));
  const used = new Set(cols.flatMap((s) => [...s])).size;
  const need = Math.max(2, Math.ceil(0.6 * used));
  const full = cols.map((s) => s.size >= need);
  const count = full.filter(Boolean).length;
  if (count < 2) return [lines];
  if (ruled) {
    if (prose(lines, xs)) return [lines];
    if (count < 3 && !(lines.length === 2 && !/^\p{Ll}/u.test(lines[1].text))) return [lines];
  }
  const gaps = lines.map((l, i) => (i ? l.y - lines[i - 1].y : 0));
  // The usual distance from one row to the next: between lines that both hold a whole row.
  const pitches = gaps.filter((_, i) => i && full[i] && full[i - 1]).sort((a, b) => a - b);
  const pitch = pitches.length ? pitches[Math.floor((pitches.length - 1) / 2)] : Math.max(...gaps.slice(1));
  const even = Math.max(...gaps.slice(1)) < 1.15 * Math.min(...gaps.slice(1));
  const rows: Line[][] = [[lines[0]]];
  let inRow = new Set(cols[0]);
  for (let i = 1; i < lines.length; i++) {
    const within = [...cols[i]].every((c) => inRow.has(c));
    // A line with text in fewer columns, set closer under the row above than rows are, is the rest
    // of a wrapped cell. Where every line is the same distance apart, the words have to say so.
    const close = even ? /^\p{Ll}/u.test(lines[i].text) || /[-,/(&]$/.test(lines[i - 1].text) : gaps[i] <= 0.88 * pitch;
    if (!full[i] && within && close) rows[rows.length - 1].push(lines[i]);
    else { rows.push([lines[i]]); inRow = new Set(cols[i]); }
  }
  return rows;
}

/**
 * Rows from the bands between the row edges `ys`, each band split further where it holds several
 * rows. `ruled(band)` says whether a band lies between two drawn edges, which are then trusted.
 */
function rowsFromBands(lines: Line[], ys: number[], xs: number[], ruled: (band: number) => boolean): Row[] {
  const bands: Line[][] = Array.from({ length: ys.length - 1 }, () => []);
  for (const l of lines) bands[colAt(ys, l.y - 0.3 * l.size)].push(l);
  const out: Row[] = [];
  bands.forEach((bandLines, band) => {
    const trust = ruled(band);
    const maySplit = !trust || bands.length <= 3 || bandLines.length >= 0.6 * lines.length;
    const groups = maySplit ? splitBand(bandLines, xs, trust) : [bandLines];
    groups.forEach((g, i) => {
      const above = groups[i - 1], below = groups[i + 1];
      const y0 = above ? (Math.max(...above.map(bottomOf)) + Math.min(...g.map(topOf))) / 2 : ys[band];
      const y1 = below ? (Math.max(...g.map(bottomOf)) + Math.min(...below.map(topOf))) / 2 : ys[band + 1];
      out.push({ y0, y1, lines: g, band });
    });
  });
  return out;
}

/** The top and bottom edges of shading that runs across a table: a filled header row, striped rows. */
function fillEdges(fills: Fill[], x0: number, x1: number, y0: number, y1: number): number[] {
  const out: number[] = [];
  for (const f of fills) {
    if (isWhite(f.color) || Math.min(f.x1, x1) - Math.max(f.x0, x0) < 0.5 * (x1 - x0) || f.y1 - f.y0 > 0.9 * (y1 - y0)) continue;
    for (const y of [f.y0, f.y1]) if (y > y0 + 2 && y < y1 - 2) out.push(y);
  }
  return out;
}

// ---------- cells ----------

const isWhite = (color: string) => /^#?f[a-f]f[a-f]f[a-f]$/i.test(color);

/** Joins grid cells into merged cells. A group that is not a rectangle is left as single cells. */
function buildSlots(R: number, C: number, across: (r: number, c: number) => boolean, down: (r: number, c: number) => boolean) {
  const parent = Array.from({ length: R * C }, (_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
    if (c + 1 < C && across(r, c)) parent[find(r * C + c + 1)] = find(r * C + c);
    if (r + 1 < R && down(r, c)) parent[find((r + 1) * C + c)] = find(r * C + c);
  }
  const groups = new Map<number, { r0: number; r1: number; c0: number; c1: number; n: number }>();
  for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
    const g = groups.get(find(r * C + c));
    if (g) { g.r0 = Math.min(g.r0, r); g.r1 = Math.max(g.r1, r); g.c0 = Math.min(g.c0, c); g.c1 = Math.max(g.c1, c); g.n++; }
    else groups.set(find(r * C + c), { r0: r, r1: r, c0: c, c1: c, n: 1 });
  }
  const slots: Slot[] = [];
  const owner: number[][] = Array.from({ length: R }, () => Array<number>(C).fill(-1));
  for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
    if (owner[r][c] >= 0) continue;
    const g = groups.get(find(r * C + c))!;
    const whole = g.n === (g.r1 - g.r0 + 1) * (g.c1 - g.c0 + 1) && g.r0 === r && g.c0 === c;
    const rows = whole ? g.r1 - g.r0 + 1 : 1, cols = whole ? g.c1 - g.c0 + 1 : 1;
    for (let i = r; i < r + rows; i++) for (let j = c; j < c + cols; j++) owner[i][j] = slots.length;
    slots.push({ r, c, rows, cols, bits: [], edges: {} });
  }
  return { slots, owner };
}

/** Puts the text into its cells and reads each cell's borders and shading from what is drawn. */
function fillGrid(xs: number[], rows: Row[], merged: ReturnType<typeof buildSlots>, draw: Drawing, boxed: boolean): Grid {
  const ys = [rows[0].y0, ...rows.map((r) => r.y1)];
  const { slots, owner } = merged;
  rows.forEach((row, r) => {
    // The blank pieces go along, since they are what parts one word from the next.
    for (const line of row.lines) for (const b of [...line.bits, ...line.spaces]) slots[owner[r][colAt(xs, b.x + b.w / 2)]].bits.push(b);
  });
  for (const s of slots) {
    const x0 = xs[s.c], x1 = xs[s.c + s.cols], y0 = ys[s.r], y1 = ys[s.r + s.rows];
    s.edges = { top: drawn(draw.h, y0, x0, x1), bottom: drawn(draw.h, y1, x0, x1), left: drawn(draw.v, x0, y0, y1), right: drawn(draw.v, x1, y0, y1) };
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, area = (x1 - x0) * (y1 - y0);
    for (const f of draw.fills) {
      if (cx < f.x0 || cx > f.x1 || cy < f.y0 || cy > f.y1) continue;
      const over = (Math.min(f.x1, x1) - Math.max(f.x0, x0)) * (Math.min(f.y1, y1) - Math.max(f.y0, y0));
      // Later fills are drawn on top; a white one clears the shading under it.
      if (over >= 0.5 * area) s.fill = isWhite(f.color) ? undefined : f.color;
    }
  }
  return { xs, ys, slots, boxed };
}

// ---------- tables with drawn lines ----------

/**
 * Finds the grids drawn with lines that cross, and takes the text inside them out of `bits`.
 * A box with nothing dividing it is not a table, and neither is a grid with hardly any text in it
 * (the axes and gridlines of a chart).
 */
export function latticeGrids(draw: Drawing, bits: Bit[], toLines: ToLines): { grids: Grid[]; rest: Bit[] } {
  const { h, v } = draw;
  if (!h.length || !v.length || h.length * v.length > 4e6) return { grids: [], rest: bits };
  const n = h.length + v.length;
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  h.forEach((hr, i) => v.forEach((vr, j) => {
    if (vr.at >= hr.a - NEAR && vr.at <= hr.b + NEAR && hr.at >= vr.a - NEAR && hr.at <= vr.b + NEAR) parent[find(h.length + j)] = find(i);
  }));
  const comps = new Map<number, { h: Rule[]; v: Rule[] }>();
  for (let i = 0; i < n; i++) {
    const root = find(i);
    if (!comps.has(root)) comps.set(root, { h: [], v: [] });
    if (i < h.length) comps.get(root)!.h.push(h[i]); else comps.get(root)!.v.push(v[i - h.length]);
  }
  const found = [...comps.values()].filter((c) => c.h.length && c.v.length && c.h.length + c.v.length >= 3).map((c) => ({
    ...c,
    xs: cluster([...c.v.map((r) => r.at), Math.min(...c.h.map((r) => r.a)), Math.max(...c.h.map((r) => r.b))], 4),
    ys: cluster([...c.h.map((r) => r.at), Math.min(...c.v.map((r) => r.a)), Math.max(...c.v.map((r) => r.b))], 4),
  })).filter((c) => c.xs.length >= 2 && c.ys.length >= 2);
  const area = (c: { xs: number[]; ys: number[] }) => (c.xs[c.xs.length - 1] - c.xs[0]) * (c.ys[c.ys.length - 1] - c.ys[0]);
  found.sort((p, q) => area(p) - area(q));

  const grids: Grid[] = [];
  let rest = bits;
  for (const c of found) {
    const inside = (b: Bit) => {
      const x = b.x + b.w / 2, y = b.y - 0.3 * b.size;
      return x >= c.xs[0] - 1 && x <= c.xs[c.xs.length - 1] + 1 && y >= c.ys[0] - 1 && y <= c.ys[c.ys.length - 1] + 1;
    };
    const mine = rest.filter(inside);
    if (!mine.some(inked)) continue;
    const lines = toLines(mine);
    let xs = c.xs, ruledCols = true;
    if (xs.length === 2) {
      // Only the outside is drawn (or the rows): the columns are read from the text.
      const gaps = rivers(lines);
      if (gaps.length && !prose(lines, [xs[0], ...gaps.map((g) => g.x), xs[1]])) { xs = [xs[0], ...gaps.map((g) => g.x), xs[1]]; ruledCols = false; }
      else if (c.ys.length < 3) continue;
    }
    // The edge of shading across the table is a row edge too, where no rule is drawn along it.
    const shaded = fillEdges(draw.fills, xs[0], xs[xs.length - 1], c.ys[0], c.ys[c.ys.length - 1]).filter((y) => !c.ys.some((k) => Math.abs(k - y) <= 4));
    const ys = [...c.ys, ...cluster(shaded, 3)].sort((p, q) => p - q);
    const rows = rowsFromBands(lines, ys, xs, () => true);
    if (rows.length * (xs.length - 1) < 2) continue;
    // Where a row has no line between two columns, the text says whether it is one wide cell:
    // text on both sides that keeps clear of the edge is two cells whose border was left out
    // (banded table styles draw the lines on every other row only).
    const used = rows.map((row) => {
      const cols = Array<boolean>(xs.length - 1).fill(false);
      for (const l of row.lines) for (const b of l.bits) if (inked(b)) cols[colAt(xs, b.x + b.w / 2)] = true;
      return cols;
    });
    const open = (r: number, k: number) => !drawn(c.v, xs[k + 1], rows[r].y0, rows[r].y1);
    const joins = (r: number, k: number) => {
      if (!open(r, k)) return false;
      if (crossing(rows[r].lines, xs[k + 1]) || !used[r][k + 1]) return true;
      // Empty columns before the first text of an unruled stretch belong to that text.
      for (let j = k; j >= 0 && (j === k || open(r, j)); j--) if (used[r][j]) return false;
      return true;
    };
    const merged = buildSlots(rows.length, xs.length - 1,
      (r, k) => (ruledCols ? joins(r, k) : crossing(rows[r].lines, xs[k + 1])),
      (r, k) => rows[r].band !== rows[r + 1].band && c.h.some((rule) => Math.abs(rule.at - rows[r].y1) <= NEAR) && !drawn(c.h, rows[r].y1, xs[k], xs[k + 1]));
    const grid = fillGrid(xs, rows, merged, { h: c.h, v: c.v, fills: draw.fills }, true);
    const filled = grid.slots.filter((s) => s.bits.some(inked)).length;
    if (grid.slots.length < 2 || filled < Math.max(1, Math.min(2, grid.slots.length - 1)) || filled < 0.15 * grid.slots.length) continue;
    grids.push(grid);
    const taken = new Set(mine);
    rest = rest.filter((b) => !taken.has(b));
  }
  return { grids, rest };
}

/** Whether some text on these lines lies over the column edge at `x`. */
function crossing(lines: Line[], x: number): boolean {
  return lines.some((l) => fine(l).some((k) => k.x0 < x - 2 && k.x1 > x + 2));
}

// ---------- tables without drawn lines ----------

export interface Stream { grid?: Grid; columns?: Columns; lines: Line[] }

const MARKER = /^(?:[•◦▪▫●○■□‣⁃∙➢➤►▶✓✔❖◆◇\u{F000}-\u{F0FF}*–-]|\(?(?:\d{1,3}|[a-z])[.)])$/u;
/** A bullet or a number set well apart from its text: a list item, not a row of two cells. */
function listItem(line: Line): boolean {
  const parts = coarse(line);
  if (parts.length !== 2) return false;
  const first = line.bits.filter((b) => b.x + b.w / 2 < parts[0].x1 + 0.5).map((b) => b.str).join('').trim();
  return MARKER.test(first);
}

/**
 * Finds tables set without a full grid: runs of lines whose text keeps to the same columns, with
 * the same gaps running down between them. Rules drawn across (under a header, between rows, as a
 * frame) become the borders. Two or three columns of wrapped sentences are a page layout instead.
 */
export function streamTables(lines: Line[], draw: Drawing = { h: [], v: [], fills: [] }): Stream[] {
  const out: Stream[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (coarse(lines[i]).length < 2 || listItem(lines[i])) continue;
    let core: River[] = [];
    const first = coarse(lines[i]);
    for (let k = 0; k + 1 < first.length; k++) core.push({ a: first[k].x1, b: first[k + 1].x0, x: 0 });
    const block = [lines[i]];
    let pending: Line[] = [], last = lines[i], end = i;
    for (let j = i + 1; j < lines.length; j++) {
      const l = lines[j];
      const ruleBetween = draw.h.some((r) => r.at > last.y && r.at < topOf(l) + 2 && r.b > l.x0 && r.a < l.x1);
      if (l.y - last.y > (ruleBetween ? 6 : 3) * Math.max(l.size, last.size) || listItem(l)) break;
      // Larger text is a heading, and a single stretch of text under a rule comes after the table.
      if (l.size > 1.2 * lines[i].size) break;
      const runs = fine(l);
      if (ruleBetween && runs.length < 2 && !pending.length) break;
      const next: River[] = [];
      for (const rv of core) {
        // What is left of the gap once this line's text is taken out of it.
        let a = rv.a, best: River | null = null;
        for (const k of [...runs, { x0: Infinity, x1: Infinity }]) {
          const b = Math.min(rv.b, k.x0);
          if (b - a >= 2 && (!best || b - a > best.b - best.a)) best = { a, b, x: 0 };
          a = Math.max(a, k.x1);
          if (a >= rv.b) break;
        }
        if (best) next.push(best);
      }
      if (!next.length) break;
      core = next;
      if (coarse(l).length >= 2) { block.push(...pending, l); pending = []; end = j; } else pending.push(l);
      last = l;
    }
    // Lines right under the last row may be the rest of its wrapped cells.
    const tail: Line[] = [];
    for (const l of pending) {
      const prev = tail[tail.length - 1] ?? block[block.length - 1];
      if (l.y - prev.y > 1.5 * Math.max(l.size, prev.size)) break;
      tail.push(l);
    }
    if (block.filter((l) => coarse(l).length >= 2).length < 2) continue;
    const table = streamGrid([...block, ...tail], new Set(tail), draw);
    if (!table) continue;
    out.push(table);
    i = end + table.lines.filter((l) => tail.includes(l)).length;
  }
  return out;
}

function streamGrid(lines: Line[], tail: Set<Line>, draw: Drawing): Stream | null {
  const gaps = rivers(lines.filter((l) => !tail.has(l)));
  if (!gaps.length) return null;
  const inkL = Math.min(...lines.map((l) => l.x0)), inkR = Math.max(...lines.map((l) => l.x1));
  const top = Math.min(...lines.map(topOf)), bottom = Math.max(...lines.map(bottomOf));
  const height = bottom - top, width = inkR - inkL;
  const tall = (r: Rule) => Math.min(r.b, bottom) - Math.max(r.a, top) >= 0.5 * height;
  const wide = (r: Rule) => Math.min(r.b, inkR) - Math.max(r.a, inkL) >= 0.5 * width;
  const nearest = (rules: Rule[], lo: number, hi: number, to: number) => rules.filter((r) => r.at >= lo && r.at <= hi).sort((p, q) => Math.abs(p.at - to) - Math.abs(q.at - to))[0]?.at;
  const down = draw.v.filter(tall), across = draw.h.filter(wide);
  // Column and outer edges sit on a drawn line where there is one.
  const xs = [
    nearest(down, inkL - 14, inkL + 1, inkL) ?? inkL - 3,
    ...gaps.map((g) => nearest(down, g.a, g.b, g.x) ?? g.x),
    nearest(down, inkR - 1, inkR + 14, inkR) ?? inkR + 3,
  ];
  if (xs.length <= 4 && lines.length >= 6 && prose(lines, xs)) return { columns: { xs, top }, lines };

  const topRule = nearest(across, top - 14, top + 2, top), bottomRule = nearest(across, bottom - 2, bottom + 14, bottom);
  const y0 = topRule ?? top - 2, y1 = bottomRule ?? bottom + 2;
  const inner = cluster([...across.filter((r) => r.at > top + 2 && r.at < bottom - 2).map((r) => r.at), ...fillEdges(draw.fills, inkL, inkR, y0, y1)], 3);
  const bandYs = [y0, ...inner, y1];
  // A band counts as ruled when it lies between two drawn edges; above the first and below the last, the text decides.
  const real = (i: number) => (i === 0 ? topRule !== undefined : i === bandYs.length - 1 ? bottomRule !== undefined : true);
  const rows = rowsFromBands(lines, bandYs, xs, (band) => real(band) && real(band + 1)).filter((r) => r.lines.length);
  rows.forEach((r, i) => { if (i && r.y0 !== rows[i - 1].y1) r.y0 = rows[i - 1].y1 = (r.y0 + rows[i - 1].y1) / 2; });
  // A last row made only of a line that was taken along is not part of the table.
  let dropped = false;
  while (rows.length > 2 && rows[rows.length - 1].lines.every((l) => tail.has(l))) { rows.pop(); dropped = true; }
  if (dropped) rows[rows.length - 1].y1 = Math.max(...rows[rows.length - 1].lines.map(bottomOf)) + 2;
  const kept = rows.flatMap((r) => r.lines);
  if (rows.filter((r) => new Set(r.lines.flatMap((l) => [...colsOf(l, xs)])).size >= 2).length < 2) return null;
  const merged = buildSlots(rows.length, xs.length - 1, (r, k) => crossing(rows[r].lines, xs[k + 1]), () => false);
  return { grid: fillGrid(xs, rows, merged, draw, false), lines: kept };
}
