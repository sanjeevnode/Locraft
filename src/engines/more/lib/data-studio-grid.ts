// Batch data-studio: CSV Sort and Filter. Sorting by a column (numbers as numbers, dates as dates, words in natural
// order), a search across every cell and filters per column. Works on row numbers, so 100,000 rows stay quick.
import { cellValue, isOrdered, parseDate, parseNumber, isDateType, isNumeric, type ColumnKind, type Table } from './data-studio';

export type FilterOp = 'contains' | 'equals' | 'gt' | 'lt' | 'empty' | 'notEmpty';
export const FILTER_OPS: [FilterOp, string][] = [
  ['contains', 'contains'], ['equals', 'equals'], ['gt', 'greater than'], ['lt', 'less than'], ['empty', 'is empty'], ['notEmpty', 'is not empty'],
];
export interface Filter { column: number; op: FilterOp; value: string }
export interface Sort { column: number; dir: 'asc' | 'desc' }

const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
export const compareText = collator.compare;

/**
 * Row numbers sorted by a column. Numbers, dates and true/false sort by value; text sorts in natural order
 * ("Item 2" before "Item 10"), ignoring case. Blank cells and cells that do not fit the column go last both ways.
 * Ties keep the file's order.
 */
export function sortRows(table: Table, kind: ColumnKind, s: Sort, rows?: Uint32Array): Uint32Array {
  const idx = rows ? Uint32Array.from(rows) : Uint32Array.from({ length: table.rows.length }, (_, i) => i);
  const c = s.column, sign = s.dir === 'asc' ? 1 : -1;
  const data = table.rows;
  if (isOrdered(kind.type)) {
    const keys = new Float64Array(data.length);
    for (let i = 0; i < data.length; i++) keys[i] = cellValue(kind, data[i][c] ?? '') ?? NaN;
    const text = Array.from(idx);
    text.sort((a, b) => {
      const ka = keys[a], kb = keys[b];
      const na = Number.isNaN(ka), nb = Number.isNaN(kb);
      if (na || nb) return na === nb ? blankLast(data[a][c], data[b][c]) || a - b : na ? 1 : -1;
      return (ka - kb) * sign || a - b;
    });
    return Uint32Array.from(text);
  }
  const list = Array.from(idx);
  list.sort((a, b) => {
    const va = (data[a][c] ?? '').trim(), vb = (data[b][c] ?? '').trim();
    if (!va || !vb) return !va && !vb ? a - b : !va ? 1 : -1;
    return collator.compare(va, vb) * sign || a - b;
  });
  return Uint32Array.from(list);
}

/** Among cells that are not values: text before blanks. */
function blankLast(a = '', b = ''): number {
  const ea = !a.trim(), eb = !b.trim();
  return ea === eb ? 0 : ea ? 1 : -1;
}

/** A test for one filter, or a reason it cannot run (a number filter with a word in it). */
export function filterTest(f: Filter, kind: ColumnKind): ((cell: string) => boolean) | string {
  const want = f.value.trim();
  switch (f.op) {
    case 'empty': return (v) => !v.trim();
    case 'notEmpty': return (v) => Boolean(v.trim());
    case 'contains': {
      const w = want.toLowerCase();
      return w ? (v) => v.toLowerCase().includes(w) : () => true;
    }
    case 'equals': {
      // A filter still waiting for its value hides nothing ("is empty" finds blank cells).
      if (!want) return () => true;
      const n = isNumeric(kind.type) ? parseNumber(want) : isDateType(kind.type) ? parseDate(want, kind.order) : null;
      if (n !== null) return (v) => cellValue(kind, v) === n;
      const w = want.toLowerCase();
      return (v) => v.trim().toLowerCase() === w;
    }
    case 'gt': case 'lt': {
      if (!want) return () => true;
      const gt = f.op === 'gt';
      if (isNumeric(kind.type) || isDateType(kind.type)) {
        const n = isNumeric(kind.type) ? parseNumber(want) : parseDate(want, kind.order);
        if (n === null) return isNumeric(kind.type) ? `“${want}” is not a number.` : `“${want}” is not a date. Write it as 2024-03-15.`;
        return (v) => { const x = cellValue(kind, v); return x !== null && (gt ? x > n : x < n); };
      }
      return (v) => { const t = v.trim(); return Boolean(t) && (gt ? collator.compare(t, want) > 0 : collator.compare(t, want) < 0); };
    }
  }
}

/** Lower-case text of whole rows, for the search box. Built once per table. */
export function searchIndex(table: Table): string[] {
  return table.rows.map((r) => r.join('\u0001').toLowerCase());
}

/**
 * The row numbers to show: rows matching the search (any cell contains it, ignoring case) and every filter,
 * then sorted. `index` is searchIndex(table), passed in so typing does not rebuild it.
 */
export function viewRows(table: Table, kinds: ColumnKind[], o: { search?: string; filters?: Filter[]; sort?: Sort | null; index?: string[] }): { rows: Uint32Array; problems: string[] } {
  const problems: string[] = [];
  const tests: { c: number; t: (v: string) => boolean }[] = [];
  for (const f of o.filters ?? []) {
    if (f.column < 0 || f.column >= table.columns.length) continue;
    const t = filterTest(f, kinds[f.column]);
    if (typeof t === 'string') problems.push(`${table.columns[f.column]}: ${t}`);
    else tests.push({ c: f.column, t });
  }
  const q = (o.search ?? '').trim().toLowerCase();
  const index = q ? o.index ?? searchIndex(table) : null;
  const out = new Uint32Array(table.rows.length);
  let n = 0;
  for (let i = 0; i < table.rows.length; i++) {
    if (index && !index[i].includes(q)) continue;
    const r = table.rows[i];
    let ok = true;
    for (const { c, t } of tests) if (!t(r[c] ?? '')) { ok = false; break; }
    if (ok) out[n++] = i;
  }
  let rows: Uint32Array = out.subarray(0, n);
  if (o.sort && o.sort.column < table.columns.length) rows = sortRows(table, kinds[o.sort.column], o.sort, rows);
  return { rows, problems };
}
