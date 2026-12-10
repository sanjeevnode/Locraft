import { useState } from 'react';
import { Field } from '@/components/tool/Field';
import { keepBitrate, presetLabel, PRESETS, qualityBitrate, targetSize, type Container, type Quality } from '@/engines/more/lib/media-video';
import { basePlan, ExportPanel, liveCanvas, Preview, ResultCard, useFormats, useStudio, VideoBench } from '@/engines/more/lib/media-video-studio';

/** Save a video as WebM or MP4 (whichever this browser can record), keeping or changing its size and quality. */
export default function VideoConverter({ slug, name }: { slug: string; name: string }) {
  const { v, player, exporter } = useStudio(slug);
  const src = v.src;
  const [res, setRes] = useState('keep');
  const [quality, setQuality] = useState<'keep' | Quality>('keep');
  const formats = useFormats(Boolean(src?.hasAudio));
  if (!src) return <VideoBench label={name} v={v} hint="Choose WebM or MP4, then export a copy in that format." />;

  const out = res === 'keep' ? targetSize(src.size, { kind: 'keep' }) : targetSize(src.size, { kind: 'short', px: Number(res) });
  const videoBps = quality === 'keep' ? keepBitrate(src.size, out, src.fps, src.videoBps) : qualityBitrate(out, src.fps, quality);
  // Same format as the file: add "converted" so the copy does not take the original's name.
  const sameExt = new RegExp(`\\.${formats.choice?.ext ?? 'none'}$`, 'i').test(src.file.name);
  const plan = { ...basePlan(src), out, videoBps, suffix: sameExt ? 'converted' : '' };
  const short = Math.min(src.size.w, src.size.h);
  const all: Container[] = ['mp4', 'webm'];
  const missing = all.filter((c) => !formats.choices.some((f) => f.id === c));
  const from = src.info?.container ?? 'video';
  return (
    <VideoBench label={name} v={v} hint="Choose WebM or MP4, then export a copy in that format." below={<ResultCard exporter={exporter} />}>
      <Preview src={src} player={player} live={liveCanvas(exporter)} />
      <ExportPanel src={src} plan={plan} exporter={exporter} formats={formats} pickFormat={false} action="Convert video" extra={[['From', from]]}>
        {formats.choices.length ? (
          <Field spec={{ kind: 'segmented', id: 'to', label: 'Convert to', default: formats.choices[0].id, choices: formats.choices.map((c) => ({ value: c.id, label: c.label })) }}
            value={formats.format} onChange={(x) => formats.setFormat(x as Container)} />
        ) : null}
        {missing.length && formats.choices.length ? <p className="mv-note">{missing.map((m) => m.toUpperCase().replace('WEBM', 'WebM')).join(' and ')} output is not available in this browser.</p> : null}
        <Field spec={{ kind: 'select', id: 'res', label: 'Picture size', default: 'keep', choices: [{ value: 'keep', label: `Keep ${src.size.w} × ${src.size.h}` }, ...PRESETS.filter((p) => p < short).map((p) => ({ value: String(p), label: presetLabel(p) }))] }}
          value={res} onChange={(x) => setRes(String(x))} />
        <Field spec={{ kind: 'select', id: 'quality', label: 'Quality', default: 'keep', choices: [{ value: 'keep', label: 'Like the original' }, { value: 'high', label: 'High' }, { value: 'medium', label: 'Medium' }, { value: 'low', label: 'Low' }] }}
          value={quality} onChange={(x) => setQuality(x as typeof quality)} />
        <p className="mv-note">WebM plays in every current browser. MP4 suits phones, editors and older players. The picture is encoded again in the new format.</p>
      </ExportPanel>
    </VideoBench>
  );
}
