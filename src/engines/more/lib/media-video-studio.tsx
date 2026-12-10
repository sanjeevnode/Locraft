// Shared parts of the media-video hands-on tools: opening a video, a preview player, a trim timeline and the
// export panel (format, estimate, progress with time left, Cancel, result and Download).
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Workbench } from '@/components/custom/shared';
import { Field } from '@/components/tool/Field';
import { formatBytes } from '@/lib/format';
import { useKeys, useRecordOnce, useReducedMotion } from './everyday-time-timers';
import {
  aboutText, bitrateText, capSize, clamp, clockText, estimateBytes, formatChoices, keepBitrate, leftText, outName, parseClock,
  turned, VIDEO_ACCEPT, VIDEO_LABEL, type Box, type Container, type FormatChoice, type Size, type Turn,
} from './media-video';
import { fileReader, parseContainer, type ContainerInfo } from './media-video-parse';
import { isAbort, probe, renderVideo, thumbnails, type Progress, type RenderJob } from './media-video-render';
import css from '@/components/custom/more/media-video.css?inline';

export { VIDEO_ACCEPT, VIDEO_LABEL };

export interface Source {
  file: File;
  url: string;
  duration: number;
  size: Size;
  info: ContainerInfo | null;
  fps: number;
  /** False only when the container says there is no sound track. */
  hasAudio: boolean;
  /** The picture's bitrate, when it can be worked out. */
  videoBps: number | null;
}

/** Opens a video: a blob URL (released when replaced or on leaving), its size and length, and its container facts. */
export function useVideoFile() {
  const [file, setFile] = useState<File | null>(null);
  const [src, setSrc] = useState<Source | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    setSrc(null); setError(null);
    if (!file) { setLoading(false); return; }
    const url = URL.createObjectURL(file);
    const ctl = new AbortController();
    setLoading(true);
    (async () => {
      try {
        const [p, info] = await Promise.all([probe(url, ctl.signal), parseContainer(fileReader(file), file.size).catch(() => null)]);
        const duration = p.duration || info?.duration || 0;
        const v = info?.tracks.find((t) => t.kind === 'video');
        const a = info?.tracks.filter((t) => t.kind === 'audio') ?? [];
        const overall = duration ? (file.size * 8) / duration : null;
        const audioBps = a.reduce((s, t) => s + (t.bitrate ?? 128_000), 0);
        const videoBps = v?.bitrate ?? (overall ? Math.max(100_000, overall - audioBps) : null);
        if (ctl.signal.aborted) return;
        setSrc({ file, url, duration, size: { w: p.width, h: p.height }, info, fps: v?.fps && v.fps < 240 ? v.fps : 30, hasAudio: info ? a.length > 0 : true, videoBps });
      } catch (e) {
        if (!ctl.signal.aborted && !isAbort(e)) setError(e instanceof Error ? e.message : 'This video could not be opened.');
      } finally { if (!ctl.signal.aborted) setLoading(false); }
    })();
    return () => { ctl.abort(); URL.revokeObjectURL(url); };
  }, [file]);
  return { file, setFile, src, error, loading };
}

/** "0:42, 1920 × 1080, 18.2 MB" */
export const metaLine = (s: Source | null, file: File | null) =>
  s ? `${clockText(s.duration)}, ${s.size.w} × ${s.size.h}, ${formatBytes(s.file.size)}` : file ? formatBytes(file.size) : '';

/** The page frame: drop area first, then the file's bar, the tool and anything below it. */
export function VideoBench({ label, v, hint, children, below }: { label: string; v: ReturnType<typeof useVideoFile>; hint: string; children?: ReactNode; below?: ReactNode }) {
  return (
    <div className="mv">
      <style>{css}</style>
      <Workbench label={label} file={v.file} onFile={v.setFile} accept={VIDEO_LABEL} acceptTypes={VIDEO_ACCEPT} dropTitle="Drop a video here" dropHint={hint}
        meta={metaLine(v.src, v.file)} loading={v.loading && !v.src}
        below={<>
          {v.error ? <Alert tone="danger" title="Could not open this video">{v.error}</Alert> : null}
          {below}
        </>}>
        {v.src ? <div className="mv-body">{children}</div> : v.error ? <p className="mv-empty">Choose another video to try again.</p> : null}
      </Workbench>
    </div>
  );
}

// ---------------------------------------------------------------- preview player

export interface Player {
  ref: (el: HTMLVideoElement | null) => void;
  el: HTMLVideoElement | null;
  playing: boolean;
  time: number;
  toggle: () => void;
  seek: (t: number) => void;
  /** Plays from `a` and stops at `b`. */
  playRange: (a: number, b: number) => void;
}

export function usePlayer(): Player {
  const [el, setEl] = useState<HTMLVideoElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const stopAt = useRef<number | null>(null);
  useEffect(() => {
    if (!el) return;
    let raf = 0;
    const tick = () => {
      setTime(el.currentTime);
      if (stopAt.current !== null && el.currentTime >= stopAt.current) { el.pause(); stopAt.current = null; }
      if (!el.paused) raf = requestAnimationFrame(tick);
    };
    const onPlay = () => { setPlaying(true); cancelAnimationFrame(raf); raf = requestAnimationFrame(tick); };
    const onPause = () => { setPlaying(false); setTime(el.currentTime); };
    const onSeeked = () => setTime(el.currentTime);
    el.addEventListener('play', onPlay); el.addEventListener('pause', onPause); el.addEventListener('seeked', onSeeked); el.addEventListener('ended', onPause);
    return () => { cancelAnimationFrame(raf); el.removeEventListener('play', onPlay); el.removeEventListener('pause', onPause); el.removeEventListener('seeked', onSeeked); el.removeEventListener('ended', onPause); };
  }, [el]);
  const toggle = useCallback(() => { if (!el) return; stopAt.current = null; if (el.paused) void el.play().catch(() => undefined); else el.pause(); }, [el]);
  const seek = useCallback((t: number) => { if (!el) return; el.currentTime = t; setTime(t); }, [el]);
  const playRange = useCallback((a: number, b: number) => { if (!el) return; el.currentTime = a; stopAt.current = b; void el.play().catch(() => undefined); }, [el]);
  return { ref: setEl, el, playing, time, toggle, seek, playRange };
}

/** Space plays and pauses the preview (not while typing). */
export function usePlayerKeys(p: Player) {
  useKeys((key) => { if (key === 'space' || key === 'k') { p.toggle(); return true; } });
}

/** The size the stage is drawn at, so a turned video can be fitted with CSS. */
function useBoxSize(): [(el: HTMLDivElement | null) => void, Size] {
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const [s, setS] = useState<Size>({ w: 0, h: 0 });
  useLayoutEffect(() => {
    if (!el) return;
    const ro = new ResizeObserver(() => setS({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setS({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, [el]);
  return [setEl, s];
}

export interface PreviewProps {
  src: Source;
  player: Player;
  turn?: Turn;
  flipH?: boolean;
  flipV?: boolean;
  muted?: boolean;
  speed?: number;
  keepPitch?: boolean;
  /** Drawn over the picture, in a box the size of the (unturned) video. */
  overlay?: ReactNode;
  /** Replaces the scrubber under the picture (the trimmer's timeline). */
  timeline?: ReactNode;
  /** The export in progress: its canvas is shown instead of the preview. */
  live?: HTMLCanvasElement | null;
  label?: string;
}

/** The picture, turned and flipped as it will be saved, with play and a scrubber. */
export function Preview({ src, player, turn = 0, flipH = false, flipV = false, muted, speed = 1, keepPitch = true, overlay, timeline, live, label = 'Preview' }: PreviewProps) {
  const out = turned(src.size, turn);
  const [boxRef, box] = useBoxSize();
  const side = turn === 90 || turn === 270;
  const vw = side ? box.h : box.w, vh = side ? box.w : box.h;
  const style: CSSProperties = { width: vw || '100%', height: vh || '100%', transform: `translate(-50%, -50%) scale(${flipH ? -1 : 1}, ${flipV ? -1 : 1}) rotate(${turn}deg)` };
  useEffect(() => {
    const el = player.el;
    if (!el) return;
    el.playbackRate = speed;
    (el as HTMLVideoElement & { preservesPitch?: boolean }).preservesPitch = keepPitch;
  }, [player.el, speed, keepPitch]);
  return (
    <div className="mv-preview">
      <div className="mv-stage" ref={boxRef} style={{ '--ar': `${out.w} / ${out.h}`, '--arn': out.w / out.h } as CSSProperties}>
        <video ref={player.ref} className="mv-video" src={src.url} style={style} playsInline preload="auto" muted={muted} aria-label={label}
          onClick={player.toggle} />
        {overlay ? <div className="mv-overlay" style={style}>{overlay}</div> : null}
        {live ? <LiveCanvas canvas={live} /> : null}
      </div>
      <div className="mv-controls">
        <Button size="sm" variant="secondary" icon={player.playing ? <PauseGlyph /> : 'play'} onClick={player.toggle} aria-label={player.playing ? 'Pause' : 'Play'}>
          {player.playing ? 'Pause' : 'Play'}
        </Button>
        <span className="mv-time" aria-live="off">{clockText(player.time, true)} / {clockText(src.duration, true)}</span>
        {timeline ? null : (
          <input className="range mv-scrub" type="range" min={0} max={Math.max(0.1, src.duration)} step={0.01} value={Math.min(player.time, src.duration)}
            aria-label="Preview position" aria-valuetext={clockText(player.time, true)} onChange={(e) => player.seek(Number(e.target.value))} />
        )}
      </div>
      {timeline}
    </div>
  );
}

function PauseGlyph() {
  return <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><rect x="3.5" y="3" width="3" height="10" rx="1" fill="currentColor" /><rect x="9.5" y="3" width="3" height="10" rx="1" fill="currentColor" /></svg>;
}

function LiveCanvas({ canvas }: { canvas: HTMLCanvasElement }) {
  return <div className="mv-live" aria-hidden="true" ref={(el) => { if (el && el.firstChild !== canvas) el.replaceChildren(canvas); }} />;
}

// ---------------------------------------------------------------- trim timeline

export function useThumbs(src: Source | null, count = 10) {
  const [thumbs, setThumbs] = useState<string[]>([]);
  useEffect(() => {
    setThumbs([]);
    if (!src || !src.duration) return;
    const ctl = new AbortController();
    const list: string[] = [];
    void thumbnails(src.url, src.duration, count, 48, (i, url) => { list[i] = url; if (!ctl.signal.aborted) setThumbs([...list]); }, ctl.signal).catch(() => undefined);
    return () => ctl.abort();
  }, [src, count]);
  return thumbs;
}

/** Start and end handles over a strip of thumbnails, with the play position. Arrow keys move a handle by 0.1 s. */
export function Timeline({ duration, start, end, time, thumbs, onChange, onSeek }: { duration: number; start: number; end: number; time: number; thumbs: string[]; onChange: (start: number, end: number) => void; onSeek: (t: number) => void }) {
  const track = useRef<HTMLDivElement | null>(null);
  const drag = useRef<'start' | 'end' | null>(null);
  const min = Math.min(0.1, duration);
  const pct = (t: number) => `${(clamp(t, 0, duration) / Math.max(duration, 1e-6)) * 100}%`;
  const at = (clientX: number) => { const r = track.current!.getBoundingClientRect(); return clamp(((clientX - r.left) / r.width) * duration, 0, duration); };
  const move = (which: 'start' | 'end', t: number) => {
    if (which === 'start') onChange(clamp(t, 0, end - min), end); else onChange(start, clamp(t, start + min, duration));
  };
  const key = (which: 'start' | 'end') => (e: React.KeyboardEvent) => {
    const cur = which === 'start' ? start : end;
    const step = e.shiftKey ? 1 : 0.1;
    let t: number | null = null;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') t = cur - step;
    else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') t = cur + step;
    else if (e.key === 'Home') t = 0;
    else if (e.key === 'End') t = duration;
    else if (e.key === 'PageDown') t = cur - 5;
    else if (e.key === 'PageUp') t = cur + 5;
    if (t === null) return;
    e.preventDefault();
    move(which, Math.round(t * 10) / 10);
    onSeek(clamp(which === 'start' ? Math.min(t, end - min) : Math.max(t, start + min), 0, duration));
  };
  const handle = (which: 'start' | 'end') => (
    <div role="slider" tabIndex={0} className={`mv-handle mv-handle--${which}`} style={{ left: pct(which === 'start' ? start : end) }}
      aria-label={which === 'start' ? 'Start of the part to keep' : 'End of the part to keep'} aria-valuemin={0} aria-valuemax={Math.round(duration * 10) / 10}
      aria-valuenow={Math.round((which === 'start' ? start : end) * 10) / 10} aria-valuetext={clockText(which === 'start' ? start : end, true)}
      onKeyDown={key(which)}
      onPointerDown={(e) => { e.stopPropagation(); drag.current = which; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); }}
      onPointerMove={(e) => { if (drag.current === which) { const t = at(e.clientX); move(which, t); onSeek(t); } }}
      onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
      <span className="mv-handle__grip" aria-hidden="true" />
    </div>
  );
  return (
    <div className="mv-timeline">
      <div className="mv-track" ref={track} onPointerDown={(e) => { if (e.target === e.currentTarget || (e.target as HTMLElement).closest('.mv-thumbs')) onSeek(at(e.clientX)); }}>
        <div className="mv-thumbs" aria-hidden="true">
          {Array.from({ length: 10 }, (_, i) => thumbs[i] ? <img key={i} src={thumbs[i]} alt="" draggable={false} /> : <span key={i} />)}
        </div>
        <div className="mv-shade" style={{ left: 0, width: pct(start) }} />
        <div className="mv-shade" style={{ left: pct(end), right: 0 }} />
        <div className="mv-range" style={{ left: pct(start), width: `calc(${pct(end)} - ${pct(start)})` }} />
        <div className="mv-head" style={{ left: pct(time) }} aria-hidden="true" />
        {handle('start')}
        {handle('end')}
      </div>
    </div>
  );
}

/** A time box that accepts "1:05.3" or "65.3" and applies it on Enter or when it loses focus. */
export function TimeField({ id, label, value, onChange }: { id: string; label: string; value: number; onChange: (t: number) => void }) {
  const [text, setText] = useState(clockText(value, true));
  const [bad, setBad] = useState(false);
  useEffect(() => { setText(clockText(value, true)); setBad(false); }, [value]);
  const apply = () => { const t = parseClock(text); if (Number.isFinite(t)) { setBad(false); onChange(t); } else setBad(true); };
  return (
    <div className="field">
      <label className="field__label" htmlFor={id}>{label}</label>
      <input id={id} className="textfield mv-timefield" type="text" inputMode="decimal" autoComplete="off" spellCheck={false} value={text}
        aria-invalid={bad || undefined} onChange={(e) => setText(e.target.value)} onBlur={apply} onKeyDown={(e) => { if (e.key === 'Enter') apply(); }} />
      {bad ? <p className="field__error">Use minutes and seconds, such as 1:05.5</p> : null}
    </div>
  );
}

// ---------------------------------------------------------------- export

export interface Plan {
  start: number;
  end: number;
  crop: Box;
  turn: Turn;
  flipH: boolean;
  flipV: boolean;
  out: Size;
  speed: number;
  sound: 'keep' | 'shift' | 'mute';
  videoBps: number;
  audioBps: number;
  /** Added to the file name: "trimmed". */
  suffix: string;
}

/** The usual plan: the whole clip, the whole frame, the same size and look. Tools change what they need. */
export function basePlan(s: Source): Plan {
  const out = capSize(s.size);
  return {
    start: 0, end: s.duration, crop: { x: 0, y: 0, w: s.size.w, h: s.size.h }, turn: 0, flipH: false, flipV: false, out, speed: 1,
    sound: s.hasAudio ? 'keep' : 'mute', videoBps: keepBitrate(s.size, out, s.fps, s.videoBps), audioBps: 128_000, suffix: '',
  };
}

/** The formats MediaRecorder can make here, and the one chosen (MP4 first when it works). */
export function useFormats(withAudio: boolean) {
  const [choices, setChoices] = useState<FormatChoice[]>([]);
  const [format, setFormat] = useState<Container | ''>('');
  useEffect(() => {
    const ok = (m: string) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m);
    setChoices(formatChoices(ok, withAudio));
  }, [withAudio]);
  const choice = choices.find((c) => c.id === format) ?? choices[0] ?? null;
  return { choices, choice, format: choice?.id ?? '', setFormat };
}

export interface Done { blob: Blob; url: string; name: string; duration: number; size: Size; label: string; kind: 'video' | 'audio'; rows?: [string, string][] }
type State = { status: 'idle' } | { status: 'running'; progress: Progress; canvas: HTMLCanvasElement | null } | { status: 'done'; done: Done } | { status: 'error'; message: string } | { status: 'cancelled' };

/** Runs one export at a time, with progress, Cancel, and the result's blob URL released when no longer shown. */
export function useExporter(slug: string) {
  const [state, setState] = useState<State>({ status: 'idle' });
  const ctl = useRef<AbortController | null>(null);
  const record = useRecordOnce(slug);
  const url = state.status === 'done' ? state.done.url : null;
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  useEffect(() => () => ctl.current?.abort(), []);
  const run = useCallback(async (work: (signal: AbortSignal, progress: (p: Progress) => void, canvas: HTMLCanvasElement) => Promise<Omit<Done, 'url'>>) => {
    ctl.current?.abort();
    const c = new AbortController();
    ctl.current = c;
    const canvas = document.createElement('canvas');
    setState({ status: 'running', progress: { fraction: 0, elapsed: 0, left: NaN }, canvas });
    let last = 0;
    try {
      const done = await work(c.signal, (p) => {
        const now = performance.now();
        if (now - last < 120 && p.fraction < 1) return;
        last = now;
        setState((s) => (s.status === 'running' ? { ...s, progress: p } : s));
      }, canvas);
      if (c.signal.aborted) return;
      record();
      setState({ status: 'done', done: { ...done, url: URL.createObjectURL(done.blob) } });
    } catch (e) {
      if (isAbort(e) || c.signal.aborted) setState({ status: 'cancelled' });
      else setState({ status: 'error', message: e instanceof Error ? e.message : 'The export did not finish.' });
    } finally { if (ctl.current === c) ctl.current = null; }
  }, [record]);
  const cancel = useCallback(() => ctl.current?.abort(), []);
  const reset = useCallback(() => { ctl.current?.abort(); setState({ status: 'idle' }); }, []);
  return { state, run, cancel, reset };
}

/** Saves a blob under a name. */
export function save(url: string, name: string) {
  const a = document.createElement('a');
  a.href = url; a.download = name; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
}

export interface ExportPanelProps {
  src: Source;
  plan: Plan | { problem: string };
  exporter: ReturnType<typeof useExporter>;
  formats: ReturnType<typeof useFormats>;
  /** Show the format choice (off for the converter, which has its own). */
  pickFormat?: boolean;
  /** Settings of the tool, shown above the summary. */
  children?: ReactNode;
  /** Extra lines of the summary. */
  extra?: [string, string][];
  /** Name of the main button. */
  action?: string;
}

/** Settings, a summary of what will be saved, the Export button, progress and the result. */
export function ExportPanel({ src, plan: given, exporter, formats, pickFormat = true, children, extra = [], action = 'Export video' }: ExportPanelProps) {
  const { state } = exporter;
  const running = state.status === 'running';
  const length = 'problem' in given ? 0 : Math.max(0, given.end - given.start) / given.speed;
  // A file whose length could not be read cannot be played through, so it cannot be exported either.
  const plan: Plan | { problem: string } = !('problem' in given) && !(length > 0)
    ? { problem: 'The length of this video could not be read, so it cannot be exported here. Try another copy of the file.' } : given;
  const ok = !('problem' in plan);
  const seconds = ok ? length : 0;
  const withAudio = ok && plan.sound !== 'mute';
  const est = ok ? estimateBytes(plan.videoBps, withAudio ? plan.audioBps : 0, seconds) : 0;
  const choice = formats.choice;
  const start = () => {
    if (!ok || !choice) return;
    const p = plan;
    exporter.run(async (signal, progress, canvas) => {
      const job: RenderJob = { src: src.url, start: p.start, end: p.end, duration: src.duration, crop: p.crop, turn: p.turn, flipH: p.flipH, flipV: p.flipV, out: p.out, speed: p.speed, sound: p.sound, mime: choice.mime, videoBps: p.videoBps, audioBps: p.audioBps, canvas };
      const r = await renderVideo(job, progress, signal);
      return { blob: r.blob, name: outName(src.file.name, p.suffix, choice.ext), duration: r.duration, size: r.size, label: choice.label, kind: 'video' };
    });
  };
  return (
    <section className="mv-panel" aria-label="Settings and export">
      {children}
      {pickFormat ? <FormatField formats={formats} withAudio={withAudio} /> : null}
      {ok ? (
        <dl className="mv-summary">
          <div><dt>Saves</dt><dd>{clockText(seconds, true)} at {plan.out.w} × {plan.out.h}</dd></div>
          {extra.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
          <div><dt>Estimated size</dt><dd>About {formatBytes(est)} ({bitrateText(plan.videoBps + (withAudio ? plan.audioBps : 0))})</dd></div>
        </dl>
      ) : <Alert tone="warning">{plan.problem}</Alert>}
      {!choice ? <Alert tone="danger" title="This browser cannot record video">Try a current version of Chrome, Edge, Firefox or Safari.</Alert> : null}
      {running ? (
        <ProgressBlock progress={state.progress} onCancel={exporter.cancel} />
      ) : (
        <>
          <Button variant="primary" size="lg" block onClick={start} disabled={!ok || !choice}>{action}</Button>
          <p className="mv-note">Runs at playback speed, so {aboutText(seconds)}{seconds >= 60 ? ` for this ${clockText(seconds)} clip` : ''}. Keep this tab open. If you switch to another tab, the export waits until you come back.</p>
        </>
      )}
      {state.status === 'error' ? <Alert tone="danger" title="The export did not finish">{state.message}</Alert> : null}
      {state.status === 'cancelled' ? <Alert tone="info">Export cancelled. Nothing was saved.</Alert> : null}
    </section>
  );
}

export function FormatField({ formats, withAudio }: { formats: ReturnType<typeof useFormats>; withAudio: boolean }) {
  if (!formats.choices.length) return null;
  if (formats.choices.length === 1) {
    const only = formats.choices[0];
    return <p className="mv-note">Saves as {only.label}{withAudio && only.id === 'webm' ? ' with Opus sound' : ''}. {only.id === 'webm' ? 'MP4 output is not available in this browser.' : 'WebM output is not available in this browser.'}</p>;
  }
  return (
    <Field spec={{ kind: 'segmented', id: 'format', label: 'Format', default: formats.choices[0].id, choices: formats.choices.map((c) => ({ value: c.id, label: c.label })) }}
      value={formats.format} onChange={(v) => formats.setFormat(v as Container)} />
  );
}

export function ProgressBlock({ progress, onCancel, label = 'Exporting' }: { progress: Progress; onCancel: () => void; label?: string }) {
  const pct = Math.round(progress.fraction * 100);
  const reduce = useReducedMotion();
  return (
    <div className="mv-progress">
      <div className="mv-progress__row">
        <span className="mv-progress__label">{label} {pct}%</span>
        <span className="mv-progress__left">{Number.isFinite(progress.left) && progress.fraction > 0 ? leftText(progress.left) : progress.fraction > 0 ? '' : 'Starting'}</span>
      </div>
      <div className={reduce ? 'mv-bar mv-bar--still' : 'mv-bar'} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}><span style={{ width: `${pct}%` }} /></div>
      <Button variant="secondary" block onClick={onCancel}>Cancel</Button>
    </div>
  );
}

/** The saved file: a player, its facts and the one Download button. */
export function ResultCard({ exporter }: { exporter: ReturnType<typeof useExporter> }) {
  const s = exporter.state;
  if (s.status !== 'done') return null;
  const d = s.done;
  return (
    <section className="mv-result" aria-labelledby="mv-result-title">
      <div className="mv-result__media">
        {d.kind === 'video'
          ? <video className="mv-result__video" src={d.url} controls playsInline preload="metadata" aria-label="The saved video" />
          : <audio className="mv-result__audio" src={d.url} controls preload="metadata" aria-label="The saved sound" />}
      </div>
      <div className="mv-result__side">
        <h2 className="mv-result__title" id="mv-result-title">Ready</h2>
        <dl className="mv-summary">
          <div><dt>Length</dt><dd>{clockText(d.duration, true)}</dd></div>
          {d.kind === 'video' ? <div><dt>Picture</dt><dd>{d.size.w} × {d.size.h}</dd></div> : null}
          {(d.rows ?? []).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
          <div><dt>Format</dt><dd>{d.label}</dd></div>
          <div><dt>Size</dt><dd>{formatBytes(d.blob.size)}</dd></div>
        </dl>
        <Button variant="primary" size="lg" icon="download" block onClick={() => save(d.url, d.name)}>Download</Button>
        <p className="mv-note mv-filename" title={d.name}>{d.name}</p>
      </div>
    </section>
  );
}

/** Live canvas of the export in progress, or null. */
export const liveCanvas = (e: ReturnType<typeof useExporter>) => (e.state.status === 'running' ? e.state.canvas : null);

/** Everything a video tool needs: the file, a preview player and the exporter (cleared when the file changes). */
export function useStudio(slug: string) {
  const v = useVideoFile();
  const player = usePlayer();
  const exporter = useExporter(slug);
  const { reset } = exporter;
  useEffect(() => { reset(); }, [v.src, reset]);
  usePlayerKeys(player);
  return { v, player, exporter };
}
