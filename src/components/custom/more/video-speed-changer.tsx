import { useState } from 'react';
import { Field } from '@/components/tool/Field';
import { clockText } from '@/engines/more/lib/media-video';
import { basePlan, ExportPanel, liveCanvas, Preview, ResultCard, useFormats, useStudio, VideoBench } from '@/engines/more/lib/media-video-studio';

const PRESETS = [0.25, 0.5, 0.75, 1.25, 1.5, 2, 3, 4];
const x = (n: number) => `${Number(n.toFixed(2))}×`;

/** Slow a video down or speed it up, keeping the voice's pitch, letting it follow, or leaving the sound out. */
export default function VideoSpeedChanger({ slug, name }: { slug: string; name: string }) {
  const { v, player, exporter } = useStudio(slug);
  const src = v.src;
  const [speed, setSpeed] = useState(2);
  const [sound, setSound] = useState<'keep' | 'shift' | 'mute'>('keep');
  const realSound = src?.hasAudio ? sound : 'mute';
  const formats = useFormats(realSound !== 'mute');
  const plan = src ? (Math.abs(speed - 1) < 0.001 ? { problem: 'Pick a speed other than 1× to change the video.' } : { ...basePlan(src), speed, sound: realSound, suffix: `${String(Number(speed.toFixed(2))).replace('.', '_')}x` }) : null;
  return (
    <VideoBench label={name} v={v} hint="Pick a speed from a quarter to four times, then export." below={<ResultCard exporter={exporter} />}>
      {src && plan ? (
        <>
          <Preview src={src} player={player} speed={speed} keepPitch={sound === 'keep'} muted={realSound === 'mute'} live={liveCanvas(exporter)} />
          <ExportPanel src={src} plan={plan} exporter={exporter} formats={formats} extra={[['New length', `${clockText(src.duration / speed, true)} (was ${clockText(src.duration, true)})`]]}>
            <Field spec={{ kind: 'range', id: 'speed', label: 'Speed', min: 0.25, max: 4, step: 0.05, default: 2, suffix: '×' }} value={Number(speed.toFixed(2))} onChange={(n) => setSpeed(Number(n))} />
            <div className="mv-chips" role="group" aria-label="Common speeds">
              {PRESETS.map((p) => <button key={p} type="button" className="mv-chip" aria-pressed={Math.abs(p - speed) < 0.001} onClick={() => setSpeed(p)}>{x(p)}</button>)}
            </div>
            {src.hasAudio ? (
              <Field spec={{ kind: 'segmented', id: 'sound', label: 'Sound', default: 'keep', choices: [{ value: 'keep', label: 'Keep pitch' }, { value: 'shift', label: 'Change pitch' }, { value: 'mute', label: 'No sound' }] }}
                value={sound} onChange={(s) => setSound(s as typeof sound)} />
            ) : <p className="mv-note">This video has no sound track.</p>}
            <p className="mv-note">{sound === 'keep' ? 'Voices stay at their usual pitch while the pace changes.' : sound === 'shift' ? 'The pitch rises when faster and drops when slower, like a tape.' : 'The new file has no sound.'} Press Play to hear it first.</p>
          </ExportPanel>
        </>
      ) : null}
    </VideoBench>
  );
}
