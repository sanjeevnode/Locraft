import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { ResultPreview } from '@/components/tool/ResultPreview';
import { ContinueWith } from '@/components/tool/ContinueWith';
import { col, num, sel, seg, tog, rng, type OptionSpec, type Options, defaultOptions } from '@/engines/kit';
import { ACCEPT } from '@/engines/kit';
import { messageFor } from '@/engines/errors';
import { downloadBlob } from '@/lib/download';
import { recordUse } from '@/lib/history';
import { countRun } from '@/lib/stats';
import { useHandoff } from '@/lib/handoff';
import { baseName, formatBytes } from '@/lib/format';
import { CanvasView, ErrorNote, FileName, Workbench, useImageCanvas } from './shared';

type Rect = { x: number; y: number; w: number; h: number };
type Handle = 'move' | 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';
const MIN = 16;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Resizes a crop box from one handle, keeping the aspect ratio and the image bounds. */
export function resizeRect(r: Rect, handle: Handle, dx: number, dy: number, aspect: number | null, W: number, H: number): Rect {
  if (handle === 'move') return { ...r, x: clamp(r.x + dx, 0, W - r.w), y: clamp(r.y + dy, 0, H - r.h) };
  const hasE = handle.includes('e'), hasW = handle.includes('w'), hasN = handle.includes('n'), hasS = handle.includes('s');
  const right = r.x + r.w, bottom = r.y + r.h;
  let l = r.x, t = r.y, rr = right, b = bottom;
  if (hasW) l = clamp(r.x + dx, 0, right - MIN);
  if (hasE) rr = clamp(right + dx, r.x + MIN, W);
  if (hasN) t = clamp(r.y + dy, 0, bottom - MIN);
  if (hasS) b = clamp(bottom + dy, r.y + MIN, H);
  if (!aspect) return { x: l, y: t, w: rr - l, h: b - t };
  let w = rr - l, h = b - t;
  if ((hasE || hasW) && (hasN || hasS)) { if (w / h > aspect) w = h * aspect; else h = w / aspect; }
  else if (hasE || hasW) h = w / aspect;
  else w = h * aspect;
  const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
  const availW = hasW ? right : hasE ? W - r.x : 2 * Math.min(cx, W - cx);
  const availH = hasN ? bottom : hasS ? H - r.y : 2 * Math.min(cy, H - cy);
  const f = Math.min(1, availW / w, availH / h);
  w *= f; h *= f;
  const x = hasW ? right - w : hasE ? r.x : cx - w / 2;
  const y = hasN ? bottom - h : hasS ? r.y : cy - h / 2;
  return { x, y, w, h };
}

/** The largest centred box of an aspect ratio that fits, at `fill` of the image. */
export function centeredRect(W: number, H: number, aspect: number | null, fill = 0.8): Rect {
  if (!aspect) return { x: (W * (1 - fill)) / 2, y: (H * (1 - fill)) / 2, w: W * fill, h: H * fill };
  let w = W * fill, h = w / aspect;
  if (h > H * fill) { h = H * fill; w = h * aspect; }
  return { x: (W - w) / 2, y: (H - h) / 2, w, h };
}

// Passport and visa photo sizes (width × height in mm). `short` is the tool button's name.
const PHOTO_SIZES: Record<string, { w: number; h: number; short: string; label: string }> = {
  us: { w: 51, h: 51, short: 'US', label: 'US passport or visa, 2 × 2 in' },
  in: { w: 35, h: 45, short: 'India', label: 'India passport, 35 × 45 mm' },
  'in-visa': { w: 51, h: 51, short: 'India visa', label: 'India visa or OCI, 51 × 51 mm' },
  uk: { w: 35, h: 45, short: 'UK', label: 'UK passport, 35 × 45 mm' },
  eu: { w: 35, h: 45, short: 'Schengen', label: 'Schengen and EU, 35 × 45 mm' },
  au: { w: 35, h: 45, short: 'Australia', label: 'Australia, 35 × 45 mm' },
  ca: { w: 50, h: 70, short: 'Canada', label: 'Canada, 50 × 70 mm' },
  cn: { w: 33, h: 48, short: 'China visa', label: 'China visa, 33 × 48 mm' },
  jp: { w: 35, h: 45, short: 'Japan', label: 'Japan, 35 × 45 mm' },
  custom: { w: 35, h: 45, short: 'Custom', label: 'Custom size' },
};

const RATIOS: [string, string][] = [['free', 'Free'], ['1:1', '1:1'], ['4:3', '4:3'], ['3:2', '3:2'], ['16:9', '16:9'], ['4:5', '4:5'], ['9:16', '9:16'], ['3:4', '3:4']];
const SHAPES: [string, string][] = [['circle', 'Circle'], ['rounded', 'Rounded'], ['square', 'Square']];
const FORMATS: [string, string][] = [['same', 'Original'], ['image/jpeg', 'JPG'], ['image/png', 'PNG'], ['image/webp', 'WebP']];
const PX: [string, string][] = [['256', '256'], ['512', '512'], ['1024', '1024'], ['2048', '2048']];

type Mode = 'image-cropper' | 'passport-photo-maker' | 'profile-picture-maker';

const OPTIONS: Record<Mode, OptionSpec[]> = {
  'image-cropper': [
    sel('ratio', 'Aspect ratio', 'free', RATIOS),
    seg('format', 'Save as', 'same', FORMATS),
  ],
  'passport-photo-maker': [
    sel('size', 'Photo size', 'us', Object.entries(PHOTO_SIZES).map(([k, v]) => [k, v.label])),
    num('cw', 'Width', 20, 100, 35, 'mm', (o) => o.size === 'custom'),
    num('ch', 'Height', 20, 100, 45, 'mm', (o) => o.size === 'custom'),
    tog('replace', 'Replace the background', false),
    col('bg', 'Background colour', '#ffffff', (o) => Boolean(o.replace)),
    rng('tolerance', 'Background tolerance', 1, 100, 25, '', 1, (o) => Boolean(o.replace)),
    tog('sheet', 'Also make a 6 × 4 in print sheet', true),
  ],
  'profile-picture-maker': [
    seg('shape', 'Shape', 'circle', SHAPES),
    seg('px', 'Size', '512', PX),
    tog('ring', 'Add a ring', false),
    col('ringColor', 'Ring colour', '#b6a4d6', (o) => Boolean(o.ring)),
    tog('fill', 'Fill the corners with a colour', false, (o) => o.shape !== 'square'),
    col('fillColor', 'Corner colour', '#ffffff', (o) => Boolean(o.fill) && o.shape !== 'square'),
  ],
};

function photoSize(o: Options) {
  return o.size === 'custom' ? { w: Number(o.cw), h: Number(o.ch) } : PHOTO_SIZES[String(o.size)];
}

function aspectFor(mode: Mode, o: Options): number | null {
  if (mode === 'profile-picture-maker') return 1;
  if (mode === 'passport-photo-maker') {
    const s = photoSize(o);
    return s.w / s.h;
  }
  if (o.ratio === 'free') return null;
  const [a, b] = String(o.ratio).split(':').map(Number);
  return a / b;
}

async function render(mode: Mode, src: HTMLCanvasElement, r: Rect, o: Options, file: File): Promise<{ blob: Blob; name: string }[]> {
  const { makeCanvas, encodeCanvas, sameFormat } = await import('@/engines/image');
  const x = Math.round(r.x), y = Math.round(r.y), w = Math.max(1, Math.round(r.w)), h = Math.max(1, Math.round(r.h));
  if (mode === 'image-cropper') {
    const type = o.format === 'same' ? sameFormat(file) : (o.format as 'image/jpeg');
    const { canvas, ctx } = makeCanvas(w, h);
    if (type === 'image/jpeg') { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); }
    ctx.drawImage(src, x, y, w, h, 0, 0, w, h);
    const ext = type === 'image/jpeg' ? 'jpg' : type === 'image/png' ? 'png' : 'webp';
    return [{ blob: await encodeCanvas(canvas, type, 0.92), name: `${baseName(file.name)}-cropped.${ext}` }];
  }
  if (mode === 'profile-picture-maker') {
    const size = Number(o.px);
    const { canvas, ctx } = makeCanvas(size, size);
    const ring = o.ring ? Math.round(size * 0.035) : 0;
    const path = new Path2D();
    if (o.shape === 'circle') path.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
    else if (o.shape === 'rounded') path.roundRect(0, 0, size, size, size * 0.18);
    else path.rect(0, 0, size, size);
    if (o.fill && o.shape !== 'square') { ctx.fillStyle = String(o.fillColor); ctx.fillRect(0, 0, size, size); }
    ctx.save();
    ctx.clip(path);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(src, x, y, w, h, 0, 0, size, size);
    ctx.restore();
    if (ring) {
      ctx.save();
      ctx.clip(path);
      ctx.lineWidth = ring * 2;
      ctx.strokeStyle = String(o.ringColor);
      ctx.stroke(path);
      ctx.restore();
    }
    return [{ blob: await encodeCanvas(canvas, 'image/png'), name: `${baseName(file.name)}-profile.png` }];
  }
  // Passport: 300 DPI print size, optional background swap, optional 6 × 4 in sheet.
  const size = photoSize(o);
  const pw = Math.round((size.w / 25.4) * 300), ph = Math.round((size.h / 25.4) * 300);
  const photo = makeCanvas(pw, ph);
  photo.ctx.imageSmoothingQuality = 'high';
  photo.ctx.drawImage(src, x, y, w, h, 0, 0, pw, ph);
  if (o.replace) {
    const px = await import('@/engines/pixels');
    const data = photo.ctx.getImageData(0, 0, pw, ph);
    const { alpha, color } = px.backgroundMask(data, { tolerance: Number(o.tolerance), softness: 30, mode: 'edges' });
    px.applyMask(data, px.featherMask(alpha, pw, ph, 1), color);
    const fg = makeCanvas(pw, ph);
    fg.ctx.putImageData(data, 0, 0);
    photo.ctx.fillStyle = String(o.bg);
    photo.ctx.fillRect(0, 0, pw, ph);
    photo.ctx.drawImage(fg.canvas, 0, 0);
  }
  const out = [{ blob: await encodeCanvas(photo.canvas, 'image/jpeg', 0.95), name: `passport-photo-${size.w}x${size.h}mm.jpg` }];
  if (o.sheet) {
    const SW = 1800, SH = 1200, gap = 24;
    const sheet = makeCanvas(SW, SH);
    sheet.ctx.fillStyle = '#fff';
    sheet.ctx.fillRect(0, 0, SW, SH);
    const cols = Math.max(1, Math.floor((SW - gap) / (pw + gap)));
    const rows = Math.max(1, Math.floor((SH - gap) / (ph + gap)));
    const ox = (SW - (cols * pw + (cols - 1) * gap)) / 2, oy = (SH - (rows * ph + (rows - 1) * gap)) / 2;
    sheet.ctx.strokeStyle = '#c8c8c8';
    sheet.ctx.lineWidth = 1;
    for (let r2 = 0; r2 < rows; r2++) for (let c = 0; c < cols; c++) {
      const sx = ox + c * (pw + gap), sy = oy + r2 * (ph + gap);
      sheet.ctx.drawImage(photo.canvas, sx, sy);
      sheet.ctx.strokeRect(sx - 0.5, sy - 0.5, pw + 1, ph + 1);
    }
    out.push({ blob: await encodeCanvas(sheet.canvas, 'image/jpeg', 0.95), name: `passport-sheet-6x4in-${cols * rows}-photos.jpg` });
  }
  return out;
}

const DROP: Record<Mode, { title: string; hint: string }> = {
  'image-cropper': { title: 'Drop an image to crop', hint: 'Makes a copy of your image cut to the part and shape you mark.' },
  'passport-photo-maker': { title: 'Drop a portrait photo', hint: 'Makes a passport or visa photo at the official size, with a 6 × 4 in sheet to print.' },
  'profile-picture-maker': { title: 'Drop a photo', hint: 'Makes a round, rounded or square profile picture from your photo.' },
};

const DONE: Record<Mode, (o: Options) => string> = {
  'image-cropper': () => 'Cropped image downloaded',
  'passport-photo-maker': (o) => (o.sheet ? 'Passport photo and print sheet downloaded' : 'Passport photo downloaded'),
  'profile-picture-maker': () => 'Profile picture downloaded',
};

type ShapeKind = 'free' | 'circle' | 'rounded' | 'person';

/** A small outline of a shape (aspect ratio, photo size or profile shape), drawn to fit 16 px. */
function Shape({ w, h, kinds = [] }: { w: number; h: number; kinds?: ShapeKind[] }) {
  const k = 16 / Math.max(w, h);
  return (
    <span className="crop-shape" aria-hidden="true">
      <span className={['crop-shape__box', ...kinds.map((n) => `crop-shape__box--${n}`)].join(' ')} style={{ width: Math.round(w * k), height: Math.round(h * k) }} />
    </span>
  );
}

/** A segmented choice for the settings row. */
function Choice({ label, value, choices, onChange, unit }: { label: string; value: string; choices: [string, string][]; onChange: (v: string) => void; unit?: string }) {
  const id = useId();
  return (
    <div className="crop-opt">
      <span className="crop-opt__label" id={id}>{label}</span>
      <div className="seg" role="radiogroup" aria-labelledby={id}>
        {choices.map(([v, l]) => (
          <button key={v} type="button" role="radio" aria-checked={value === v} className={value === v ? 'on' : undefined} onClick={() => onChange(v)}>{l}</button>
        ))}
      </div>
      {unit ? <span className="crop-opt__unit">{unit}</span> : null}
    </div>
  );
}

/** An on/off switch with its name, and what it turns on (a colour, a slider) right after it. */
function Switch({ label, on, onChange, children }: { label: string; on: boolean; onChange: (v: boolean) => void; children?: ReactNode }) {
  const id = useId();
  return (
    <div className="crop-opt">
      <span className="crop-opt__label crop-opt__label--switch" id={id} onClick={() => onChange(!on)}>{label}</span>
      <button type="button" role="switch" aria-checked={on} aria-labelledby={id} className="switch" onClick={() => onChange(!on)} />
      {children}
    </div>
  );
}

function Colour({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return <input type="color" className="crop-color" aria-label={label} title={label} value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#000000'} onChange={(e) => onChange(e.target.value)} />;
}

/** Two number boxes: width × height. */
function SizeInputs({ w, h, min, maxW, maxH, unit, onW, onH }: { w: number; h: number; min: number; maxW: number; maxH: number; unit: string; onW: (v: number) => void; onH: (v: number) => void }) {
  const id = useId();
  return (
    <div className="crop-opt" role="group" aria-labelledby={id}>
      <span className="crop-opt__label" id={id}>Size</span>
      <span className="number"><input type="number" inputMode="numeric" min={min} max={maxW} value={w} aria-label={`Width in ${unit}`} onChange={(e) => onW(Number(e.target.value) || min)} /></span>
      <span className="crop-opt__unit" aria-hidden="true">×</span>
      <span className="number"><input type="number" inputMode="numeric" min={min} max={maxH} value={h} aria-label={`Height in ${unit}`} onChange={(e) => onH(Number(e.target.value) || min)} /></span>
      <span className="crop-opt__unit">{unit}</span>
    </div>
  );
}

export default function CropStudio({ slug, name }: { slug: string; name: string }) {
  const mode = slug as Mode;
  const specs = OPTIONS[mode];
  const [file, setFile] = useState<File | null>(null);
  useHandoff((files) => setFile(files[0] ?? null));
  const [turns, setTurns] = useState(0);
  const { canvas, error, loading } = useImageCanvas(file, turns);
  const [options, setOptions] = useState<Options>(() => defaultOptions({ options: specs }));
  const [rect, setRect] = useState<Rect | null>(null);
  const [results, setResults] = useState<{ blob: Blob; name: string }[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ handle: Handle; x: number; y: number; start: Rect } | null>(null);
  const W = canvas?.width ?? 1, H = canvas?.height ?? 1;
  const aspect = useMemo(() => aspectFor(mode, options), [mode, options]);
  const set = (id: string) => (v: string | number | boolean) => setOptions((o) => ({ ...o, [id]: v }));

  // A new image, rotation or ratio: start from a centred box.
  useEffect(() => { if (canvas) setRect(centeredRect(canvas.width, canvas.height, aspect, mode === 'image-cropper' ? 0.8 : 0.7)); }, [canvas, aspect, mode]);
  useEffect(() => { setResults(null); }, [rect, options, canvas]);

  const scale = () => (wrapRef.current ? wrapRef.current.getBoundingClientRect().width / W : 1);
  const onDown = (handle: Handle) => (e: PointerEvent) => {
    if (!rect) return;
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { handle, x: e.clientX, y: e.clientY, start: rect };
  };
  const onMove = (e: PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const k = scale();
    setRect(resizeRect(d.start, d.handle, (e.clientX - d.x) / k, (e.clientY - d.y) / k, aspect, W, H));
  };
  const onUp = () => { drag.current = null; };
  const onKey = (e: KeyboardEvent) => {
    if (!rect) return;
    const step = Math.max(1, Math.round(Math.min(W, H) / 100)) * (e.altKey ? 0.2 : 1);
    const map: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const m = map[e.key];
    if (!m) return;
    e.preventDefault();
    setRect(e.shiftKey ? resizeRect(rect, 'se', m[0], m[1], aspect, W, H) : resizeRect(rect, 'move', m[0], m[1], aspect, W, H));
  };

  const setSize = (w: number, h: number) => {
    if (!rect) return;
    let nw = clamp(w, MIN, W), nh = clamp(h, MIN, H);
    if (aspect) { if (nw !== Math.round(rect.w)) nh = nw / aspect; else nw = nh * aspect; if (nh > H) { nh = H; nw = nh * aspect; } if (nw > W) { nw = W; nh = nw / aspect; } }
    const cx = rect.x + rect.w / 2, cy = rect.y + rect.h / 2;
    setRect({ x: clamp(cx - nw / 2, 0, W - nw), y: clamp(cy - nh / 2, 0, H - nh), w: nw, h: nh });
  };

  const rotate = () => setTurns((t) => t + 1);
  const reset = () => setRect(centeredRect(W, H, aspect, mode === 'image-cropper' ? 1 : 0.7));

  /** One step: make the result(s) from the box and settings, then save every file. */
  async function download() {
    if (!canvas || !rect || !file) return;
    let out = results;
    if (!out) {
      setBusy(true); setNotice(null);
      try { out = await render(mode, canvas, rect, options, file); setResults(out); recordUse(slug, 1, options); }
      catch (e) { setNotice(messageFor(e).message); countRun(slug, 0, 1); }
      setBusy(false);
    }
    out?.forEach((r, i) => setTimeout(() => downloadBlob(r.blob, r.name), i * 400));
  }

  const tool = (key: string, on: boolean, label: string, icon: ReactNode, onClick: () => void, full?: string) => (
    <button key={key} type="button" className="bench__tool crop-tool" aria-pressed={on} aria-label={full} title={full} onClick={onClick}>{icon}{label}</button>
  );

  let tools: ReactNode;
  let subbar: ReactNode = null;
  if (mode === 'image-cropper') {
    tools = RATIOS.map(([v, l]) => {
      const [a, b] = v === 'free' ? [4, 3] : v.split(':').map(Number);
      return tool(v, options.ratio === v, l, <Shape w={a} h={b} kinds={v === 'free' ? ['free'] : []} />, () => set('ratio')(v), v === 'free' ? 'Free shape' : `Aspect ratio ${l}`);
    });
    subbar = rect ? (
      <>
        <SizeInputs w={Math.round(rect.w)} h={Math.round(rect.h)} min={MIN} maxW={W} maxH={H} unit="px" onW={(v) => setSize(v, rect.h)} onH={(v) => setSize(rect.w, v)} />
        <span className="crop-sep" aria-hidden="true" />
        <Choice label="Save as" value={String(options.format)} choices={FORMATS} onChange={set('format')} />
      </>
    ) : null;
  } else if (mode === 'profile-picture-maker') {
    tools = SHAPES.map(([v, l]) => tool(v, options.shape === v, l, <Shape w={1} h={1} kinds={v === 'square' ? [] : [v as ShapeKind]} />, () => set('shape')(v)));
    subbar = (
      <>
        <Choice label="Size" value={String(options.px)} choices={PX} onChange={set('px')} unit="px" />
        <span className="crop-sep" aria-hidden="true" />
        <Switch label="Ring" on={Boolean(options.ring)} onChange={set('ring')}>
          {options.ring ? <Colour label="Ring colour" value={String(options.ringColor)} onChange={set('ringColor')} /> : null}
        </Switch>
        {options.shape !== 'square' ? (
          <>
            <span className="crop-sep" aria-hidden="true" />
            <Switch label="Fill corners" on={Boolean(options.fill)} onChange={set('fill')}>
              {options.fill ? <Colour label="Corner colour" value={String(options.fillColor)} onChange={set('fillColor')} /> : null}
            </Switch>
          </>
        ) : null}
      </>
    );
  } else {
    tools = Object.entries(PHOTO_SIZES).map(([k, s]) => tool(k, options.size === k, s.short, <Shape w={k === 'custom' ? Number(options.cw) : s.w} h={k === 'custom' ? Number(options.ch) : s.h} kinds={k === 'custom' ? ['free', 'person'] : ['person']} />, () => set('size')(k), s.label));
    subbar = (
      <>
        {options.size === 'custom' ? (
          <>
            <SizeInputs w={Number(options.cw)} h={Number(options.ch)} min={20} maxW={100} maxH={100} unit="mm" onW={(v) => set('cw')(clamp(v, 20, 100))} onH={(v) => set('ch')(clamp(v, 20, 100))} />
            <span className="crop-sep" aria-hidden="true" />
          </>
        ) : null}
        <Switch label="New background" on={Boolean(options.replace)} onChange={set('replace')}>
          {options.replace ? <Colour label="Background colour" value={String(options.bg)} onChange={set('bg')} /> : null}
        </Switch>
        {options.replace ? (
          <label className="crop-opt">
            <span className="crop-opt__label">Tolerance</span>
            <input type="range" className="range" min={1} max={100} value={Number(options.tolerance)} onChange={(e) => set('tolerance')(Number(e.target.value))} />
            <span className="crop-opt__unit crop-opt__num">{String(options.tolerance)}</span>
          </label>
        ) : null}
        <span className="crop-sep" aria-hidden="true" />
        <Switch label="6 × 4 in print sheet" on={Boolean(options.sheet)} onChange={set('sheet')} />
      </>
    );
  }
  // Rotate and Reset sit in the top bar on wide screens and at the start of the tool bar on phones,
  // so they stay in view while the shapes scroll.
  const phoneTools = (
    <>
      <button type="button" className="bench__tool bench__tool--phone crop-tool" onClick={rotate}><Icon name="rotate-cw" /><span className="bench__tool-label">Rotate</span></button>
      <button type="button" className="bench__tool bench__tool--phone crop-tool" onClick={reset}><Icon name="undo" /><span className="bench__tool-label">Reset</span></button>
      <span className="bench__tool-sep" aria-hidden="true" />
    </>
  );
  const actions = (
    <>
      <IconButton icon="rotate-cw" label="Rotate a quarter turn" disabled={!canvas} onClick={rotate} />
      <IconButton icon="undo" label="Reset the crop box" disabled={!canvas} onClick={reset} />
    </>
  );

  const passport = mode === 'passport-photo-maker' ? photoSize(options) : null;
  const foot = rect ? (
    <div className="crop-foot">
      {passport ? <span>Fit the head inside the dashed oval: hair near the top, chin near the bottom. A plain, light wall behind works best.</span> : null}
      <span className="crop-foot__size">
        {passport ? `${passport.w} × ${passport.h} mm at 300 DPI` : mode === 'profile-picture-maker' ? `Saves a ${String(options.px)} × ${String(options.px)} px PNG` : `Crop area ${Math.round(rect.w)} × ${Math.round(rect.h)} px`}
      </span>
    </div>
  ) : undefined;

  const pct = (v: number, of: number) => `${(v / of) * 100}%`;
  const below = notice || results ? (
    <div className="crop-below">
      {notice ? <Alert tone="danger" title="Could not finish">{notice}</Alert> : null}
      {results ? (
        <>
          <Alert tone="success" title={DONE[mode](options)}>Made on this device, nothing was uploaded.</Alert>
          <section className="result-list" aria-label="Results">
            {results.map((r) => (
              <div key={r.name} className="file-entry">
                <ResultPreview blob={r.blob} name={r.name} />
                <div className="crop-result">
                  <FileName name={r.name} className="preview__name" />
                  <span className="crop-result__size">{formatBytes(r.blob.size)}</span>
                  <IconButton icon="download" label={`Download ${r.name}`} onClick={() => downloadBlob(r.blob, r.name)} />
                </div>
              </div>
            ))}
          </section>
          <ContinueWith slug={slug} results={results} />
        </>
      ) : null}
    </div>
  ) : undefined;

  return (
    <Workbench
      label={name}
      file={file}
      onFile={(f) => { setFile(f); setTurns(0); setResults(null); setNotice(null); }}
      accept={ACCEPT.IMAGES.label}
      acceptTypes={ACCEPT.IMAGES.types}
      dropTitle={DROP[mode].title}
      dropHint={DROP[mode].hint}
      meta={canvas ? `${W} × ${H} px, ${formatBytes(file?.size ?? 0)}` : undefined}
      actions={actions}
      download={{ onClick: download, disabled: !canvas || !rect, busy }}
      tools={<>{phoneTools}{tools}</>}
      hint={mode === 'passport-photo-maker' ? undefined : 'Drag the box or its corners'}
      subbar={canvas ? subbar : null}
      foot={foot}
      loading={loading && !canvas}
      below={below}
    >
      <ErrorNote text={error} />
      {canvas && rect ? (
        <div className="crop-fit" style={{ '--crop-ratio': W / H } as CSSProperties}>
          <div className="crop" ref={wrapRef} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
            <CanvasView canvas={canvas} className="crop__image" label="Image to crop" />
            <div
              className={['crop__box', mode === 'profile-picture-maker' && options.shape === 'circle' ? 'crop__box--circle' : ''].join(' ')}
              style={{ left: pct(rect.x, W), top: pct(rect.y, H), width: pct(rect.w, W), height: pct(rect.h, H) }}
              onPointerDown={onDown('move')} onKeyDown={onKey}
              tabIndex={0} role="slider" aria-label="Crop area. Arrow keys move it, Shift with arrows resizes it."
              aria-valuetext={`${Math.round(rect.w)} by ${Math.round(rect.h)} pixels at ${Math.round(rect.x)}, ${Math.round(rect.y)}`}
            >
              <span className="crop__grid" aria-hidden="true" />
              {mode === 'passport-photo-maker' ? <span className="crop__guide" aria-hidden="true" /> : null}
              {(aspect ? ['nw', 'ne', 'sw', 'se'] : ['nw', 'ne', 'sw', 'se', 'n', 's', 'e', 'w']).map((h) => (
                <span key={h} className={`crop__handle crop__handle--${h}`} onPointerDown={onDown(h as Handle)} aria-hidden="true" />
              ))}
            </div>
          </div>
        </div>
      ) : null}
    </Workbench>
  );
}
