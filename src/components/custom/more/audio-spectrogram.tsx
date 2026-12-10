import { useEffect, useMemo, useRef, useState, type MutableRefObject, type PointerEvent as ReactPointerEvent } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Workbench } from '@/components/custom/shared';
import { downloadBlob } from '@/lib/download';
import {
  COLOUR_MAPS, Spectrum, clockText, colourTable, freqTicks, freqToY, hz, nearestNote, peakFreq, rowBins, rowValue, timeTicks, yToFreq, type ColourMap,
} from '@/engines/more/lib/media-audio-make';
import {
  AUDIO_ACCEPT, AUDIO_LABEL, Choice, Progress, Select, Slider, Toggle, outName, tokenColour, useAudioFile, useAudioOut, useFrame, useKeys, usePlayer,
  useRecordOnce, useReducedMotion, useWidth, yieldToPage, type Decoded,
} from '@/engines/more/lib/media-audio-make-ui';
// Inlined, so these styles load only on this batch's pages, not on every tool page.
import css from './media-audio-make.css?inline';

const SIZES: [string, string][] = [['256', '256'], ['512', '512'], ['1024', '1024'], ['2048', '2048'], ['4096', '4096'], ['8192', '8192']];
const COLS = 1200, ROWS = 360;
/** Plot margins in CSS pixels: room for the frequency labels on the left and times underneath. */
const LEFT = 56, BOTTOM = 24, TOP = 8, RIGHT = 8;
const PITCH_LO = 60, PITCH_HI = 1500, PITCH_MIN_DB = -55;

interface Settings { size: number; log: boolean; maxF: number }
interface Result { db: Float32Array; pitch: Float32Array; cols: number; key: string; done: boolean }

/**
 * Works out the spectrogram a piece at a time: COLS columns across the whole file, each the loudest of up to four
 * Hann-windowed FFTs in its stretch of time, mapped onto ROWS rows on a linear or log axis.
 */
function useSpectrogram(data: Decoded, s: Settings): { result: Result | null; progress: number } {
  const [result, setResult] = useState<Result | null>(null);
  const [progress, setProgress] = useState(0);
  useEffect(() => {
    let alive = true;
    const { channels } = data, rate = data.buffer.sampleRate, len = data.buffer.length;
    const n = s.size, cols = Math.max(1, Math.min(COLS, Math.ceil(len / 64)));
    const lo = s.log ? 20 : 0, hi = s.maxF;
    const map = rowBins(ROWS, n, rate, lo, hi, s.log);
    const spec = new Spectrum(n), win = new Float32Array(n), bins = new Float32Array(n / 2 + 1), best = new Float32Array(n / 2 + 1);
    const out: Result = { db: new Float32Array(cols * ROWS).fill(-200), pitch: new Float32Array(cols), cols, key: `${n}-${s.log}-${hi}`, done: false };
    setProgress(0);
    (async () => {
      let t0 = performance.now();
      for (let c = 0; c < cols; c++) {
        const a = (c / cols) * len, b = ((c + 1) / cols) * len;
        const k = Math.max(1, Math.min(4, Math.ceil((b - a) / n)));
        best.fill(-200);
        for (let w = 0; w < k; w++) {
          const centre = a + ((w + 0.5) / k) * (b - a), start = Math.round(centre - n / 2);
          for (let i = 0; i < n; i++) {
            const j = start + i;
            let v = 0;
            if (j >= 0 && j < len) { for (const ch of channels) v += ch[j]; v /= channels.length; }
            win[i] = v;
          }
          spec.db(win, 0, bins);
          for (let i = 0; i < bins.length; i++) if (bins[i] > best[i]) best[i] = bins[i];
        }
        for (let r = 0; r < ROWS; r++) out.db[c * ROWS + r] = rowValue(best, map[r * 2], map[r * 2 + 1]);
        const p = peakFreq(best, n, rate, PITCH_LO, Math.min(PITCH_HI, rate / 2 - 1));
        out.pitch[c] = p.db > PITCH_MIN_DB ? p.freq : 0;
        if (performance.now() - t0 > 24) {
          setProgress(c / cols);
          setResult({ ...out });
          await yieldToPage();
          if (!alive) return;
          t0 = performance.now();
        }
      }
      if (!alive) return;
      out.done = true;
      setProgress(1);
      setResult({ ...out });
    })();
    return () => { alive = false; };
  }, [data, s.size, s.log, s.maxF]);
  return { result, progress };
}

interface Look { map: ColourMap; top: number; range: number }
interface Ink { text: string; line: string; bg: string; cursor: string }

/** Turns the dB grid into a COLS × ROWS picture with the colour map. */
function paint(r: Result, look: Look): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = r.cols; c.height = ROWS;
  const g = c.getContext('2d')!;
  const img = g.createImageData(r.cols, ROWS), t = colourTable(look.map), floor = look.top - look.range;
  for (let col = 0; col < r.cols; col++) {
    for (let row = 0; row < ROWS; row++) {
      const v = r.db[col * ROWS + row];
      const i = Math.max(0, Math.min(255, Math.round(((v - floor) / look.range) * 255)));
      const p = (row * r.cols + col) * 4;
      img.data[p] = t[i * 3]; img.data[p + 1] = t[i * 3 + 1]; img.data[p + 2] = t[i * 3 + 2]; img.data[p + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return c;
}

/** Draws the picture, axes, pitch line and cursor into a w × h area. */
function compose(g: CanvasRenderingContext2D, pic: HTMLCanvasElement, r: Result, w: number, h: number, ink: Ink, o: { log: boolean; maxF: number; duration: number; pitch: boolean; cursor?: number }) {
  g.fillStyle = ink.bg; g.fillRect(0, 0, w, h);
  const pw = w - LEFT - RIGHT, ph = h - TOP - BOTTOM, lo = o.log ? 20 : 0;
  g.imageSmoothingEnabled = true;
  g.drawImage(pic, LEFT, TOP, pw, ph);
  g.font = '500 11px "JetBrains Mono", ui-monospace, monospace';
  g.fillStyle = ink.text; g.strokeStyle = ink.line; g.lineWidth = 1;
  g.textAlign = 'right'; g.textBaseline = 'middle';
  for (const f of freqTicks(Math.max(lo, 1), o.maxF, o.log)) {
    const y = TOP + freqToY(f, ph, lo, o.maxF, o.log);
    if (y < TOP + 6 || y > TOP + ph - 2) continue;
    g.fillText(f >= 1000 ? `${f / 1000}k` : String(f), LEFT - 8, y);
    g.beginPath(); g.moveTo(LEFT - 4, Math.round(y) + 0.5); g.lineTo(LEFT, Math.round(y) + 0.5); g.stroke();
  }
  g.textAlign = 'center'; g.textBaseline = 'top';
  for (const t of timeTicks(o.duration, Math.max(2, Math.floor(pw / 90)))) {
    const x = LEFT + (t / o.duration) * pw;
    g.fillText(clockText(t, t % 1 !== 0), Math.min(w - 24, Math.max(LEFT + 16, x)), TOP + ph + 6);
    g.beginPath(); g.moveTo(Math.round(x) + 0.5, TOP + ph); g.lineTo(Math.round(x) + 0.5, TOP + ph + 4); g.stroke();
  }
  g.save(); g.translate(12, TOP + ph / 2); g.rotate(-Math.PI / 2); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('Hz', 0, 0); g.restore();
  if (o.pitch) {
    // The main pitch: a light line with a dark edge, so it shows on every colour map.
    for (const [colour, width] of [['rgba(0,0,0,0.7)', 4], ['#ffffff', 2]] as [string, number][]) {
      g.strokeStyle = colour; g.lineWidth = width; g.lineJoin = 'round';
      g.beginPath();
      let on = false;
      for (let c = 0; c < r.cols; c++) {
        const f = r.pitch[c];
        if (!f || f > o.maxF || f < lo) { on = false; continue; }
        const x = LEFT + ((c + 0.5) / r.cols) * pw, y = TOP + freqToY(f, ph, lo, o.maxF, o.log);
        const prev = c > 0 ? r.pitch[c - 1] : 0;
        if (on && prev && Math.abs(Math.log2(f / prev)) < 0.25) g.lineTo(x, y); else g.moveTo(x, y);
        on = true;
      }
      g.stroke();
    }
  }
  if (o.cursor !== undefined && o.cursor > 0) {
    g.fillStyle = ink.cursor;
    g.fillRect(Math.round(LEFT + (o.cursor / o.duration) * pw) - 1, TOP, 2, ph);
  }
}

function SpecView({ data, file, slug, exportRef }: { data: Decoded; file: File; slug: string; exportRef: MutableRefObject<() => void> }) {
  const nyquist = data.buffer.sampleRate / 2;
  const [size, setSize] = useState('2048');
  const [log, setLog] = useState(true);
  const [maxF, setMaxF] = useState(String(Math.min(20000, Math.floor(nyquist))));
  const [map, setMap] = useState<ColourMap>('ember');
  const [top, setTop] = useState(-10);
  const [range, setRange] = useState(90);
  const [pitch, setPitch] = useState(true);
  const [hover, setHover] = useState<{ t: number; f: number; db: number; p: number } | null>(null);
  const s = useMemo(() => ({ size: Number(size), log, maxF: Math.min(nyquist, Number(maxF)) }), [size, log, maxF, nyquist]);
  const { result, progress } = useSpectrogram(data, s);
  const pic = useMemo(() => (result ? paint(result, { map, top, range }) : null), [result, map, top, range]);
  const getOut = useAudioOut();
  const player = usePlayer(data.buffer, getOut);
  const reduce = useReducedMotion();
  const record = useRecordOnce(slug);
  useFrame(player.playing, reduce);
  const [box, width] = useWidth<HTMLDivElement>();
  const canvas = useRef<HTMLCanvasElement>(null);
  const duration = data.buffer.duration;
  useEffect(() => { if (result?.done) record(); }, [result?.done, record]);

  useEffect(() => {
    const c = canvas.current;
    if (!c || !width || !pic || !result) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1), h = c.clientHeight || 420;
    if (c.width !== Math.round(width * dpr)) c.width = Math.round(width * dpr);
    if (c.height !== Math.round(h * dpr)) c.height = Math.round(h * dpr);
    const g = c.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const ink = { text: tokenColour(c, '--ink-muted', '#5d5866'), line: tokenColour(c, '--line-strong', '#827d8c'), bg: tokenColour(c, '--surface-200', '#faf9fb'), cursor: '#ffffff' };
    compose(g, pic, result, width, h, ink, { log: s.log, maxF: s.maxF, duration, pitch, cursor: player.position() });
  });

  /** Time, frequency and level under the pointer. */
  const readAt = (e: ReactPointerEvent) => {
    const el = box.current, r = result;
    if (!el || !r) return null;
    const b = el.getBoundingClientRect(), pw = b.width - LEFT - RIGHT, ph = b.height - TOP - BOTTOM;
    const x = e.clientX - b.left - LEFT, y = e.clientY - b.top - TOP;
    if (x < 0 || y < 0 || x > pw || y > ph) return null;
    const col = Math.min(r.cols - 1, Math.floor((x / pw) * r.cols)), row = Math.min(ROWS - 1, Math.floor((y / ph) * ROWS));
    return { t: (x / pw) * duration, f: yToFreq(y, ph, s.log ? 20 : 0, s.maxF, s.log), db: r.db[col * ROWS + row], p: r.pitch[col] };
  };
  const onUp = (e: ReactPointerEvent) => { const at = readAt(e); if (at) { player.seek(at.t); record(); } };
  useKeys((key) => { if (key === 'space') { player.toggle(); record(); return true; } });

  // Download while the spectrogram is still being worked out saves it once it is finished, not half drawn.
  const [queued, setQueued] = useState(false);
  const save = () => {
    if (!pic || !result) return;
    if (!result.done) { setQueued(true); return; }
    setQueued(false);
    const c = document.createElement('canvas');
    c.width = 1800; c.height = 720;
    compose(c.getContext('2d')!, pic, result, 1800, 720, { text: '#28282e', line: '#827d8c', bg: '#ffffff', cursor: '#ffffff' }, { log: s.log, maxF: s.maxF, duration, pitch });
    c.toBlob((b) => { if (b) downloadBlob(b, outName(file, 'spectrogram', 'png')); c.width = 0; c.height = 0; }, 'image/png');
    record();
  };
  exportRef.current = save;
  useEffect(() => { if (queued && result?.done) save(); }); // eslint-disable-line react-hooks/exhaustive-deps

  const maxOptions = ([[String(Math.floor(nyquist)), `${hz(nyquist)} (all)`], ['20000', '20 kHz'], ['16000', '16 kHz'], ['11025', '11 kHz'], ['8000', '8 kHz'], ['5000', '5 kHz'], ['2000', '2 kHz']] as [string, string][])
    .filter(([v], i) => i === 0 || Number(v) < nyquist);
  const note = hover && hover.f > 0 ? nearestNote(hover.f) : null;
  const pNote = hover && hover.p ? nearestNote(hover.p) : null;
  return (
    <div className="mam-view">
      <div className="mam-toolbar" role="toolbar" aria-label="Playback">
        <Button variant="secondary" size="sm" onClick={() => { player.toggle(); record(); }}>{player.playing ? 'Pause' : 'Play'}</Button>
        <span className="mam-readout">{clockText(player.position(), true)} of {clockText(duration, true)}</span>
        <span className="mam-keys mam-toolbar__hint">Point to read a frequency, click to play from there. <kbd>Space</kbd> plays.</span>
      </div>
      <div className="mam-canvas mam-canvas--cross" ref={box} role="img" aria-label={`Spectrogram of ${file.name}: time across, frequency up, louder is brighter`}
        onPointerMove={(e) => setHover(readAt(e))} onPointerLeave={() => setHover(null)} onPointerUp={onUp}>
        <canvas ref={canvas} className="mam-spec" />
      </div>
      {result && !result.done ? <div className="mam-bar" aria-hidden="true"><span style={{ width: `${Math.round(progress * 100)}%` }} /></div> : null}
      <p className="mam-readout" aria-live="off">
        {result && !result.done ? `Working out the spectrogram… ${Math.round(progress * 100)}%${queued ? '. It downloads when finished.' : ''}` : hover ? (
          <><b>{clockText(hover.t, true)}</b>, <b>{hz(hover.f)}</b>{note ? ` (${note.name})` : ''}, {hover.db > -199 ? `${hover.db.toFixed(0)} dB` : 'silent'}{pPitch(hover.p, pNote)}</>
        ) : 'Point at the spectrogram to read the time, frequency and level.'}
      </p>
      <div className="mam-settings" aria-label="Spectrogram settings">
        <Select label="FFT size" value={size} options={SIZES} onChange={setSize} />
        <Choice label="Frequency scale" value={log ? 'log' : 'linear'} options={[['log', 'Log'], ['linear', 'Linear']]} onChange={(v) => setLog(v === 'log')} />
        <Select label="Highest frequency" value={maxOptions.some(([v]) => v === maxF) ? maxF : maxOptions[0][0]} options={maxOptions} onChange={setMaxF} />
        <Select label="Colours" value={map} options={COLOUR_MAPS} onChange={setMap} />
        <Slider label="Brightest at" value={top} min={-60} max={0} suffix=" dB" onChange={setTop} />
        <Slider label="Range" value={range} min={30} max={140} suffix=" dB" onChange={setRange} />
        <Toggle label="Main pitch line" hint={`Strongest tone from ${PITCH_LO} to ${PITCH_HI} Hz`} on={pitch} onChange={setPitch} />
      </div>
      <p className="mam-note">A larger FFT size shows finer pitch detail and a smaller one shows timing better. Each column is the loudest of up to four windows in its stretch of time. Download saves the picture as a PNG.</p>
    </div>
  );
}

const pPitch = (p: number, n: ReturnType<typeof nearestNote>) => (p ? `; main pitch ${hz(p)}${n ? ` (${n.name})` : ''}` : '');

export default function AudioSpectrogram({ slug }: { slug: string; name: string }) {
  const [file, setFile] = useState<File | null>(null);
  const state = useAudioFile(file);
  const exportRef = useRef<() => void>(() => undefined);
  return (
    <>
      <style>{css}</style>
      <Workbench
        label="Audio spectrogram" file={file} onFile={setFile} accept={AUDIO_LABEL} acceptTypes={AUDIO_ACCEPT}
        dropTitle="Drop an audio file here" dropHint="See its frequencies over time. The file stays on this device."
        meta={state.status === 'ready' ? `${clockText(state.data.buffer.duration)}, ${state.data.buffer.sampleRate.toLocaleString('en-US')} Hz` : undefined}
        download={state.status === 'ready' ? { onClick: () => exportRef.current() } : undefined}
        loading={state.status === 'working' && state.progress < 0.11}
        below={state.status === 'error' ? <Alert tone="danger" title="Could not open this file">{state.message}</Alert> : null}
      >
        {state.status === 'working' ? <Progress step={state.step} progress={state.progress} /> : null}
        {state.status === 'ready' && file ? <SpecView data={state.data} file={file} slug={slug} exportRef={exportRef} /> : null}
      </Workbench>
    </>
  );
}
