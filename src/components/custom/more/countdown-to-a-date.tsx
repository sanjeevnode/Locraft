import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import {
  clock24, dayLong, dayNumber, dhms, localZone, makeCountdownHash, parseClock, parseYmd, placeName, readCountdownHash, zoneOptions,
  zonedParts, zonedToUtc,
} from '@/engines/more/lib/everyday-time';
import { copyText, useMounted, useRecordOnce, useWallClock } from '@/engines/more/lib/everyday-time-timers';
// Inlined, so these styles load only on this batch's timer pages, not on every tool page.
import css from './everyday-time.css?inline';

interface Target { date: string; time: string; zone: string; label: string }

/** Next New Year in the viewer's own time. */
function newYear(): Target {
  return { date: `${new Date().getFullYear() + 1}-01-01`, time: '00:00', zone: '', label: 'New Year' };
}

/** A live countdown (or count-up once it has passed) to a date and time. The link carries it after the #, so nothing is sent. */
export default function CountdownToADate({ slug }: { slug: string; name: string }) {
  const mounted = useMounted();
  const now = useWallClock();
  const [v, setV] = useState<Target>({ date: '', time: '00:00', zone: '', label: '' });
  const [here, setHere] = useState('UTC');
  const [zones, setZones] = useState<[string, string][]>([]);
  const [linked, setLinked] = useState(false);
  const [copied, setCopied] = useState(false);
  const [said, setSaid] = useState('');
  const record = useRecordOnce(slug);
  const wasPast = useRef<boolean | null>(null);

  useEffect(() => {
    setHere(localZone());
    setZones(zoneOptions());
    const fromLink = readCountdownHash(location.hash);
    setV(fromLink ?? newYear());
    setLinked(Boolean(fromLink));
    const onHash = () => { const t = readCountdownHash(location.hash); if (t) { setV(t); setLinked(true); } };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  // Once the person changes the target (or opened a link), the address keeps it, ready to share.
  useEffect(() => {
    if (linked && parseYmd(v.date)) history.replaceState(history.state, '', makeCountdownHash(v));
  }, [v, linked]);

  const edit = (patch: Partial<Target>) => { setV((cur) => ({ ...cur, ...patch })); setLinked(true); record(); };

  const date = parseYmd(v.date);
  const secs = parseClock(v.time) ?? 0;
  const zone = v.zone || here;
  const target = mounted && date ? zonedToUtc(zone, date, secs) : null;
  const diff = target && now !== null ? target.ms - now : null;
  const past = diff !== null && diff <= 0;
  // Counting down, a second shows until it has fully gone, so 00:00:00 is reached at the moment itself.
  // Counting up after it, whole seconds since are shown.
  const parts = diff !== null ? dhms(past ? diff : Math.ceil(diff / 1000) * 1000) : null;

  // Say it once when the moment arrives while the page is open.
  useEffect(() => {
    if (diff === null) return;
    if (wasPast.current === false && past) setSaid(`${v.label.trim() || 'The date'} has arrived.`);
    wasPast.current = past;
  }, [past, diff, v.label]);

  const link = () => `${location.origin}${location.pathname}${makeCountdownHash(v)}`;
  const copy = async () => { record(); setLinked(true); if (await copyText(link())) { setCopied(true); setTimeout(() => setCopied(false), 1500); } };

  // When the countdown is set in another zone, also say when that is here.
  let localLine = '';
  if (target && v.zone && v.zone !== here) {
    const p = zonedParts(here, target.ms);
    localLine = `That is ${clock24(p.hh * 3600 + p.mm * 60)} on ${dayLong(dayNumber({ y: p.y, m: p.m, d: p.d }))} in your time zone.`;
  }
  const title = v.label.trim() || 'Your date';
  const units: [string, number | null][] = [['Days', parts?.d ?? null], ['Hours', parts?.h ?? null], ['Minutes', parts?.m ?? null], ['Seconds', parts?.s ?? null]];

  return (
    <div className="et et--side">
      <style>{css}</style>
      <section className="et-card et-stage" aria-label="Countdown">
        <p className="et-state">{!mounted ? ' ' : past ? 'Time since' : 'Time left until'}</p>
        <h2 className="et-target">{mounted ? title : ' '}</h2>
        <p className="et-sub">
          {mounted && date ? `${dayLong(dayNumber(date))} at ${clock24(secs)}${v.zone ? `, ${placeName(v.zone)} time` : ', your time'}` : ' '}
        </p>
        <dl className={['et-units', past ? 'et-units--past' : ''].join(' ')}>
          {units.map(([label, n]) => {
            const text = n === null ? '--' : label === 'Days' ? n.toLocaleString('en') : String(n).padStart(2, '0');
            // The number of characters sets the type size, so a long count of days still fits its box.
            return (
              <div key={label} className="et-unit">
                <dt>{label}</dt>
                <dd style={{ '--et-chars': Math.max(2, text.length) } as CSSProperties}>{text}</dd>
              </div>
            );
          })}
        </dl>
        {target?.gap ? <p className="et-note">That time is skipped when the clocks go forward, so the countdown uses the same moment after the change.</p> : null}
        {localLine ? <p className="et-note">{localLine}</p> : null}
        {past ? <p className="et-note">This moment has passed, so the time since it is shown.</p> : null}
      </section>

      <section className="et-card" aria-labelledby="et-cd-set">
        <h2 className="et-card__title" id="et-cd-set">Count down to</h2>
        <div className="et-form">
          <div className="field field--wide">
            <label className="field__label" htmlFor="et-cd-label">Name</label>
            <input id="et-cd-label" className="textfield" type="text" maxLength={80} autoComplete="off" placeholder="For example Holiday" value={v.label} onChange={(e) => edit({ label: e.target.value })} />
          </div>
          <div className="field">
            <label className="field__label" htmlFor="et-cd-date">Date</label>
            <input id="et-cd-date" className="textfield" type="date" min="0001-01-01" max="9999-12-31" value={v.date} onChange={(e) => edit({ date: e.target.value })} />
          </div>
          <div className="field">
            <label className="field__label" htmlFor="et-cd-time">Time</label>
            <input id="et-cd-time" className="textfield" type="time" value={v.time} onChange={(e) => edit({ time: e.target.value || '00:00' })} />
          </div>
          <div className="field field--wide">
            <label className="field__label" htmlFor="et-cd-zone">Time zone</label>
            <select id="et-cd-zone" className="select" value={v.zone} onChange={(e) => edit({ zone: e.target.value })}>
              <option value="">The viewer&apos;s own time</option>
              {zones.map(([z, label]) => <option key={z} value={z}>{label}</option>)}
            </select>
          </div>
        </div>
        {mounted && !date ? <Alert tone="danger" title="Choose a date">The countdown needs a day, a month and a year.</Alert> : null}
        <div className="et-actions">
          <Button variant="secondary" icon={copied ? 'check' : 'copy'} onClick={copy} disabled={!date}>{copied ? 'Link copied' : 'Copy link'}</Button>
        </div>
        <p className="et-note">
          The link keeps the name, date and time after the # sign, which browsers never send to a server.
          {v.zone ? ' Everyone who opens it counts down to the same moment.' : ' With the viewer\'s own time, each person counts down to that time where they are. Choose a time zone to share one exact moment.'}
        </p>
      </section>
      <p className="lc-sr" role="status">{said}</p>
    </div>
  );
}
