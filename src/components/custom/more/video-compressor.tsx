import { useEffect, useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Field } from '@/components/tool/Field';
import { formatBytes } from '@/lib/format';
import { bitrateForSize, estimateBytes, presetLabel, PRESETS, qualityBitrate, targetSize, type Quality } from '@/engines/more/lib/media-video';
import { basePlan, ExportPanel, liveCanvas, Preview, ResultCard, useFormats, useStudio, VideoBench } from '@/engines/more/lib/media-video-studio';

const AUDIO: Record<Quality, number> = { high: 128_000, medium: 96_000, low: 64_000, smallest: 48_000 };

/** Make a video file smaller: pick a quality or a target size, and optionally a smaller picture. */
export default function VideoCompressor({ slug, name }: { slug: string; name: string }) {
  const { v, player, exporter } = useStudio(slug);
  const src = v.src;
  const [aim, setAim] = useState<'quality' | 'size'>('quality');
  const [quality, setQuality] = useState<Quality>('medium');
  const [mb, setMb] = useState(10);
  const [res, setRes] = useState('keep');
  const [sound, setSound] = useState(true);
  // Half the original, to a tenth of a megabyte, as a starting point.
  useEffect(() => { if (src) setMb(Math.max(0.1, Math.round(src.file.size / 2 / 1e5) / 10)); }, [src]);
  const withAudio = Boolean(src?.hasAudio) && sound;
  const formats = useFormats(withAudio);
  if (!src) return <VideoBench label={name} v={v} hint="Pick a quality or a target size, then export a smaller copy." />;

  const short = Math.min(src.size.w, src.size.h);
  const out = res === 'keep' ? targetSize(src.size, { kind: 'keep' }) : targetSize(src.size, { kind: 'short', px: Number(res) });
  const audioBps = aim === 'size' ? (mb < 5 ? 64_000 : 96_000) : AUDIO[quality];
  const videoBps = aim === 'size' ? bitrateForSize(mb * 1e6, src.duration, withAudio ? audioBps : 0) : qualityBitrate(out, src.fps, quality);
  const est = estimateBytes(videoBps, withAudio ? audioBps : 0, src.duration);
  const saving = 1 - est / src.file.size;
  const plan = { ...basePlan(src), out, videoBps, audioBps, sound: withAudio ? 'keep' as const : 'mute' as const, suffix: 'compressed' };
  return (
    <VideoBench label={name} v={v} hint="Pick a quality or a target size, then export a smaller copy." below={<ResultCard exporter={exporter} />}>
      <Preview src={src} player={player} live={liveCanvas(exporter)} />
      <ExportPanel src={src} plan={plan} exporter={exporter} formats={formats} action="Compress video"
        extra={[['Original', formatBytes(src.file.size)], ['Change', saving > 0 ? `About ${Math.round(saving * 100)}% smaller` : 'Not smaller']]}>
        <Field spec={{ kind: 'segmented', id: 'aim', label: 'Aim for', default: 'quality', choices: [{ value: 'quality', label: 'A quality' }, { value: 'size', label: 'A file size' }] }} value={aim} onChange={(x) => setAim(x as typeof aim)} />
        {aim === 'quality' ? (
          <Field spec={{ kind: 'segmented', id: 'quality', label: 'Quality', default: 'medium', choices: [{ value: 'high', label: 'High' }, { value: 'medium', label: 'Medium' }, { value: 'low', label: 'Low' }, { value: 'smallest', label: 'Smallest' }] }}
            value={quality} onChange={(x) => setQuality(x as Quality)} />
        ) : (
          <Field spec={{ kind: 'number', id: 'mb', label: 'Target size', min: 0.1, max: 4000, step: 0.1, default: 10, suffix: 'MB' }} value={mb} onChange={(n) => setMb(Number(n))} />
        )}
        <Field spec={{ kind: 'select', id: 'res', label: 'Picture size', default: 'keep', choices: [{ value: 'keep', label: `Keep ${src.size.w} × ${src.size.h}` }, ...PRESETS.filter((p) => p < short).map((p) => ({ value: String(p), label: presetLabel(p) }))] }}
          value={res} onChange={(x) => setRes(String(x))} />
        {src.hasAudio ? <Field spec={{ kind: 'toggle', id: 'sound', label: 'Keep the sound', default: true }} value={sound} onChange={(x) => setSound(Boolean(x))} /> : null}
        <p className="mv-note">The size is an estimate: the browser's encoder usually lands within about a fifth of it. A smaller picture keeps more detail at the same size.</p>
        {aim === 'size' && est > mb * 1e6 * 1.1 ? <Alert tone="info">{`For a clip this long the smallest file the encoder makes is about ${formatBytes(est)}, so it lands above the target.`}</Alert> : null}
        {saving <= 0.05 ? <Alert tone="warning">This setting would not make the file smaller. Pick a lower quality, a smaller target or a smaller picture.</Alert> : null}
      </ExportPanel>
    </VideoBench>
  );
}
