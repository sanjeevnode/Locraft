import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import {
  allZones, clock12, clock24, dayLong, dayNumber, dayTiny, isZone, localZone, modernZone, offsetDiff, offsetLabel, offsetMinutes,
  searchPlaces, zonedParts,
} from '@/engines/more/lib/everyday-time';
import { readSaved, save, useMounted, useRecordOnce, useWallClock } from '@/engines/more/lib/everyday-time-timers';
// Inlined, so these styles load only on this batch's timer pages, not on every tool page.
import css from './everyday-time.css?inline';

interface City { name: string; zone: string }
const KEY = 'locraft-world-clock';
const MAX = 24;
const FIRST_VISIT: City[] = [{ name: 'London', zone: 'Europe/London' }, { name: 'New York', zone: 'America/New_York' }, { name: 'Tokyo', zone: 'Asia/Tokyo' }];

/** The time in a zone at an instant: clock text, its day number, and whether it is daytime there (6:00 to 18:00). */
function at(zone: string, ms: number, h12: boolean, seconds = false) {
  const p = zonedParts(zone, ms);
  const sec = p.hh * 3600 + p.mm * 60 + (seconds ? p.ss : 0);
  return { text: h12 ? clock12(sec, seconds) : clock24(sec, seconds), n: dayNumber({ y: p.y, m: p.m, d: p.d }), day: p.hh >= 6 && p.hh < 18 };
}
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function DayNight({ day }: { day: boolean }) {
  return <span className={['et-daynight', day ? '' : 'et-daynight--night'].join(' ')}><Icon name={day ? 'sun' : 'moon'} size={16} />{day ? 'Day' : 'Night'}</span>;
}

/** The local time and the cities people add, kept in this browser. */
export default function WorldClock({ slug }: { slug: string; name: string }) {
  const mounted = useMounted();
  const now = useWallClock();
  const [here, setHere] = useState('UTC');
  const [zones, setZones] = useState<string[]>([]);
  const [cities, setCities] = useState<City[]>([]);
  const [h12, setH12] = useState(false);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [said, setSaid] = useState('');
  const record = useRecordOnce(slug);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const local = localZone();
    setHere(local);
    setZones(allZones());
    const saved = readSaved<{ cities?: City[]; h12?: boolean } | null>(KEY, null);
    const list = Array.isArray(saved?.cities)
      ? saved.cities.filter((c) => c && typeof c.name === 'string' && typeof c.zone === 'string' && isZone(c.zone)).map((c) => ({ name: c.name.slice(0, 60), zone: modernZone(c.zone) }))
      : FIRST_VISIT.filter((c) => c.zone !== local && isZone(c.zone));
    setCities(list.slice(0, MAX));
    setH12(saved?.h12 === true);
  }, []);

  const keep = (list: City[], twelve = h12) => save(KEY, { cities: list, h12: twelve });
  const matches = useMemo(() => searchPlaces(q, zones), [q, zones]);
  const showList = open && q.trim() !== '';

  const add = (c: City) => {
    setQ(''); setOpen(false); setActive(0);
    if (cities.some((x) => x.zone === c.zone && x.name === c.name)) { setSaid(`${c.name} is already on your list.`); return; }
    if (cities.length >= MAX) { setSaid(`The list holds up to ${MAX} places. Remove one to add another.`); return; }
    const list = [...cities, c];
    setCities(list); keep(list); record();
    setSaid(`Added ${c.name}.`);
  };
  const remove = (i: number) => {
    const gone = cities[i];
    const list = cities.filter((_, j) => j !== i);
    setCities(list); keep(list);
    setSaid(`Removed ${gone.name}.`);
    searchRef.current?.focus();
  };
  const setClock = (twelve: boolean) => { setH12(twelve); keep(cities, twelve); };

  const local = mounted && now !== null ? at(here, now, h12, true) : null;
  const hereOffset = now !== null ? offsetMinutes(here, now) : 0;

  return (
    <div className="et">
      <style>{css}</style>
      <section className="et-card et-here" aria-label="Your time">
        <p className="et-digits"><time>{local ? local.text : '--:--:--'}</time></p>
        <div className="et-here__info">
          <p className="et-here__label">Your time</p>
          <p className="et-here__date">{local ? dayLong(local.n) : ' '}</p>
          <p className="et-city__zone">{mounted ? `${here}, ${offsetLabel(hereOffset)}` : ' '}</p>
          {local ? <DayNight day={local.day} /> : null}
        </div>
      </section>

      <div className="et-toolbar">
        <div className="et-search">
          <label className="field__label" htmlFor="et-wc-q">Add a city or time zone</label>
          <input
            id="et-wc-q" ref={searchRef} className="textfield" type="text" role="combobox" autoComplete="off" spellCheck={false}
            aria-autocomplete="list" aria-expanded={showList} aria-controls="et-wc-list"
            aria-activedescendant={showList && matches[active] ? `et-wc-opt-${active}` : undefined}
            placeholder="For example Tokyo, Mumbai or Berlin" value={q}
            onChange={(e) => { setQ(e.target.value); setOpen(true); setActive(0); }}
            onFocus={() => setOpen(true)}
            onBlur={() => setOpen(false)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive((a) => Math.min(Math.max(0, matches.length - 1), a + 1)); }
              else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
              else if (e.key === 'Enter' && showList && matches[active]) { e.preventDefault(); add(matches[active]); }
              else if (e.key === 'Escape') { if (showList) setOpen(false); else setQ(''); }
            }}
          />
          <ul id="et-wc-list" role="listbox" aria-label="Matching places" className="et-search__list" hidden={!showList}>
            {matches.map((m, i) => (
              <li
                key={`${m.name}|${m.zone}`} id={`et-wc-opt-${i}`} role="option" aria-selected={i === active} className="et-search__option"
                onMouseDown={(e) => e.preventDefault()} onMouseMove={() => setActive(i)} onClick={() => add(m)}
              >
                <span className="et-search__name">{m.name}<span className="et-search__zone">{m.zone}</span></span>
                {now !== null ? <span className="et-search__time">{at(m.zone, now, h12).text}</span> : null}
              </li>
            ))}
            {!matches.length ? <li className="et-search__none" role="option" aria-selected={false} aria-disabled="true">No place found. Try a city, a country or a zone such as Europe/Paris.</li> : null}
          </ul>
        </div>
        <div className="field">
          <span className="field__label" id="et-wc-clock">Clock</span>
          <div className="seg" role="radiogroup" aria-labelledby="et-wc-clock">
            <button type="button" role="radio" aria-checked={!h12} className={!h12 ? 'on' : undefined} onClick={() => setClock(false)}>24-hour</button>
            <button type="button" role="radio" aria-checked={h12} className={h12 ? 'on' : undefined} onClick={() => setClock(true)}>12-hour</button>
          </div>
        </div>
      </div>

      {cities.length ? (
        <ul className="et-cities" aria-label="Your places">
          {cities.map((c, i) => {
            const t = now !== null ? at(c.zone, now, h12) : null;
            const off = now !== null ? offsetMinutes(c.zone, now) : 0;
            const rel = t && local ? t.n - local.n : 0;
            return (
              <li key={`${c.name}|${c.zone}`} className={['et-city', t && !t.day ? 'et-city--night' : ''].join(' ')}>
                <p className="et-city__name">{c.name}</p>
                <p className="et-city__zone">{c.zone}</p>
                <p className="et-city__time"><time>{t ? t.text : '--:--'}</time></p>
                <div className="et-city__row">
                  <span className="et-city__meta">{t ? `${rel === 0 ? 'Today' : rel === 1 ? 'Tomorrow' : rel === -1 ? 'Yesterday' : ''}${rel >= -1 && rel <= 1 ? ', ' : ''}${dayTiny(t.n)}` : ' '}</span>
                  {t ? <DayNight day={t.day} /> : null}
                </div>
                <p className="et-city__meta">{now !== null ? `${capital(offsetDiff(off - hereOffset))}, ${offsetLabel(off)}` : ' '}</p>
                <IconButton className="et-city__remove" size="sm" icon="x" label={`Remove ${c.name}`} onClick={() => remove(i)} />
              </li>
            );
          })}
        </ul>
      ) : mounted ? <p className="et-empty">No places yet. Search above to add a city or time zone.</p> : null}

      <p className="et-note">Day means 6:00 to 18:00 in that place, not actual sunrise and sunset. Your places are saved in this browser only. Clock changes for daylight saving come from your browser&apos;s time zone data.</p>
      <p className="lc-sr" role="status">{said}</p>
    </div>
  );
}
