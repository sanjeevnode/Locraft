import { useMemo, useRef, useState, type CSSProperties } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { area, col, rng, seg, sel } from '@/engines/kit';
import { messageFor } from '@/engines/errors';
import { downloadBlob } from '@/lib/download';
import { useHandoff } from '@/lib/handoff';
import { SOCIAL_SIZES, SIZES_NOTE, aspectText, sizeById, sizeLabel } from '@/engines/more/lib/image-social-sizes';
import { slugName } from '@/engines/more/lib/image-social';
import { FONT_CHOICES, canvasOf, encode, nextFrame, type SaveType } from '@/engines/more/lib/image-social-draw';
import { LAYOUTS, LAYOUT_ALIGN, drawSocial, type Design, type Layout } from '@/engines/more/lib/image-social-compose';
import { Group, ImagePick, Opt, Studio, firstImage, useDraw, useFonts, useRecordOnce, useSource } from '@/engines/more/lib/image-social-ui';
// Inlined, so these styles load only on this page, not on every tool page.
import css from './image-social.css?inline';

const SIZE_CHOICES = SOCIAL_SIZES.map((s): [string, string] => [s.id, `${sizeLabel(s)} (${s.width} × ${s.height})`]);
const PREVIEW_SIDE = 1200;

const START: Design = {
  layout: 'middle', bg: 'gradient', color1: '#1f3a5f', color2: '#c2603a', angle: '135', fit: 'fill', dim: 35,
  headline: 'Big news this spring', subtitle: 'Our new shop opens on 14 March. Come and say hello.',
  headFont: 'display', subFont: 'sans', headSize: 9, subSize: 3.6, color: '#ffffff', align: 'center', logoSize: 9,
};

const S = {
  size: sel('size', 'Size', 'ig-square', SIZE_CHOICES),
  layout: seg('layout', 'Layout', 'middle', LAYOUTS),
  bg: seg('bg', 'Fill with', 'gradient', [['color', 'Colour'], ['gradient', 'Gradient'], ['photo', 'Photo']]),
  color1: col('color1', 'Colour', START.color1),
  color1g: col('color1', 'From', START.color1),
  color2: col('color2', 'To', START.color2),
  color2s: col('color2', 'Second colour', START.color2),
  angle: seg('angle', 'Direction', '135', [['135', 'Diagonal'], ['90', 'Down'], ['0', 'Across']]),
  fit: seg('fit', 'Photo', 'fill', [['fill', 'Fill'], ['fit', 'Fit']]),
  dim: rng('dim', 'Darken photo', 0, 80, 35, '%', 5),
  headline: area('headline', 'Headline', START.headline, 'Your headline', 2),
  subtitle: area('subtitle', 'Subtitle', START.subtitle, 'Optional', 2),
  headFont: sel('headFont', 'Headline font', 'display', FONT_CHOICES),
  subFont: sel('subFont', 'Subtitle font', 'sans', FONT_CHOICES),
  headSize: rng('headSize', 'Headline size', 3, 16, 9, '', 0.5),
  subSize: rng('subSize', 'Subtitle size', 1.5, 8, 3.6, '', 0.1),
  color: col('color', 'Text colour', START.color),
  align: seg('align', 'Alignment', 'center', [['left', 'Left'], ['center', 'Centre'], ['right', 'Right']]),
  logoSize: rng('logoSize', 'Logo size', 4, 24, 9, '', 0.5),
  format: seg('format', 'Save as', 'png', [['png', 'PNG'], ['jpg', 'JPG']]),
};

export default function SocialImageMaker({ slug, name }: { slug: string; name: string }) {
  const [d, setD] = useState<Design>(START);
  const [sizeId, setSizeId] = useState('ig-square');
  const [format, setFormat] = useState<SaveType>('png');
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const photo = useSource(photoFile);
  const logo = useSource(logoFile);
  const fonts = useFonts([800]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shrunk, setShrunk] = useState(false);
  const view = useRef<HTMLCanvasElement>(null);
  const record = useRecordOnce(slug);
  const size = sizeById(sizeId) ?? SOCIAL_SIZES[0];
  const W = size.width, H = size.height;
  const p = Math.min(1, PREVIEW_SIDE / Math.max(W, H));

  const set = <K extends keyof Design>(k: K) => (v: Design[K]) => setD((cur) => ({ ...cur, [k]: v }));
  const setLayout = (l: Layout) => setD((cur) => ({ ...cur, layout: l, align: LAYOUT_ALIGN[l] }));
  const openPhoto = (f: File | null) => { setPhotoFile(f); if (f) setD((cur) => ({ ...cur, bg: 'photo' })); };
  // Opened from the home page or another tool with a picture: it becomes the background.
  useHandoff((files) => { const f = firstImage(files); if (f) openPhoto(f); });

  useDraw(view, (c) => {
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.setTransform(p, 0, 0, p, 0, 0);
    const r = drawSocial(ctx, W, H, d, { photo: photo.src?.preview ?? null, logo: logo.src?.preview ?? null });
    setShrunk(r.shrunk);
  }, [d, W, H, p, photo.src, logo.src, fonts]);

  async function download() {
    setBusy(true); setError(null);
    try {
      await nextFrame();
      const { canvas, ctx } = canvasOf(W, H);
      drawSocial(ctx, W, H, d, { photo: photo.src?.full ?? null, logo: logo.src?.full ?? null });
      const blob = await encode(canvas, format);
      downloadBlob(blob, `${slugName(d.headline, 'social-image')}-${W}x${H}.${format}`);
      record();
    } catch (e) { setError(messageFor(e).message); }
    setBusy(false);
  }

  const frame = useMemo<CSSProperties>(() => ({ width: `min(100%, calc(62vh * ${(W / H).toFixed(4)}))` }), [W, H]);

  const stage = (
    <>
      <div className="isx-view">
        <div className="isx-frame" style={frame}>
          <canvas ref={view} className="isx-canvas" width={Math.round(W * p)} height={Math.round(H * p)} role="img"
            aria-label={`Preview, ${W} by ${H} pixels: ${d.headline || 'no headline'}`} />
        </div>
      </div>
      <p className="isx-caption"><span><b>{sizeLabel(size)}</b>, {W} × {H} px, {aspectText(W, H)}</span><span>{size.notes}</span></p>
      {shrunk ? <p className="isx-note">The text was made smaller so it fits. Shorten it or lower the size to control it yourself.</p> : null}
      {photo.error ? <Alert tone="danger" title="Could not open the photo">{photo.error}</Alert> : null}
      {logo.error ? <Alert tone="danger" title="Could not open the logo">{logo.error}</Alert> : null}
    </>
  );

  const panel = (
    <>
      <Group title="Size and layout" id="sim-size">
        <Opt spec={S.size} value={sizeId} set={setSizeId} />
        <Opt spec={S.layout} value={d.layout} set={(v) => setLayout(v as Layout)} />
      </Group>
      <Group title="Background" id="sim-bg">
        <Opt spec={S.bg} value={d.bg} set={(v) => set('bg')(v as Design['bg'])} />
        {d.bg === 'photo' ? (
          <>
            <ImagePick label="Background photo" id="sim-photo" file={photoFile} onFile={openPhoto} />
            {photoFile ? (
              <>
                <Opt spec={S.fit} value={d.fit} set={(v) => set('fit')(v as Design['fit'])} />
                <Opt spec={S.dim} value={d.dim} set={set('dim')} />
                {d.layout === 'split' || d.fit === 'fit' ? (
                  <div className="isx-pair">
                    {d.layout === 'split' ? <Opt spec={{ ...S.color1, label: 'Panel colour' }} value={d.color1} set={set('color1')} /> : null}
                    {d.fit === 'fit' ? <Opt spec={{ ...S.color2s, label: 'Behind photo' }} value={d.color2} set={set('color2')} /> : null}
                  </div>
                ) : null}
              </>
            ) : <p className="isx-note">Until you open a photo, the gradient is shown.</p>}
          </>
        ) : d.bg === 'gradient' ? (
          <>
            <div className="isx-pair">
              <Opt spec={S.color1g} value={d.color1} set={set('color1')} />
              <Opt spec={S.color2} value={d.color2} set={set('color2')} />
            </div>
            <Opt spec={S.angle} value={d.angle} set={set('angle')} />
          </>
        ) : (
          <div className="isx-pair">
            <Opt spec={S.color1} value={d.color1} set={set('color1')} />
            {d.layout === 'split' ? <Opt spec={S.color2s} value={d.color2} set={set('color2')} /> : null}
          </div>
        )}
      </Group>
      <Group title="Text" id="sim-text">
        <Opt spec={S.headline} value={d.headline} set={set('headline')} />
        <Opt spec={S.subtitle} value={d.subtitle} set={set('subtitle')} />
        <Opt spec={S.headFont} value={d.headFont} set={(v) => set('headFont')(v as Design['headFont'])} />
        <Opt spec={S.headSize} value={d.headSize} set={set('headSize')} />
        <Opt spec={S.subFont} value={d.subFont} set={(v) => set('subFont')(v as Design['subFont'])} />
        <Opt spec={S.subSize} value={d.subSize} set={set('subSize')} />
        <Opt spec={S.color} value={d.color} set={set('color')} />
        <Opt spec={S.align} value={d.align} set={(v) => set('align')(v as Design['align'])} />
      </Group>
      <Group title="Logo" id="sim-logo">
        <ImagePick label="Logo image" id="sim-logo-file" file={logoFile} onFile={setLogoFile} />
        {logoFile ? <Opt spec={S.logoSize} value={d.logoSize} set={set('logoSize')} /> : <p className="isx-note">Optional. A PNG with a see-through background works best.</p>}
      </Group>
      <Group title="Download" id="sim-save">
        <Opt spec={S.format} value={format} set={(v) => setFormat(v as SaveType)} />
        <div className="isx-actions">
          <Button variant="primary" size="lg" block icon="download" onClick={download} disabled={busy} aria-busy={busy || undefined}>{busy ? 'Working…' : 'Download'}</Button>
          {error ? <Alert tone="danger" title="Could not save the image">{error}</Alert> : null}
        </div>
        <p className="isx-note">Made on this device. {SIZES_NOTE}</p>
      </Group>
    </>
  );

  return (
    <>
      <style>{css}</style>
      <Studio label={name} stage={stage} panel={panel} />
    </>
  );
}
