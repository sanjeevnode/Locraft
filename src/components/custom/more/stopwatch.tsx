import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { timerText } from '@/engines/more/lib/everyday-time';
import { copyText, usePerfNow, useKeys, useRecordOnce, useReducedMotion } from '@/engines/more/lib/everyday-time-timers';
import { lapIcon, pauseIcon, playIcon } from '@/engines/more/lib/everyday-time-ui';
// Inlined, so these styles load only on this batch's timer pages, not on every tool page.
import css from './everyday-time.css?inline';

type Status = 'idle' | 'running' | 'paused';
const show = (ms: number) => timerText(ms, { hundredths: true });

/** Start, pause, lap and reset. Time is measured with performance.now(), so the screen refresh rate never changes it. */
export default function Stopwatch({ slug }: { slug: string; name: string }) {
  const [status, setStatus] = useState<Status>('idle');
  // Time banked from earlier runs, and when the current run started (performance.now()).
  const [banked, setBanked] = useState(0);
  const [since, setSince] = useState(0);
  // Each lap is the total time when Lap was pressed.
  const [laps, setLaps] = useState<number[]>([]);
  const [copied, setCopied] = useState(false);
  const [said, setSaid] = useState('');
  const record = useRecordOnce(slug);
  const reduce = useReducedMotion();
  // With reduced motion the digits change ten times a second instead of every frame.
  const now = usePerfNow(status === 'running', reduce ? 100 : 'frame');
  const elapsedAt = (t: number) => banked + (status === 'running' ? Math.max(0, t - since) : 0);
  const elapsed = elapsedAt(Math.max(now, since));
  const lastSplit = laps.length ? laps[laps.length - 1] : 0;

  const toggle = () => {
    const t = performance.now();
    if (status === 'running') { setBanked(elapsedAt(t)); setStatus('paused'); setSaid(`Paused at ${show(elapsedAt(t))}.`); return; }
    record();
    setSince(t);
    setStatus('running');
    setSaid(status === 'paused' ? 'Running again.' : 'Started.');
  };
  const lap = () => {
    if (status !== 'running') return;
    const split = elapsedAt(performance.now());
    setLaps((l) => [...l, split]);
    setSaid(`Lap ${laps.length + 1}: ${show(split - lastSplit)}.`);
  };
  const reset = () => { setStatus('idle'); setBanked(0); setSince(0); setLaps([]); setSaid('Reset.'); };

  useKeys((key) => {
    if (key === 'space') { toggle(); return true; }
    if (key === 'l' && status === 'running') { lap(); return true; }
    if (key === 'r' && status !== 'running' && (banked > 0 || laps.length)) { reset(); return true; }
  });

  const lapTimes = laps.map((split, i) => split - (i ? laps[i - 1] : 0));
  const fastest = lapTimes.length >= 3 ? Math.min(...lapTimes) : -1;
  const slowest = lapTimes.length >= 3 ? Math.max(...lapTimes) : -1;
  const asText = ['Lap\tLap time\tSplit', ...laps.map((split, i) => `${i + 1}\t${show(lapTimes[i])}\t${show(split)}`)].join('\n');
  const copy = async () => { if (await copyText(asText)) { setCopied(true); setTimeout(() => setCopied(false), 1500); } };

  return (
    <div className="et et--side et--wide">
      <style>{css}</style>
      <section className="et-card et-stage" aria-label="Stopwatch">
        <p className="et-state">{status === 'running' ? 'Running' : status === 'paused' ? 'Paused' : 'Ready'}</p>
        <p className="et-digits et-digits--long" role="timer">{show(elapsed)}</p>
        <p className="et-sub">{laps.length || status !== 'idle' ? <>Lap {laps.length + 1}: <b>{show(elapsed - lastSplit)}</b></> : 'Press Start to begin'}</p>
        <div className="et-controls">
          <Button variant="primary" size="lg" icon={status === 'running' ? pauseIcon() : playIcon()} onClick={toggle}>
            {status === 'running' ? 'Pause' : status === 'paused' ? 'Resume' : 'Start'}
          </Button>
          <Button variant="secondary" size="lg" icon={lapIcon()} onClick={lap} disabled={status !== 'running'}>Lap</Button>
          <Button variant="secondary" size="lg" icon="refresh" onClick={reset} disabled={status === 'running' || (status === 'idle' && !laps.length)}>Reset</Button>
        </div>
        <p className="et-keys">Keys: <kbd>Space</kbd> starts or pauses, <kbd>L</kbd> adds a lap, <kbd>R</kbd> resets.</p>
      </section>

      <section className="et-card" aria-labelledby="et-laps-title">
        <div className="et-switch">
          <h2 className="et-card__title" id="et-laps-title">Laps{laps.length ? ` (${laps.length})` : ''}</h2>
          <Button size="sm" variant="secondary" icon={copied ? 'check' : 'copy'} onClick={copy} disabled={!laps.length}>{copied ? 'Copied' : 'Copy laps'}</Button>
        </div>
        {laps.length ? (
          <div className="et-laps-wrap">
            <table className="et-laps">
              <thead><tr><th scope="col">Lap</th><th scope="col">Lap time</th><th scope="col">Split</th></tr></thead>
              <tbody>
                {laps.map((split, i) => ({ split, i })).reverse().map(({ split, i }) => (
                  <tr key={i}>
                    <td>
                      {i + 1}
                      {lapTimes[i] === fastest ? <span className="et-tag et-tag--fast">Fastest</span> : lapTimes[i] === slowest ? <span className="et-tag et-tag--slow">Slowest</span> : null}
                    </td>
                    <td>{show(lapTimes[i])}</td>
                    <td>{show(split)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="et-empty">Press Lap while the stopwatch runs to note each lap. The newest lap is shown first.</p>}
        <p className="et-note">The split is the total time when the lap was taken. Laps are copied as text with tabs, so they paste into a spreadsheet as columns. Nothing is kept after you leave this page.</p>
      </section>
      <p className="lc-sr" role="status">{said}</p>
    </div>
  );
}
