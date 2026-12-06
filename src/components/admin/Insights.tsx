import { useEffect, useMemo, useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Loading } from '@/components/ui/PaperStack';
import { IconButton } from '@/components/ui/IconButton';
import { toolBySlug, toolUrl } from '@/tools/registry';
import { api, ApiError, type Stats } from './api';
import { compact, LineChart, RankedBars, SegmentedBar, Sparkline } from './charts';

const RANGES = [{ days: 1, label: 'Today' }, { days: 7, label: '7 days' }, { days: 30, label: '30 days' }];
const regions = typeof Intl.DisplayNames === 'function' ? new Intl.DisplayNames(['en'], { type: 'region' }) : null;
const countryName = (code: string) => { try { return regions?.of(code) ?? code; } catch { return code; } };
const pct = (part: number, whole: number) => (whole ? `${Math.round((part / whole) * 1000) / 10}%` : '–');
const toolName = (slug: string) => toolBySlug.get(slug)?.name ?? slug;
const when = (t: number) => new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

function Tile({ label, value, trend, note }: { label: string; value: string; trend?: number[]; note?: string }) {
  return (
    <div className="stat">
      <p className="stat__label">{label}</p>
      <p className="stat__value">{value}</p>
      {note ? <p className="stat__note">{note}</p> : null}
      {trend && trend.length > 1 ? <Sparkline values={trend} label={label} /> : null}
    </div>
  );
}

/** The light set of numbers Locraft counts: visits, tools used and whether they worked, and where people come from. */
export function Insights({ onSignedOut }: { onSignedOut: () => void }) {
  const [days, setDays] = useState(7);
  const [data, setData] = useState<Stats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [allTools, setAllTools] = useState(false);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    api<Stats>(`stats?days=${days}`)
      .then((d) => { if (alive) { setData(d); setError(null); } })
      .catch((e) => {
        if (!alive) return;
        if (e instanceof ApiError && e.status === 401) onSignedOut();
        else setError(e instanceof ApiError ? 'The stats could not be loaded. Try again in a moment.' : 'Can’t reach Locraft. Check your connection.');
      })
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [days, nonce, onSignedOut]);

  const t = data?.totals;
  const series = useMemo(() => (data ? [
    { name: 'Page views', color: 'var(--chart-1)', values: data.daily.map((d) => d.views) },
    { name: 'Visitors', color: 'var(--chart-3)', values: data.daily.map((d) => d.visitors) },
  ] : []), [data]);
  const tools = data ? (allTools ? data.tools : data.tools.slice(0, 10)) : [];
  const failing = data ? data.tools.filter((x) => x.failed > 0).sort((a, b) => b.failed - a.failed).slice(0, 6) : [];

  return (
    <div className={['insights', loading && data ? 'is-refreshing' : ''].join(' ')}>
      <div className="admin-filters">
        <div className="seg" role="group" aria-label="Period">
          {RANGES.map((r) => <button key={r.days} type="button" className={days === r.days ? 'on' : ''} aria-pressed={days === r.days} onClick={() => setDays(r.days)}>{r.label}</button>)}
        </div>
        <IconButton icon="refresh" label="Refresh" onClick={() => setNonce((n) => n + 1)} />
      </div>

      {error ? <Alert tone="danger">{error}</Alert> : null}
      {!data && loading ? <Loading label="Loading the numbers" /> : null}

      {data && t ? (
        <>
          {t.views === 0 ? (
            <Alert tone="info" title="Nothing counted yet">Counts arrive when a visit ends, so new visits show up here within a few minutes. People who turned stats off, or whose browser sends Do Not Track, are never counted.</Alert>
          ) : null}

          <div className="stats-row">
            <Tile label="Visitors" value={compact(t.visitors)} trend={data.daily.map((d) => d.visitors)} note={days > 1 ? 'Counted once a day each' : undefined} />
            <Tile label="Page views" value={compact(t.views)} trend={data.daily.map((d) => d.views)} />
            <Tile label="Files processed" value={compact(t.runs)} trend={data.daily.map((d) => d.runs)} />
            <Tile label="Worked" value={pct(t.ok, t.runs)} note={t.failed ? `${t.failed.toLocaleString('en')} failed` : t.runs ? 'No failures' : undefined} />
          </div>

          {days > 1 ? (
            <section className="admin-card" aria-labelledby="trend-title">
              <div className="admin-card__head">
                <h2 className="h-card" id="trend-title">Visits per day</h2>
                <ul className="legend legend--lines">{series.map((s) => <li key={s.name}><span className="legend__line" style={{ background: s.color }} />{s.name}</li>)}</ul>
              </div>
              <LineChart dates={data.daily.map((d) => d.date)} series={series} label={`Page views and visitors per day, last ${days} days`} />
              <details className="admin-table-view">
                <summary>Show as a table</summary>
                <table className="admin-table">
                  <thead><tr><th>Day</th><th>Page views</th><th>Visitors</th><th>Files processed</th></tr></thead>
                  <tbody>{data.daily.map((d) => <tr key={d.date}><td>{d.date}</td><td>{d.views}</td><td>{d.visitors}</td><td>{d.runs}</td></tr>)}</tbody>
                </table>
              </details>
            </section>
          ) : null}

          <div className="admin-grid">
            <section className="admin-card admin-card--wide" aria-labelledby="tools-title">
              <div className="admin-card__head"><h2 className="h-card" id="tools-title">Tools</h2><span className="muted">{data.tools.length} used</span></div>
              {data.tools.length ? (
                <>
                  <table className="admin-table">
                    <thead><tr><th>Tool</th><th>Opened</th><th>Files</th><th>Worked</th></tr></thead>
                    <tbody>
                      {tools.map((x) => (
                        <tr key={x.slug}>
                          <td><a href={toolUrl({ slug: x.slug })}>{toolName(x.slug)}</a>{data.off.includes(x.slug) ? <span className="muted"> · off</span> : null}</td>
                          <td>{x.opens.toLocaleString('en')}</td>
                          <td>{x.runs.toLocaleString('en')}</td>
                          <td className={x.runs && x.failed / x.runs > 0.05 ? 'is-bad' : ''}>{pct(x.runs - x.failed, x.runs)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {data.tools.length > 10 ? <button type="button" className="link-button" onClick={() => setAllTools((v) => !v)}>{allTools ? 'Show the top 10' : `Show all ${data.tools.length}`}</button> : null}
                </>
              ) : <p className="muted admin-empty">No tool has been used in this period.</p>}
            </section>

            <section className="admin-card" aria-labelledby="fail-title">
              <h2 className="h-card" id="fail-title">Failing most</h2>
              <RankedBars label="Failed files per tool" empty="No failures in this period." rows={failing.map((x) => ({ name: toolName(x.slug), value: x.failed, hint: `${toolName(x.slug)}: ${x.failed} of ${x.runs} files failed` }))} />
            </section>

            <section className="admin-card" aria-labelledby="dev-title">
              <h2 className="h-card" id="dev-title">Devices</h2>
              <SegmentedBar label="Visits by device" parts={[
                { name: 'Phone', value: data.devices.find((d) => d.name === 'phone')?.value ?? 0, color: 'var(--chart-1)', ink: 'light' },
                { name: 'Tablet', value: data.devices.find((d) => d.name === 'tablet')?.value ?? 0, color: 'var(--chart-2)', ink: 'dark' },
                { name: 'Desktop', value: data.devices.find((d) => d.name === 'desktop')?.value ?? 0, color: 'var(--chart-3)', ink: 'light' },
              ]} />
            </section>

            <section className="admin-card" aria-labelledby="country-title">
              <h2 className="h-card" id="country-title">Countries</h2>
              <RankedBars label="Visits by country" empty="No visits yet." rows={data.countries.map((c) => ({ name: countryName(c.name), value: c.value }))} format={compact} />
            </section>

            <section className="admin-card" aria-labelledby="ref-title">
              <h2 className="h-card" id="ref-title">Came from</h2>
              <RankedBars label="Visits by referring site" empty="No visits from other sites yet." rows={data.referrers} format={compact} />
            </section>

            <section className="admin-card" aria-labelledby="miss-title">
              <h2 className="h-card" id="miss-title">Searched, not found</h2>
              <RankedBars label="Searches that found no tool" empty="Every search found a tool." rows={data.searches} />
            </section>

            <section className="admin-card" aria-labelledby="signin-log-title">
              <h2 className="h-card" id="signin-log-title">Admin sign-ins</h2>
              {data.signIns.length ? (
                <ul className="signins">{data.signIns.map((s) => <li key={`${s.email}-${s.at}`}><span>{s.email}</span><span className="muted">{when(s.at)}{s.country ? ` · ${countryName(s.country)}` : ''}</span></li>)}</ul>
              ) : <p className="muted admin-empty">No sign-ins recorded.</p>}
            </section>
          </div>
        </>
      ) : null}
    </div>
  );
}
