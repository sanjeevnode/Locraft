// Audio Trimmer: drag the start and end handles on the waveform (or type the times), listen to the selection,
// add short fades at the edges if wanted, and download it as WAV.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as RKeyboardEvent, type PointerEvent as RPointerEvent } from 'react';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/tool/Field';
import { ErrorNote, Workbench } from '@/components/custom/shared';
import { dec, sel, tog } from '@/engines/kit';
import { formatBytes } from '@/lib/format';
import { clamp, clockTime, durationOf, fade, slice, type Audio } from '@/engines/more/lib/media-audio-edit';
import { AUDIO_ACCEPT, AUDIO_LABEL } from '@/engines/more/lib/media-audio-edit-decode';
import { Below, DEPTH_SPEC, PauseIcon, SAVE_NOTE, Stats, Styles, Waveform, describe, useAudioSource, usePlayer, useSaver, useSpaceToPlay } from '@/engines/more/lib/media-audio-edit-ui';

const MIN_LEN = 0.05;
const FADE_SPEC = tog('fade', 'Short fades at the edges', false);
const FADE_LEN_SPEC = sel('fadeLen', 'Fade length', '0.05', [['0.01', '10 ms'], ['0.05', '50 ms'], ['0.2', '0.2 s'], ['0.5', '0.5 s'], ['1', '1 s'], ['2', '2 s']]);
const round = (v: number) => Math.round(v * 100) / 100;
type Edge = 'start' | 'end';

/** The kept part, faded at the edges if asked. */
export function trimmed(a: Audio, start: number, end: number, fadeLen: number): Audio {
  const part = slice(a, start, end);
  return fadeLen > 0 ? fade(part, fadeLen, fadeLen, 'linear').audio : part;
}

export default function AudioTrimmer({ slug, name }: { slug: string; name: string }) {
  const src = useAudioSource();
  const { audio, file } = src;
  const player = usePlayer();
  const saver = useSaver(slug, file);
  const dur = audio ? durationOf(audio) : 0;
  const [range, setRange] = useState<[number, number]>([0, 0]);
  const [opts, setOpts] = useState({ fade: false, fadeLen: '0.05', depth: '16' });
  const stage = useRef<HTMLDivElement | null>(null);
  const drag = useRef<{ edge: Edge; pointer: number } | null>(null);
  const [start, end] = range;
  const { stop } = player;

  // A new file starts with all of it selected.
  useEffect(() => { stop(); setRange([0, audio ? round(durationOf(audio)) : 0]); }, [audio, stop]);
  useEffect(() => { saver.clear(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [range, opts.fade, opts.fadeLen]);

  const setEdge = (edge: Edge, v: number) => setRange(([s, e]) => {
    if (edge === 'start') return [round(clamp(v, 0, Math.max(0, e - MIN_LEN))), e];
    return [s, round(clamp(v, Math.min(dur, s + MIN_LEN), dur))];
  });
  const fadeLen = opts.fade ? Number(opts.fadeLen) : 0;
  const result = () => (audio ? trimmed(audio, start, end, fadeLen) : null);
  const playSelection = (from = 0) => { const r = result(); if (r) player.play('sel', r, from); };
  const toggle = () => (player.playing ? player.stop() : playSelection());
  useSpaceToPlay(toggle, Boolean(audio));

  const startSpec = useMemo(() => dec('start', 'Start', 0, Math.max(0, dur), 0, 0.01, 's'), [dur]);
  const endSpec = useMemo(() => dec('end', 'End', 0, Math.max(0, dur), dur, 0.01, 's'), [dur]);

  const secAt = (clientX: number) => {
    const r = stage.current?.getBoundingClientRect();
    return r && r.width ? clamp((clientX - r.left) / r.width, 0, 1) * dur : 0;
  };
  const onHandleDown = (edge: Edge) => (e: RPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    e.currentTarget.focus({ preventScroll: true });
    drag.current = { edge, pointer: e.pointerId };
  };
  const onHandleMove = (e: RPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    setEdge(d.edge, secAt(e.clientX));
  };
  const onHandleUp = (e: RPointerEvent<HTMLDivElement>) => { if (drag.current?.pointer === e.pointerId) drag.current = null; };
  const onHandleKey = (edge: Edge) => (e: RKeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 1 : 0.1;
    const cur = edge === 'start' ? start : end;
    const moves: Record<string, number> = { ArrowLeft: cur - step, ArrowDown: cur - step, ArrowRight: cur + step, ArrowUp: cur + step, PageDown: cur - 5, PageUp: cur + 5, Home: 0, End: dur };
    if (!(e.key in moves)) return;
    e.preventDefault();
    setEdge(edge, moves[e.key]);
  };

  const playing = player.playing;
  const head = playing === 'sel' && player.position != null ? start + player.position : playing === 'orig' ? player.position : null;
  const pct = (v: number) => `${dur ? (v / dur) * 100 : 0}%`;
  const handle = (edge: Edge, v: number, label: string) => (
    <div
      className={`mae-handle mae-handle--${edge}`}
      style={{ left: pct(v) }}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={Math.round(dur * 100) / 100}
      aria-valuenow={v}
      aria-valuetext={clockTime(v)}
      onPointerDown={onHandleDown(edge)}
      onPointerMove={onHandleMove}
      onPointerUp={onHandleUp}
      onPointerCancel={onHandleUp}
      onKeyDown={onHandleKey(edge)}
    />
  );

  return (
    <div className="mae-root">
      <Styles />
      <Workbench
        label={name}
        file={file}
        onFile={src.open}
        accept={AUDIO_LABEL}
        acceptTypes={AUDIO_ACCEPT}
        dropTitle="Drop an audio file to trim"
        dropHint="Choose the part to keep on its waveform, listen to it, and save it."
        meta={audio ? `${describe(audio)}, ${formatBytes(file?.size ?? 0)}` : undefined}
        download={{ onClick: () => { const r = result(); if (r) void saver.save(r, opts.depth, 'trimmed'); }, disabled: !audio || end - start < MIN_LEN, busy: saver.saving !== null }}
        loading={src.loading !== null}
        below={<Below slug={slug} error={saver.error} saved={saver.saved} />}
      >
        <ErrorNote text={src.error} />
        {audio ? (
          <div className="mae">
            <div className="mae-main">
              <div className="mae-card">
                <div className="mae-track__head">
                  <Button size="sm" variant="primary" icon={playing ? <PauseIcon /> : 'play'} onClick={toggle}>{playing ? 'Stop' : 'Play selection'}</Button>
                  <span className="mae-track__title">Selection</span>
                  <span className="mae-track__time">{clockTime(start)} to {clockTime(end)}</span>
                </div>
                <Waveform
                  audio={audio}
                  tall
                  label={`Waveform, ${clockTime(dur)} long. Selected from ${clockTime(start)} to ${clockTime(end)}.`}
                  selection={[start, end]}
                  playhead={head}
                  stageRef={(el) => { stage.current = el; }}
                  onPick={(sec) => {
                    if (sec >= start && sec < end) playSelection(sec - start);
                    else player.play('orig', audio, sec);
                  }}
                >
                  {handle('start', start, 'Start of the selection')}
                  {handle('end', end, 'End of the selection')}
                </Waveform>
                <p className="mae-keys">Drag the handles, or focus one and use the arrow keys (Shift for whole seconds). <kbd>Space</kbd> plays the selection.</p>
              </div>
              <Stats items={[['Start', clockTime(start)], ['End', clockTime(end)], ['Length', clockTime(end - start)]]} />
            </div>
            <aside className="mae-card mae-side" aria-label={`${name} settings`}>
              <h2 className="mae-side__title">Settings</h2>
              <div className="mae-pair">
                <Field spec={startSpec} value={start} onChange={(v) => setEdge('start', Number(v))} />
                <Field spec={endSpec} value={end} onChange={(v) => setEdge('end', Number(v))} />
              </div>
              <Field spec={FADE_SPEC} value={opts.fade} onChange={(v) => setOpts((o) => ({ ...o, fade: Boolean(v) }))} />
              {opts.fade ? <Field spec={FADE_LEN_SPEC} value={opts.fadeLen} onChange={(v) => setOpts((o) => ({ ...o, fadeLen: String(v) }))} /> : null}
              <Field spec={DEPTH_SPEC} value={opts.depth} onChange={(v) => setOpts((o) => ({ ...o, depth: String(v) }))} />
              <p className="mae-note">Times are in seconds. {SAVE_NOTE}</p>
              {saver.saving !== null ? <p className="mae-note" role="status">Saving… {Math.round(saver.saving * 100)}%</p> : null}
            </aside>
          </div>
        ) : null}
      </Workbench>
    </div>
  );
}
