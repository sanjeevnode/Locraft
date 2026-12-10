import { useEffect, useMemo, useRef, useState, type UIEvent } from 'react';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { SearchField } from '@/components/ui/SearchField';
import { Workbench } from '@/components/custom/shared';
import { formatBytes } from '@/lib/format';
import { fmtNum, isNumeric, type ColumnKind, type Table } from '@/engines/more/lib/data-studio';
import { FILTER_OPS, searchIndex, viewRows, type Filter, type FilterOp, type Sort } from '@/engines/more/lib/data-studio-grid';
import { CSV_ACCEPT, CSV_TYPES, CsvNotes, CsvProgress, CsvStart, HeaderSwitch, saveTable, Select, TextBox, tableSize, useCsvSource, useDebounced, useReady } from '@/engines/more/lib/data-studio-ui';
import { citiesSample } from '@/engines/more/lib/data-studio-samples';
// Inlined, so these styles load only on the data studio pages.
import css from './data-studio.css?inline';

/** Row height in pixels; every row is one line, so the table can draw only the rows in view. */
const ROW = 36;
/** Rows drawn above and below the visible ones, so fast scrolling does not show gaps. */
const OVER = 10;
/** Browsers cannot make an element taller than about 33 million pixels; longer tables scroll in proportion. */
const MAX_HEIGHT = 12_000_000;

interface FilterRow extends Filter { id: number }

/** Column widths from the names and a sample of values, so columns do not jump while scrolling. */
function widths(t: Table): number[] {
  const sample = t.rows.slice(0, 300);
  return t.columns.map((c, i) => {
    let chars = c.length + 3;
    for (const r of sample) { const n = (r[i] ?? '').length; if (n > chars) chars = n; }
    return Math.max(88, Math.min(320, chars * 8 + 28));
  });
}

function VirtualTable({ table, kinds, rows, sort, onSort }: { table: Table; kinds: ColumnKind[]; rows: Uint32Array; sort: Sort | null; onSort: (c: number) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(0);
  const [viewH, setViewH] = useState(560);
  const cols = useMemo(() => widths(table), [table]);
  const frame = useRef(0);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setViewH(el.clientHeight - 40));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // A new view starts at the top.
  useEffect(() => { if (box.current) box.current.scrollTop = 0; setTop(0); }, [rows]);
  const onScroll = (e: UIEvent<HTMLDivElement>) => {
    const t = e.currentTarget.scrollTop;
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => setTop(t));
  };

  const n = rows.length;
  const full = n * ROW;
  const total = Math.min(full, MAX_HEIGHT);
  const ratio = full > total && total > viewH ? (full - viewH) / (total - viewH) : 1;
  const virtTop = top * ratio;
  const first = Math.max(0, Math.floor(virtTop / ROW) - OVER);
  const last = Math.min(n, Math.ceil((virtTop + viewH) / ROW) + OVER);
  const topPad = Math.max(0, Math.min(total, top - (virtTop - first * ROW)));
  const bottomPad = Math.max(0, total - topPad - (last - first) * ROW);
  const numeric = kinds.map((k) => isNumeric(k.type));
  const shown: number[] = [];
  for (let i = first; i < last; i++) shown.push(rows[i]);

  return (
    <div className="ds-table-wrap ds-grid" ref={box} onScroll={onScroll} tabIndex={0} role="region" aria-label="Rows">
      <table className="ds-table ds-table--fixed" aria-rowcount={n + 1} style={{ width: 64 + cols.reduce((a, b) => a + b, 0) }}>
        <colgroup><col style={{ width: 64 }} />{cols.map((w, i) => <col key={i} style={{ width: w }} />)}</colgroup>
        <thead>
          <tr aria-rowindex={1}>
            <th scope="col" className="ds-rownum">Row</th>
            {table.columns.map((c, i) => {
              const dir = sort?.column === i ? sort.dir : null;
              return (
                <th key={i} scope="col" className={numeric[i] ? 'num' : undefined} aria-sort={dir === 'asc' ? 'ascending' : dir === 'desc' ? 'descending' : 'none'}>
                  <button type="button" className="ds-sort" onClick={() => onSort(i)} title={`Sort by ${c}`}>
                    <span className="ds-sort__name">{c}</span>
                    <span className="ds-sort__icon" aria-hidden="true"><Icon name={dir === 'desc' ? 'arrow-down' : 'arrow-up'} size={14} /></span>
                  </button>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {topPad > 0 ? <tr className="ds-spacer" aria-hidden="true"><td colSpan={cols.length + 1} style={{ height: topPad }} /></tr> : null}
          {shown.map((r, k) => {
            const row = table.rows[r];
            return (
              <tr key={r} aria-rowindex={first + k + 2}>
                <td className="ds-rownum">{r + 1}</td>
                {cols.map((_, j) => {
                  const v = row[j] ?? '';
                  return <td key={j} className={numeric[j] ? 'num' : undefined} title={v.length > 30 ? v : undefined}>{v}</td>;
                })}
              </tr>
            );
          })}
          {bottomPad > 0 ? <tr className="ds-spacer" aria-hidden="true"><td colSpan={cols.length + 1} style={{ height: bottomPad }} /></tr> : null}
        </tbody>
      </table>
      {!n ? <p className="ds-chart__empty">No rows match. Clear the search or change a filter.</p> : null}
    </div>
  );
}

export default function CsvSortAndFilter({ slug, name }: { slug: string; name: string }) {
  const src = useCsvSource(slug);
  const ready = useReady();
  const { table, kinds } = src;
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState<FilterRow[]>([]);
  const [sort, setSort] = useState<Sort | null>(null);
  const nextId = useRef(1);
  const q = useDebounced(search, 200);
  const f = useDebounced(filters, 200);

  useEffect(() => { setSearch(''); setFilters([]); setSort(null); }, [table]);
  // The search index is built the first time someone searches.
  const index = useMemo(() => (table && q.trim() ? searchIndex(table) : undefined), [table, Boolean(q.trim())]); // eslint-disable-line react-hooks/exhaustive-deps
  const view = useMemo(() => (table && kinds.length === table.columns.length ? viewRows(table, kinds, { search: q, filters: f, sort, index }) : null), [table, kinds, q, f, sort, index]);

  const cycleSort = (c: number) => setSort((s) => (s?.column !== c ? { column: c, dir: 'asc' } : s.dir === 'asc' ? { column: c, dir: 'desc' } : null));
  const update = (id: number, patch: Partial<Filter>) => setFilters((list) => list.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  const download = () => { if (table && view) saveTable(src, table.columns, Array.from(view.rows, (i) => table.rows[i]), 'filtered'); };
  const narrowed = Boolean(view && table && (view.rows.length !== table.rows.length || sort));

  return (
    <div className="ds" data-ready={ready || undefined}>
      <style>{css}</style>
      <Workbench
        label={name}
        file={src.file}
        onFile={src.open}
        accept={CSV_ACCEPT}
        acceptTypes={CSV_TYPES}
        dropTitle="Drop a CSV file here"
        dropHint="Sort by any column, search every cell, and filter, even with 100,000 rows."
        meta={table && src.file ? `${tableSize(table)}, ${formatBytes(src.file.size)}` : undefined}
        download={table ? { onClick: download, disabled: !view || !view.rows.length, label: 'Download rows' } : undefined}
        subbar={table ? <div className="ds-bar"><HeaderSwitch source={src} /></div> : undefined}
        below={!src.file ? <CsvStart source={src} sample={citiesSample} sampleName="cities-example.csv" /> : null}
      >
        {src.progress !== null || !table || !view ? <CsvProgress source={src} /> : (
          <div className="ds-stack">
            <CsvNotes source={src} />
            <section className="ds-card" aria-label="Search and filters">
              <div className="ds-toolbar">
                <SearchField label="Search every cell" placeholder="Search every cell" shortcut={null} value={search} onChange={(e) => setSearch(e.target.value)} />
                <Button size="sm" variant="secondary" icon="plus" onClick={() => setFilters((l) => [...l, { id: nextId.current++, column: 0, op: 'contains', value: '' }])}>Add filter</Button>
                {narrowed ? <Button size="sm" variant="ghost" onClick={() => { setSearch(''); setFilters([]); setSort(null); }}>Show all</Button> : null}
                <p className="ds-count" role="status">Showing {fmtNum(view.rows.length, 0)} of {fmtNum(table.rows.length, 0)} rows</p>
              </div>
              {filters.length ? (
                <ul className="ds-filters" aria-label="Filters">
                  {filters.map((fl, n) => (
                    <li key={fl.id} className="ds-filter">
                      <Select label={`Filter ${n + 1} column`} hideLabel value={String(fl.column)} onChange={(v) => update(fl.id, { column: Number(v) })} options={table.columns.map((c, i) => [String(i), c])} />
                      <Select label={`Filter ${n + 1} test`} hideLabel value={fl.op} onChange={(v) => update(fl.id, { op: v as FilterOp })} options={FILTER_OPS} />
                      {fl.op === 'empty' || fl.op === 'notEmpty' ? <span className="ds-filter__none ds-filter__value" /> : (
                        <TextBox label={`Filter ${n + 1} value`} hideLabel value={fl.value} onChange={(v) => update(fl.id, { value: v })} placeholder="Value" className="ds-filter__value" />
                      )}
                      <IconButton size="sm" icon="x" label={`Remove filter ${n + 1}`} onClick={() => setFilters((l) => l.filter((x) => x.id !== fl.id))} />
                    </li>
                  ))}
                </ul>
              ) : null}
              {view.problems.map((p) => <p key={p} className="ds-error" role="alert">{p}</p>)}
            </section>
            <VirtualTable table={table} kinds={kinds} rows={view.rows} sort={sort} onSort={cycleSort} />
            <p className="ds-muted">Select a column name to sort by it: once for A to Z or smallest first, twice for the reverse, three times for the file’s order. Numbers and dates sort by value. Filters all have to match.</p>
          </div>
        )}
      </Workbench>
    </div>
  );
}
