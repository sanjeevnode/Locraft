import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { nextPhase, timerText, unit, type Phase } from '@/engines/more/lib/everyday-time';
import { beep, primeSound, readSaved, save, useCountdown, useKeys, useRecordOnce, useSound, useTitle } from '@/engines/more/lib/everyday-time-timers';
import { NumberBox, SwitchRow, pauseIcon, playIcon, skipIcon } from '@/engines/more/lib/everyday-time-ui';
// Inlined, so these styles load only on this batch's timer pages, not on every tool page.
import css from './everyday-time.css?inline';

interface Settings { focus: number; short: number; long: number; rounds: number; auto: boolean }
const DEFAULTS: Settings = { focus: 25, short: 5, long: 15, rounds: 4, auto: false };
const KEY = 'locraft-pomodoro';
const NAMES: Record<Phase, string> = { focus: 'Focus', short: 'Short break', long: 'Long break' };
const LIMITS = { focus: [1, 180], short: [1, 60], long: [1, 120], rounds: [1, 12] } as const;

function clean(v: Partial<Settings>): Settings {
  const n = (k: keyof typeof LIMITS) => { const x = Number(v[k]); return Number.isInteger(x) ? Math.min(LIMITS[k][1], Math.max(LIMITS[k][0], x)) : DEFAULTS[k]; };
  return { focus: n('focus'), short: n('short'), long: n('long'), rounds: n('rounds'), auto: typeof v.auto === 'boolean' ? v.auto : DEFAULTS.auto };
}

/** Focus sessions and breaks: 25/5/15 minutes by default, a long break every few rounds, a beep and the time in the title. */
export default function PomodoroTimer({ slug }: { slug: string; name: string }) {
  const [set, setSet] = useState<Settings>(DEFAULTS);
  const [phase, setPhase] = useState<Phase>('focus');
  const [done, setDone] = useState(0);
  const [focusMs, setFocusMs] = useState(0);
  const [sound, setSound] = useSound();
  const [said, setSaid] = useState('');
  const record = useRecordOnce(slug);
  const lengthOf = (p: Phase, s = set) => (p === 'focus' ? s.focus : p === 'short' ? s.short : s.long) * 60_000;
  const soundRef = useRef(sound);
  useEffect(() => { soundRef.current = sound; }, [sound]);

  /** Moves on from the current phase; `endAt` is when it ended, so an automatic next phase keeps exact time. */
  const advance = (endAt: number | null, finished: boolean) => {
    // A focus session counts once it has been started; skipping one that never ran just moves on.
    const next = finished || status !== 'idle' ? nextPhase(phase, done, set.rounds) : { phase: (phase === 'focus' ? 'short' : 'focus') as Phase, focusDone: done };
    if (phase === 'focus') setFocusMs((m) => m + (finished ? timer.total : timer.total - timer.left));
    setPhase(next.phase);
    setDone(next.focusDone);
    const ms = lengthOf(next.phase);
    // The next phase starts where the last one ended, so no time is lost to a late screen update. After a long
    // gap (a sleeping laptop), it starts now instead, rather than running through missed phases with a beep each.
    if (set.auto && endAt !== null) timer.runUntil(ms, Math.max(endAt, performance.now() - 2000) + ms);
    else if (set.auto && timer.status === 'running') timer.runUntil(ms, performance.now() + ms);
    else timer.reset(ms);
    setSaid(`${NAMES[phase]} ${finished ? 'is over' : 'skipped'}. ${next.phase === 'focus' ? 'Time to focus.' : `Time for a ${NAMES[next.phase].toLowerCase()}.`}${set.auto ? '' : ' Press Start when you are ready.'}`);
  };

  const timer = useCountdown(lengthOf('focus'), (endAt) => {
    if (soundRef.current) beep(phase === 'focus' ? 3 : 2, phase === 'focus' ? 880 : 660);
    advance(endAt, true);
  });
  const { status, left } = timer;

  useEffect(() => { setSet(clean(readSaved<Partial<Settings>>(KEY, {}))); }, []);
  // New lengths apply at once to a phase that has not started, and to the next phase otherwise.
  useEffect(() => {
    if (status === 'idle') timer.reset(lengthOf(phase));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [set.focus, set.short, set.long, phase]);

  const change = (patch: Partial<Settings>) => setSet((s) => { const v = clean({ ...s, ...patch }); save(KEY, v); return v; });
  const toggle = () => {
    if (status === 'running') { timer.pause(); setSaid('Paused.'); return; }
    primeSound();
    record();
    timer.start();
    setSaid(status === 'paused' ? 'Running again.' : `${NAMES[phase]} started.`);
  };
  const reset = () => { timer.reset(lengthOf(phase)); setSaid(`${NAMES[phase]} reset.`); };
  const pick = (p: Phase) => { if (p === phase) return; setPhase(p); timer.reset(lengthOf(p)); setSaid(`${NAMES[p]} chosen.`); };

  useKeys((key) => {
    if (key === 'space') { toggle(); return true; }
    if (key === 'r' && status !== 'idle') { reset(); return true; }
  });
  useTitle(status === 'running' ? `${timerText(left)} ${NAMES[phase]}` : null);

  const inCycle = done % set.rounds;
  const gone = timer.total > 0 ? Math.min(1, Math.max(0, 1 - left / timer.total)) : 0;
  const cycleDone = phase === 'long' && done > 0 && inCycle === 0 ? set.rounds : inCycle;
  const roundText = phase === 'focus' ? `Focus session ${inCycle + 1} of ${set.rounds}` : `${cycleDone} of ${set.rounds} focus sessions done`;

  return (
    <div className="et et--side">
      <style>{css}</style>
      <section className="et-card et-stage" aria-label="Pomodoro timer" data-phase={phase}>
        <div className="seg" role="radiogroup" aria-label="Phase">
          {(Object.keys(NAMES) as Phase[]).map((p) => (
            <button key={p} type="button" role="radio" aria-checked={phase === p} className={phase === p ? 'on' : undefined} onClick={() => pick(p)}>{NAMES[p]}</button>
          ))}
        </div>
        <p className="et-state">{status === 'running' ? (phase === 'focus' ? 'Focusing' : 'On a break') : status === 'paused' ? 'Paused' : 'Ready'}</p>
        <p className={['et-digits', left >= 3_600_000 ? 'et-digits--long' : ''].join(' ')} role="timer">{timerText(left)}</p>
        <div className="et-bar" aria-hidden="true"><span style={{ width: `${gone * 100}%` }} /></div>
        <ul className="et-rounds" aria-label={roundText}>
          {Array.from({ length: set.rounds }, (_, i) => {
            return <li key={i} className={['et-dot', i < cycleDone ? 'et-dot--done' : '', phase === 'focus' && i === inCycle ? 'et-dot--now' : ''].join(' ')} />;
          })}
        </ul>
        <p className="et-sub">{roundText}</p>
        <div className="et-controls">
          <Button variant="primary" size="lg" icon={status === 'running' ? pauseIcon() : playIcon()} onClick={toggle}>
            {status === 'running' ? 'Pause' : status === 'paused' ? 'Resume' : 'Start'}
          </Button>
          <Button variant="secondary" size="lg" icon="refresh" onClick={reset} disabled={status === 'idle'}>Reset</Button>
          <Button variant="ghost" size="lg" icon={skipIcon()} onClick={() => advance(null, false)}>Skip</Button>
        </div>
        <p className="et-keys">Keys: <kbd>Space</kbd> starts or pauses, <kbd>R</kbd> resets the phase.</p>
      </section>

      <section className="et-card" aria-labelledby="et-pomo-set">
        <h2 className="et-card__title" id="et-pomo-set">Lengths in minutes</h2>
        <div className="et-fields">
          <NumberBox label="Focus" value={set.focus} min={1} max={180} onChange={(focus) => change({ focus })} />
          <NumberBox label="Short break" value={set.short} min={1} max={60} onChange={(short) => change({ short })} />
          <NumberBox label="Long break" value={set.long} min={1} max={120} onChange={(long) => change({ long })} />
          <NumberBox label="Long break every" suffix="sessions" value={set.rounds} min={1} max={12} onChange={(rounds) => change({ rounds })} />
        </div>
        <SwitchRow label="Start the next phase on its own" on={set.auto} onChange={(auto) => change({ auto })} />
        <SwitchRow label="Beep when a phase ends" on={sound} onChange={setSound} />
        <div className="et-actions"><Button size="sm" variant="secondary" onClick={() => beep()}>Play the beep</Button></div>
        <p className="et-note">Finished this visit: <b>{unit(done, 'focus session')}</b>, {unit(Math.round(focusMs / 60_000), 'minute')} of focus.</p>
        <p className="et-note">Lengths are kept on this device. A change applies now if the phase has not started, otherwise from the next phase. Keep this tab open to hear the beep.</p>
      </section>
      <p className="lc-sr" role="status">{said}</p>
    </div>
  );
}
