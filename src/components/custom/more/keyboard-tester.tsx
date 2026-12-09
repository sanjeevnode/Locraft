import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { useRecordOnce } from '@/engines/more/lib/everyday-time-timers';
import { ALL_CODES, LAYOUT, keyName, locationName } from '@/engines/more/lib/dev-network-keys';
// Inlined, so these styles load only on this page, not on every tool page.
import css from './keyboard-tester.css?inline';

interface Press {
  id: number;
  key: string;
  code: string;
  keyCode: number;
  location: number;
  shift: boolean; ctrl: boolean; alt: boolean; meta: boolean;
  repeat: boolean;
  /** How many times in a row this key repeated while held. */
  count: number;
}

const MAX_LOG = 50;
const MODS = [['shift', 'Shift'], ['ctrl', 'Ctrl'], ['alt', 'Alt'], ['meta', 'Meta']] as const;
const comboOf = (p: Press) => [p.ctrl && p.key !== 'Control' ? 'Ctrl' : '', p.alt && p.key !== 'Alt' ? 'Alt' : '', p.shift && p.key !== 'Shift' ? 'Shift' : '', p.meta && p.key !== 'Meta' ? 'Meta' : ''].filter(Boolean);
const TOTAL = ALL_CODES.size;

/** Press keys to see what the browser reports, with a keyboard that lights up every key that has worked. */
export default function KeyboardTester({ slug, name }: { slug: string; name: string }) {
  const [tested, setTested] = useState<Set<string>>(() => new Set());
  const [down, setDown] = useState<Set<string>>(() => new Set());
  const [log, setLog] = useState<Press[]>([]);
  const [others, setOthers] = useState<string[]>([]);
  const [focused, setFocused] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const areaRef = useRef<HTMLDivElement>(null);
  const nextId = useRef(1);
  // After Esc, the next Tab leaves the test area instead of being caught.
  const escArmed = useRef(false);
  const record = useRecordOnce(slug);
  const last = log[0];

  const take = useCallback((e: KeyboardEvent) => {
    const p: Press = {
      id: nextId.current++, key: e.key, code: e.code, keyCode: e.keyCode, location: e.location,
      shift: e.shiftKey, ctrl: e.ctrlKey, alt: e.altKey, meta: e.metaKey, repeat: e.repeat, count: 1,
    };
    setLog((l) => {
      const prev = l[0];
      if (p.repeat && prev && prev.code === p.code && prev.key === p.key) return [{ ...prev, repeat: true, count: prev.count + 1 }, ...l.slice(1)];
      return [p, ...l].slice(0, MAX_LOG);
    });
    if (p.code) {
      setDown((d) => (d.has(p.code) ? d : new Set(d).add(p.code)));
      setTested((t) => (t.has(p.code) ? t : new Set(t).add(p.code)));
      if (!ALL_CODES.has(p.code)) setOthers((o) => (o.includes(p.code) ? o : [...o, p.code]));
    }
    record();
  }, [record]);

  // Keys pressed inside the focused test area: every key is caught, Tab included, unless Esc came just before.
  useEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    const onDown = (e: KeyboardEvent) => {
      const leave = e.key === 'Tab' && escArmed.current;
      escArmed.current = e.key === 'Escape';
      setLeaving(escArmed.current);
      take(e);
      if (leave) { setLeaving(false); return; }
      // Browser shortcuts with Ctrl or ⌘ (copy, new tab, reload) keep working.
      if ((e.ctrlKey || e.metaKey) && !['Control', 'Meta', 'Shift', 'Alt'].includes(e.key)) return;
      e.preventDefault();
      e.stopPropagation();
    };
    const onUp = (e: KeyboardEvent) => {
      // While ⌘ is held, macOS sends no keyup for other keys, so letting go of it clears them all.
      setDown((d) => {
        if (e.key === 'Meta') return new Set();
        if (!d.has(e.code)) return d;
        const n = new Set(d); n.delete(e.code); return n;
      });
      if (!(e.ctrlKey || e.metaKey)) { e.preventDefault(); e.stopPropagation(); }
    };
    el.addEventListener('keydown', onDown);
    el.addEventListener('keyup', onUp);
    return () => { el.removeEventListener('keydown', onDown); el.removeEventListener('keyup', onUp); };
  }, [take]);

  // Typing while nothing else has focus starts the test. Tab still moves through the page, and Esc keeps its
  // page-wide job (closing menus, stopping a page load), so neither one starts it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.key === 'Tab' || e.key === 'Escape' || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target !== document.body && e.target !== document.documentElement) return;
      const el = areaRef.current;
      if (!el) return;
      e.preventDefault();
      e.stopPropagation();
      el.focus({ preventScroll: false });
      take(e);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [take]);

  const reset = () => {
    setTested(new Set()); setDown(new Set()); setLog([]); setOthers([]);
    escArmed.current = false; setLeaving(false);
  };

  const done = [...tested].filter((c) => ALL_CODES.has(c)).length;

  return (
    <div className="kbt" role="region" aria-label={name}>
      <style>{css}</style>
      <div className="kbt__top">
        <div
          ref={areaRef}
          className={['kbt__area', focused ? 'kbt__area--on' : ''].join(' ')}
          tabIndex={0}
          role="application"
          aria-label="Key test area"
          aria-describedby="kbt-help"
          onFocus={() => setFocused(true)}
          onBlur={() => { setFocused(false); setDown(new Set()); escArmed.current = false; setLeaving(false); }}
          onMouseDown={(e) => { e.preventDefault(); areaRef.current?.focus(); }}
        >
          <p className="kbt__status">{focused ? (leaving ? 'Press Tab now to leave the test area' : 'Listening: press any key') : 'Click here, or press Tab to get here, then press keys'}</p>
          <div className="kbt__now" aria-live="polite">
            {last ? (
              <>
                <span className="lc-sr">Last key: </span>
                <span className="kbt__big">{keyName(last.key)}</span>
                {comboOf(last).length ? <span className="kbt__combo">with {comboOf(last).join(' + ')}</span> : null}
              </>
            ) : <span className="kbt__big kbt__big--idle">No key yet</span>}
          </div>
          <dl className="kbt__facts">
            <div><dt>event.key</dt><dd>{last ? JSON.stringify(last.key) : '—'}</dd></div>
            <div><dt>event.code</dt><dd>{last ? last.code || '(empty)' : '—'}</dd></div>
            <div><dt>keyCode</dt><dd>{last ? last.keyCode : '—'}</dd></div>
            <div><dt>Location</dt><dd>{last ? `${last.location} ${locationName(last.location)}` : '—'}</dd></div>
            <div><dt>Repeat</dt><dd>{last ? (last.repeat ? `Yes (${last.count} times)` : 'No') : '—'}</dd></div>
            <div><dt>Modifiers</dt><dd className="kbt__mods">
              {MODS.map(([k, label]) => <span key={k} className={['kbt__mod', last?.[k] ? 'kbt__mod--on' : ''].join(' ')}>{label}</span>)}
            </dd></div>
          </dl>
        </div>

        <section className="kbt__recent" aria-labelledby="kbt-recent-title">
          <div className="kbt__recent-head">
            <h2 className="kbt__title" id="kbt-recent-title">Recent keys</h2>
            <Button size="sm" variant="ghost" icon="refresh" onClick={reset} disabled={!log.length && !tested.size}>Reset</Button>
          </div>
          {log.length ? (
            <ol className="kbt__list">
              {log.map((p) => (
                <li key={p.id} className="kbt__entry">
                  <span className="kbt__entry-key">{[...comboOf(p), keyName(p.key)].join(' + ')}</span>
                  <span className="kbt__entry-meta">
                    <span>{p.code || 'No code'}</span>
                    <span>keyCode {p.keyCode}</span>
                    {p.location ? <span>{locationName(p.location)}</span> : null}
                    {p.count > 1 ? <span>Held, {p.count} repeats</span> : null}
                  </span>
                </li>
              ))}
            </ol>
          ) : <p className="kbt__empty">Keys you press appear here, newest first. Nothing is saved.</p>}
        </section>
      </div>

      <p className="kbt__help" id="kbt-help">
        While the test area has focus it catches every key, Tab included. To move on, press Esc and then Tab, or click elsewhere. Shortcuts with Ctrl or ⌘ still reach the browser. On phones and tablets this needs a physical keyboard: on-screen keyboards often report "Unidentified".
      </p>

      <section className="kbt__board-wrap" aria-labelledby="kbt-board-title">
        <div className="kbt__board-head">
          <h2 className="kbt__title" id="kbt-board-title">Keys that worked</h2>
          <p className="kbt__count" aria-live="polite"><b>{done}</b> of {TOTAL} keys tested</p>
        </div>
        <div className="kbt__board" aria-hidden="true">
          {LAYOUT.map((block) => (
            <div key={block.id} className={`kbt__block kbt__block--${block.id}`} style={{ gridTemplateColumns: `repeat(${block.cols}, minmax(0, 1fr))` }}>
              {block.keys.map((k) => (
                <span
                  key={k.code}
                  className={['kbt__key', tested.has(k.code) ? 'kbt__key--done' : '', down.has(k.code) ? 'kbt__key--down' : ''].join(' ')}
                  style={{ gridColumn: `${k.x + 1} / span ${k.w}`, gridRow: `${k.y === 0 ? 1 : k.y + 2} / span ${k.h}` }}
                  title={k.code}
                  data-code={k.code}
                >
                  <span className={k.short ? 'kbt__label kbt__label--long' : 'kbt__label'}>{k.label}</span>
                  {k.short ? <span className={/^[A-Za-z0-9]/.test(k.short) ? 'kbt__label kbt__label--short' : 'kbt__label kbt__label--short kbt__label--glyph'}>{k.short}</span> : null}
                </span>
              ))}
            </div>
          ))}
        </div>
        {others.length ? <p className="kbt__others">Also pressed, not on this layout: {others.join(', ')}</p> : null}
        <p className="kbt__note">The layout is a US keyboard. Keys are matched by their position (event.code), so on other layouts a key lights up where it sits, whatever its label.</p>
      </section>
    </div>
  );
}
