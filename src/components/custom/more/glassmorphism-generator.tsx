import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { declBlock, declStyle, glassDecls, type Glass } from '@/engines/more/lib/design-css';
import { ColorInput, GenLayout, Group, Presets, Slider, Toggle, useRecordOnce } from '@/engines/more/lib/design-css-ui';

const BACKDROPS: Record<string, string> = {
  dusk: 'radial-gradient(circle at 20% 25%, #ff7e5f 0 18%, transparent 19%), radial-gradient(circle at 78% 70%, #7c4dff 0 22%, transparent 23%), linear-gradient(135deg, #ffb88c, #de6262 50%, #5b247a)',
  lagoon: 'radial-gradient(circle at 25% 70%, #00f5d4 0 20%, transparent 21%), radial-gradient(circle at 75% 25%, #fee440 0 14%, transparent 15%), linear-gradient(135deg, #00bbf9, #3a0ca3)',
  citrus: 'radial-gradient(circle at 70% 30%, #ff006e 0 16%, transparent 17%), radial-gradient(circle at 30% 75%, #3a86ff 0 20%, transparent 21%), linear-gradient(160deg, #ffbe0b, #fb5607)',
  night: 'radial-gradient(circle at 30% 30%, #4cc9f0 0 15%, transparent 16%), radial-gradient(circle at 72% 72%, #f72585 0 20%, transparent 21%), linear-gradient(135deg, #10002b, #3c096c)',
};
const IMAGE_TYPES = /^image\/(jpeg|png|webp|gif|avif|bmp|svg\+xml)$/;

export default function GlassmorphismGenerator({ slug, name }: { slug: string; name: string }) {
  const [g, setG] = useState<Glass>({ blur: 14, alpha: 22, saturate: 160, tint: '#ffffff', borderAlpha: 35, borderW: 1, radius: 20, shadow: true });
  const [backdrop, setBackdrop] = useState('dusk');
  const [photo, setPhoto] = useState<{ url: string; name: string } | null>(null);
  const [error, setError] = useState('');
  const [supported, setSupported] = useState(true);
  const file = useRef<HTMLInputElement>(null);
  const record = useRecordOnce(slug);
  const set = (patch: Partial<Glass>) => setG((x) => ({ ...x, ...patch }));

  useEffect(() => {
    setSupported(CSS.supports?.('backdrop-filter', 'blur(2px)') || CSS.supports?.('-webkit-backdrop-filter', 'blur(2px)'));
  }, []);
  // The photo stays in this tab's memory as an object URL; it is released when it changes or the tool closes.
  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo.url); }, [photo]);

  const open = (f: File | undefined) => {
    if (!f) return;
    if (!IMAGE_TYPES.test(f.type)) { setError('Choose a JPG, PNG, WebP, GIF, AVIF, BMP or SVG image.'); return; }
    setError('');
    setPhoto({ url: URL.createObjectURL(f), name: f.name });
    setBackdrop('photo');
  };
  const decls = glassDecls(g);
  const style = declStyle(decls);
  const code = declBlock('.glass', decls);
  const bg = backdrop === 'photo' && photo ? `center / cover no-repeat url("${photo.url}")` : BACKDROPS[backdrop] ?? BACKDROPS.dusk;

  return (
    <GenLayout
      name={name}
      code={code}
      onCopy={record}
      stageClass="dcss-glass-stage"
      stageStyle={{ background: bg }}
      preview={
        <div className="dcss-glass" data-testid="glass-card" style={style}>
          <strong>Frosted glass</strong>
          <span>The backdrop shows through, blurred.</span>
        </div>
      }
      previewNote={supported
        ? 'backdrop-filter works in current Chrome, Edge, Firefox and Safari. Older browsers show the panel without the blur.'
        : 'This browser does not support backdrop-filter, so the preview shows no blur. The CSS still works in browsers that do.'}
      controls={<>
        <Group title="Background">
          <Presets items={[['dusk', 'Dusk'], ['lagoon', 'Lagoon'], ['citrus', 'Citrus'], ['night', 'Night'], ...(photo ? [['photo', 'Your photo'] as [string, string]] : [])]} active={backdrop} onPick={setBackdrop} />
          <div className="dcss__actions">
            <Button size="sm" variant="secondary" icon="image" onClick={() => file.current?.click()}>{photo ? 'Open another photo' : 'Open a photo'}</Button>
            <input ref={file} type="file" accept="image/*" hidden data-testid="glass-file" onChange={(e) => { open(e.target.files?.[0]); e.target.value = ''; }} />
          </div>
          {error ? <p className="field__error" role="alert">{error}</p> : <p className="dcss__hint">Your photo stays on this device and is not part of the CSS.</p>}
        </Group>
        <Group title="Glass">
          <Slider label="Blur" value={g.blur} min={0} max={40} unit="px" onChange={(blur) => set({ blur })} />
          <Slider label="Transparency" value={100 - g.alpha} min={0} max={100} unit="%" onChange={(t) => set({ alpha: 100 - t })} hint="How much of the background shows through the tint." />
          <Slider label="Saturation" value={g.saturate} min={100} max={200} unit="%" onChange={(saturate) => set({ saturate })} />
          <ColorInput label="Tint" value={g.tint} onChange={(tint) => set({ tint })} />
        </Group>
        <Group title="Edge">
          <div className="dcss__stack">
            <Slider label="Border width" value={g.borderW} min={0} max={4} unit="px" onChange={(borderW) => set({ borderW })} />
            <Slider label="Border opacity" value={g.borderAlpha} min={0} max={100} unit="%" onChange={(borderAlpha) => set({ borderAlpha })} />
          </div>
          <Slider label="Corner radius" value={g.radius} min={0} max={48} unit="px" onChange={(radius) => set({ radius })} />
          <Toggle label="Soft shadow" checked={g.shadow} onChange={(shadow) => set({ shadow })} />
        </Group>
      </>}
    />
  );
}
