import { useMemo, useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { rng, seg } from '@/engines/kit';
import { messageFor } from '@/engines/errors';
import { downloadBlob } from '@/lib/download';
import { useHandoff } from '@/lib/handoff';
import { baseName, formatBytes } from '@/lib/format';
import { carouselPlan, suggestedSlides, upscaleFactor } from '@/engines/more/lib/image-social';
import type { SaveType } from '@/engines/more/lib/image-social-draw';
import { FileBar, Group, Opt, Start, Studio, firstImage, useRecordOnce, useSource } from '@/engines/more/lib/image-social-ui';
import { CutView, TileCanvas, zipTiles, type Tile } from '@/engines/more/lib/image-social-split';
// Inlined, so these styles load only on this page, not on every tool page.
import css from './image-social.css?inline';

const S = {
  count: rng('count', 'Slides', 2, 10, 3),
  slide: seg('slide', 'Slide shape', 'square', [['square', 'Square'], ['portrait', 'Portrait 4:5']]),
  format: seg('format', 'Save as', 'jpg', [['jpg', 'JPG'], ['png', 'PNG']]),
};
const pad = (n: number) => String(n).padStart(2, '0');

export default function InstagramCarouselSplitter({ slug, name }: { slug: string; name: string }) {
  const [file, setFile] = useState<File | null>(null);
  const { src, error, loading } = useSource(file);
  const [count, setCount] = useState(3);
  const [slide, setSlide] = useState<'square' | 'portrait'>('square');
  const [format, setFormat] = useState<SaveType>('jpg');
  const [focus, setFocus] = useState({ fx: 0.5, fy: 0.5 });
  const [busy, setBusy] = useState<number | null>(null);
  const [notice, setNotice] = useState<{ tone: 'danger' | 'success'; text: string } | null>(null);
  const [suggested, setSuggested] = useState<number | null>(null);
  const record = useRecordOnce(slug);

  const open = (f: File | null) => { setFile(f); setNotice(null); setSuggested(null); setFocus({ fx: 0.5, fy: 0.5 }); if (f) setFormat(/png|webp|gif/i.test(f.type) ? 'png' : 'jpg'); };
  useHandoff((files) => open(firstImage(files)));
  // A new image starts with the number of slides its width suits.
  if (src && suggested === null) {
    const n = suggestedSlides(src.width, src.height, slide);
    setSuggested(n);
    setCount(n);
  }

  const plan = useMemo(() => (src ? carouselPlan(src.full.width, src.full.height, count, slide, focus.fy, focus.fx) : null), [src, count, slide, focus]);
  const base = file ? baseName(file.name) : 'image';
  const tiles: Tile[] = useMemo(() => (plan ? plan.slides.map((rect, i) => ({
    rect, w: plan.slideW, h: plan.slideH, name: `${base}-slide-${pad(i + 1)}.${format}`, label: `Slide ${i + 1}`,
  })) : []), [plan, base, format]);
  const soft = plan ? upscaleFactor(plan.slides[0], plan.slideW) : 1;
  const cut = plan && src ? 1 - (plan.crop.w * plan.crop.h) / (src.full.width * src.full.height) : 0;

  async function all() {
    if (!src) return;
    setBusy(0); setNotice(null);
    try {
      const zip = await zipTiles(src, tiles, format, setBusy);
      downloadBlob(zip, `${base}-carousel.zip`);
      record();
      setNotice({ tone: 'success', text: `${tiles.length} slides, ${formatBytes(zip.size)}. Add them to one post in order, slide 1 first.` });
    } catch (e) { setNotice({ tone: 'danger', text: messageFor(e).message }); }
    setBusy(null);
  }

  if (!file) return <><style>{css}</style><Start onFile={open} title="Drop a wide image to split into slides" hint="Makes 2 to 10 slides that join up as people swipe." error={error} /></>;

  const stage = (
    <>
      {src && plan ? (
        <CutView src={src} crop={plan.crop} cells={plan.slides} numbers={tiles.map((_, i) => i + 1)} fx={focus.fx} fy={focus.fy} onMove={(fx, fy) => setFocus({ fx, fy })}
          label={`Your image cut into ${count} slides.`} />
      ) : <div className="isx-view"><p className="isx-note">{loading ? 'Opening the image…' : ''}</p></div>}
      {error ? <Alert tone="danger" title="Could not open this file">{error}</Alert> : null}
      {src && plan ? (
        <>
          <p className="isx-caption">
            <span>{cut > 0.02 ? `${Math.round(cut * 100)}% of the picture is left out. Drag it to choose the part used.` : 'The whole picture is used.'}</span>
            {soft > 1.05 ? <span>Enlarged {soft.toFixed(1)}×, so slides may look soft.</span> : null}
          </p>
          <Group title="Preview" id="car-slides">
            <div className="isx-strip" tabIndex={0} role="list" aria-label="Slides in order">
              {tiles.map((t) => (
                <div key={t.name} className="isx-strip__slide" role="listitem">
                  <TileCanvas src={src} tile={t} width={160} label={t.label} />
                  <p>{t.label}</p>
                </div>
              ))}
            </div>
            <p className="isx-note">Each slide is {plan.slideW} × {plan.slideH} px.{count > 4 ? ' Scroll the row to see them all.' : ''}</p>
          </Group>
        </>
      ) : null}
    </>
  );

  const panel = (
    <>
      <Group title="Shape" id="car-shape">
        <Opt spec={S.count} value={count} set={setCount} />
        <Opt spec={S.slide} value={slide} set={(v) => setSlide(v as 'square' | 'portrait')} />
        {src ? <p className="isx-note">{suggestedSlides(src.width, src.height, slide)} slides suit this picture’s shape.</p> : null}
      </Group>
      <Group title="Download" id="car-save">
        <Opt spec={S.format} value={format} set={(v) => setFormat(v as SaveType)} />
        <Button variant="primary" size="lg" block icon="download" onClick={all} disabled={!src || busy !== null} aria-busy={busy !== null || undefined}>{busy !== null ? 'Working…' : 'Download all (ZIP)'}</Button>
        {busy !== null ? <div className="isx-progress" role="progressbar" aria-label="Making the slides" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(busy * 100)}><span style={{ width: `${Math.round(busy * 100)}%` }} /></div> : null}
        {notice ? <Alert tone={notice.tone} title={notice.tone === 'success' ? 'ZIP downloaded' : 'Could not finish'}>{notice.text}</Alert> : null}
        <p className="isx-note">Made on this device. Nothing is uploaded.</p>
      </Group>
    </>
  );

  return (
    <>
      <style>{css}</style>
      <Studio label={name} head={<FileBar file={file} src={src} onFile={open} />} stage={stage} panel={panel} />
    </>
  );
}
