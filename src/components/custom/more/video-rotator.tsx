import { useState } from 'react';
import { Field } from '@/components/tool/Field';
import { turned, type Turn } from '@/engines/more/lib/media-video';
import { basePlan, ExportPanel, liveCanvas, Preview, ResultCard, useFormats, useStudio, VideoBench } from '@/engines/more/lib/media-video-studio';

/** Turn a video a quarter, half or three quarters, or flip it. */
export default function VideoRotator({ slug, name }: { slug: string; name: string }) {
  const { v, player, exporter } = useStudio(slug);
  const src = v.src;
  const [turn, setTurn] = useState<Turn>(90);
  const [flipH, setFlipH] = useState(false);
  const [flipV, setFlipV] = useState(false);
  const formats = useFormats(Boolean(src?.hasAudio));
  const base = src ? basePlan(src) : null;
  const plan = src && base
    ? (turn === 0 && !flipH && !flipV ? { problem: 'Choose a turn or a flip first.' } : { ...base, turn, flipH, flipV, out: turned(base.out, turn), suffix: turn ? `rotated-${turn}` : 'flipped' })
    : null;
  return (
    <VideoBench label={name} v={v} hint="Turn it a quarter or half way, or flip it, then export." below={<ResultCard exporter={exporter} />}>
      {src && plan ? (
        <>
          <Preview src={src} player={player} turn={turn} flipH={flipH} flipV={flipV} live={liveCanvas(exporter)} />
          <ExportPanel src={src} plan={plan} exporter={exporter} formats={formats}>
            <Field spec={{ kind: 'segmented', id: 'turn', label: 'Rotate', default: '90', choices: [{ value: '0', label: 'None' }, { value: '90', label: '90° right' }, { value: '180', label: '180°' }, { value: '270', label: '90° left' }] }}
              value={String(turn)} onChange={(x) => setTurn(Number(x) as Turn)} />
            <Field spec={{ kind: 'toggle', id: 'flipH', label: 'Flip left to right', default: false }} value={flipH} onChange={(x) => setFlipH(Boolean(x))} />
            <Field spec={{ kind: 'toggle', id: 'flipV', label: 'Flip upside down', default: false }} value={flipV} onChange={(x) => setFlipV(Boolean(x))} />
            <p className="mv-note">The turn is drawn into the picture, so every player shows it the same way.</p>
          </ExportPanel>
        </>
      ) : null}
    </VideoBench>
  );
}
