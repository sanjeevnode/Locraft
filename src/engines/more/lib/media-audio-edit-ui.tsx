// Shared React parts of the media-audio-edit hands-on tools: opening a file, a player, a waveform, the settings
// panel and the whole "effect" tool (open, adjust, listen, download). Only the components in
// src/components/custom/more/ import this, so it loads on their pages alone.
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/tool/Field';
import { ContinueWith } from '@/components/tool/ContinueWith';
import { ErrorNote, Workbench } from '@/components/custom/shared';
import { defaultOptions, sel, type OptionSpec, type Options } from '@/engines/kit';
import { messageFor } from '@/engines/errors';
import { downloadBlob } from '@/lib/download';
import { recordUse } from '@/lib/history';
import { countRun } from '@/lib/stats';
import { useHandoff } from '@/lib/handoff';
import { baseName, formatBytes } from '@/lib/format';
// Inlined, so these styles load only on this batch's pages.
import css from '@/components/custom/more/media-audio-edit.css?inline';
import { AudioCancelled, channelName, clamp, clockTime, durationOf, frameCount, peaks, runAsync, type Audio, type Work } from './media-audio-edit';
import { AUDIO_ACCEPT, AUDIO_LABEL, decodeAudio, depthOf, wavBlob } from './media-audio-edit-decode';
import type { EffectOutcome, EffectSpec } from './media-audio-edit-effects';

export type { EffectOutcome, EffectSpec };

export const Styles = () => <style>{css}</style>;
export const hz = (r: number) => `${r.toLocaleString('en-US')} Hz`;
export const describe = (a: Audio) => `${clockTime(durationOf(a))}, ${hz(a.sampleRate)}, ${channelName(a.channels.length).toLowerCase()}`;
export const DEPTH_SPEC = sel('depth', 'Save as', '16', [['16', 'WAV, 16-bit'], ['24', 'WAV, 24-bit'], ['32', 'WAV, 32-bit float']]);
export const SAVE_NOTE = 'Saves as WAV. MP3 output is not available.';

// ---------- playback ----------

const buffers = new WeakMap<Audio, AudioBuffer>();
/** Lets playback use the browser's own decoded copy instead of making another. */
export const rememberBuffer = (a: Audio, b: AudioBuffer) => buffers.set(a, b);
function bufferFor(a: Audio): AudioBuffer {
  let b = buffers.get(a);
  if (!b) {
    b = new AudioBuffer({ length: Math.max(1, frameCount(a)), numberOfChannels: a.channels.length, sampleRate: a.sampleRate });
    for (let c = 0; c < a.channels.length; c++) b.copyToChannel(a.channels[c] as Float32Array<ArrayBuffer>, c);
    buffers.set(a, b);
  }
  return b;
}

interface PlayState { id: string; from: number; to: number; startedAt: number }

/** One sound at a time through one AudioContext, closed when the tool goes away. */
export function usePlayer() {
  const ctxRef = useRef<AudioContext | null>(null);
  const srcRef = useRef<AudioBufferSourceNode | null>(null);
  const [state, setState] = useState<PlayState | null>(null);
  const [, setTick] = useState(0);
  const halt = () => {
    const s = srcRef.current;
    srcRef.current = null;
    if (s) { s.onended = null; try { s.stop(); } catch { /* not started */ } s.disconnect(); }
  };
  const stop = useCallback(() => { halt(); setState(null); }, []);
  const play = useCallback((id: string, audio: Audio, from = 0, to = durationOf(audio)) => {
    halt();
    const ctx = ctxRef.current ?? (ctxRef.current = new AudioContext());
    void ctx.resume();
    const dur = durationOf(audio);
    const start = clamp(from, 0, dur);
    const end = clamp(to, start, dur);
    if (end - start < 0.01) { setState(null); return; }
    const src = ctx.createBufferSource();
    src.buffer = bufferFor(audio);
    src.connect(ctx.destination);
    src.onended = () => { if (srcRef.current === src) { srcRef.current = null; setState(null); } };
    src.start(0, start, end - start);
    srcRef.current = src;
    setState({ id, from: start, to: end, startedAt: ctx.currentTime });
  }, []);
  // Move the playhead while playing.
  useEffect(() => {
    if (!state) return;
    let raf = 0;
    const loop = () => { setTick((t) => t + 1); raf = requestAnimationFrame(loop); };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [state]);
  // Release the audio device when the tool closes.
  useEffect(() => () => { halt(); void ctxRef.current?.close(); ctxRef.current = null; }, []);
  const ctx = ctxRef.current;
  const position = state && ctx ? Math.min(state.to, state.from + Math.max(0, ctx.currentTime - state.startedAt)) : null;
  return { playing: state?.id ?? null, position, play, stop };
}
export type Player = ReturnType<typeof usePlayer>;

/** Space plays and stops, unless a field or button has the keyboard. */
export function useSpaceToPlay(toggle: () => void, active: boolean) {
  const ref = useRef(toggle);
  ref.current = toggle;
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== ' ' || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest?.('input, textarea, select, button, a, [role="slider"], [role="radio"], [role="switch"], [contenteditable="true"]')) return;
      e.preventDefault();
      ref.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active]);
}

export const PauseIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></svg>
);

// ---------- opening a file ----------

/** The opened file and its decoded sound. `loading` is the fraction read, or null when idle. */
export function useAudioSource() {
  const [file, setFile] = useState<File | null>(null);
  const [audio, setAudio] = useState<Audio | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState<number | null>(null);
  const open = useCallback((f: File | null) => { setFile(f); setAudio(null); setError(null); setLoading(f ? 0 : null); }, []);
  useEffect(() => {
    if (!file) return;
    let alive = true;
    decodeAudio(file, (p) => { if (alive) setLoading(p); })
      .then(({ audio: a, buffer }) => { if (!alive) return; if (buffer) rememberBuffer(a, buffer); setAudio(a); setLoading(null); })
      .catch((e) => { if (!alive) return; setError(messageFor(e).message); setLoading(null); });
    return () => { alive = false; };
  }, [file]);
  useHandoff((files) => open(files[0] ?? null));
  return { file, audio, error, loading, open };
}

// ---------- waveform ----------

const peakCache = new WeakMap<Audio, { min: Float32Array; max: Float32Array }>();
const peaksOf = (a: Audio) => { let p = peakCache.get(a); if (!p) { p = peaks(a, 4096); peakCache.set(a, p); } return p; };

/** Redraws when the light or dark theme changes. */
function useThemeTick() {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const m = new MutationObserver(() => setTick((t) => t + 1));
    m.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] });
    const q = window.matchMedia?.('(prefers-color-scheme: dark)');
    const on = () => setTick((t) => t + 1);
    q?.addEventListener('change', on);
    return () => { m.disconnect(); q?.removeEventListener('change', on); };
  }, []);
  return tick;
}

export interface WaveProps {
  audio: Audio | null;
  label: string;
  /** Seconds; a line across the waveform. */
  playhead?: number | null;
  /** Stretches to shade, in seconds (removed silence). */
  marks?: [number, number][];
  /** The kept part, in seconds: the rest is dimmed. */
  selection?: [number, number];
  /** Shown over the waveform while it is being worked out. */
  busy?: string | null;
  /** A press on the waveform, in seconds. */
  onPick?: (sec: number) => void;
  /** Handles and other overlays. */
  children?: ReactNode;
  tall?: boolean;
  stageRef?: (el: HTMLDivElement | null) => void;
}

/** A waveform drawn from min and max peaks: samples beyond full scale show in red. */
export function Waveform({ audio, label, playhead, marks, selection, busy, onPick, children, tall, stageRef }: WaveProps) {
  const wrap = useRef<HTMLDivElement | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const theme = useThemeTick();
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: Math.round(el.clientWidth), h: Math.round(el.clientHeight) }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const p = useMemo(() => (audio && frameCount(audio) ? peaksOf(audio) : null), [audio]);
  const dur = audio ? durationOf(audio) : 0;
  useEffect(() => {
    const c = canvas.current;
    const { w, h } = size;
    if (!c || !w || !h) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
    const g = c.getContext('2d');
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    const st = getComputedStyle(c);
    const color = (v: string, fb: string) => st.getPropertyValue(v).trim() || fb;
    const x = (sec: number) => (dur ? (sec / dur) * w : 0);
    if (marks?.length) {
      g.fillStyle = color('--danger-soft', '#fde8e8');
      for (const [s, e] of marks) g.fillRect(x(s), 0, Math.max(1, x(e) - x(s)), h);
    }
    const mid = h / 2;
    g.fillStyle = color('--line-strong', '#999');
    g.fillRect(0, Math.round(mid), w, 1);
    if (p) {
      const B = p.min.length;
      const amp = mid - 2;
      const ok = color('--brand', '#7a5af8'), hot = color('--danger', '#d92d20');
      for (let col = 0; col < w; col++) {
        const b0 = Math.floor((col * B) / w), b1 = Math.max(b0 + 1, Math.floor(((col + 1) * B) / w));
        let lo = 0, hi = 0;
        for (let b = b0; b < b1 && b < B; b++) { if (p.min[b] < lo) lo = p.min[b]; if (p.max[b] > hi) hi = p.max[b]; }
        const clip = hi > 1 || lo < -1;
        const y1 = mid - Math.min(1, hi) * amp, y2 = mid - Math.max(-1, lo) * amp;
        g.fillStyle = clip ? hot : ok;
        g.fillRect(col, y1, 1, Math.max(1, y2 - y1));
      }
    }
    if (selection && dur) {
      g.globalAlpha = 0.72;
      g.fillStyle = color('--surface-200', '#f4f4f4');
      g.fillRect(0, 0, x(selection[0]), h);
      g.fillRect(x(selection[1]), 0, w - x(selection[1]), h);
      g.globalAlpha = 1;
    }
  }, [p, size, marks, selection, dur, theme]);
  const pct = (sec: number) => `${dur ? clamp((sec / dur) * 100, 0, 100) : 0}%`;
  return (
    <div
      ref={(el) => { wrap.current = el; stageRef?.(el); }}
      className={['mae-wave', tall ? 'mae-wave--tall' : '', busy ? 'mae-wave--busy' : '', onPick ? 'mae-wave--pick' : ''].join(' ')}
      onPointerDown={onPick && audio ? (e) => {
        if (e.button !== 0 || (e.target as HTMLElement).closest('.mae-handle')) return;
        const r = e.currentTarget.getBoundingClientRect();
        onPick(clamp((e.clientX - r.left) / r.width, 0, 1) * dur);
      } : undefined}
    >
      <canvas ref={canvas} role="img" aria-label={label} />
      {playhead != null && audio ? <span className="mae-wave__head" style={{ left: pct(playhead) } as CSSProperties} aria-hidden="true" /> : null}
      {children}
      {busy ? <span className="mae-wave__busy" role="status">{busy}</span> : null}
    </div>
  );
}

// ---------- one track: a title, play and stop, the time, the waveform ----------

export function Track({ id, title, audio, player, busy, marks, playLabel }: { id: string; title: string; audio: Audio | null; player: Player; busy?: string | null; marks?: [number, number][]; playLabel: string }) {
  const playing = player.playing === id;
  const dur = audio ? durationOf(audio) : 0;
  return (
    <section className="mae-track" aria-label={title}>
      <div className="mae-track__head">
        <Button size="sm" variant={id === 'result' ? 'primary' : 'secondary'} icon={playing ? <PauseIcon /> : 'play'} disabled={!audio || Boolean(busy)}
          onClick={() => (playing ? player.stop() : audio && player.play(id, audio))}>
          {playing ? 'Stop' : playLabel}
        </Button>
        <span className="mae-track__title">{title}</span>
        <span className="mae-track__time">{audio ? `${playing && player.position != null ? `${clockTime(player.position)} / ` : ''}${clockTime(dur)}` : '–'}</span>
      </div>
      <Waveform audio={audio} label={`${title} waveform${audio ? `, ${clockTime(dur)} long` : ''}`} playhead={playing ? player.position : null} marks={marks} busy={busy}
        onPick={audio && !busy ? (sec) => player.play(id, audio, sec) : undefined} />
    </section>
  );
}

export function Stats({ items }: { items: [string, string][] }) {
  if (!items.length) return null;
  return (
    <dl className="mae-stats">
      {items.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
    </dl>
  );
}

/** Settings fields for the visible options. */
export function Settings({ specs, values, onChange }: { specs: OptionSpec[]; values: Options; onChange: (id: string, v: string | number | boolean) => void }) {
  return <>{specs.filter((s) => !s.when || s.when(values)).map((s) => <Field key={s.id} spec={s} value={values[s.id]} onChange={(v) => onChange(s.id, v)} />)}</>;
}

/** Counts a tool's use once per opened file. Never passes names or content. */
export function useRecordOnce(slug: string, key: unknown) {
  const done = useRef<unknown>(undefined);
  return useCallback(() => {
    if (done.current === key) return;
    done.current = key;
    recordUse(slug, 1);
  }, [slug, key]);
}

/** Saves audio as WAV with progress on the button; reports errors in plain words. */
export function useSaver(slug: string, file: File | null) {
  const [saving, setSaving] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<{ blob: Blob; name: string } | null>(null);
  const record = useRecordOnce(slug, file);
  useEffect(() => { setSaved(null); setError(null); }, [file]);
  const save = useCallback(async (a: Audio, depth: unknown, suffix: string) => {
    if (!file) return;
    setSaving(0); setError(null);
    try {
      const blob = await wavBlob(a, depthOf(depth), (f) => setSaving(f));
      const name = `${baseName(file.name)}-${suffix}.wav`;
      downloadBlob(blob, name);
      setSaved({ blob, name });
      record();
    } catch (e) {
      setError(messageFor(e).message);
      countRun(slug, 0, 1);
    }
    setSaving(null);
  }, [file, record, slug]);
  return { saving, error, saved, save, clear: () => setSaved(null) };
}

/** What goes under the workbench: errors, the saved file and next steps. */
export function Below({ slug, error, saved }: { slug: string; error: string | null; saved: { blob: Blob; name: string } | null }) {
  if (!error && !saved) return null;
  return (
    <div className="mae-below">
      {error ? <Alert tone="danger" title="Could not finish">{error}</Alert> : null}
      {saved ? (
        <>
          <Alert tone="success" title="WAV file downloaded">{formatBytes(saved.blob.size)}, made on this device. Nothing was uploaded.</Alert>
          <ContinueWith slug={slug} results={[saved]} />
        </>
      ) : null}
    </div>
  );
}

// ---------- the effect tool ----------

/**
 * Open a file, change the settings, hear the original and the result, download a WAV. The result is worked out
 * again shortly after each change; older work is cancelled.
 */
export function AudioEffectTool({ slug, name, spec }: { slug: string; name: string; spec: EffectSpec }) {
  const src = useAudioSource();
  const { audio, file } = src;
  const player = usePlayer();
  const [opts, setOpts] = useState<Options>(() => ({ ...defaultOptions(spec), depth: '16' }));
  const [out, setOut] = useState<EffectOutcome | null>(null);
  const [work, setWork] = useState<number | null>(null);
  const [fail, setFail] = useState<string | null>(null);
  const saver = useSaver(slug, file);
  const { stop } = player;

  useEffect(() => {
    if (!audio) { setOut(null); setWork(null); return; }
    let alive = true;
    setWork(0); setFail(null);
    const t = window.setTimeout(() => {
      runAsync(spec.process(audio, opts), (f) => { if (alive) setWork(f); }, () => !alive)
        .then((r) => { if (alive) { setOut(r); setWork(null); } })
        .catch((e) => {
          if (!alive || e instanceof AudioCancelled) return;
          setOut(null); setWork(null);
          setFail(e instanceof RangeError ? e.message : messageFor(e).message);
        });
    }, out ? spec.delay ?? 150 : 0);
    return () => { alive = false; clearTimeout(t); };
    // Only a new file or new settings start new work; the depth only matters when saving.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [audio, ...spec.options.map((s) => opts[s.id])]);
  // A new result replaces what was playing.
  useEffect(() => { if (player.playing === 'result') stop(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [out]);
  useEffect(() => { stop(); setOut(null); setFail(null); }, [file, stop]);
  useEffect(() => { saver.clear(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [out]);

  const ready = Boolean(out && work === null);
  useSpaceToPlay(() => {
    if (player.playing) player.stop();
    else if (out && ready) player.play('result', out.audio);
  }, Boolean(audio));

  const busyText = work !== null ? `Working… ${Math.round(work * 100)}%` : null;
  const set = (id: string, v: string | number | boolean) => setOpts((o) => ({ ...o, [id]: v }));

  return (
    <div className="mae-root">
      <Styles />
      <Workbench
        label={name}
        file={file}
        onFile={src.open}
        accept={AUDIO_LABEL}
        acceptTypes={AUDIO_ACCEPT}
        dropTitle={spec.dropTitle ?? 'Drop an audio file here'}
        dropHint={spec.dropHint}
        meta={audio ? `${describe(audio)}, ${formatBytes(file?.size ?? 0)}` : undefined}
        download={{ onClick: () => out && saver.save(out.audio, opts.depth, spec.suffix), disabled: !ready, busy: saver.saving !== null }}
        loading={src.loading !== null}
        below={<Below slug={slug} error={saver.error} saved={saver.saved} />}
      >
        <ErrorNote text={src.error} />
        {audio ? (
          <div className="mae">
            <div className="mae-main">
              <div className="mae-card">
                <Track id="original" title="Original" playLabel="Play" audio={audio} player={player} marks={out?.marks} />
                <Track id="result" title="Result" playLabel="Play result" audio={out?.audio ?? null} player={player} busy={busyText} />
                <p className="mae-keys">Press <kbd>Space</kbd> to play or stop the result. Click a waveform to play from that point.</p>
              </div>
              {fail ? <Alert tone="danger" title="Could not apply this">{fail}</Alert> : null}
              {out?.message && !fail ? <Alert tone={out.message.tone} title={out.message.title}>{out.message.text}</Alert> : null}
              {out?.stats ? <Stats items={out.stats} /> : null}
            </div>
            <aside className="mae-card mae-side" aria-label={`${name} settings`}>
              <h2 className="mae-side__title">Settings</h2>
              <Settings specs={spec.options} values={opts} onChange={set} />
              <Field spec={DEPTH_SPEC} value={opts.depth} onChange={(v) => set('depth', v)} />
              <p className="mae-note">{spec.note ? `${spec.note} ` : ''}{SAVE_NOTE}</p>
              {saver.saving !== null ? <p className="mae-note" role="status">Saving… {Math.round(saver.saving * 100)}%</p> : null}
            </aside>
          </div>
        ) : null}
      </Workbench>
    </div>
  );
}
