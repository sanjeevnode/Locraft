import { useEffect, useRef, useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { formatBytes } from '@/lib/format';
import { clockText, gainOf, hz, sweepFreqAt, synthSweep, wavBytes } from '@/engines/more/lib/media-audio-make';
import { Choice, FreqField, NumberBox, Slider, saveWav, useAudioOut, useFrame, useKeys, useRecordOnce, useReducedMotion } from '@/engines/more/lib/media-audio-make-ui';
// Inlined, so these styles load only on this batch's pages, not on every tool page.
import css from './media-audio-make.css?inline';

type Mode = 'log' | 'linear';
const MODES: [Mode, string][] = [['log', 'Log'], ['linear', 'Linear']];
const PRESETS: [string, number, number][] = [['Full range', 20, 20000], ['Bass', 20, 250], ['Speech', 250, 4000], ['Highs', 4000, 20000]];
const RATE = 44100;

export default function FrequencySweepGenerator({ slug }: { slug: string; name: string }) {
  const [f0, setF0] = useState(20);
  const [f1, setF1] = useState(20000);
  const [mode, setMode] = useState<Mode>('log');
  const [seconds, setSeconds] = useState(10);
  const [volume, setVolume] = useState(15);
  const [run, setRun] = useState<{ start: number; f0: number; f1: number; seconds: number; mode: Mode } | null>(null);
  const [said, setSaid] = useState('');
  const getOut = useAudioOut();
  const record = useRecordOnce(slug);
  const reduce = useReducedMotion();
  const nodes = useRef<{ osc: OscillatorNode; gain: GainNode; ctx: AudioContext } | null>(null);
  const endTimer = useRef(0);
  useFrame(run !== null, reduce);

  const stop = (ended = false) => {
    const n = nodes.current;
    nodes.current = null;
    clearTimeout(endTimer.current);
    if (n) {
      const t = n.ctx.currentTime;
      n.gain.gain.cancelScheduledValues(t);
      n.gain.gain.setValueAtTime(n.gain.gain.value, t);
      n.gain.gain.linearRampToValueAtTime(0, t + 0.03);
      try { n.osc.stop(t + 0.05); } catch { /* already stopped */ }
      n.osc.onended = () => { n.osc.disconnect(); n.gain.disconnect(); };
    }
    setRun(null);
    setSaid(ended ? 'The sweep finished.' : 'Stopped.');
  };
  const start = () => {
    const ctx = getOut();
    const osc = ctx.createOscillator(), gain = ctx.createGain();
    const t = ctx.currentTime + 0.02, g = gainOf(volume);
    osc.frequency.setValueAtTime(f0, t);
    if (mode === 'log') osc.frequency.exponentialRampToValueAtTime(f1, t + seconds);
    else osc.frequency.linearRampToValueAtTime(f1, t + seconds);
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(g, t + 0.01);
    gain.gain.setValueAtTime(g, t + seconds - 0.01);
    gain.gain.linearRampToValueAtTime(0, t + seconds);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + seconds + 0.01);
    nodes.current = { osc, gain, ctx };
    setRun({ start: t, f0, f1, seconds, mode });
    endTimer.current = window.setTimeout(() => stop(true), (seconds + 0.1) * 1000);
    setSaid('Sweeping.');
    record();
  };
  const toggle = () => (nodes.current ? stop() : start());
  // A new volume while sweeping: glide to it, and schedule the end fade again from the new level, so the last
  // moments are not played at the old volume.
  useEffect(() => {
    const n = nodes.current;
    if (!n || !run) return;
    const p = n.gain.gain, now = n.ctx.currentTime, end = run.start + run.seconds, g = gainOf(volume);
    if (now >= end - 0.01) return;
    p.cancelScheduledValues(now);
    p.setValueAtTime(p.value, now);
    p.linearRampToValueAtTime(g, Math.min(end - 0.01, now + 0.05));
    p.setValueAtTime(g, end - 0.01);
    p.linearRampToValueAtTime(0, end);
  }, [volume]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { clearTimeout(endTimer.current); try { nodes.current?.osc.stop(); } catch { /* not started */ } nodes.current = null; }, []);
  useKeys((key) => { if (key === 'space') { toggle(); return true; } });

  const elapsed = run && nodes.current ? Math.max(0, nodes.current.ctx.currentTime - run.start) : 0;
  const current = run ? sweepFreqAt(elapsed, run.f0, run.f1, run.seconds, run.mode) : f0;
  const same = f0 === f1;
  const download = () => {
    saveWav([synthSweep({ f0, f1, seconds, mode, sampleRate: RATE, gain: gainOf(volume) })], RATE, `sweep-${Math.round(f0)}-${Math.round(f1)}hz-${mode}.wav`);
    record();
  };

  return (
    <div className="mam mam--side">
      <style>{css}</style>
      <div className="mam-col">
        <Alert tone="warning" title="Start at a low volume">Very low and very high tones can seem quiet and then suddenly loud. Turn your speakers or headphones down first, then raise the volume slowly.</Alert>
        <section className="mam-card mam-stage" aria-label="Sweep">
          <p className={run ? 'mam-state mam-state--on' : 'mam-state'}>{run ? 'Sweeping' : 'Stopped'}</p>
          <p className="mam-big" aria-live="off">{run ? hz(current) : <>{hz(f0)}<small>to {hz(f1)}</small></>}</p>
          <div className="mam-bar mam-bar--stage" aria-hidden="true"><span style={{ width: `${run ? Math.min(100, (elapsed / run.seconds) * 100) : 0}%` }} /></div>
          <p className="mam-sub">{run ? <><b>{clockText(elapsed, true)}</b> of {clockText(run.seconds, true)}</> : `${mode === 'log' ? 'Log' : 'Linear'} sweep over ${seconds} ${seconds === 1 ? 'second' : 'seconds'}`}</p>
          <div className="mam-controls">
            <Button variant="primary" size="lg" onClick={toggle} disabled={same && !run}>{run ? 'Stop' : 'Play'}</Button>
          </div>
          <p className="mam-keys">Keys: <kbd>Space</kbd> plays or stops.</p>
        </section>
      </div>

      <div className="mam-col">
        <section className="mam-card" aria-labelledby="mam-sweep-set">
          <h2 className="mam-card__title" id="mam-sweep-set">Sweep</h2>
          <div className="mam-chips mam-chips--start" role="group" aria-label="Ranges">
            {PRESETS.map(([label, a, b]) => (
              <Button key={label} size="sm" variant="secondary" aria-pressed={f0 === a && f1 === b} onClick={() => { setF0(a); setF1(b); }}>{label}</Button>
            ))}
          </div>
          <FreqField label="Start frequency" value={f0} onChange={setF0} min={1} max={20000} />
          <FreqField label="End frequency" value={f1} onChange={setF1} min={1} max={20000} />
          <div className="mam-fields">
            <Choice label="Sweep" value={mode} options={MODES} onChange={setMode} />
            <NumberBox label="Length" value={seconds} min={1} max={120} suffix="s" onChange={setSeconds} />
          </div>
          <Slider label="Volume" value={volume} min={0} max={100} suffix="%" onChange={setVolume} />
          <p className="mam-note">{same ? 'The start and end frequencies are the same, so there is nothing to sweep.' : mode === 'log' ? 'A log sweep spends the same time on every octave, so it sounds even.' : 'A linear sweep changes by the same number of hertz each second, so it rushes through the low notes.'}</p>
        </section>
        <section className="mam-card" aria-labelledby="mam-sweep-save">
          <h2 className="mam-card__title" id="mam-sweep-save">Save as WAV</h2>
          <Button variant="secondary" icon="download" onClick={download} disabled={same}>Download WAV</Button>
          <p className="mam-note">Mono, 44.1 kHz, 16-bit, about {formatBytes(wavBytes(seconds, RATE, 1))}. Only WAV can be saved here.</p>
        </section>
      </div>
      <p className="lc-sr" role="status">{said}</p>
    </div>
  );
}
