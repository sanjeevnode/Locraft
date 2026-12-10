// Shared parts of the Instagram Grid Maker and the Instagram Carousel Splitter: the picture with the cut lines over
// it (drag to move the part used), small live tiles, and saving tiles one by one or as a ZIP.
import { useEffect, useRef, type KeyboardEvent, type PointerEvent } from 'react';
import { Button } from '@/components/ui/Button';
import { clamp, type Rect } from './image-social';
import { canvasOf, encode, nextFrame, type SaveType } from './image-social-draw';
import type { Source } from './image-social-ui';

export interface Tile { /** Part of the working copy. */ rect: Rect; /** Output size. */ w: number; h: number; name: string; label: string; detail?: string }

/** Draws a tile from the source. `src` may be the preview copy: rects are scaled from the working copy. */
export function drawTile(ctx: CanvasRenderingContext2D, src: Source, t: Tile, w: number, h: number, usePreview: boolean) {
  const img = usePreview ? src.preview : src.full;
  const k = img.width / src.full.width;
  ctx.drawImage(img, t.rect.x * k, t.rect.y * k, t.rect.w * k, t.rect.h * k, 0, 0, w, h);
}

export async function renderTile(src: Source, t: Tile, type: SaveType): Promise<{ blob: Blob; name: string }> {
  const { canvas, ctx } = canvasOf(t.w, t.h);
  drawTile(ctx, src, t, t.w, t.h, false);
  return { blob: await encode(canvas, type, 0.92), name: t.name };
}

/** Every tile as one ZIP, made one at a time so the page stays responsive. */
export async function zipTiles(src: Source, tiles: Tile[], type: SaveType, progress: (f: number) => void): Promise<Blob> {
  const outs: { blob: Blob; name: string }[] = [];
  for (let i = 0; i < tiles.length; i++) {
    await nextFrame();
    outs.push(await renderTile(src, tiles[i], type));
    progress((i + 1) / (tiles.length + 1));
  }
  const { zipFiles } = await import('@/engines/zip');
  return zipFiles(outs);
}

/** A small live canvas of one tile. */
export function TileCanvas({ src, tile, width, label }: { src: Source; tile: Tile; width: number; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const h = Math.round((width * tile.h) / tile.w);
  useEffect(() => {
    const ctx = ref.current?.getContext('2d');
    if (!ctx) return;
    ctx.imageSmoothingQuality = 'high';
    drawTile(ctx, src, tile, width, h, true);
  }, [src, tile, width, h]);
  return <canvas ref={ref} width={width} height={h} role="img" aria-label={label} />;
}

/**
 * The picture with the part used left clear and the rest shaded, the cut lines and each tile's number.
 * Dragging the picture (or the arrow keys) moves the part used; `crop` and `cells` are in working-copy pixels.
 */
export function CutView({ src, crop, cells, numbers, fx, fy, onMove, label }: {
  src: Source; crop: Rect; cells: Rect[]; numbers: (number | string)[]; fx: number; fy: number;
  onMove: (fx: number, fy: number) => void; label: string;
}) {
  const holder = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const drag = useRef<{ pointer: number; x: number; y: number; fx: number; fy: number } | null>(null);
  const W = src.full.width, H = src.full.height;
  useEffect(() => { const el = holder.current; if (el && el.firstChild !== src.preview) { src.preview.className = 'isx-canvas'; el.replaceChildren(src.preview); } }, [src]);
  const pct = (v: number, of: number) => `${(v / of) * 100}%`;
  // Moving the pointer by the free space (the picture minus the crop) moves the focal point from one end to the other.
  const freeX = W - crop.w, freeY = H - crop.h;
  const canMove = freeX > 1 || freeY > 1;
  // The focal point only moves the crop between these limits; beyond them the crop is already at the edge.
  const fxIn = (v: number) => clamp(v, crop.w / (2 * W), 1 - crop.w / (2 * W));
  const fyIn = (v: number) => clamp(v, crop.h / (2 * H), 1 - crop.h / (2 * H));
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !canMove) return;
    stage.current!.setPointerCapture(e.pointerId);
    drag.current = { pointer: e.pointerId, x: e.clientX, y: e.clientY, fx, fy };
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    const r = stage.current!.getBoundingClientRect();
    const dx = ((e.clientX - d.x) / r.width) * W, dy = ((e.clientY - d.y) / r.height) * H;
    onMove(freeX > 1 ? fxIn(fxIn(d.fx) + dx / W) : fx, freeY > 1 ? fyIn(fyIn(d.fy) + dy / H) : fy);
  };
  const key = (e: KeyboardEvent) => {
    const s = e.shiftKey ? 0.1 : 0.02;
    const m: Record<string, [number, number]> = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, -s], ArrowDown: [0, s] };
    if (!m[e.key]) return;
    e.preventDefault();
    onMove(fxIn(fxIn(fx) + m[e.key][0]), fyIn(fyIn(fy) + m[e.key][1]));
  };
  const shades: Rect[] = [
    { x: 0, y: 0, w: W, h: crop.y },
    { x: 0, y: crop.y + crop.h, w: W, h: H - crop.y - crop.h },
    { x: 0, y: crop.y, w: crop.x, h: crop.h },
    { x: crop.x + crop.w, y: crop.y, w: W - crop.x - crop.w, h: crop.h },
  ].filter((r) => r.w > 0.5 && r.h > 0.5);
  return (
    <div className="isx-view">
      <div className="isx-frame" style={{ width: `min(100%, calc(52vh * ${(W / H).toFixed(4)}))` }}>
        <div ref={holder} />
        <div ref={stage} className="isx-drag" style={{ cursor: canMove ? 'move' : 'default', touchAction: canMove ? 'none' : 'auto' }} tabIndex={canMove ? 0 : -1} role="img"
          aria-label={canMove ? `${label} Drag the picture or use the arrow keys to move the part used.` : label}
          onPointerDown={down} onPointerMove={move} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }} onKeyDown={key}>
          {shades.map((r, i) => <div key={i} className="isx-shade" style={{ left: pct(r.x, W), top: pct(r.y, H), width: pct(r.w, W), height: pct(r.h, H) }} />)}
          {cells.map((r, i) => (
            <div key={i} className="isx-cut" style={{ left: pct(r.x, W), top: pct(r.y, H), width: pct(r.w, W), height: pct(r.h, H) }}><span>{numbers[i]}</span></div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** One card per tile, each with its own Download. */
export function TileCards({ src, tiles, onDownload, label }: { src: Source; tiles: Tile[]; onDownload: (t: Tile) => void; label: string }) {
  return (
    <ul className="isx-results" aria-label={label}>
      {tiles.map((t) => (
        <li key={t.name} className="isx-result">
          <div className="isx-result__pic"><TileCanvas src={src} tile={t} width={180} label={t.label} /></div>
          <p className="isx-result__name">{t.label}</p>
          <p className="isx-result__meta">{t.detail ?? `${t.w} × ${t.h}`}</p>
          <Button size="sm" icon="download" onClick={() => onDownload(t)} aria-label={`Download ${t.label.toLowerCase()}`}>Download</Button>
        </li>
      ))}
    </ul>
  );
}
