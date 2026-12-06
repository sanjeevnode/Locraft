// Small charts for the admin dashboard, drawn as SVG at their real pixel size so text stays crisp.
// Colours come from --chart-1…3 (validated for colour-blind separation and contrast, light and dark).
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';

const fmt = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
export const compact = (n: number) => (n < 10_000 ? n.toLocaleString('en') : fmt.format(n));
const shortDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

/** Clean axis steps for counts: whole numbers only (0, 1, 2… or 0, 5, 10…) up to a round top. */
function ticks(max: number, count = 4) {
  if (max <= 0) return [0, 1, 2, 3, 4];
  const raw = max / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(1, [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw && Number.isInteger(s)) ?? Math.ceil(raw));
  const top = Math.max(step, Math.ceil(max / step) * step);
  return Array.from({ length: Math.round(top / step) + 1 }, (_, i) => Math.round(i * step * 100) / 100);
}

/** A trend line for a stat tile: the period in the muted ink, the latest day marked. */
export function Sparkline({ values, label }: { values: number[]; label: string }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const h = 32, pad = 4;
  const max = Math.max(1, ...values);
  const x = (i: number) => pad + (i * (w - pad * 2)) / Math.max(1, values.length - 1);
  const y = (v: number) => h - pad - (v / max) * (h - pad * 2);
  const d = values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join('');
  const last = values.length - 1;
  return (
    <div ref={ref} className="spark" role="img" aria-label={`${label}, daily: ${values.join(', ')}`}>
      {w > 0 && values.length > 1 ? (
        <svg width={w} height={h} aria-hidden="true">
          <path d={d} className="spark__line" />
          <circle cx={x(last)} cy={y(values[last])} r={3.5} className="spark__dot" />
        </svg>
      ) : null}
    </div>
  );
}

export interface Series { name: string; color: string; values: number[] }

/** Daily lines on one axis, with a crosshair that snaps to the nearest day (pointer or arrow keys). */
export function LineChart({ dates, series, label }: { dates: string[]; series: Series[]; label: string }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [at, setAt] = useState<number | null>(null);
  const h = 220, top = 12, bottom = 28, left = 40, right = 16;
  const all = series.flatMap((s) => s.values);
  const ys = ticks(Math.max(...all, 1));
  const ymax = ys[ys.length - 1];
  const iw = Math.max(1, w - left - right), ih = h - top - bottom;
  const x = (i: number) => left + (dates.length < 2 ? iw / 2 : (i * iw) / (dates.length - 1));
  const y = (v: number) => top + ih - (v / ymax) * ih;
  const nearest = (px: number) => Math.max(0, Math.min(dates.length - 1, Math.round(((px - left) / iw) * (dates.length - 1))));
  const onMove = (e: PointerEvent<SVGRectElement>) => setAt(nearest(e.clientX - e.currentTarget.getBoundingClientRect().left + left));
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      setAt((i) => Math.max(0, Math.min(dates.length - 1, (i ?? dates.length - 1) + (e.key === 'ArrowRight' ? 1 : -1))));
    }
  };
  const xLabels = dates.length <= 1 ? [0] : [0, Math.floor((dates.length - 1) / 2), dates.length - 1];
  const tipLeft = at === null ? 0 : Math.min(Math.max(x(at), 80), w - 80);

  return (
    <div ref={ref} className="linechart">
      {w > 0 ? (
        <svg width={w} height={h} role="img" aria-label={label} tabIndex={0} onKeyDown={onKey} onFocus={() => setAt(dates.length - 1)} onBlur={() => setAt(null)}>
          {ys.map((t) => (
            <g key={t}>
              <line x1={left} x2={w - right} y1={y(t)} y2={y(t)} className="chart__grid" />
              <text x={left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="chart__tick">{compact(t)}</text>
            </g>
          ))}
          {xLabels.map((i) => (
            <text key={i} x={x(i)} y={h - 8} textAnchor={i === 0 && dates.length > 1 ? 'start' : i === dates.length - 1 && dates.length > 1 ? 'end' : 'middle'} className="chart__tick">{shortDate(dates[i])}</text>
          ))}
          {series.map((s) => (
            <path key={s.name} d={s.values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join('')} className="chart__line" style={{ stroke: s.color }} />
          ))}
          {at !== null ? <line x1={x(at)} x2={x(at)} y1={top} y2={top + ih} className="chart__cross" /> : null}
          {series.map((s) => {
            const i = at ?? s.values.length - 1;
            return <circle key={s.name} cx={x(i)} cy={y(s.values[i] ?? 0)} r={4} className="chart__dot" style={{ fill: s.color }} />;
          })}
          <rect x={left} y={top} width={iw} height={ih} fill="transparent" onPointerMove={onMove} onPointerLeave={() => setAt(null)} />
        </svg>
      ) : null}
      {at !== null ? (
        <div className="chart__tip" style={{ left: tipLeft }} role="status">
          <div className="chart__tip-date">{shortDate(dates[at])}</div>
          {series.map((s) => (
            <div key={s.name} className="chart__tip-row"><span className="chart__key" style={{ background: s.color }} /><b>{s.values[at].toLocaleString('en')}</b><span>{s.name}</span></div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** Ranked bars in one hue, largest first, the value at each bar's tip. */
export function RankedBars({ rows, label, empty, format = (n) => n.toLocaleString('en') }: { rows: { name: string; value: number; hint?: string }[]; label: string; empty: string; format?: (n: number) => string }) {
  if (!rows.length) return <p className="muted admin-empty">{empty}</p>;
  const max = Math.max(...rows.map((r) => r.value), 1);
  return (
    <ul className="bars" aria-label={label}>
      {rows.map((r) => (
        <li key={r.name} className="bars__row" title={`${r.hint ?? r.name}: ${format(r.value)}`}>
          <span className="bars__name">{r.name}</span>
          <span className="bars__track"><span className="bars__bar" style={{ width: `${Math.max(1.5, (r.value / max) * 100)}%` }} /></span>
          <span className="bars__value">{format(r.value)}</span>
        </li>
      ))}
    </ul>
  );
}

/** One whole in a few parts (devices): each part its own block, its share printed where it fits. */
export function SegmentedBar({ parts, label }: { parts: { name: string; value: number; color: string; ink: 'light' | 'dark' }[]; label: string }) {
  const total = parts.reduce((s, p) => s + p.value, 0);
  if (!total) return <p className="muted admin-empty">No visits yet.</p>;
  const share = (v: number) => Math.round((v / total) * 100);
  return (
    <div>
      <div className="segbar" role="img" aria-label={`${label}: ${parts.map((p) => `${p.name} ${share(p.value)}%`).join(', ')}`}>
        {parts.filter((p) => p.value > 0).map((p) => (
          <span key={p.name} className={`segbar__part segbar__part--${p.ink}`} style={{ flexGrow: p.value, background: p.color }} title={`${p.name}: ${p.value.toLocaleString('en')} (${share(p.value)}%)`}>
            {share(p.value) >= 12 ? `${share(p.value)}%` : ''}
          </span>
        ))}
      </div>
      <ul className="legend">
        {parts.map((p) => <li key={p.name}><span className="legend__swatch" style={{ background: p.color }} />{p.name}{share(p.value) < 12 && p.value ? ` · ${share(p.value)}%` : ''}</li>)}
      </ul>
    </div>
  );
}
