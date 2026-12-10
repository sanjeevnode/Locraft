import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { downloadBlob } from '@/lib/download';
import { formatBytes } from '@/lib/format';
import { clockText, gainOf, loopable, noiseSource, rng, wavBytes, wavShell, writePcm16, type NoiseColour } from '@/engines/more/lib/media-audio-make';
import { Choice, Select, Slider, Toggle, useAudioOut, useKeys, useRecordOnce, yieldToPage } from '@/engines/more/lib/media-audio-make-ui';
// Inlined, so these styles load only on this batch's pages, not on every tool page.
import css from './media-audio-make.css?inline';

const COLOURS: [NoiseColour, string][] = [['white', 'White'], ['pink', 'Pink'], ['brown', 'Brown']];
const ABOUT: Record<NoiseColour, string> = {
  white: 'The same energy at every frequency: a bright hiss.',
  pink: 'Softer highs, like steady rain. Often used for sleep and focus.',
  brown: 'A deep, low rumble, like a distant waterfall.',
};
const TIMERS: [string, string][] = [['0', 'Off'], ['15', '15 minutes'], ['30', '30 minutes'], ['45', '45 minutes'], ['60', '1 hour'], ['90', '1½ hours'], ['120', '2 hours'], ['240', '4 hours'], ['480', '8 hours']];
const LENGTHS: [string, string][] = [['10', '10 seconds'], ['30', '30 seconds'], ['60', '1 minute'], ['300', '5 minutes'], ['600', '10 minutes']];
const LOOP_SECONDS = 12;
const FADE_OUT = 30;
const WAV_RATE = 44100;

export default function NoiseGenerator({ slug }: { slug: string; name: string }) {
  const [colour, setColour] = useState<NoiseColour>('pink');
  const [volume, setVolume] = useState(35);
  const [timer, setTimer] = useState('0');
  const [length, setLength] = useState('60');
  const [stereo, setStereo] = useState(true);
  const [playing, setPlaying] = useState(false);
  const [endsAt, setEndsAt] = useState(0);
  const [now, setNow] = useState(0);
  const [saving, setSaving] = useState<number | null>(null);
  const [said, setSaid] = useState('');
  const getOut = useAudioOut();
  const record = useRecordOnce(slug);
  const loops = useRef(new Map<NoiseColour, AudioBuffer>());
  const live = useRef<{ src: AudioBufferSourceNode; fade: GainNode; volume: GainNode; master: GainNode } | null>(null);
  const endTimer = useRef(0);

  /** A seamless 12-second loop of the colour, made once and kept. */
  const loopFor = (ctx: AudioContext, c: NoiseColour) => {
    const have = loops.current.get(c);
    if (have && have.sampleRate === ctx.sampleRate) return have;
    const fade = Math.round(ctx.sampleRate * 0.5), n = ctx.sampleRate * LOOP_SECONDS + fade;
    const buf = ctx.createBuffer(2, n - fade, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const x = new Float32Array(n);
      noiseSource(c, 1, rng(1000 + ch))(x);
      buf.copyToChannel(loopable(x, fade), ch);
    }
    loops.current.set(c, buf);
    return buf;
  };

  const startSource = (ctx: AudioContext, into: GainNode, c: NoiseColour, rampIn: number) => {
    const src = ctx.createBufferSource();
    src.buffer = loopFor(ctx, c);
    src.loop = true;
    const fade = ctx.createGain();
    const t = ctx.currentTime;
    fade.gain.setValueAtTime(0, t);
    fade.gain.linearRampToValueAtTime(1, t + rampIn);
    src.connect(fade).connect(into);
    src.start(t, Math.random() * LOOP_SECONDS);
    return { src, fade };
  };

  /** Schedules the sleep timer from now: a fade over the last 30 seconds, then silence. */
  const arm = (minutes: number) => {
    const n = live.current;
    clearTimeout(endTimer.current);
    if (!n) return;
    const ctx = n.master.context, t = ctx.currentTime;
    n.master.gain.cancelScheduledValues(t);
    n.master.gain.setValueAtTime(1, t);
    if (!minutes) { setEndsAt(0); return; }
    const total = minutes * 60;
    n.master.gain.setValueAtTime(1, t + total - FADE_OUT);
    n.master.gain.linearRampToValueAtTime(0, t + total);
    setEndsAt(performance.now() + total * 1000);
    endTimer.current = window.setTimeout(() => { stop(true); setSaid('The sleep timer ended.'); }, total * 1000 + 100);
  };

  const start = () => {
    const ctx = getOut();
    const master = ctx.createGain();
    const vol = ctx.createGain();
    vol.gain.value = gainOf(volume);
    vol.connect(master).connect(ctx.destination);
    const { src, fade } = startSource(ctx, vol, colour, 0.4);
    live.current = { src, fade, volume: vol, master };
    setPlaying(true);
    setSaid(`Playing ${colour} noise.`);
    arm(Number(timer));
    record();
  };
  function stop(quiet = false) {
    const n = live.current;
    live.current = null;
    clearTimeout(endTimer.current);
    if (n) {
      const t = n.master.context.currentTime;
      n.fade.gain.cancelScheduledValues(t);
      n.fade.gain.setValueAtTime(n.fade.gain.value, t);
      n.fade.gain.linearRampToValueAtTime(0, t + (quiet ? 0.05 : 0.25));
      n.src.stop(t + 0.3);
      n.src.onended = () => { n.src.disconnect(); n.master.disconnect(); };
    }
    setPlaying(false);
    setEndsAt(0);
    if (!quiet) setSaid('Stopped.');
  }
  const toggle = () => (live.current ? stop() : start());

  // A new colour cross-fades in while it plays.
  useEffect(() => {
    const n = live.current;
    if (!n) return;
    const ctx = n.master.context as AudioContext, t = ctx.currentTime;
    n.fade.gain.cancelScheduledValues(t);
    n.fade.gain.setValueAtTime(n.fade.gain.value, t);
    n.fade.gain.linearRampToValueAtTime(0, t + 0.4);
    n.src.stop(t + 0.45);
    const next = startSource(ctx, n.volume, colour, 0.4);
    live.current = { ...n, ...next };
  }, [colour]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const n = live.current; if (n) n.volume.gain.setTargetAtTime(gainOf(volume), n.volume.context.currentTime, 0.05); }, [volume]);
  useEffect(() => { if (live.current) arm(Number(timer)); }, [timer]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { clearTimeout(endTimer.current); live.current?.src.stop(); live.current = null; }, []);
  // The time left on the sleep timer, once a second.
  useEffect(() => {
    if (!playing || !endsAt) return;
    const tick = () => setNow(performance.now());
    tick();
    const iv = window.setInterval(tick, 1000);
    return () => clearInterval(iv);
  }, [playing, endsAt]);

  useKeys((key) => { if (key === 'space') { toggle(); return true; } });

  /** Makes the WAV a second at a time, so a long file does not freeze the page. */
  const download = async () => {
    const seconds = Number(length), ch = stereo ? 2 : 1, frames = seconds * WAV_RATE;
    setSaving(0);
    const out = wavShell(frames, ch, WAV_RATE);
    const sources = Array.from({ length: ch }, () => noiseSource(colour, gainOf(volume)));
    const fade = Math.round(WAV_RATE * 0.02);
    for (let at = 0; at < frames; at += WAV_RATE) {
      const n = Math.min(WAV_RATE, frames - at);
      const chans = sources.map((make) => { const x = new Float32Array(n); make(x); return x; });
      // Short fades at the very start and end, so the file does not click.
      for (const x of chans) {
        for (let i = 0; i < n; i++) {
          const k = at + i;
          if (k < fade) x[i] *= k / fade;
          if (frames - 1 - k < fade) x[i] *= (frames - 1 - k) / fade;
        }
      }
      writePcm16(out, at, chans);
      if (at % (WAV_RATE * 10) === 0) { setSaving(at / frames); await yieldToPage(); }
    }
    downloadBlob(new Blob([out], { type: 'audio/wav' }), `${colour}-noise-${seconds}s.wav`);
    setSaving(null);
    record();
  };

  const left = endsAt ? Math.max(0, (endsAt - (now || performance.now())) / 1000) : 0;
  const ch = stereo ? 2 : 1;

  return (
    <div className="mam mam--side">
      <style>{css}</style>
      <section className="mam-card mam-stage" aria-label="Noise">
        <p className={playing ? 'mam-state mam-state--on' : 'mam-state'}>{playing ? 'Playing' : 'Stopped'}</p>
        <p className="mam-big">{COLOURS.find(([c]) => c === colour)![1]}<small>noise</small></p>
        <p className="mam-sub">{ABOUT[colour]}</p>
        <div className="mam-choice"><Choice label="Colour" value={colour} options={COLOURS} onChange={setColour} hideLabel /></div>
        <div className="mam-controls">
          <Button variant="primary" size="lg" onClick={toggle}>{playing ? 'Stop' : 'Play'}</Button>
        </div>
        <p className="mam-sub" role="timer">{playing && endsAt ? <>Sleep timer: <b>{clockText(left)}</b> left</> : timer === '0' ? 'No sleep timer' : `Stops ${TIMERS.find(([v]) => v === timer)![1]} after you press Play`}</p>
        <p className="mam-keys">Keys: <kbd>Space</kbd> plays or stops.</p>
      </section>

      <div className="mam-col">
        <section className="mam-card" aria-labelledby="mam-noise-set">
          <h2 className="mam-card__title" id="mam-noise-set">Sound</h2>
          <Slider label="Volume" value={volume} min={0} max={100} suffix="%" onChange={setVolume} />
          <Select label="Sleep timer" value={timer} options={TIMERS} onChange={setTimer} />
          <p className="mam-note">With a timer, the noise fades out over the last 30 seconds. Keep this tab open while it plays; it loops without a gap.</p>
        </section>
        <section className="mam-card" aria-labelledby="mam-noise-save">
          <h2 className="mam-card__title" id="mam-noise-save">Save as WAV</h2>
          <Select label="Length" value={length} options={LENGTHS} onChange={setLength} />
          <Toggle label="Stereo" hint="Different noise in each ear" on={stereo} onChange={setStereo} />
          <Button variant="secondary" icon="download" onClick={download} disabled={saving !== null}>{saving !== null ? `Making the file… ${Math.round(saving * 100)}%` : 'Download WAV'}</Button>
          <p className="mam-note">{stereo ? 'Stereo' : 'Mono'}, 44.1 kHz, 16-bit, about {formatBytes(wavBytes(Number(length), WAV_RATE, ch))}. Only WAV can be saved here.</p>
        </section>
      </div>
      <p className="lc-sr" role="status">{said}</p>
    </div>
  );
}
