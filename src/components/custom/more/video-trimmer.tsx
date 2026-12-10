import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { clamp, clockText } from '@/engines/more/lib/media-video';
import { basePlan, ExportPanel, liveCanvas, Preview, ResultCard, TimeField, Timeline, useFormats, useStudio, useThumbs, VideoBench } from '@/engines/more/lib/media-video-studio';

/** Keep one part of a clip: start and end on a timeline of thumbnails, play the part, export it. */
export default function VideoTrimmer({ slug, name }: { slug: string; name: string }) {
  const { v, player, exporter } = useStudio(slug);
  const src = v.src;
  const [range, setRange] = useState<[number, number]>([0, 0]);
  useEffect(() => { if (src) setRange([0, src.duration]); }, [src]);
  const thumbs = useThumbs(src);
  const formats = useFormats(Boolean(src?.hasAudio));
  const [start, end] = range;
  const dur = src?.duration ?? 0;
  const set = (a: number, b: number) => setRange([clamp(a, 0, dur), clamp(b, 0, dur)]);
  const plan = src ? (end - start < 0.1 ? { problem: 'The part to keep must be at least 0.1 seconds long.' } : { ...basePlan(src), start, end, suffix: 'trimmed' }) : null;
  return (
    <VideoBench label={name} v={v} hint="Choose the start and end, play the part, then export it." below={<ResultCard exporter={exporter} />}>
      {src && plan ? (
        <>
          <Preview src={src} player={player} live={liveCanvas(exporter)}
            timeline={<Timeline duration={dur} start={start} end={end} time={player.time} thumbs={thumbs} onChange={set} onSeek={player.seek} />} />
          <ExportPanel src={src} plan={plan} exporter={exporter} formats={formats} action="Export the part">
            <div className="mv-grid2">
              <TimeField id="mv-start" label="Start" value={start} onChange={(t) => set(Math.min(t, end - 0.1), end)} />
              <TimeField id="mv-end" label="End" value={end} onChange={(t) => set(start, Math.max(t, start + 0.1))} />
            </div>
            <div className="mv-row">
              <Button size="sm" variant="secondary" onClick={() => set(Math.min(player.time, end - 0.1), end)}>Start here</Button>
              <Button size="sm" variant="secondary" onClick={() => set(start, Math.max(player.time, start + 0.1))}>End here</Button>
              <Button size="sm" variant="secondary" icon="play" onClick={() => player.playRange(start, end)}>Play the part</Button>
            </div>
            <p className="mv-note">Keeps <b>{clockText(end - start, true)}</b> of {clockText(dur, true)}. Drag the handles, or select one and use the arrow keys (Shift moves a second).</p>
          </ExportPanel>
        </>
      ) : null}
    </VideoBench>
  );
}
