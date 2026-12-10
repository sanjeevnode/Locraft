import { useEffect, useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Field } from '@/components/tool/Field';
import { keepBitrate, presetLabel, PRESETS, targetSize, type SizeTarget } from '@/engines/more/lib/media-video';
import { basePlan, ExportPanel, liveCanvas, Preview, ResultCard, useFormats, useStudio, VideoBench } from '@/engines/more/lib/media-video-studio';

/** Make a video smaller or larger, by a preset such as 720p or by width or height, keeping its shape. */
export default function VideoResizer({ slug, name }: { slug: string; name: string }) {
  const { v, player, exporter } = useStudio(slug);
  const src = v.src;
  const [by, setBy] = useState<'preset' | 'width' | 'height'>('preset');
  const [preset, setPreset] = useState('720');
  const [width, setWidth] = useState(1280);
  const [height, setHeight] = useState(720);
  useEffect(() => {
    if (!src) return;
    const short = Math.min(src.size.w, src.size.h);
    setPreset(String(PRESETS.find((p) => p < short) ?? 360));
    setWidth(src.size.w); setHeight(src.size.h);
  }, [src]);
  const formats = useFormats(Boolean(src?.hasAudio));
  const target: SizeTarget = by === 'preset' ? { kind: 'short', px: Number(preset) } : by === 'width' ? { kind: 'width', px: width } : { kind: 'height', px: height };
  const out = src ? targetSize(src.size, target) : { w: 0, h: 0 };
  const bigger = src ? out.w * out.h > src.size.w * src.size.h : false;
  const same = src ? out.w === src.size.w && out.h === src.size.h : false;
  const plan = src ? { ...basePlan(src), out, videoBps: keepBitrate(src.size, out, src.fps, src.videoBps), suffix: by === 'preset' ? `${preset}p` : `${out.w}x${out.h}` } : null;
  return (
    <VideoBench label={name} v={v} hint="Choose a size such as 720p, or a width or height, then export." below={<ResultCard exporter={exporter} />}>
      {src && plan ? (
        <>
          <Preview src={src} player={player} live={liveCanvas(exporter)} />
          <ExportPanel src={src} plan={plan} exporter={exporter} formats={formats} extra={[['Now', `${src.size.w} × ${src.size.h}`]]}>
            <Field spec={{ kind: 'segmented', id: 'by', label: 'Resize by', default: 'preset', choices: [{ value: 'preset', label: 'Preset' }, { value: 'width', label: 'Width' }, { value: 'height', label: 'Height' }] }}
              value={by} onChange={(x) => setBy(x as typeof by)} />
            {by === 'preset' ? (
              <Field spec={{ kind: 'select', id: 'preset', label: 'Size', default: '720', choices: PRESETS.map((p) => ({ value: String(p), label: presetLabel(p) })) }} value={preset} onChange={(x) => setPreset(String(x))} />
            ) : by === 'width' ? (
              <Field spec={{ kind: 'number', id: 'width', label: 'Width', min: 16, max: 3840, default: 1280, suffix: 'px' }} value={width} onChange={(n) => setWidth(Number(n))} />
            ) : (
              <Field spec={{ kind: 'number', id: 'height', label: 'Height', min: 16, max: 3840, default: 720, suffix: 'px' }} value={height} onChange={(n) => setHeight(Number(n))} />
            )}
            <p className="mv-note">The shape is kept. Presets set the shorter side, so 720p makes a tall phone video 720 pixels wide. Sizes are rounded to even numbers and kept within 4K.</p>
            {bigger ? <Alert tone="warning">This makes the video larger than the original. It will not add detail, and the file grows.</Alert> : null}
            {same ? <Alert tone="info">This is the size the video already has.</Alert> : null}
          </ExportPanel>
        </>
      ) : null}
    </VideoBench>
  );
}
