import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { Workbench } from '@/components/custom/shared';
import { downloadBlob } from '@/lib/download';
import { formatBytes } from '@/lib/format';
import { fmtNum, isNumeric, outName, TYPE_LABEL, type ColumnKind, type Table } from '@/engines/more/lib/data-studio';
import {
  baseOf, DASH, isStriped, layoutChart, MAX_SERIES, pct, prepareChart, sceneToSvg, SERIES, showX, STRIPE,
  type Agg, type ChartKind, type ChartOrder, type Paint, type Palette, type Prepared, type Scene, type Shape,
} from '@/engines/more/lib/data-studio-chart';
import { CSV_ACCEPT, CSV_TYPES, CsvNotes, CsvProgress, CsvStart, HeaderSwitch, Seg, Select, TextBox, tableSize, useCsvSource, useReady, useWidth } from '@/engines/more/lib/data-studio-ui';
import { salesSample } from '@/engines/more/lib/data-studio-samples';
// Inlined, so these styles load only on the data studio pages.
import css from './data-studio.css?inline';

type Plain = keyof Palette;
/** The theme's colours for each role. The chart colours are the site's --chart-1 to --chart-3. */
const VARS: Record<Plain, string> = {
  ink: 'var(--ink)', muted: 'var(--ink-muted)', grid: 'var(--line)', axis: 'var(--line-strong)', surface: 'var(--surface-200)',
  s0: 'var(--chart-1)', s1: 'var(--chart-2)', s2: 'var(--chart-3)', other: 'var(--line-strong)',
};
const KINDS: [ChartKind, string][] = [['bar', 'Bar'], ['line', 'Line'], ['area', 'Area'], ['pie', 'Pie'], ['scatter', 'Scatter']];
const AGGS: [Agg, string][] = [['sum', 'Sum'], ['mean', 'Average'], ['count', 'Count rows']];
const ORDERS: [ChartOrder, string][] = [['data', 'As in the file'], ['value', 'Largest first'], ['label', 'By label']];
const EXPORT = { width: 960, height: 540 };

/** The real colours behind the roles, read from the page at the moment of download. */
function readPalette(el: HTMLElement): Palette {
  const probe = document.createElement('span');
  el.appendChild(probe);
  const out = {} as Palette;
  for (const [k, v] of Object.entries(VARS) as [Plain, string][]) { probe.style.color = v; out[k] = getComputedStyle(probe).color; }
  probe.remove();
  return out;
}

/** Draws a scene on a canvas at `scale` times its size, with the page's fonts. */
async function sceneToPng(scene: Scene, colors: Palette, scale = 2): Promise<Blob> {
  await document.fonts?.ready;
  const canvas = document.createElement('canvas');
  canvas.width = scene.width * scale; canvas.height = scene.height * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser cannot draw pictures.');
  ctx.scale(scale, scale);
  ctx.fillStyle = colors.surface;
  ctx.fillRect(0, 0, scene.width, scene.height);
  const stripes = new Map<Paint, CanvasPattern | string>();
  const fillOf = (p: Paint): CanvasPattern | string => {
    const color = colors[baseOf(p)];
    if (!isStriped(p)) return color;
    if (!stripes.has(p)) {
      const tile = document.createElement('canvas');
      const s = STRIPE.size * scale;
      tile.width = s; tile.height = s;
      const t = tile.getContext('2d')!;
      t.globalAlpha = STRIPE.wash; t.fillStyle = color; t.fillRect(0, 0, s, s);
      t.globalAlpha = 1; t.fillRect(0, 0, STRIPE.line * scale, s);
      const pattern = ctx.createPattern(tile, 'repeat');
      pattern?.setTransform(new DOMMatrix().scale(1 / scale).rotate(45));
      stripes.set(p, pattern ?? color);
    }
    return stripes.get(p)!;
  };
  for (const s of scene.shapes) {
    ctx.save();
    if (s.k === 'path') {
      const path = new Path2D(s.d);
      if (s.fill) { ctx.globalAlpha = s.opacity ?? 1; ctx.fillStyle = fillOf(s.fill); ctx.fill(path); ctx.globalAlpha = 1; }
      if (s.stroke) {
        ctx.strokeStyle = colors[baseOf(s.stroke)]; ctx.lineWidth = s.width ?? 1; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
        if (isStriped(s.stroke) && !s.fill) ctx.setLineDash(DASH.split(' ').map(Number));
        ctx.stroke(path);
      }
    } else if (s.k === 'line') {
      ctx.strokeStyle = colors[baseOf(s.stroke)]; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(s.x1, s.y1); ctx.lineTo(s.x2, s.y2); ctx.stroke();
    } else if (s.k === 'circle') {
      ctx.beginPath(); ctx.arc(s.cx, s.cy, s.r, 0, Math.PI * 2);
      ctx.globalAlpha = s.opacity ?? 1; ctx.fillStyle = colors[baseOf(s.fill)]; ctx.fill(); ctx.globalAlpha = 1;
      if (s.ring) { ctx.strokeStyle = colors.surface; ctx.lineWidth = 2; ctx.stroke(); }
    } else {
      ctx.fillStyle = colors[baseOf(s.fill)];
      ctx.font = `${s.weight ?? 400} ${s.size}px ${s.mono ? '"JetBrains Mono", ui-monospace, monospace' : '"Instrument Sans", system-ui, sans-serif'}`;
      ctx.textAlign = s.anchor === 'middle' ? 'center' : s.anchor === 'end' ? 'right' : 'left';
      ctx.fillText(s.text, s.x, s.y);
    }
    ctx.restore();
  }
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('The picture could not be made.'))), 'image/png'));
}

/** One shape as SVG in the page, coloured by the theme (so it follows light and dark). */
function ShapeView({ s, uid }: { s: Shape; uid: string }): ReactNode {
  const color = (p: Paint) => VARS[baseOf(p)];
  const fill = (p: Paint) => (isStriped(p) ? `url(#${uid}-${p})` : color(p));
  if (s.k === 'path') {
    return <path d={s.d} style={{ fill: s.fill ? fill(s.fill) : 'none', fillOpacity: s.opacity, stroke: s.stroke ? color(s.stroke) : undefined, strokeWidth: s.width, strokeLinejoin: 'round', strokeLinecap: 'round', strokeDasharray: s.stroke && isStriped(s.stroke) && !s.fill ? DASH : undefined }} />;
  }
  if (s.k === 'line') return <line x1={s.x1} y1={s.y1} x2={s.x2} y2={s.y2} style={{ stroke: color(s.stroke), strokeWidth: 1 }} shapeRendering="crispEdges" />;
  if (s.k === 'circle') return <circle cx={s.cx} cy={s.cy} r={s.r} style={{ fill: color(s.fill), fillOpacity: s.opacity, stroke: s.ring ? 'var(--surface-200)' : undefined, strokeWidth: s.ring ? 2 : undefined }} />;
  return (
    <text x={s.x} y={s.y} className={s.mono ? 'mono' : undefined} style={{ fill: color(s.fill), fontSize: s.size, fontWeight: s.weight }} textAnchor={s.anchor ?? 'start'}>{s.text}</text>
  );
}

/** What a tooltip shows. */
interface Tip { x: number; y: number; title: string; rows: { name: string; paint: Paint; value: string }[]; cross?: number }

function tipFor(p: Prepared, scene: Scene, at: number): Tip | null {
  const hit = scene.hit;
  if (!hit) return null;
  if (hit.k === 'bands') {
    const i = Math.max(0, Math.min(at, hit.xs.length - 1));
    return {
      x: hit.xs[i], y: hit.top, title: p.categories![i], cross: hit.xs[i],
      rows: p.series.map((name, s) => ({ name, paint: p.paints[s], value: p.values![s][i] === null ? 'No value' : fmtNum(p.values![s][i]!) })),
    };
  }
  if (hit.k === 'points') {
    const h = hit.pts[at];
    if (!h) return null;
    const pt = p.points![h.s][h.i];
    return {
      x: h.x, y: h.y, title: `${p.xName}: ${showX(p, pt.x)}`, cross: p.kind === 'scatter' ? undefined : h.x,
      rows: [{ name: p.series[h.s], paint: p.paints[h.s], value: fmtNum(pt.y) }],
    };
  }
  const i = Math.max(0, Math.min(at, hit.angles.length - 1));
  const [a, b] = hit.angles[i];
  const mid = (a + b) / 2;
  const vals = p.values![0].map((v) => v ?? 0);
  const total = vals.reduce((t, v) => t + v, 0);
  return {
    x: hit.cx + Math.cos(mid) * hit.r * 0.6, y: hit.cy + Math.sin(mid) * hit.r * 0.6, title: p.categories![i],
    rows: [{ name: p.yLabel, paint: p.other && i === vals.length - 1 ? 'other' : SERIES[i], value: `${fmtNum(vals[i])} (${pct(vals[i], total)})` }],
  };
}

/** The index of the value under the pointer, or null. */
function hitAt(scene: Scene, x: number, y: number): number | null {
  const hit = scene.hit;
  if (!hit) return null;
  if (hit.k === 'bands') {
    if (y < hit.top - 8 || y > hit.bottom + 24 || x < scene.plot.left - 4 || x > scene.plot.right + 4) return null;
    return Math.max(0, Math.min(hit.xs.length - 1, Math.floor((x - scene.plot.left) / hit.band)));
  }
  if (hit.k === 'points') {
    let best = -1, dist = 36 * 36;
    for (let i = 0; i < hit.pts.length; i++) {
      const dx = hit.pts[i].x - x, dy = hit.pts[i].y - y;
      const d = dx * dx + dy * dy;
      if (d < dist) { dist = d; best = i; }
    }
    return best < 0 ? null : best;
  }
  const dx = x - hit.cx, dy = y - hit.cy;
  if (dx * dx + dy * dy > hit.r * hit.r) return null;
  // Slices start at the top (-90°) and run clockwise, so an angle may need a turn added to fall in its range.
  const ang = Math.atan2(dy, dx);
  for (let i = 0; i < hit.angles.length; i++) {
    const [a, b] = hit.angles[i];
    for (const k of [0, 2 * Math.PI, -2 * Math.PI]) if (ang + k >= a && ang + k < b) return i;
  }
  return null;
}

/** The numbers behind the chart, for people who cannot see it and for checking. */
function DataTable({ p }: { p: Prepared }) {
  const LIMIT = 500;
  let head: string[] = [], rows: string[][] = [], total = 0;
  if (p.categories && p.values) {
    head = [p.xName, ...p.series];
    total = p.categories.length;
    rows = p.categories.slice(0, LIMIT).map((c, i) => [c, ...p.values!.map((s) => (s[i] === null ? '' : fmtNum(s[i]!)))]);
  } else if (p.points) {
    head = [p.xName, 'Series', 'Value'];
    const all = p.points.flatMap((s, si) => s.map((pt) => [showX(p, pt.x), p.series[si], fmtNum(pt.y)]));
    total = all.length;
    rows = all.slice(0, LIMIT);
  }
  if (!rows.length) return null;
  return (
    <details className="ds-details">
      <summary>Show the numbers as a table</summary>
      <div className="ds-table-wrap" tabIndex={0} role="region" aria-label="The numbers in the chart">
        <table className="ds-table">
          <thead><tr>{head.map((h, i) => <th key={i} scope="col" className={i ? 'num' : undefined}>{h}</th>)}</tr></thead>
          <tbody>{rows.map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j} className={j && (p.points ? j === 2 : true) ? 'num' : undefined}>{v}</td>)}</tr>)}</tbody>
        </table>
      </div>
      {total > LIMIT ? <p className="ds-muted">Showing the first {LIMIT} of {fmtNum(total, 0)}.</p> : null}
    </details>
  );
}

function ChartView({ p, title, label }: { p: Prepared; title: string; label: string }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const uid = useId().replace(/:/g, '');
  const [at, setAt] = useState<number | null>(null);
  const height = width && width < 560 ? 340 : 440;
  const scene = useMemo(() => (width ? layoutChart(p, width, height, title) : null), [p, width, height, title]);
  useEffect(() => setAt(null), [scene]);
  const count = scene?.hit ? (scene.hit.k === 'bands' ? scene.hit.xs.length : scene.hit.k === 'points' ? scene.hit.pts.length : scene.hit.angles.length) : 0;
  // Points step in order along the x axis.
  const order = useMemo(() => {
    const hit = scene?.hit;
    if (hit?.k !== 'points') return null;
    return hit.pts.map((_, i) => i).sort((a, b) => hit.pts[a].x - hit.pts[b].x || hit.pts[a].s - hit.pts[b].s);
  }, [scene]);
  const tip = scene && at !== null ? tipFor(p, scene, at) : null;

  const onMove = (e: PointerEvent<SVGSVGElement>) => {
    if (!scene) return;
    const r = e.currentTarget.getBoundingClientRect();
    setAt(hitAt(scene, e.clientX - r.left, e.clientY - r.top));
  };
  const onKey = (e: KeyboardEvent<SVGSVGElement>) => {
    if (!count) return;
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (e.key === 'Escape') { setAt(null); return; }
    if (!step && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    if (order) {
      const pos = at === null ? -1 : order.indexOf(at);
      const next = e.key === 'Home' ? 0 : e.key === 'End' ? order.length - 1 : Math.max(0, Math.min(order.length - 1, pos + step));
      setAt(order[next]);
    } else {
      setAt(e.key === 'Home' ? 0 : e.key === 'End' ? count - 1 : at === null ? 0 : Math.max(0, Math.min(count - 1, at + step)));
    }
  };

  const striped = scene ? [...new Set(scene.shapes.flatMap((s) => (s.k === 'path' && s.fill && isStriped(s.fill) ? [s.fill] : [])))] : [];
  const tipLeft = tip && scene ? Math.max(8, Math.min(tip.x + 12, scene.width - 220)) : 0;
  const tipTop = tip && scene ? Math.max(8, Math.min(tip.y - 8, scene.height - 120)) : 0;
  return (
    <div className="ds-chart" ref={ref}>
      {scene ? (
        <svg width={scene.width} height={scene.height} viewBox={`0 0 ${scene.width} ${scene.height}`} role="img" aria-label={label} tabIndex={0}
          aria-describedby={`${uid}-help`}
          onPointerMove={onMove} onPointerDown={onMove} onPointerLeave={(e) => { if (e.pointerType !== 'touch') setAt(null); }} onKeyDown={onKey} onBlur={() => setAt(null)}>
          <defs>
            {striped.map((s) => (
              <pattern key={s} id={`${uid}-${s}`} patternUnits="userSpaceOnUse" width={STRIPE.size} height={STRIPE.size} patternTransform="rotate(45)">
                <rect width={STRIPE.size} height={STRIPE.size} style={{ fill: VARS[baseOf(s)], fillOpacity: STRIPE.wash }} />
                <rect width={STRIPE.line} height={STRIPE.size} style={{ fill: VARS[baseOf(s)] }} />
              </pattern>
            ))}
          </defs>
          <rect width={scene.width} height={scene.height} style={{ fill: 'var(--surface-200)' }} />
          {tip?.cross !== undefined && scene.hit?.k === 'bands' ? (
            <rect x={tip.cross - scene.hit.band / 2} y={scene.plot.top} width={scene.hit.band} height={scene.plot.bottom - scene.plot.top} style={{ fill: 'var(--surface-300)' }} />
          ) : null}
          {scene.shapes.map((s, i) => <ShapeView key={i} s={s} uid={uid} />)}
          {tip?.cross !== undefined && scene.hit?.k === 'points' ? <line className="ds-cross" x1={tip.cross} x2={tip.cross} y1={scene.plot.top} y2={scene.plot.bottom} /> : null}
          {tip && scene.hit?.k === 'points' ? <circle cx={tip.x} cy={tip.y} r={6} style={{ fill: 'none', stroke: 'var(--ink)', strokeWidth: 2 }} /> : null}
        </svg>
      ) : <div style={{ height }} />}
      {tip ? (
        <div className="ds-tip" style={{ left: tipLeft, top: tipTop }} role="status">
          <p className="ds-tip__title">{tip.title}</p>
          {tip.rows.map((r) => (
            <p className="ds-tip__row" key={r.name}>
              <span className="ds-tip__key" style={{ background: isStriped(r.paint) ? `repeating-linear-gradient(45deg, ${VARS[baseOf(r.paint)]} 0 2px, transparent 2px 4px)` : VARS[baseOf(r.paint)] }} />
              {r.name}<b>{r.value}</b>
            </p>
          ))}
        </div>
      ) : null}
      <p className="ds-chart__help" id={`${uid}-help`}>Point at or tap the chart to see values. With a keyboard, select the chart and use the arrow keys.</p>
    </div>
  );
}

/** Sensible first choices for a table: words or dates across the bottom, the first column of numbers up the side. */
function defaults(t: Table, kinds: ColumnKind[]): { kind: ChartKind; x: number; ys: number[] } {
  const numeric = kinds.map((k, i) => (isNumeric(k.type) ? i : -1)).filter((i) => i >= 0);
  const date = kinds.findIndex((k) => k.type === 'date' || k.type === 'datetime');
  // A text column with a few repeated values makes good bars (Region, Product), unlike an ID with one row each.
  const text = kinds.map((k, i) => ({ k, i })).filter(({ k }) => k.type === 'text' || k.type === 'boolean').map(({ i }) => i)
    .find((i) => new Set(t.rows.slice(0, 2000).map((r) => r[i])).size <= Math.max(12, Math.min(t.rows.length, 2000) / 4));
  const x = text ?? (date >= 0 ? date : numeric.length > 1 ? numeric[0] : 0);
  const y = numeric.filter((i) => i !== x);
  // Prefer an amount (revenue, total) over a count or a price when the names say so.
  const best = y.find((i) => /revenue|total|sales|amount|value|population|count/i.test(t.columns[i])) ?? y[0];
  const kind: ChartKind = x === date ? 'line' : kinds[x] && isNumeric(kinds[x].type) ? 'scatter' : 'bar';
  return { kind, x, ys: best === undefined ? [] : [best] };
}

export default function CsvCharts({ slug, name }: { slug: string; name: string }) {
  const src = useCsvSource(slug);
  const ready = useReady();
  const { table, kinds } = src;
  const rootRef = useRef<HTMLDivElement>(null);
  const [kind, setKind] = useState<ChartKind>('bar');
  const [x, setX] = useState(0);
  // The chosen y columns, each with its colour slot (0 to 5), so a column keeps its colour when another is taken away.
  const [picks, setPicks] = useState<[number, number][]>([]);
  const ys = useMemo(() => picks.map(([c]) => c), [picks]);
  const slots = useMemo(() => picks.map(([, s]) => s), [picks]);
  const [agg, setAgg] = useState<Agg>('sum');
  const [order, setOrder] = useState<ChartOrder>('data');
  const [title, setTitle] = useState('');
  const [format, setFormat] = useState<'png' | 'svg'>('png');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    if (!table || kinds.length !== table.columns.length) return;
    const d = defaults(table, kinds);
    setKind(d.kind); setX(d.x); setPicks(d.ys.map((c, i) => [c, i])); setAgg(d.ys.length ? 'sum' : 'count'); setOrder('data'); setTitle('');
  }, [table, kinds]);

  const prepared = useMemo(() => (table && kinds.length === table.columns.length ? prepareChart(table, kinds, { kind, x: Math.min(x, table.columns.length - 1), ys, slots, agg: kind === 'scatter' ? 'sum' : agg, order }) : null), [table, kinds, kind, x, ys, slots, agg, order]);
  const chartTitle = title.trim() || prepared?.title || '';
  const numeric = table ? table.columns.map((c, i) => ({ c, i, k: kinds[i] })).filter(({ k }) => k && isNumeric(k.type)) : [];

  const download = async () => {
    if (!prepared || prepared.error || !src.file || !rootRef.current) return;
    setBusy(true); setFailed(null);
    try {
      const colors = readPalette(rootRef.current);
      const scene = layoutChart(prepared, EXPORT.width, EXPORT.height, chartTitle);
      if (format === 'svg') downloadBlob(new Blob([sceneToSvg(scene, colors)], { type: 'image/svg+xml' }), outName(src.file.name, 'chart', 'svg'));
      else downloadBlob(await sceneToPng(scene, colors), outName(src.file.name, 'chart', 'png'));
    } catch (e) {
      setFailed(e instanceof Error ? e.message : 'The chart could not be saved.');
    } finally { setBusy(false); }
  };

  const toggleY = (i: number) => {
    if (kind === 'pie') { setPicks([[i, 0]]); return; }
    setPicks((cur) => {
      if (cur.some(([c]) => c === i)) return cur.filter(([c]) => c !== i);
      if (cur.length >= MAX_SERIES) return cur;
      let slot = 0;
      while (cur.some(([, s]) => s === slot)) slot++;
      return [...cur, [i, slot]];
    });
  };
  const showOrder = kind === 'bar' || ((kind === 'line' || kind === 'area') && prepared?.xKind === 'category');

  return (
    <div className="ds" ref={rootRef} data-ready={ready || undefined}>
      <style>{css}</style>
      <Workbench
        label={name}
        file={src.file}
        onFile={src.open}
        accept={CSV_ACCEPT}
        acceptTypes={CSV_TYPES}
        dropTitle="Drop a CSV file here"
        dropHint="Choose the columns to plot, then save the chart as SVG or PNG."
        meta={table && src.file ? `${tableSize(table)}, ${formatBytes(src.file.size)}` : undefined}
        download={table ? { onClick: download, disabled: !prepared || Boolean(prepared.error), busy, label: `Download ${format.toUpperCase()}` } : undefined}
        subbar={table ? <div className="ds-bar"><HeaderSwitch source={src} /></div> : undefined}
        below={!src.file ? <CsvStart source={src} sample={salesSample} sampleName="sales-example.csv" /> : null}
      >
        {src.progress !== null || !table ? <CsvProgress source={src} /> : (
          <div className="ds-stack">
            <CsvNotes source={src} />
            <div className="ds-side ds-side--chart">
              <section className="ds-card" aria-label="Chart settings">
                <Seg label="Chart" value={kind} onChange={(k) => { setKind(k); if (k === 'pie') setPicks((cur) => cur.slice(0, 1)); }} options={KINDS} className="ds-kinds" />
                <Select label={kind === 'pie' ? 'Slices for each (X)' : 'Across the bottom (X)'} value={String(x)} onChange={(v) => setX(Number(v))}
                  options={table.columns.map((c, i) => [String(i), `${c} (${TYPE_LABEL[kinds[i]?.type ?? 'text'].toLowerCase()})`])} />
                {kind !== 'scatter' ? <Seg label="Values" value={agg} onChange={setAgg} options={AGGS} /> : null}
                {kind === 'scatter' || agg !== 'count' ? (
                  <fieldset className="ds-fieldset">
                    <legend>{kind === 'pie' ? 'Column to add up' : 'Columns to plot (Y)'}</legend>
                    {numeric.length ? (
                      <div className="ds-checks">
                        {numeric.map(({ c, i }) => (
                          <label key={i} className="ds-check">
                            <input type={kind === 'pie' ? 'radio' : 'checkbox'} name={kind === 'pie' ? 'pie-column' : undefined} checked={ys.includes(i)} onChange={() => toggleY(i)}
                              disabled={kind !== 'pie' && !ys.includes(i) && ys.length >= MAX_SERIES} />
                            <span title={c}>{c}</span>
                          </label>
                        ))}
                      </div>
                    ) : <p className="ds-muted">This file has no columns of numbers. Choose Count rows to chart how many rows each value has.</p>}
                    {kind !== 'pie' && numeric.length > 3 ? (
                      <p className="ds-muted">{kind === 'scatter' ? 'A scatter chart shows up to 3 columns.' : `Up to ${MAX_SERIES} columns. The 4th to 6th are striped or dashed.`}</p>
                    ) : null}
                  </fieldset>
                ) : null}
                {showOrder ? <Select label="Order" value={order} onChange={(v) => setOrder(v as ChartOrder)} options={ORDERS} /> : null}
                <TextBox label="Title" value={title} onChange={setTitle} placeholder={prepared?.title} />
                <Seg label="Download as" value={format} onChange={setFormat} options={[['png', 'PNG'], ['svg', 'SVG']]} />
              </section>
              <section className="ds-card" aria-label="Chart">
                {prepared?.error ? <div className="ds-chart__empty" role="status">{prepared.error}</div>
                  : prepared ? <ChartView p={prepared} title={chartTitle} label={`${KINDS.find(([k]) => k === kind)?.[1]} chart: ${chartTitle}`} /> : null}
                {prepared?.notes.length ? <div className="ds-notes">{prepared.notes.map((n) => <p key={n} className="ds-note ds-note--info">{n}</p>)}</div> : null}
                {failed ? <p className="ds-error" role="alert">{failed}</p> : null}
                {prepared && !prepared.error ? <DataTable p={prepared} /> : null}
              </section>
            </div>
          </div>
        )}
      </Workbench>
    </div>
  );
}
