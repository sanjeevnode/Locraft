import { useEffect, useRef, useState, type MutableRefObject, type PointerEvent as ReactPointerEvent } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Workbench } from '@/components/custom/shared';
import { downloadBlob } from '@/lib/download';
import { clockText, peaks, waveformSvg } from '@/engines/more/lib/media-audio-make';
import {
  AUDIO_ACCEPT, AUDIO_LABEL, Choice, NumberBox, Progress, Toggle, drawWave, outName, tokenColour, useAudioFile, useAudioOut, useFrame, useKeys,
  usePlayer, useRecordOnce, useReducedMotion, useWidth, type Decoded,
} from '@/engines/more/lib/media-audio-make-ui';
// Inlined, so these styles load only on this batch's pages, not on every tool page.
import css from './media-audio-make.css?inline';

const HEX = /^#[0-9a-f]{6}$/i;
type Format = 'png' | 'svg';
type Part = 'all' | 'view';
interface View { start: number; end: number }

/** A colour box with its picker, like the other Locraft colour settings. */
function ColourBox({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const id = `mam-c-${label.replace(/\W+/g, '-').toLowerCase()}`;
  return (
    <div className="field">
      <label className="field__label" htmlFor={id}>{label}</label>
      <div className="colorfield">
        <input type="color" aria-label={`${label} picker`} value={HEX.test(value) ? value : '#000000'} onChange={(e) => onChange(e.target.value)} />
        <input id={id} className="textfield textfield--mono" type="text" spellCheck={false} autoComplete="off" maxLength={7} value={text}
          onChange={(e) => { setText(e.target.value); const v = e.target.value.startsWith('#') ? e.target.value : `#${e.target.value}`; if (HEX.test(v)) onChange(v.toLowerCase()); }}
          onBlur={() => setText(value)} />
      </div>
    </div>
  );
}

function Viewer({ data, file, slug, exportRef }: { data: Decoded; file: File; slug: string; exportRef: MutableRefObject<() => void> }) {
  const total = data.summary.length, rate = data.buffer.sampleRate;
  const [view, setView] = useState<View>({ start: 0, end: total });
  const [wave, setWave] = useState('#6b5b8c');
  const [played, setPlayed] = useState('#e8b23a');
  const [bg, setBg] = useState('#ffffff');
  const [clear, setClear] = useState(false);
  const [format, setFormat] = useState<Format>('png');
  const [part, setPart] = useState<Part>('all');
  const [outW, setOutW] = useState(1600);
  const [outH, setOutH] = useState(320);
  const getOut = useAudioOut();
  const player = usePlayer(data.buffer, getOut);
  const reduce = useReducedMotion();
  const record = useRecordOnce(slug);
  useFrame(player.playing, reduce);
  const [box, width] = useWidth<HTMLDivElement>();
  const canvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ x: number; start: number; end: number; moved: boolean } | null>(null);

  const span = view.end - view.start;
  const minSpan = Math.max(32, Math.min(total, width || 600));
  const setRange = (start: number, len: number) => {
    const l = Math.min(total, Math.max(minSpan, Math.round(len)));
    const s = Math.min(total - l, Math.max(0, Math.round(start)));
    setView({ start: s, end: s + l });
  };
  const zoom = (factor: number, at = (view.start + view.end) / 2) => {
    const len = span / factor;
    setRange(at - ((at - view.start) / span) * len, len);
  };
  const cursor = Math.round(player.position() * rate);

  // While playing, the view pages along with the cursor.
  useEffect(() => {
    if (!player.playing) return;
    if (cursor > view.end || cursor < view.start) setRange(cursor, span);
  });

  useEffect(() => {
    const c = canvas.current;
    if (!c || !width) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1), h = c.clientHeight || 240;
    if (c.width !== Math.round(width * dpr)) c.width = Math.round(width * dpr);
    if (c.height !== Math.round(h * dpr)) c.height = Math.round(h * dpr);
    const g = c.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawWave(g, data.channels, data.summary, view.start, view.end, width, h, { wave, played, background: clear ? null : bg }, cursor);
    if (cursor >= view.start && cursor <= view.end) {
      g.fillStyle = tokenColour(c, '--ink', '#28282e');
      g.fillRect(Math.round(((cursor - view.start) / span) * width) - 1, 0, 2, h);
    }
  });

  // Ctrl + wheel (or a pinch on a trackpad) zooms around the pointer; a sideways scroll moves along.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      const r = el.getBoundingClientRect(), at = view.start + ((e.clientX - r.left) / r.width) * span;
      if (e.ctrlKey) { e.preventDefault(); zoom(e.deltaY < 0 ? 1.25 : 0.8, at); } else if (Math.abs(e.deltaX) > Math.abs(e.deltaY) && span < total) { e.preventDefault(); setRange(view.start + (e.deltaX / r.width) * span, span); }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  });

  const sampleAt = (clientX: number) => {
    const r = box.current!.getBoundingClientRect();
    return view.start + ((clientX - r.left) / r.width) * span;
  };
  const onDown = (e: ReactPointerEvent) => { (e.target as Element).setPointerCapture?.(e.pointerId); drag.current = { x: e.clientX, start: view.start, end: view.end, moved: false }; };
  const onMove = (e: ReactPointerEvent) => {
    const d = drag.current;
    if (!d) return;
    if (Math.abs(e.clientX - d.x) > 4) d.moved = true;
    if (d.moved && span < total) setRange(d.start - ((e.clientX - d.x) / width) * (d.end - d.start), d.end - d.start);
  };
  const onUp = (e: ReactPointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (d && !d.moved) { player.seek(Math.max(0, sampleAt(e.clientX)) / rate); record(); }
  };

  useKeys((key) => {
    if (key === 'space') { player.toggle(); record(); return true; }
    if (key === '+' || key === '=') { zoom(2, cursor >= view.start && cursor <= view.end ? cursor : undefined); return true; }
    if (key === '-' || key === '_') { zoom(0.5); return true; }
    if (key === '0') { setView({ start: 0, end: total }); return true; }
    if (key === 'home') { player.seek(0); setRange(0, span); return true; }
    if (key === 'arrowleft' || key === 'arrowright') {
      const t = Math.max(0, Math.min(total, cursor + (key === 'arrowleft' ? -1 : 1) * span * 0.05));
      player.seek(t / rate);
      if (t < view.start || t > view.end) setRange(t - span / 2, span);
      return true;
    }
  });

  exportRef.current = () => {
    const [s, e] = part === 'view' ? [view.start, view.end] : [0, total];
    const background = clear ? null : bg;
    const base = outName(file, 'waveform', format);
    if (format === 'svg') {
      const p = peaks(data.channels, data.summary, s, e, outW);
      downloadBlob(new Blob([waveformSvg(p.min, p.max, { width: outW, height: outH, wave, background })], { type: 'image/svg+xml' }), base);
    } else {
      const c = document.createElement('canvas');
      c.width = outW; c.height = outH;
      drawWave(c.getContext('2d')!, data.channels, data.summary, s, e, outW, outH, { wave, background });
      c.toBlob((b) => { if (b) downloadBlob(b, base); c.width = 0; c.height = 0; }, 'image/png');
    }
    record();
  };

  const zoomLevel = total / span;
  return (
    <div className="mam-view mam-wv">
      <div className="mam-toolbar" role="toolbar" aria-label="Playback and zoom">
        <Button variant="secondary" size="sm" onClick={() => { player.toggle(); record(); }}>{player.playing ? 'Pause' : 'Play'}</Button>
        <Button variant="secondary" size="sm" icon="zoom-in" onClick={() => zoom(2, cursor >= view.start && cursor <= view.end ? cursor : undefined)} disabled={span <= minSpan}>Zoom in</Button>
        <Button variant="secondary" size="sm" icon="zoom-out" onClick={() => zoom(0.5)} disabled={span >= total}>Zoom out</Button>
        <Button variant="ghost" size="sm" onClick={() => setView({ start: 0, end: total })} disabled={span >= total}>Show all</Button>
        <span className="mam-keys mam-toolbar__hint">Click to move the cursor, drag to scroll. <kbd>Space</kbd> plays, <kbd>+</kbd> <kbd>−</kbd> zoom.</span>
      </div>
      <div className="mam-canvas mam-canvas--click" ref={box} tabIndex={0} role="slider" aria-label="Playback position"
        aria-valuemin={0} aria-valuemax={Math.round(data.buffer.duration)} aria-valuenow={Math.round(cursor / rate)} aria-valuetext={clockText(cursor / rate, true)}
        onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => { drag.current = null; }}>
        <canvas ref={canvas} className="mam-wave" />
      </div>
      <div className="mam-scroll">
        <span className="mam-ruler">{clockText(view.start / rate, true)}</span>
        <input className="range" type="range" min={0} max={Math.max(0, total - span)} step={1} value={view.start} disabled={span >= total}
          aria-label="Scroll along the file" onChange={(e) => setRange(Number(e.target.value), span)} />
        <span className="mam-ruler">{clockText(view.end / rate, true)}</span>
      </div>
      <p className="mam-readout" aria-live="off"><b>{clockText(cursor / rate, true)}</b> of {clockText(data.buffer.duration, true)}{zoomLevel > 1.01 ? `, zoomed ${zoomLevel >= 10 ? Math.round(zoomLevel) : zoomLevel.toFixed(1)}×` : ''}{player.playing ? ', playing' : ''}</p>

      <div className="mam-settings" aria-label="Colours and picture">
        <ColourBox label="Wave colour" value={wave} onChange={setWave} />
        <ColourBox label="Played colour" value={played} onChange={setPlayed} />
        <ColourBox label="Background" value={bg} onChange={setBg} />
        <Toggle label="Transparent background" on={clear} onChange={setClear} />
        <Choice label="Save as" value={format} options={[['png', 'PNG'], ['svg', 'SVG']]} onChange={setFormat} />
        <Choice label="Part" value={part} options={[['all', 'Whole file'], ['view', 'What is shown']]} onChange={setPart} />
        <NumberBox label="Picture width" value={outW} min={100} max={8000} suffix="px" onChange={setOutW} />
        <NumberBox label="Picture height" value={outH} min={40} max={2000} suffix="px" onChange={setOutH} />
      </div>
    </div>
  );
}

export default function WaveformViewer({ slug }: { slug: string; name: string }) {
  const [file, setFile] = useState<File | null>(null);
  const state = useAudioFile(file);
  const exportRef = useRef<() => void>(() => undefined);
  return (
    <>
      <style>{css}</style>
      <Workbench
        label="Waveform viewer" file={file} onFile={setFile} accept={AUDIO_LABEL} acceptTypes={AUDIO_ACCEPT}
        dropTitle="Drop an audio file here" dropHint="See its waveform, zoom in and play it. The file stays on this device."
        meta={state.status === 'ready' ? `${clockText(state.data.buffer.duration)}, ${state.data.info.container}` : undefined}
        download={state.status === 'ready' ? { onClick: () => exportRef.current() } : undefined}
        loading={state.status === 'working' && state.progress < 0.11}
        below={state.status === 'error' ? <Alert tone="danger" title="Could not open this file">{state.message}</Alert> : null}
      >
        {state.status === 'working' ? <Progress step={state.step} progress={state.progress} /> : null}
        {state.status === 'ready' && file ? <Viewer data={state.data} file={file} slug={slug} exportRef={exportRef} /> : null}
      </Workbench>
    </>
  );
}
