import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { METRES, clickGap, clickKind, gainOf, tapTempo, tempoName, type ClickKind } from '@/engines/more/lib/media-audio-make';
import { Choice, NumberBox, Select, Slider, Toggle, useAudioOut, useKeys, useRecordOnce } from '@/engines/more/lib/media-audio-make-ui';
// Inlined, so these styles load only on this batch's pages, not on every tool page.
import css from './media-audio-make.css?inline';

const SIGS = Object.keys(METRES).map((k) => [k, k] as [string, string]);
const SUBS: [string, string][] = [['1', 'None'], ['2', 'Eighths'], ['3', 'Triplets'], ['4', 'Sixteenths']];
type Sound = 'click' | 'beep';
const SOUNDS: [Sound, string][] = [['click', 'Click'], ['beep', 'Beep']];
const MIN = 30, MAX = 300;
/** How far ahead clicks are put on the audio clock. A hidden tab runs timers about once a second, so it looks further ahead. */
const AHEAD = 0.12, AHEAD_HIDDEN = 1.5, TICK = 25;

/** One click at `time` on the audio clock. Higher and louder for the first beat, softer for subdivisions. */
function click(ctx: AudioContext, time: number, kind: ClickKind, sound: Sound, gain: number): OscillatorNode {
  const o = ctx.createOscillator(), g = ctx.createGain();
  const beep = sound === 'beep';
  o.type = beep ? 'sine' : 'triangle';
  o.frequency.value = ({ accent: beep ? 1760 : 2200, group: beep ? 1320 : 1700, beat: beep ? 880 : 1400, sub: beep ? 660 : 1000 } as const)[kind];
  const level = Math.max(0.0002, gain * ({ accent: 1, group: 0.8, beat: 0.7, sub: 0.35 } as const)[kind]);
  const len = beep ? 0.07 : 0.035;
  g.gain.setValueAtTime(0.0001, time);
  g.gain.exponentialRampToValueAtTime(level, time + 0.002);
  g.gain.exponentialRampToValueAtTime(0.0001, time + len);
  o.connect(g).connect(ctx.destination);
  o.start(time);
  o.stop(time + len + 0.01);
  o.onended = () => { o.disconnect(); g.disconnect(); };
  return o;
}

export default function Metronome({ slug }: { slug: string; name: string }) {
  const [bpm, setBpm] = useState(100);
  const [sig, setSig] = useState('4/4');
  const [sub, setSub] = useState('1');
  const [accent, setAccent] = useState(true);
  const [sound, setSound] = useState<Sound>('click');
  const [volume, setVolume] = useState(70);
  const [running, setRunning] = useState(false);
  const [now, setNow] = useState<{ beat: number; bar: number } | null>(null);
  const [said, setSaid] = useState('');
  const getOut = useAudioOut();
  const record = useRecordOnce(slug);
  const taps = useRef<number[]>([]);
  // The scheduler reads the settings from here, so a change is heard on the next click without a restart.
  const live = useRef({ bpm, sig, sub, accent, sound, volume });
  useEffect(() => { live.current = { bpm, sig, sub, accent, sound, volume }; }, [bpm, sig, sub, accent, sound, volume]);
  const run = useRef<{ ctx: AudioContext; next: number; beat: number; part: number; timer: number; raf: number; queue: { time: number; beat: number }[]; ahead: { o: OscillatorNode; time: number }[] } | null>(null);

  /** Ends the run: clears the timers and silences clicks already put on the audio clock (up to 1.5 s ahead in a hidden tab). */
  const halt = (r: NonNullable<typeof run.current>) => {
    clearInterval(r.timer);
    cancelAnimationFrame(r.raf);
    const t = r.ctx.currentTime;
    for (const a of r.ahead) if (a.time > t) { try { a.o.stop(); } catch { /* already ended */ } }
    r.ahead = [];
  };
  const stop = () => {
    const r = run.current;
    run.current = null;
    if (r) halt(r);
    setRunning(false);
    setNow(null);
    setSaid('Stopped.');
  };
  const start = () => {
    const ctx = getOut();
    const r = { ctx, next: ctx.currentTime + 0.08, beat: 0, part: 0, timer: 0, raf: 0, queue: [] as { time: number; beat: number }[], ahead: [] as { o: OscillatorNode; time: number }[] };
    const schedule = () => {
      const s = live.current, m = METRES[s.sig], parts = Number(s.sub);
      const ahead = document.hidden ? AHEAD_HIDDEN : AHEAD;
      // If the page was held up for a while, carry on from now rather than play every missed click at once.
      if (r.next < ctx.currentTime - 0.05) r.next = ctx.currentTime + 0.02;
      r.ahead = r.ahead.filter((a) => a.time > ctx.currentTime);
      while (r.next < ctx.currentTime + ahead) {
        if (r.part >= parts) { r.part = 0; r.beat++; }
        let kind = clickKind(r.beat, r.part, m.beats, m.groups);
        if (!s.accent && kind !== 'sub') kind = 'beat';
        r.ahead.push({ o: click(ctx, r.next, kind, s.sound, gainOf(s.volume)), time: r.next });
        if (r.part === 0) r.queue.push({ time: r.next, beat: r.beat });
        r.next += clickGap(s.bpm, parts);
        r.part++;
      }
    };
    // The light follows the audio clock: each beat lights up when its click is heard.
    const draw = () => {
      let shown: number | null = null;
      while (r.queue.length && r.queue[0].time <= ctx.currentTime + 0.01) shown = r.queue.shift()!.beat;
      if (shown !== null) {
        const beats = METRES[live.current.sig].beats;
        const b = shown;
        setNow({ beat: b % beats, bar: Math.floor(b / beats) + 1 });
      }
      r.raf = requestAnimationFrame(draw);
    };
    schedule();
    r.timer = window.setInterval(schedule, TICK);
    r.raf = requestAnimationFrame(draw);
    run.current = r;
    setRunning(true);
    setSaid(`Started at ${live.current.bpm} BPM.`);
    record();
  };
  const toggle = () => (run.current ? stop() : start());
  useEffect(() => () => { const r = run.current; run.current = null; if (r) halt(r); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const setTempo = (n: number) => setBpm(Math.min(MAX, Math.max(MIN, Math.round(n))));
  const tap = () => {
    const t = performance.now();
    if (taps.current.length && t - taps.current[taps.current.length - 1] > 2000) taps.current = [];
    taps.current.push(t);
    const found = tapTempo(taps.current);
    if (found) { setTempo(found); setSaid(`${Math.round(Math.min(MAX, Math.max(MIN, found)))} BPM from your taps.`); }
    else setSaid('Keep tapping.');
    record();
  };

  useKeys((key, e) => {
    if (key === 'space') { toggle(); return true; }
    if (key === 't') { tap(); return true; }
    if (key === 'arrowup' || key === 'arrowright') { setTempo(bpm + (e.shiftKey ? 10 : 1)); return true; }
    if (key === 'arrowdown' || key === 'arrowleft') { setTempo(bpm - (e.shiftKey ? 10 : 1)); return true; }
  });

  const m = METRES[sig];
  const eighths = sig.endsWith('/8');
  return (
    <div className="mam mam--side">
      <style>{css}</style>
      <section className="mam-card mam-stage" aria-label="Metronome">
        <p className={running ? 'mam-state mam-state--on' : 'mam-state'}>{running ? `Bar ${now?.bar ?? 1}` : 'Stopped'}</p>
        <p className="mam-big">{bpm}<small>BPM</small></p>
        <p className="mam-sub">{tempoName(bpm)}, {sig}{eighths ? ', counting eighth notes' : ''}</p>
        <ol className="mam-beats" aria-label={`${m.beats} beats in a bar`}>
          {Array.from({ length: m.beats }, (_, i) => {
            const kind = accent && i === 0 ? ' mam-beat--accent' : accent && m.groups.includes(i) ? ' mam-beat--group' : '';
            return <li key={i} className={`mam-beat${kind}`} data-on={running && now?.beat === i} aria-label={`Beat ${i + 1}`} />;
          })}
        </ol>
        <div className="mam-bpm-row">
          <Button variant="secondary" onClick={() => setTempo(bpm - 1)} aria-label="Slower by one BPM" disabled={bpm <= MIN}>−1</Button>
          <input className="range" type="range" min={MIN} max={MAX} value={bpm} onChange={(e) => setTempo(Number(e.target.value))} aria-label="Tempo in beats per minute" />
          <Button variant="secondary" onClick={() => setTempo(bpm + 1)} aria-label="Faster by one BPM" disabled={bpm >= MAX}>+1</Button>
        </div>
        <div className="mam-controls">
          <Button variant="primary" size="lg" onClick={toggle}>{running ? 'Stop' : 'Start'}</Button>
          <Button variant="secondary" size="lg" onClick={tap}>Tap tempo</Button>
        </div>
        <p className="mam-keys">Keys: <kbd>Space</kbd> starts or stops, <kbd>T</kbd> taps the tempo, <kbd>↑</kbd> <kbd>↓</kbd> change it by 1 (with <kbd>Shift</kbd>, by 10).</p>
      </section>

      <section className="mam-card" aria-labelledby="mam-met-set">
        <h2 className="mam-card__title" id="mam-met-set">Settings</h2>
        <div className="mam-fields">
          <NumberBox label="Tempo" value={bpm} min={MIN} max={MAX} suffix="BPM" onChange={setTempo} />
          <Select label="Time signature" value={sig} options={SIGS} onChange={setSig} />
        </div>
        <Select label="Subdivisions" value={sub} options={SUBS} onChange={setSub} />
        <Toggle label="Accent the first beat" hint="Group starts get a lighter accent" on={accent} onChange={setAccent} />
        <Choice label="Sound" value={sound} options={SOUNDS} onChange={setSound} />
        <Slider label="Volume" value={volume} min={0} max={100} suffix="%" onChange={setVolume} />
        <p className="mam-note">Clicks are timed by the audio clock a moment ahead, so they stay steady even when the page is busy. Keep this tab open while it plays.</p>
      </section>
      <p className="lc-sr" role="status">{said}</p>
    </div>
  );
}
