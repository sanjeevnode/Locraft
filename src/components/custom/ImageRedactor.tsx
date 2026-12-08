import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as RKeyboardEvent, type PointerEvent as RPointerEvent } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Icon, type IconName } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { ContinueWith } from '@/components/tool/ContinueWith';
import { ACCEPT } from '@/engines/kit';
import { messageFor } from '@/engines/errors';
import { downloadBlob } from '@/lib/download';
import { recordUse } from '@/lib/history';
import { countRun } from '@/lib/stats';
import { useHandoff } from '@/lib/handoff';
import { baseName, formatBytes } from '@/lib/format';
import { ErrorNote, Workbench, useImageCanvas } from './shared';

export type Effect = 'box' | 'blur' | 'pixelate';
type Tool = 'select' | Effect;
type Rect = { x: number; y: number; w: number; h: number };
type Corner = 'nw' | 'ne' | 'sw' | 'se';
/** One marked part of the picture, in the picture's own pixels. Each keeps its own effect and settings. */
export interface Area extends Rect { id: string; effect: Effect; strength: number; color: string }

const TOOLS: [Tool, string, IconName][] = [['select', 'Select', 'arrow-up'], ['box', 'Box', 'square'], ['blur', 'Blur', 'droplet'], ['pixelate', 'Pixelate', 'grid-3x3']];
const EFFECTS: [Effect, string][] = [['box', 'Box'], ['blur', 'Blur'], ['pixelate', 'Pixelate']];
const CORNERS: Corner[] = ['nw', 'ne', 'sw', 'se'];
const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
/** The preview is drawn at most this many pixels on its long side, so effects stay quick while dragging. */
const PREVIEW_MAX = 1600;
const DEFAULT_STRENGTH = 50;
const DEFAULT_COLOR = '#000000';
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
let seq = 0;
const nid = () => `a${++seq}`;

// Effect sizes are a share of the picture's shorter side, so a strength looks the same on a small screenshot and a large photo.
/** Box blur radius in pixels for a strength from 1 to 100. */
export const blurRadius = (strength: number, shortSide: number) => shortSide * (0.004 + strength * 0.0006);
/** Pixelate block size in pixels for a strength from 1 to 100. */
export const blockSize = (strength: number, shortSide: number) => shortSide * (0.008 + strength * 0.0008);

/** One box pass along every row (or column), the ends held at the edge pixel, with a running sum. */
function boxLine(src: Float32Array, dst: Float32Array, len: number, lines: number, step: number, lineStep: number, r: number) {
  const inv = 1 / (2 * r + 1);
  const last = len - 1;
  for (let l = 0; l < lines; l++) {
    const o = l * lineStep;
    let s0 = 0, s1 = 0, s2 = 0, s3 = 0;
    for (let k = -r; k <= r; k++) {
      const i = o + (k < 0 ? 0 : k > last ? last : k) * step;
      s0 += src[i]; s1 += src[i + 1]; s2 += src[i + 2]; s3 += src[i + 3];
    }
    for (let x = 0; x < len; x++) {
      const i = o + x * step;
      dst[i] = s0 * inv; dst[i + 1] = s1 * inv; dst[i + 2] = s2 * inv; dst[i + 3] = s3 * inv;
      const add = x + r + 1, sub = x - r;
      const ia = o + (add > last ? last : add) * step;
      const is = o + (sub < 0 ? 0 : sub) * step;
      s0 += src[ia] - src[is]; s1 += src[ia + 1] - src[is + 1]; s2 += src[ia + 2] - src[is + 2]; s3 += src[ia + 3] - src[is + 3];
    }
  }
}

/**
 * Separable box blur, three passes each way (close to a Gaussian). It reads only the pixels it is given,
 * so an area's blur stops at the area's edges. Colours are premultiplied, so see-through parts do not darken.
 * No canvas filter: Safari does not support them reliably.
 */
export function boxBlur(image: ImageData, radius: number, passes = 3): ImageData {
  const { width: w, height: h, data } = image;
  const r = Math.round(radius);
  if (r < 1 || w * h < 2) return image;
  const n = data.length;
  const a = new Float32Array(n), b = new Float32Array(n);
  for (let i = 0; i < n; i += 4) {
    const k = data[i + 3] / 255;
    a[i] = data[i] * k; a[i + 1] = data[i + 1] * k; a[i + 2] = data[i + 2] * k; a[i + 3] = data[i + 3];
  }
  for (let p = 0; p < passes; p++) {
    boxLine(a, b, w, h, 4, w * 4, r);
    boxLine(b, a, h, w, w * 4, 4, r);
  }
  for (let i = 0; i < n; i += 4) {
    const al = a[i + 3];
    const k = al > 0 ? 255 / al : 0;
    data[i] = a[i] * k; data[i + 1] = a[i + 1] * k; data[i + 2] = a[i + 2] * k; data[i + 3] = al;
  }
  return image;
}

/** Fills each block with its average colour. Blocks start at the top-left corner; `block` may be fractional. */
export function pixelate(image: ImageData, block: number): ImageData {
  const { width: w, height: h, data } = image;
  const b = Math.max(1, block);
  const cols = Math.ceil(w / b), rows = Math.ceil(h / b);
  for (let by = 0; by < rows; by++) {
    const y0 = Math.round(by * b), y1 = Math.min(h, Math.round((by + 1) * b));
    for (let bx = 0; bx < cols; bx++) {
      const x0 = Math.round(bx * b), x1 = Math.min(w, Math.round((bx + 1) * b));
      if (x1 <= x0 || y1 <= y0) continue;
      let r = 0, g = 0, bl = 0, al = 0;
      for (let y = y0; y < y1; y++) {
        for (let i = (y * w + x0) * 4, end = (y * w + x1) * 4; i < end; i += 4) {
          const a = data[i + 3];
          r += data[i] * a; g += data[i + 1] * a; bl += data[i + 2] * a; al += a;
        }
      }
      const R = al ? r / al : 0, G = al ? g / al : 0, B = al ? bl / al : 0, A = al / ((x1 - x0) * (y1 - y0));
      for (let y = y0; y < y1; y++) {
        for (let i = (y * w + x0) * 4, end = (y * w + x1) * 4; i < end; i += 4) { data[i] = R; data[i + 1] = G; data[i + 2] = B; data[i + 3] = A; }
      }
    }
  }
  return image;
}

/** Draws one area's effect onto a canvas that shows the picture at `sx` × `sy` of its size. */
function applyArea(ctx: CanvasRenderingContext2D, a: Area, sx: number, sy: number, shortSide: number) {
  const cw = ctx.canvas.width, ch = ctx.canvas.height;
  // Whole pixels that cover the area, so no part of it is left out.
  const x0 = clamp(Math.floor(a.x * sx), 0, cw), y0 = clamp(Math.floor(a.y * sy), 0, ch);
  const x1 = clamp(Math.ceil((a.x + a.w) * sx), 0, cw), y1 = clamp(Math.ceil((a.y + a.h) * sy), 0, ch);
  const w = x1 - x0, h = y1 - y0;
  if (w < 1 || h < 1) return;
  if (a.effect === 'box') {
    ctx.fillStyle = a.color;
    ctx.fillRect(x0, y0, w, h);
    return;
  }
  const s = Math.min(sx, sy);
  const image = ctx.getImageData(x0, y0, w, h);
  if (a.effect === 'blur') boxBlur(image, Math.max(1, Math.round(blurRadius(a.strength, shortSide) * s)));
  else pixelate(image, Math.max(1, blockSize(a.strength, shortSide) * s));
  ctx.putImageData(image, x0, y0);
}

/** The finished picture at full size, in the format it came in (JPG, PNG or WebP; anything else becomes PNG). */
async function render(src: HTMLCanvasElement, areas: Area[], file: File): Promise<{ blob: Blob; name: string }> {
  const { makeCanvas, encodeCanvas, sameFormat } = await import('@/engines/image');
  // Let the button show that it is working before the heavy part starts.
  await new Promise((r) => setTimeout(r, 0));
  const W = src.width, H = src.height;
  const { canvas, ctx } = makeCanvas(W, H);
  let type = sameFormat(file);
  if (type === 'image/jpeg') { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H); }
  ctx.drawImage(src, 0, 0);
  for (const a of areas) applyArea(ctx, a, 1, 1, Math.min(W, H));
  let blob: Blob;
  try { blob = await encodeCanvas(canvas, type, type === 'image/jpeg' ? 0.92 : undefined); }
  catch (e) {
    // Some browsers cannot write WebP: keep the work and save a PNG instead.
    if (type !== 'image/webp') throw e;
    type = 'image/png';
    blob = await encodeCanvas(canvas, type);
  }
  const ext = type === 'image/jpeg' ? 'jpg' : type === 'image/webp' ? 'webp' : 'png';
  return { blob, name: `${baseName(file.name)}-redacted.${ext}` };
}

function moveRect(r: Rect, dx: number, dy: number, W: number, H: number): Rect {
  return { x: clamp(r.x + dx, 0, Math.max(0, W - r.w)), y: clamp(r.y + dy, 0, Math.max(0, H - r.h)), w: r.w, h: r.h };
}

function resizeRect(r: Rect, c: Corner, dx: number, dy: number, W: number, H: number, min: number): Rect {
  let l = r.x, t = r.y, rr = r.x + r.w, b = r.y + r.h;
  if (c.includes('w')) l = clamp(l + dx, 0, Math.max(0, rr - min)); else rr = clamp(rr + dx, Math.min(W, l + min), W);
  if (c.includes('n')) t = clamp(t + dy, 0, Math.max(0, b - min)); else b = clamp(b + dy, Math.min(H, t + min), H);
  return { x: l, y: t, w: rr - l, h: b - t };
}

type Drag =
  | { kind: 'new'; pointer: number; ox: number; oy: number }
  | { kind: 'move' | 'resize'; pointer: number; ox: number; oy: number; id: string; corner?: Corner; start: Rect; moved: boolean };

export default function ImageRedactor({ slug, name }: { slug: string; name: string }) {
  const [file, setFile] = useState<File | null>(null);
  const { canvas, error, loading } = useImageCanvas(file);
  const [areas, setAreas] = useState<Area[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [tool, setTool] = useState<Tool>('box');
  const [draft, setDraft] = useState<Area | null>(null);
  const [result, setResult] = useState<{ blob: Blob; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<HTMLCanvasElement>(null);
  const drag = useRef<Drag | null>(null);
  const focusNext = useRef<string | null>(null);
  // New areas start with the strength and colour used last.
  const last = useRef({ strength: DEFAULT_STRENGTH, color: DEFAULT_COLOR });
  const W = canvas?.width ?? 1, H = canvas?.height ?? 1;
  const short = Math.min(W, H);
  const minSize = Math.max(2, Math.round(short / 100));

  // Undo and redo: snapshots of the areas, taken when a change starts. Steps with the same key
  // (dragging one slider, nudging one area) count as one.
  const past = useRef<Area[][]>([]);
  const future = useRef<Area[][]>([]);
  const lastKey = useRef<string | null>(null);
  const [, setHistoryTick] = useState(0);
  const latest = useRef(areas);
  latest.current = areas;
  const checkpoint = useCallback((key?: string) => {
    if (key && key === lastKey.current) return;
    lastKey.current = key ?? null;
    past.current.push(latest.current);
    if (past.current.length > 100) past.current.shift();
    future.current = [];
    setHistoryTick((t) => t + 1);
  }, []);
  const step = (from: typeof past, to: typeof past) => {
    const snap = from.current.pop();
    if (!snap) return;
    to.current.push(latest.current);
    lastKey.current = null;
    setAreas(snap);
    setSelected((s) => (s && snap.some((a) => a.id === s) ? s : null));
    setHistoryTick((t) => t + 1);
  };
  // A new selection or a new press on a setting starts a new undo step.
  useEffect(() => { lastKey.current = null; }, [selected]);
  const undo = () => step(past, future);
  const redo = () => step(future, past);

  const open = (f: File | null) => {
    setFile(f); setAreas([]); setSelected(null); setDraft(null); setResult(null); setNotice(null); setTool('box');
    past.current = []; future.current = []; lastKey.current = null; drag.current = null;
  };
  useHandoff((files) => open(files[0] ?? null));
  useEffect(() => { setResult(null); }, [areas]);

  // The preview: the picture scaled to fit, with every area's effect drawn on it as it changes.
  const base = useMemo(() => {
    if (!canvas) return null;
    const s = Math.min(1, PREVIEW_MAX / Math.max(canvas.width, canvas.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(canvas.width * s));
    c.height = Math.max(1, Math.round(canvas.height * s));
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(canvas, 0, 0, c.width, c.height);
    return { canvas: c, sx: c.width / canvas.width, sy: c.height / canvas.height };
  }, [canvas]);
  useEffect(() => {
    const view = viewRef.current;
    if (!view || !base) return;
    const list = draft ? [...areas, draft] : areas;
    const frame = requestAnimationFrame(() => {
      const ctx = view.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;
      ctx.clearRect(0, 0, view.width, view.height);
      ctx.drawImage(base.canvas, 0, 0);
      for (const a of list) applyArea(ctx, a, base.sx, base.sy, short);
    });
    return () => cancelAnimationFrame(frame);
  }, [base, areas, draft, short]);

  // A new area takes the keyboard, so arrows and Delete work on it straight away.
  useEffect(() => {
    const id = focusNext.current;
    if (!id) return;
    focusNext.current = null;
    stageRef.current?.querySelector<HTMLElement>(`[data-area="${id}"]`)?.focus({ preventScroll: true });
  });

  const sel = areas.find((a) => a.id === selected) ?? null;
  const update = (id: string, patch: Partial<Area>) => setAreas((list) => list.map((a) => (a.id === id ? { ...a, ...patch } : a)));
  const remove = (id: string) => { checkpoint(); setAreas((list) => list.filter((a) => a.id !== id)); setSelected(null); };
  const nudge = (id: string, dx: number, dy: number) => {
    const k = Math.max(1, Math.round(short / 100));
    checkpoint(`nudge:${id}`);
    setAreas((list) => list.map((a) => (a.id === id ? { ...a, ...moveRect(a, dx * k, dy * k, W, H) } : a)));
  };
  const change = (id: string, patch: Partial<Area>, key?: string) => {
    checkpoint(key ? `${key}:${id}` : undefined);
    if (patch.strength !== undefined) last.current.strength = patch.strength;
    if (patch.color !== undefined) last.current.color = patch.color;
    update(id, patch);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || !canvas) return;
      const target = e.target as HTMLElement;
      // Keys typed into a field stay there; the strength slider and colour swatch still pass on undo and Delete.
      if (target.closest?.('textarea, select, [contenteditable="true"], input:not([type="range"]):not([type="color"])')) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
      if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
      if (!selected || mod) return;
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); remove(selected); return; }
      // After drawing with a mouse the page has the keyboard: arrows still move the selected area.
      const m = ARROWS[e.key];
      if (m && (target === document.body || target === stageRef.current)) { e.preventDefault(); nudge(selected, m[0] * (e.shiftKey ? 10 : 1), m[1] * (e.shiftKey ? 10 : 1)); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Pointer positions in the picture's pixels (mouse, pen and touch alike).
  const toImage = (e: RPointerEvent) => {
    const r = stageRef.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
  };
  const screenScale = () => stageRef.current!.getBoundingClientRect().width / W;
  const draftRect = (d: { ox: number; oy: number }, e: RPointerEvent): Rect => {
    const p = toImage(e);
    const x = clamp(p.x, 0, W), y = clamp(p.y, 0, H);
    return { x: Math.min(d.ox, x), y: Math.min(d.oy, y), w: Math.abs(x - d.ox), h: Math.abs(y - d.oy) };
  };

  const onStageDown = (e: RPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || drag.current || !canvas) return;
    if (tool === 'select') {
      // A press on the picture itself lets go of the selected area.
      setSelected(null);
      const active = document.activeElement as HTMLElement | null;
      if (active && stageRef.current!.contains(active)) active.blur();
      return;
    }
    e.preventDefault();
    stageRef.current!.setPointerCapture(e.pointerId);
    const p = toImage(e);
    drag.current = { kind: 'new', pointer: e.pointerId, ox: clamp(p.x, 0, W), oy: clamp(p.y, 0, H) };
  };
  const onAreaDown = (a: Area, corner?: Corner) => (e: RPointerEvent<HTMLElement>) => {
    if (e.button !== 0 || drag.current || tool !== 'select') return;
    e.preventDefault();
    e.stopPropagation();
    stageRef.current!.setPointerCapture(e.pointerId);
    setSelected(a.id);
    (e.currentTarget.closest('.redact__area') as HTMLElement | null)?.focus({ preventScroll: true });
    const p = toImage(e);
    drag.current = { kind: corner ? 'resize' : 'move', pointer: e.pointerId, ox: p.x, oy: p.y, id: a.id, corner, start: { x: a.x, y: a.y, w: a.w, h: a.h }, moved: false };
  };
  const onStageMove = (e: RPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.pointer) return;
    if (d.kind === 'new') {
      setDraft({ id: 'draft', effect: tool as Effect, ...draftRect(d, e), strength: last.current.strength, color: last.current.color });
      return;
    }
    const p = toImage(e);
    const dx = p.x - d.ox, dy = p.y - d.oy;
    if (!d.moved) {
      // A plain click selects; only a real drag becomes an undo step.
      if (Math.hypot(dx, dy) * screenScale() < 2) return;
      d.moved = true;
      checkpoint();
    }
    const next = d.kind === 'move' ? moveRect(d.start, dx, dy, W, H) : resizeRect(d.start, d.corner!, dx, dy, W, H, minSize);
    update(d.id, next);
  };
  const onStageUp = (e: RPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.pointer) return;
    drag.current = null;
    if (d.kind !== 'new') return;
    setDraft(null);
    const r = draftRect(d, e);
    const k = screenScale();
    // A tap or a tiny drag draws nothing.
    if (r.w * k < 6 || r.h * k < 6 || r.w < 1 || r.h < 1) return;
    const id = nid();
    checkpoint();
    setAreas((list) => [...list, { id, effect: tool as Effect, ...r, strength: last.current.strength, color: last.current.color }]);
    setSelected(id);
    setTool('select');
    focusNext.current = id;
  };
  const onStageCancel = (e: RPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.pointer) return;
    drag.current = null;
    setDraft(null);
  };
  const onAreaKey = (a: Area) => (e: RKeyboardEvent<HTMLDivElement>) => {
    const m = ARROWS[e.key];
    if (m) { e.preventDefault(); setSelected(a.id); nudge(a.id, m[0] * (e.shiftKey ? 10 : 1), m[1] * (e.shiftKey ? 10 : 1)); return; }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); remove(a.id); return; }
    if (e.key === 'Escape') { e.preventDefault(); setSelected(null); e.currentTarget.blur(); }
  };

  const pickTool = (t: Tool) => { setTool(t); if (t !== 'select') setSelected(null); };

  /** One step: make the redacted picture at full size, then save it. */
  async function download() {
    if (!canvas || !file || !areas.length) return;
    let out = result;
    if (!out) {
      setBusy(true); setNotice(null);
      try { out = await render(canvas, areas, file); setResult(out); recordUse(slug, 1, {}); }
      catch (e) { setNotice(messageFor(e).message); countRun(slug, 0, 1); }
      setBusy(false);
    }
    if (out) downloadBlob(out.blob, out.name);
  }

  const toolName = TOOLS.find(([t]) => t === tool)?.[1] ?? '';
  const hint = tool === 'select' ? 'Select: drag an area to move it, drag a corner to resize it' : `${toolName}: drag over the picture to cover an area`;
  const canUndo = past.current.length > 0, canRedo = future.current.length > 0;

  const tools = canvas ? (
    <>
      {TOOLS.map(([t, label, icon]) => (
        <button key={t} type="button" className="bench__tool" aria-pressed={tool === t} onClick={() => pickTool(t)}>
          <Icon name={icon} size={18} filled={t === 'box'} /><span className="bench__tool-label">{label}</span>
        </button>
      ))}
      <span className="bench__tool-sep" aria-hidden="true" />
      <button type="button" className="bench__tool bench__tool--phone" onClick={undo} disabled={!canUndo}><Icon name="undo" size={18} /><span className="bench__tool-label">Undo</span></button>
      <button type="button" className="bench__tool bench__tool--phone" onClick={redo} disabled={!canRedo}><Icon name="redo" size={18} /><span className="bench__tool-label">Redo</span></button>
    </>
  ) : undefined;

  const actions = canvas ? (
    <>
      <IconButton icon="undo" label="Undo" onClick={undo} disabled={!canUndo} />
      <IconButton icon="redo" label="Redo" onClick={redo} disabled={!canRedo} />
    </>
  ) : undefined;

  // Settings for the selected area, floating over the picture.
  const props = sel ? (
    <div className="redact-props" onPointerDownCapture={() => { lastKey.current = null; }}>
      <div className="seg redact-effect" role="radiogroup" aria-label="Effect">
        {EFFECTS.map(([v, l]) => (
          <button key={v} type="button" role="radio" aria-checked={sel.effect === v} className={sel.effect === v ? 'on' : undefined} onClick={() => { if (sel.effect !== v) change(sel.id, { effect: v }); }}>{l}</button>
        ))}
      </div>
      {sel.effect === 'box' ? (
        <>
          <label className="bench__props-label" htmlFor="redact-color">Colour</label>
          <input id="redact-color" className="bench__swatch redact-color" type="color" title="Box colour" value={/^#[0-9a-f]{6}$/i.test(sel.color) ? sel.color : DEFAULT_COLOR} onChange={(e) => change(sel.id, { color: e.target.value }, 'color')} />
        </>
      ) : (
        <>
          <label className="bench__props-label" htmlFor="redact-strength">Strength</label>
          <input id="redact-strength" className="range redact-strength" type="range" min={1} max={100} value={sel.strength} onChange={(e) => change(sel.id, { strength: Number(e.target.value) }, 'strength')} />
        </>
      )}
      <span className="bench__sep" aria-hidden="true" />
      <IconButton icon="trash" label="Remove" onClick={() => remove(sel.id)} />
    </div>
  ) : undefined;

  const foot = canvas ? (
    <div className="redact-foot">
      <span>For text and numbers, use Box: blur and pixelate can sometimes be undone. Saving leaves out location and camera details.</span>
      <span className="redact-foot__count">{areas.length ? `${areas.length} area${areas.length === 1 ? '' : 's'}` : 'No areas yet'}</span>
    </div>
  ) : undefined;

  const below = notice || result ? (
    <div className="redact-below">
      {notice ? <Alert tone="danger" title="Could not finish">{notice}</Alert> : null}
      {result ? (
        <>
          <Alert tone="success" title="Redacted image downloaded">Made on this device, nothing was uploaded.</Alert>
          <ContinueWith slug={slug} results={[result]} />
        </>
      ) : null}
    </div>
  ) : undefined;

  const pct = (v: number, of: number) => `${(v / of) * 100}%`;
  const box = (r: Rect): CSSProperties => ({ left: pct(r.x, W), top: pct(r.y, H), width: pct(r.w, W), height: pct(r.h, H) });

  return (
    <Workbench
      label={name}
      file={file}
      onFile={open}
      accept={ACCEPT.IMAGES.label}
      acceptTypes={ACCEPT.IMAGES.types}
      dropTitle="Drop an image to redact"
      dropHint="Makes a copy with the parts you mark covered, blurred or pixelated."
      meta={canvas ? `${W} × ${H} px, ${formatBytes(file?.size ?? 0)}` : undefined}
      actions={actions}
      download={{ onClick: download, disabled: !canvas || !areas.length, busy }}
      tools={tools}
      hint={canvas ? hint : undefined}
      props={props}
      foot={foot}
      loading={loading && !canvas}
      below={below}
    >
      <ErrorNote text={error} />
      {canvas && base ? (
        <div className="redact-fit" style={{ '--redact-ratio': W / H } as CSSProperties}>
          <div
            ref={stageRef}
            className={['redact', tool === 'select' ? '' : 'redact--draw'].join(' ')}
            onPointerDown={onStageDown} onPointerMove={onStageMove} onPointerUp={onStageUp} onPointerCancel={onStageCancel}
          >
            <canvas ref={viewRef} className="redact__view" width={base.canvas.width} height={base.canvas.height} role="img" aria-label={`${file?.name ?? 'Picture'} with ${areas.length} marked area${areas.length === 1 ? '' : 's'}`} />
            {areas.map((a, i) => (
              <div
                key={a.id}
                data-area={a.id}
                className={['redact__area', a.id === selected ? 'redact__area--selected' : ''].join(' ')}
                style={box(a)}
                tabIndex={0}
                role="button"
                aria-pressed={a.id === selected}
                aria-label={`${EFFECTS.find(([v]) => v === a.effect)?.[1]} area ${i + 1}. Arrow keys move it, Delete removes it.`}
                onPointerDown={onAreaDown(a)}
                onFocus={() => setSelected(a.id)}
                onKeyDown={onAreaKey(a)}
              >
                {a.id === selected ? CORNERS.map((c) => <span key={c} className={`redact__handle redact__handle--${c}`} onPointerDown={onAreaDown(a, c)} aria-hidden="true" />) : null}
              </div>
            ))}
            {draft ? <div className="redact__area redact__area--draft" style={box(draft)} aria-hidden="true" /> : null}
          </div>
        </div>
      ) : null}
    </Workbench>
  );
}
