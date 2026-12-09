import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { durationWords, timerText } from '@/engines/more/lib/everyday-time';
import { beep, primeSound, readSaved, save, useCountdown, useKeys, useRecordOnce, useSound, useTitle } from '@/engines/more/lib/everyday-time-timers';
import { NumberBox, SwitchRow, pauseIcon, playIcon } from '@/engines/more/lib/everyday-time-ui';
// Inlined, so these styles load only on this batch's timer pages, not on every tool page.
import css from './everyday-time.css?inline';

const PRESETS = [1, 5, 10, 15, 25];
const KEY = 'locraft-online-timer';

/** A countdown in minutes and seconds: start, pause, reset, a beep at the end and the time in the tab title. */
export default function OnlineTimer({ slug, name }: { slug: string; name: string }) {
  const [mins, setMins] = useState(5);
  const [secs, setSecs] = useState(0);
  const [sound, setSound] = useSound();
  const [said, setSaid] = useState('');
  const record = useRecordOnce(slug);
  const soundRef = useRef(sound);
  useEffect(() => { soundRef.current = sound; }, [sound]);
  const total = (mins * 60 + secs) * 1000;

  const timer = useCountdown(total, () => {
    if (soundRef.current) beep();
    setSaid('Time is up.');
  });
  const { status, left } = timer;
  const busy = status === 'running' || status === 'paused';

  // The last time set is remembered on this device.
  useEffect(() => {
    const t = readSaved<{ m?: number; s?: number }>(KEY, {});
    if (Number.isInteger(t.m) && Number.isInteger(t.s)) { setMins(Math.min(999, Math.max(0, t.m!))); setSecs(Math.min(59, Math.max(0, t.s!))); }
  }, []);
  // Changing the time while the timer is not in use sets it up again.
  useEffect(() => {
    if (status === 'idle' || status === 'done') timer.reset(total);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [total]);

  const setTime = (m: number, s: number) => { setMins(m); setSecs(s); save(KEY, { m, s }); };
  const toggle = () => {
    if (status === 'running') { timer.pause(); setSaid('Paused.'); return; }
    if (total <= 0) { setSaid('Set a time first.'); return; }
    primeSound();
    record();
    // When the time is up, Start again begins from the full time (reset() then start() apply in that order).
    if (status === 'done') timer.reset(total);
    timer.start();
    setSaid(status === 'paused' ? 'Running again.' : 'Started.');
  };
  const reset = () => { timer.reset(total); setSaid('Reset.'); };

  useKeys((key) => {
    if (key === 'space') { toggle(); return true; }
    if (key === 'r' && status !== 'idle') { reset(); return true; }
  });
  useTitle(status === 'running' ? `${timerText(left)} ${name}` : status === 'done' ? `Time is up, ${name}` : null);

  const gone = timer.total > 0 ? Math.min(1, Math.max(0, 1 - left / timer.total)) : 0;
  const stateText = status === 'running' ? 'Running' : status === 'paused' ? 'Paused' : status === 'done' ? 'Time is up' : total > 0 ? 'Ready' : 'Set a time to start';

  return (
    <div className="et et--side">
      <style>{css}</style>
      <section className="et-card et-stage" aria-label="Timer">
        <p className={['et-state', status === 'done' ? 'et-state--done' : ''].join(' ')}>{stateText}</p>
        <p className={['et-digits', left >= 3_600_000 ? 'et-digits--long' : '', status === 'done' ? 'et-digits--done' : ''].join(' ')} role="timer" aria-label={`${durationWords(Math.ceil(left / 1000))} left`}>
          {timerText(left)}
        </p>
        <div className="et-bar" aria-hidden="true"><span style={{ width: `${gone * 100}%` }} /></div>
        <div className="et-controls">
          <Button variant="primary" size="lg" icon={status === 'running' ? pauseIcon() : playIcon()} onClick={toggle} disabled={total <= 0 && status === 'idle'}>
            {status === 'running' ? 'Pause' : status === 'paused' ? 'Resume' : status === 'done' ? 'Start again' : 'Start'}
          </Button>
          <Button variant="secondary" size="lg" icon="refresh" onClick={reset} disabled={status === 'idle'}>Reset</Button>
          {busy || status === 'done' ? <Button variant="ghost" size="lg" icon="plus" onClick={() => { timer.add(60_000); setSaid('One minute added.'); }}>1 minute</Button> : null}
        </div>
        <p className="et-keys">Keys: <kbd>Space</kbd> starts or pauses, <kbd>R</kbd> resets.</p>
      </section>

      <section className="et-card" aria-labelledby="et-timer-set">
        <h2 className="et-card__title" id="et-timer-set">Set the time</h2>
        <div className="et-presets" role="group" aria-label="Quick times">
          {PRESETS.map((m) => (
            <Button key={m} size="sm" variant="secondary" aria-pressed={mins === m && secs === 0} disabled={busy} onClick={() => setTime(m, 0)}>{m} min</Button>
          ))}
        </div>
        <div className="et-fields">
          <NumberBox label="Minutes" value={mins} min={0} max={999} disabled={busy} onChange={(m) => setTime(m, secs)} />
          <NumberBox label="Seconds" value={secs} min={0} max={59} disabled={busy} onChange={(s) => setTime(mins, s)} />
        </div>
        {busy ? <p className="et-note">Reset the timer to change its time.</p> : null}
        <SwitchRow label="Beep at the end" on={sound} onChange={setSound} />
        <div className="et-actions"><Button size="sm" variant="secondary" onClick={() => beep()}>Play the beep</Button></div>
        <p className="et-note">The beep comes from this page, so keep the tab open and your sound on. The time in the tab title shows how long is left.</p>
      </section>
      <p className="lc-sr" role="status">{said}</p>
    </div>
  );
}
