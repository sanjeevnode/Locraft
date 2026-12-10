import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { col, seg } from '@/engines/kit';
import { messageFor } from '@/engines/errors';
import { downloadBlob } from '@/lib/download';
import { useHandoff } from '@/lib/handoff';
import { baseName, formatBytes } from '@/lib/format';
import { PLATFORMS, SIZES_NOTE, SOCIAL_SIZES, aspectText, type SocialSize } from '@/engines/more/lib/image-social-sizes';
import { clamp, coverCrop } from '@/engines/more/lib/image-social';
import { blurredCover, canvasOf, drawContain, drawCover, encode, nextFrame, type SaveType } from '@/engines/more/lib/image-social-draw';
import { FileBar, Group, Opt, Start, Studio, firstImage, useRecordOnce, useSource, type Source } from '@/engines/more/lib/image-social-ui';
// Inlined, so these styles load only on this page, not on every tool page.
import css from './image-social.css?inline';

type Mode = 'fill' | 'fit';
interface Look { mode: Mode; backdrop: 'blur' | 'color'; color: string; fx: number; fy: number }
const DEFAULT_PICKS = ['ig-square', 'ig-portrait', 'ig-story', 'fb-post', 'x-post', 'li-post'];
const THUMB = 220;

const S = {
  mode: seg('mode', 'Shape', 'fill', [['fill', 'Crop to fill'], ['fit', 'Fit whole image']]),
  backdrop: seg('backdrop', 'Background', 'blur', [['blur', 'Blurred'], ['color', 'Colour']]),
  color: col('color', 'Background colour', '#ffffff'),
  format: seg('format', 'Save as', 'jpg', [['jpg', 'JPG'], ['png', 'PNG']]),
};

/** Draws one size from the source: filled around the focal point, or fitted on a blurred or plain background. */
function paint(ctx: CanvasRenderingContext2D, src: HTMLCanvasElement, W: number, H: number, look: Look) {
  const box = { x: 0, y: 0, w: W, h: H };
  if (look.mode === 'fill') { drawCover(ctx, src, box, look.fx, look.fy); return; }
  if (look.backdrop === 'blur') {
    ctx.drawImage(blurredCover(src, W, H), 0, 0, W, H);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.12)';
    ctx.fillRect(0, 0, W, H);
  } else { ctx.fillStyle = look.color; ctx.fillRect(0, 0, W, H); }
  drawContain(ctx, src, box);
}

function nameFor(file: File, s: SocialSize, type: SaveType) {
  return `${baseName(file.name)}-${s.id}-${s.width}x${s.height}.${type}`;
}

export default function SocialMediaImageResizer({ slug, name }: { slug: string; name: string }) {
  const [file, setFile] = useState<File | null>(null);
  const { src, error, loading } = useSource(file);
  const [picks, setPicks] = useState<string[]>(DEFAULT_PICKS);
  const [look, setLook] = useState<Look>({ mode: 'fill', backdrop: 'blur', color: '#ffffff', fx: 0.5, fy: 0.5 });
  const [format, setFormat] = useState<SaveType>('jpg');
  const [busy, setBusy] = useState<number | null>(null);
  const [notice, setNotice] = useState<{ tone: 'danger' | 'success'; text: string } | null>(null);
  const record = useRecordOnce(slug);
  const chosen = SOCIAL_SIZES.filter((s) => picks.includes(s.id));

  const open = (f: File | null) => {
    setFile(f); setNotice(null); setLook((l) => ({ ...l, fx: 0.5, fy: 0.5 }));
    if (f) setFormat(/png|webp|gif/i.test(f.type) ? 'png' : 'jpg');
  };
  useHandoff((files) => open(firstImage(files)));
  const toggle = (id: string, on: boolean) => setPicks((p) => (on ? [...p, id] : p.filter((x) => x !== id)));

  async function render(s: SocialSize, source: Source) {
    const { canvas, ctx } = canvasOf(s.width, s.height);
    paint(ctx, source.full, s.width, s.height, look);
    return { blob: await encode(canvas, format, 0.9), name: nameFor(file!, s, format) };
  }
  async function downloadOne(s: SocialSize) {
    if (!src || !file) return;
    try { const out = await render(s, src); downloadBlob(out.blob, out.name); record(); }
    catch (e) { setNotice({ tone: 'danger', text: messageFor(e).message }); }
  }
  async function downloadAll() {
    if (!src || !file || !chosen.length) return;
    setBusy(0); setNotice(null);
    try {
      const outs: { blob: Blob; name: string }[] = [];
      for (let i = 0; i < chosen.length; i++) {
        await nextFrame();
        outs.push(await render(chosen[i], src));
        setBusy((i + 1) / (chosen.length + 1));
      }
      const { zipFiles } = await import('@/engines/zip');
      const zip = await zipFiles(outs);
      downloadBlob(zip, `${baseName(file.name)}-social-sizes.zip`);
      record();
      setNotice({ tone: 'success', text: `${outs.length} images in one ZIP, ${formatBytes(zip.size)}. Made on this device.` });
    } catch (e) { setNotice({ tone: 'danger', text: messageFor(e).message }); }
    setBusy(null);
  }

  if (!file) return <><style>{css}</style><Start onFile={open} title="Drop an image to resize for social media" hint="Makes one copy for each size you choose. Your image stays on this device." error={error} /></>;

  const stage = (
    <>
      {src ? <FocalView src={src} look={look} setLook={setLook} /> : <div className="isx-view"><p className="isx-note">{loading ? 'Opening the image…' : ''}</p></div>}
      {error ? <Alert tone="danger" title="Could not open this file">{error}</Alert> : null}
      {src && src.reduced ? <p className="isx-note">This photo is very large, so a copy of up to 16 megapixels is used. Every social size is far smaller than that.</p> : null}
    </>
  );
  const below = src ? (
    chosen.length ? (
      <section className="isx-below" aria-labelledby="rs-results">
        <h2 className="isx-group__title" id="rs-results">{chosen.length} {chosen.length === 1 ? 'size' : 'sizes'}</h2>
        <ul className="isx-results">
          {chosen.map((s) => <ResultCard key={s.id} s={s} src={src} look={look} onDownload={() => downloadOne(s)} />)}
        </ul>
      </section>
    ) : <Alert tone="info" title="No sizes chosen">Pick one or more sizes in the list.</Alert>
  ) : null;

  const panel = (
    <>
      <Group title="Fit" id="rs-fit">
        <Opt spec={S.mode} value={look.mode} set={(v) => setLook((l) => ({ ...l, mode: v as Mode }))} />
        {look.mode === 'fit' ? (
          <>
            <Opt spec={S.backdrop} value={look.backdrop} set={(v) => setLook((l) => ({ ...l, backdrop: v as Look['backdrop'] }))} />
            {look.backdrop === 'color' ? <Opt spec={S.color} value={look.color} set={(v) => setLook((l) => ({ ...l, color: v }))} /> : null}
          </>
        ) : <p className="isx-note">Drag the point on the picture to keep that part in every crop.</p>}
      </Group>
      <Group title="Sizes" id="rs-sizes">
        <div className="isx-quick">
          <Button size="sm" onClick={() => setPicks(SOCIAL_SIZES.map((s) => s.id))}>All</Button>
          <Button size="sm" onClick={() => setPicks(SOCIAL_SIZES.filter((s) => s.platform === 'Instagram').map((s) => s.id))}>Instagram</Button>
          <Button size="sm" variant="ghost" onClick={() => setPicks([])}>None</Button>
        </div>
        <fieldset className="isx-checks">
          <legend className="lc-sr">Sizes to make</legend>
          {PLATFORMS.map((p) => (
            <div key={p} className="isx-platform" role="group" aria-label={p}>
              <span className="isx-platform__name" aria-hidden="true">{p}</span>
              {SOCIAL_SIZES.filter((s) => s.platform === p).map((s) => (
                <label key={s.id} className="isx-check">
                  <input type="checkbox" checked={picks.includes(s.id)} onChange={(e) => toggle(s.id, e.target.checked)} />
                  <span className="isx-check__text"><span>{s.use}</span><span className="isx-check__size">{s.width} × {s.height}</span></span>
                </label>
              ))}
            </div>
          ))}
        </fieldset>
        <p className="isx-note">{SIZES_NOTE}</p>
      </Group>
      <Group title="Download" id="rs-save">
        <Opt spec={S.format} value={format} set={(v) => setFormat(v as SaveType)} />
        <Button variant="primary" size="lg" block icon="download" onClick={downloadAll} disabled={!src || !chosen.length || busy !== null} aria-busy={busy !== null || undefined}>
          {busy !== null ? 'Working…' : `Download all (ZIP)`}
        </Button>
        {busy !== null ? <div className="isx-progress" role="progressbar" aria-label="Making the images" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(busy * 100)}><span style={{ width: `${Math.round(busy * 100)}%` }} /></div> : null}
        {notice ? <Alert tone={notice.tone} title={notice.tone === 'success' ? 'ZIP downloaded' : 'Could not finish'}>{notice.text}</Alert> : null}
        <p className="isx-note">{chosen.length} {chosen.length === 1 ? 'size' : 'sizes'} chosen. Each one also has its own Download.</p>
      </Group>
    </>
  );

  return (
    <>
      <style>{css}</style>
      <Studio label={name} head={<FileBar file={file} src={src} onFile={open} />} stage={stage} panel={panel} below={below} />
    </>
  );
}

/** The picture with its focal point, which can be dragged or moved with the arrow keys. */
function FocalView({ src, look, setLook }: { src: Source; look: Look; setLook: (f: (l: Look) => Look) => void }) {
  const stage = useRef<HTMLDivElement>(null);
  const holder = useRef<HTMLDivElement>(null);
  const dragging = useRef<number | null>(null);
  const W = src.preview.width, H = src.preview.height;
  useEffect(() => { const el = holder.current; if (el && el.firstChild !== src.preview) { src.preview.className = 'isx-canvas'; el.replaceChildren(src.preview); } }, [src]);
  const move = (e: PointerEvent) => {
    const r = stage.current!.getBoundingClientRect();
    setLook((l) => ({ ...l, fx: clamp((e.clientX - r.left) / r.width, 0, 1), fy: clamp((e.clientY - r.top) / r.height, 0, 1) }));
  };
  const key = (e: KeyboardEvent) => {
    const step = e.shiftKey ? 0.1 : 0.02;
    const d: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const m = d[e.key];
    if (!m) return;
    e.preventDefault();
    setLook((l) => ({ ...l, fx: clamp(l.fx + m[0], 0, 1), fy: clamp(l.fy + m[1], 0, 1) }));
  };
  const fill = look.mode === 'fill';
  return (
    <div className="isx-view">
      <div className="isx-frame" style={{ width: `min(100%, calc(48vh * ${(W / H).toFixed(4)}))` }}>
        <div ref={holder} role="img" aria-label="Your image" />
        {fill ? (
          <div ref={stage} className="isx-drag"
            onPointerDown={(e) => { if (e.button !== 0) return; dragging.current = e.pointerId; stage.current!.setPointerCapture(e.pointerId); move(e); }}
            onPointerMove={(e) => { if (dragging.current === e.pointerId) move(e); }}
            onPointerUp={() => { dragging.current = null; }} onPointerCancel={() => { dragging.current = null; }}>
            <button type="button" className="isx-focal" style={{ left: `${look.fx * 100}%`, top: `${look.fy * 100}%` }}
              aria-label={`Focal point, ${Math.round(look.fx * 100)}% across and ${Math.round(look.fy * 100)}% down. Arrow keys move it.`} onKeyDown={key} />
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** A small live preview of one size, with its own Download. */
function ResultCard({ s, src, look, onDownload }: { s: SocialSize; src: Source; look: Look; onDownload: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const k = Math.min(1, THUMB / Math.max(s.width, s.height));
  const tw = Math.max(1, Math.round(s.width * k)), th = Math.max(1, Math.round(s.height * k));
  useEffect(() => {
    const c = ref.current, ctx = c?.getContext('2d');
    if (!c || !ctx) return;
    ctx.imageSmoothingQuality = 'high';
    paint(ctx, src.preview, tw, th, look);
  }, [src, look, tw, th]);
  // A crop smaller than the size asked for is enlarged, and looks softer.
  const enlarge = useMemo(() => {
    if (look.mode === 'fill') return s.width / coverCrop(src.width, src.height, s.width, s.height).w;
    return Math.min(s.width / src.width, s.height / src.height);
  }, [s, src, look.mode]);
  return (
    <li className="isx-result">
      <div className="isx-result__pic"><canvas ref={ref} width={tw} height={th} role="img" aria-label={`${s.platform} ${s.use} preview`} /></div>
      <p className="isx-result__name">{s.platform} {s.use.toLowerCase()}</p>
      <p className="isx-result__meta">{s.width} × {s.height}, {aspectText(s.width, s.height)}{enlarge > 1.05 ? `, enlarged ${enlarge.toFixed(1)}×` : ''}</p>
      <Button size="sm" icon="download" onClick={onDownload} aria-label={`Download ${s.platform} ${s.use.toLowerCase()}`}>Download</Button>
    </li>
  );
}
