// Shared parts of the two hands-on image effect tools: opening a picture at preview size and drawing pixels.
import { useEffect, useRef, useState } from 'react';
import { messageFor } from '@/engines/errors';
import type { Img } from './image-effects';

export interface Picture { img: Img; width: number; height: number }

/** Decodes a picture straight to a small working copy (never a full-size canvas, so huge photos open quickly). */
export async function openPreview(file: File, maxSide: number): Promise<Picture> {
  const { decodeImage, makeCanvas } = await import('@/engines/image');
  const d = await decodeImage(file);
  try {
    const k = Math.min(1, maxSide / Math.max(d.width, d.height));
    const w = Math.max(1, Math.round(d.width * k)), h = Math.max(1, Math.round(d.height * k));
    const { ctx } = makeCanvas(w, h);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(d.source, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h);
    return { img: { data: data.data, width: w, height: h }, width: d.width, height: d.height };
  } finally {
    d.close();
  }
}

/** A smaller copy of a working image. */
export function shrink(img: Img, maxSide: number): Img {
  const k = Math.min(1, maxSide / Math.max(img.width, img.height));
  if (k === 1) return copyImg(img);
  const src = document.createElement('canvas');
  src.width = img.width; src.height = img.height;
  src.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0);
  const w = Math.max(1, Math.round(img.width * k)), h = Math.max(1, Math.round(img.height * k));
  const dst = document.createElement('canvas');
  dst.width = w; dst.height = h;
  const ctx = dst.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, w, h);
  const out = ctx.getImageData(0, 0, w, h);
  src.width = src.height = 1;
  return { data: out.data, width: w, height: h };
}

export const copyImg = (img: Img): Img => ({ data: new Uint8ClampedArray(img.data), width: img.width, height: img.height });

/** Opens the chosen file at preview size. */
export function usePicture(file: File | null, maxSide: number) {
  const [state, setState] = useState<{ pic: Picture | null; error: string | null; loading: boolean }>({ pic: null, error: null, loading: false });
  useEffect(() => {
    if (!file) { setState({ pic: null, error: null, loading: false }); return; }
    let alive = true;
    setState({ pic: null, error: null, loading: true });
    openPreview(file, maxSide)
      .then((pic) => { if (alive) setState({ pic, error: null, loading: false }); })
      .catch((e) => { if (alive) setState({ pic: null, error: messageFor(e).message, loading: false }); });
    return () => { alive = false; };
  }, [file, maxSide]);
  return state;
}

/** Draws a working image into a canvas whenever it changes. */
export function ImgCanvas({ img, className, label }: { img: Img | null; className?: string; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c || !img) return;
    if (c.width !== img.width) c.width = img.width;
    if (c.height !== img.height) c.height = img.height;
    c.getContext('2d')?.putImageData(new ImageData(img.data, img.width, img.height), 0, 0);
  }, [img]);
  return label
    ? <canvas ref={ref} className={className} role="img" aria-label={label} width={img?.width ?? 1} height={img?.height ?? 1} />
    : <canvas ref={ref} className={className} aria-hidden="true" width={img?.width ?? 1} height={img?.height ?? 1} />;
}

/** Counts one use per opened picture, with no file name or content. */
export function useOnce() {
  const done = useRef(false);
  return {
    reset: () => { done.current = false; },
    run: (fn: () => void) => { if (!done.current) { done.current = true; fn(); } },
  };
}
