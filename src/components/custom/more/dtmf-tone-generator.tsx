import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { formatBytes } from '@/lib/format';
import { DTMF_KEYS, dtmfFreqs, gainOf, parseDtmf, synthDtmf, type DtmfStep } from '@/engines/more/lib/media-audio-make';
import { NumberBox, Slider, Toggle, saveWav, useAudioOut, useKeys, useRecordOnce } from '@/engines/more/lib/media-audio-make-ui';
// Inlined, so these styles load only on this batch's pages, not on every tool page.
import css from './media-audio-make.css?inline';

const LETTERS: Record<string, string> = { '2': 'ABC', '3': 'DEF', '4': 'GHI', '5': 'JKL', '6': 'MNO', '7': 'PQRS', '8': 'TUV', '9': 'WXYZ', '0': '+' };
const RATE = 44100;
const MAX_STEPS = 200;
const PAUSE_MS = 1000;

export default function DtmfToneGenerator({ slug }: { slug: string; name: string }) {
  const [text, setText] = useState('555 0123');
  const [toneMs, setToneMs] = useState(120);
  const [gapMs, setGapMs] = useState(80);
  const [volume, setVolume] = useState(30);
  const [letters, setLetters] = useState(false);
  const [append, setAppend] = useState(true);
  const [lit, setLit] = useState<string | null>(null);
  const [last, setLast] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const getOut = useAudioOut();
  const record = useRecordOnce(slug);
  const timers = useRef<number[]>([]);
  const voices = useRef<OscillatorNode[]>([]);
  const fieldId = useId();

  const { steps, bad } = parseDtmf(text);
  const tooMany = steps.length > MAX_STEPS;

  /** Two sine waves at `at` (audio clock), `ms` long, with short fades. */
  const tone = (ctx: AudioContext, key: string, at: number, ms: number) => {
    const f = dtmfFreqs(key);
    if (!f) return;
    const g = ctx.createGain(), peak = gainOf(volume) * 0.5, end = at + ms / 1000;
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(peak, at + 0.004);
    g.gain.setValueAtTime(peak, end - 0.004);
    g.gain.linearRampToValueAtTime(0, end);
    g.connect(ctx.destination);
    for (const hz of f) {
      const o = ctx.createOscillator();
      o.frequency.value = hz;
      o.connect(g);
      o.start(at);
      o.stop(end + 0.01);
      o.onended = () => { o.disconnect(); voices.current = voices.current.filter((v) => v !== o); };
      voices.current.push(o);
    }
  };
  const clearTimers = () => { timers.current.forEach(clearTimeout); timers.current = []; };
  const stopAll = () => {
    clearTimers();
    voices.current.forEach((o) => { try { o.stop(); } catch { /* not started */ } });
    voices.current = [];
    setPlaying(false);
    setLit(null);
  };
  useEffect(() => () => stopAll(), []); // eslint-disable-line react-hooks/exhaustive-deps

  const press = (key: string) => {
    const ctx = getOut();
    tone(ctx, key, ctx.currentTime + 0.01, Math.max(80, toneMs));
    setLast(key);
    setLit(key);
    const t = window.setTimeout(() => setLit((k) => (k === key ? null : k)), Math.max(80, toneMs) + 20);
    timers.current.push(t);
    if (append) setText((s) => (s.length < 400 ? s + key : s));
    record();
  };

  const playSequence = () => {
    if (!steps.length || tooMany) return;
    stopAll();
    const ctx = getOut();
    const t0 = ctx.currentTime + 0.05, startedAt = performance.now() + 50;
    let at = 0;
    steps.forEach((s: DtmfStep, i) => {
      const ms = s.pause ? PAUSE_MS : toneMs;
      if (!s.pause) {
        tone(ctx, s.key, t0 + at / 1000, toneMs);
        const k = s.key;
        timers.current.push(window.setTimeout(() => { setLit(k); setLast(k); }, Math.max(0, startedAt + at - performance.now())));
        timers.current.push(window.setTimeout(() => setLit((x) => (x === k ? null : x)), Math.max(0, startedAt + at + toneMs - performance.now())));
      }
      at += ms + (i < steps.length - 1 ? gapMs : 0);
    });
    timers.current.push(window.setTimeout(() => { setPlaying(false); setLit(null); }, at + 80));
    setPlaying(true);
    record();
  };

  useKeys((key) => {
    const k = key.toUpperCase();
    if (k.length === 1 && dtmfFreqs(k) && (letters || !/[A-D]/.test(k))) { press(k); return true; }
    if (key === 'backspace' && append) { setText((s) => s.slice(0, -1)); return true; }
  });

  const download = () => {
    saveWav([synthDtmf(steps, { toneMs, gapMs, pauseMs: PAUSE_MS, sampleRate: RATE, gain: gainOf(volume) })], RATE, 'dtmf-tones.wav');
    record();
  };
  const totalMs = steps.reduce((a, s, i) => a + (s.pause ? PAUSE_MS : toneMs) + (i < steps.length - 1 ? gapMs : 0), 0);
  const keys = letters ? DTMF_KEYS : DTMF_KEYS.filter((k) => !/[A-D]/.test(k));
  const cols = letters ? [1209, 1336, 1477, 1633] : [1209, 1336, 1477];
  const lastF = last ? dtmfFreqs(last) : null;

  return (
    <div className="mam mam--side">
      <style>{css}</style>
      <section className="mam-card mam-stage" aria-label="Keypad">
        <p className="mam-state">{playing ? 'Playing the sequence' : 'Press a key'}</p>
        <p className="mam-sub" aria-live="polite">{lastF ? <>Key <b>{last}</b>: {lastF[0]} Hz and {lastF[1]} Hz</> : 'Each key plays a low and a high tone together.'}</p>
        <div className={letters ? 'mam-keypad mam-keypad--wide' : 'mam-keypad'} role="group" aria-label="Phone keypad">
          {keys.map((k) => (
            <button key={k} type="button" className={/[A-D]/.test(k) ? 'mam-key mam-key--letter' : 'mam-key'} data-on={lit === k}
              aria-label={`${k}${LETTERS[k] ? ` ${LETTERS[k]}` : ''}, ${dtmfFreqs(k)!.join(' and ')} hertz`}
              // Pointers play on press, with no wait for the release; keyboards and screen readers send a click (detail 0).
              onPointerDown={(e) => { if (e.button === 0) press(k); }}
              onClick={(e) => { if (e.detail === 0) press(k); }}>
              {k}<small>{LETTERS[k] ?? ' '}</small>
            </button>
          ))}
        </div>
        <p className="mam-note">Columns: {cols.join(', ')} Hz. Rows: 697, 770, 852, 941 Hz.</p>
        <p className="mam-keys">Keys: type <kbd>0</kbd>–<kbd>9</kbd>, <kbd>*</kbd> and <kbd>#</kbd> to play them.</p>
      </section>

      <div className="mam-col">
        <section className="mam-card" aria-labelledby="mam-dtmf-seq">
          <h2 className="mam-card__title" id="mam-dtmf-seq">Sequence</h2>
          <div className="field">
            <label className="field__label" htmlFor={fieldId}>Number to dial</label>
            <input id={fieldId} className="textfield textfield--mono" type="text" inputMode="tel" autoComplete="off" spellCheck={false} maxLength={400}
              value={text} onChange={(e) => setText(e.target.value)} aria-describedby={`${fieldId}-hint`} />
            <p className="mam-note" id={`${fieldId}-hint`}>
              {bad.length ? <>Skipped: <b>{bad.join(' ')}</b>. Only 0–9, *, #, A–D and commas make tones. </> : null}
              {tooMany ? `That is more than ${MAX_STEPS} tones; shorten it to play or save it.` : `A comma pauses for one second. Spaces and dashes are ignored. ${steps.length} ${steps.length === 1 ? 'step' : 'steps'}, ${(totalMs / 1000).toFixed(1)} s.`}
            </p>
          </div>
          <div className="mam-fields">
            <NumberBox label="Tone length" value={toneMs} min={40} max={2000} suffix="ms" onChange={setToneMs} />
            <NumberBox label="Gap" value={gapMs} min={0} max={2000} suffix="ms" onChange={setGapMs} />
          </div>
          <Slider label="Volume" value={volume} min={0} max={100} suffix="%" onChange={setVolume} />
          <Toggle label="Add pressed keys to the number" on={append} onChange={setAppend} />
          <Toggle label="Show the A, B, C and D keys" hint="Used by some radio and test systems" on={letters} onChange={setLetters} />
          <div className="mam-actions">
            <Button variant="primary" onClick={playing ? stopAll : playSequence} disabled={!playing && (!steps.length || tooMany)}>{playing ? 'Stop' : 'Play sequence'}</Button>
            <Button variant="ghost" onClick={() => setText('')} disabled={!text}>Clear</Button>
          </div>
        </section>
        <section className="mam-card" aria-labelledby="mam-dtmf-save">
          <h2 className="mam-card__title" id="mam-dtmf-save">Save as WAV</h2>
          <Button variant="secondary" icon="download" onClick={download} disabled={!steps.length || tooMany}>Download WAV</Button>
          <p className="mam-note">The whole sequence, mono, 44.1 kHz, 16-bit, about {formatBytes(44 + Math.round((totalMs / 1000) * RATE) * 2)}. Only WAV can be saved here.</p>
        </section>
      </div>
    </div>
  );
}
