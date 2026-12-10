import { useEffect, useMemo, useState } from 'react';
import { Workbench } from '@/components/custom/shared';
import { downloadBlob } from '@/lib/download';
import { formatBytes } from '@/lib/format';
import { delimiterName, fmtNum, isDateType, isNumeric, nextFrame, outName, plural, TYPE_LABEL } from '@/engines/more/lib/data-studio';
import { ColumnProfiler, FactsCounter, profileToCsv, show, type Bin, type ColumnProfile, type TableProfile } from '@/engines/more/lib/data-studio-profile';
import { CSV_ACCEPT, CSV_TYPES, CsvNotes, CsvProgress, CsvStart, HeaderSwitch, tableSize, useCsvSource, useReady } from '@/engines/more/lib/data-studio-ui';
import { salesSample } from '@/engines/more/lib/data-studio-samples';
// Inlined, so these styles load only on the data studio pages.
import css from './data-studio.css?inline';

/** Rows read between checks of the clock, so a large file never holds the page for long. */
const SLICE = 20_000;
const pctOf = (n: number, total: number) => (total ? `${fmtNum((n / total) * 100, n === 0 || n === total ? 0 : 1)}%` : '0%');

/** A small histogram drawn as SVG: one bar per bin, with the range under it. */
function Histogram({ p }: { p: ColumnProfile }) {
  const bins = p.histogram ?? [];
  if (bins.length < 2) return null;
  const W = 320, H = 72, gap = bins.length > 40 ? 1 : 2;
  const most = Math.max(...bins.map((b) => b.count));
  const bw = (W - gap * (bins.length - 1)) / bins.length;
  const label = (b: Bin) => (b.from === b.to ? show(p, b.from) : `${show(p, b.from)} to ${show(p, b.to)}`);
  const tallest = bins.reduce((a, b) => (b.count > a.count ? b : a), bins[0]);
  return (
    <div className="ds-hist">
      <p className="ds-sub" aria-hidden="true">Spread of values</p>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img"
        aria-label={`Spread of values in ${p.name}: ${bins.length} bars from ${show(p, p.min)} to ${show(p, p.max)}. The tallest, ${label(tallest)}, has ${plural(tallest.count, 'value')}.`}>
        {bins.map((b, i) => {
          const h = b.count ? Math.max(2, (b.count / most) * (H - 2)) : 0;
          return (
            <rect key={i} className="ds-hist__bar" x={i * (bw + gap)} y={H - 1 - h} width={Math.max(0.5, bw)} height={h} rx={Math.min(2, bw / 2)}>
              <title>{`${label(b)}: ${plural(b.count, 'value')}`}</title>
            </rect>
          );
        })}
        <line className="ds-hist__base" x1={0} x2={W} y1={H - 0.5} y2={H - 0.5} vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="ds-hist__ends" aria-hidden="true"><span>{show(p, p.min)}</span><span>{show(p, p.max)}</span></div>
    </div>
  );
}

function Facts({ p, rows }: { p: ColumnProfile; rows: number }) {
  const items: [string, string][] = [
    ['Filled', `${fmtNum(p.count, 0)}`],
    ['Empty', `${fmtNum(p.empty, 0)} (${pctOf(p.empty, rows)})`],
    ['Distinct', fmtNum(p.distinct, 0)],
  ];
  if (isNumeric(p.kind.type)) {
    items.push(['Min', show(p, p.min)], ['Max', show(p, p.max)], ['Sum', show(p, p.sum)]);
    items.push(['Mean', show(p, p.mean)], ['Median', show(p, p.median)], ['Std deviation', show(p, p.std)]);
  } else if (isDateType(p.kind.type)) {
    items.push(['Earliest', show(p, p.min)], ['Latest', show(p, p.max)], ['Middle date', show(p, p.median)]);
  } else if (p.kind.type === 'text' && p.minLength !== undefined) {
    items.push(['Shortest', plural(p.minLength, 'character')], ['Longest', plural(p.maxLength ?? 0, 'character')]);
  }
  if (p.missing) items.push(['Marked missing', fmtNum(p.missing, 0)]);
  if (p.other) items.push([`Not ${TYPE_LABEL[p.kind.type].toLowerCase()}`, fmtNum(p.other, 0)]);
  return <dl className="ds-facts">{items.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v || '–'}</dd></div>)}</dl>;
}

function ColumnCard({ p, rows }: { p: ColumnProfile; rows: number }) {
  const most = p.top[0]?.[1] ?? 0;
  const allUnique = p.count > 1 && p.distinct === p.count;
  return (
    <article className="ds-col" aria-labelledby={`col-${p.index}`}>
      <div className="ds-col__head">
        <h3 className="ds-col__name" id={`col-${p.index}`}>
          <span className="ds-col__index">Column {p.index + 1}</span>{p.name}
        </h3>
        <span className={`ds-type ds-type--${p.kind.type}`}>{TYPE_LABEL[p.kind.type]}</span>
      </div>
      <Facts p={p} rows={rows} />
      {p.kind.orderGuessed ? <p className="ds-muted">Dates such as 03/04 could be day first or month first. They were read month first.</p> : null}
      <Histogram p={p} />
      {p.top.length ? (
        <div className="ds-hist">
          <p className="ds-sub">{allUnique ? 'Every value is different, for example:' : 'Most common values'}</p>
          <ol className="ds-top">
            {p.top.map(([v, n]) => (
              <li key={v}>
                <span className="ds-top__value" title={v}>{v}</span>
                <span className="ds-top__count">{allUnique ? '' : `${fmtNum(n, 0)} (${pctOf(n, rows)})`}</span>
                {allUnique ? null : <span className="ds-top__track" aria-hidden="true"><span style={{ width: `${(n / most) * 100}%` }} /></span>}
              </li>
            ))}
          </ol>
        </div>
      ) : <p className="ds-muted">This column has no values.</p>}
    </article>
  );
}

export default function CsvAnalyzer({ slug, name }: { slug: string; name: string }) {
  const src = useCsvSource(slug);
  const ready = useReady();
  const { table, kinds } = src;
  const [profiles, setProfiles] = useState<ColumnProfile[]>([]);
  const [facts, setFacts] = useState<{ emptyCells: number; duplicateRows: number } | null>(null);

  // Profile one column at a time, letting the page draw in between, so a large file shows columns as they finish.
  useEffect(() => {
    setProfiles([]); setFacts(null);
    if (!table || kinds.length !== table.columns.length) return;
    let alive = true;
    const rows = table.rows;
    let last = performance.now();
    /** Lets the page draw when this has held it for more than a few frames. Returns false once the file changed. */
    const breathe = async () => {
      if (performance.now() - last < 40) return alive;
      await nextFrame();
      last = performance.now();
      return alive;
    };
    (async () => {
      const out: ColumnProfile[] = [];
      for (let c = 0; c < table.columns.length; c++) {
        const p = new ColumnProfiler(rows.length, c, table.columns[c], kinds[c]);
        for (let i = 0; i < rows.length; i += SLICE) {
          p.add(rows, i, Math.min(rows.length, i + SLICE));
          if (!(await breathe())) return;
        }
        out.push(p.result());
        setProfiles(out.slice());
        if (!(await breathe())) return;
      }
      const f = new FactsCounter();
      for (let i = 0; i < rows.length; i += SLICE) {
        f.add(rows, i, Math.min(rows.length, i + SLICE));
        if (!(await breathe())) return;
      }
      setFacts(f.result());
    })();
    return () => { alive = false; };
  }, [table, kinds]);

  const done = Boolean(table && facts && profiles.length === table.columns.length);
  const profile: TableProfile | null = useMemo(() => (table && facts && done ? { rows: table.rows.length, columns: table.columns.length, cells: table.rows.length * table.columns.length, ...facts, profiles } : null), [table, facts, done, profiles]);

  const download = () => {
    if (!profile || !src.file) return;
    downloadBlob(new Blob([profileToCsv(profile)], { type: 'text/csv' }), outName(src.file.name, 'profile'));
  };

  const cells = table ? table.rows.length * table.columns.length : 0;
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
        dropHint="Every column gets a profile: its type, counts, range, averages and most common values."
        meta={table && src.file ? `${tableSize(table)}, ${formatBytes(src.file.size)}` : undefined}
        download={table ? { onClick: download, disabled: !profile, label: 'Download profile' } : undefined}
        subbar={table && src.raw ? (
          <div className="ds-bar">
            <HeaderSwitch source={src} />
            <span className="ds-bar__info">Separator: {delimiterName(src.raw.delimiter)}</span>
          </div>
        ) : undefined}
        below={!src.file ? <CsvStart source={src} sample={salesSample} sampleName="sales-example.csv" /> : null}
      >
        {src.progress !== null || !table ? <CsvProgress source={src} /> : (
          <div className="ds-stack">
            <CsvNotes source={src} />
            <dl className="stats ds-summary" aria-label="Summary">
              <div className="stat"><dt>Rows</dt><dd>{fmtNum(table.rows.length, 0)}</dd></div>
              <div className="stat"><dt>Columns</dt><dd>{fmtNum(table.columns.length, 0)}</dd></div>
              <div className="stat"><dt>File size</dt><dd>{src.file ? formatBytes(src.file.size) : '–'}</dd></div>
              <div className="stat"><dt>Empty cells</dt><dd>{facts ? pctOf(facts.emptyCells, cells) : '…'}</dd></div>
              <div className="stat"><dt>Repeated rows</dt><dd>{facts ? fmtNum(facts.duplicateRows, 0) : '…'}</dd></div>
            </dl>
            {!done ? <p className="ds-muted" role="status">Profiling column {Math.min(profiles.length + 1, table.columns.length)} of {table.columns.length}…</p> : null}
            {!table.rows.length ? <p className="ds-muted">There are no rows under the header. Turn off “First row is the header” to profile that row.</p> : null}
            <div className="ds-cols">
              {profiles.map((p) => <ColumnCard key={`${p.index}-${p.name}`} p={p} rows={table.rows.length} />)}
            </div>
            <p className="ds-muted">Types are worked out from the values. Numbers with leading zeros, such as 00501, count as text because they are usually codes. Standard deviation is for a sample (n − 1).</p>
          </div>
        )}
      </Workbench>
    </div>
  );
}
