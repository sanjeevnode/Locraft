// Shared React parts of the image-social hands-on tools: opening an image (capped so a large photo stays quick),
// the studio layout, setting groups, an image picker for logos and backgrounds, and counting a use once.
import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Button } from '@/components/ui/Button';
import { Dropzone } from '@/components/ui/Dropzone';
import { Alert } from '@/components/ui/Alert';
import { Field } from '@/components/tool/Field';
import { FileName } from '@/components/custom/shared';
import { ACCEPT, type OptionSpec, type OptionValue } from '@/engines/kit';
import { messageFor } from '@/engines/errors';
import { recordUse } from '@/lib/history';
import { formatBytes } from '@/lib/format';
import { canvasOf, loadFonts } from './image-social-draw';

/** Counts one use of the tool, the first time it makes something. Only the tool's name is recorded. */
export function useRecordOnce(slug: string) {
  const done = useRef(false);
  return useCallback(() => {
    if (done.current) return;
    done.current = true;
    recordUse(slug, 0);
  }, [slug]);
}

/** Turns true (and the returned number goes up) once the site's fonts are ready for drawing. */
export function useFonts(weights: number[] = []): number {
  const [tick, setTick] = useState(0);
  const key = weights.join(',');
  useEffect(() => {
    let alive = true;
    loadFonts(undefined, weights).then(() => { if (alive) setTick((t) => t + 1); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return tick;
}

/** Largest working copy kept of an opened photo: browsers cannot draw much more than this. */
const MAX_WORK_PIXELS = 16_000_000;
const MAX_WORK_SIDE = 8192;
const PREVIEW_SIDE = 1600;

export interface Source {
  /** Working copy, at most 16 megapixels. */
  full: HTMLCanvasElement;
  /** Small copy for quick previews. */
  preview: HTMLCanvasElement;
  /** The size of the file itself. */
  width: number;
  height: number;
  /** True when the working copy is smaller than the file. */
  reduced: boolean;
}

/** Opens an image file into a working copy and a preview copy. The decoded file is released straight away. */
export function useSource(file: File | null) {
  const [state, setState] = useState<{ src: Source | null; error: string | null; loading: boolean }>({ src: null, error: null, loading: false });
  useEffect(() => {
    if (!file) { setState({ src: null, error: null, loading: false }); return; }
    let alive = true;
    setState({ src: null, error: null, loading: true });
    (async () => {
      try {
        const { decodeImage } = await import('@/engines/image');
        const img = await decodeImage(file, 2);
        try {
          const s = Math.min(1, Math.sqrt(MAX_WORK_PIXELS / (img.width * img.height)), MAX_WORK_SIDE / Math.max(img.width, img.height));
          const { canvas: full, ctx } = canvasOf(img.width * s, img.height * s);
          ctx.drawImage(img.source, 0, 0, full.width, full.height);
          const p = Math.min(1, PREVIEW_SIDE / Math.max(full.width, full.height));
          const { canvas: preview, ctx: pctx } = canvasOf(full.width * p, full.height * p);
          pctx.drawImage(full, 0, 0, preview.width, preview.height);
          if (alive) setState({ src: { full, preview, width: img.width, height: img.height, reduced: s < 1 }, error: null, loading: false });
        } finally { img.close(); }
      } catch (e) {
        if (alive) setState({ src: null, error: messageFor(e).message, loading: false });
      }
    })();
    return () => { alive = false; };
  }, [file]);
  return state;
}

/** One setting, drawn by the site's own settings control so it looks and behaves like every other tool. */
export function Opt<T extends OptionValue>({ spec, value, set }: { spec: OptionSpec; value: T; set: (v: T) => void }) {
  return <Field spec={spec} value={value} onChange={(v) => set(v as T)} />;
}

export function Group({ title, children, id }: { title: string; children: ReactNode; id?: string }) {
  return (
    <section className="isx-group" aria-labelledby={id}>
      <h2 className="isx-group__title" id={id}>{title}</h2>
      {children}
    </section>
  );
}

/**
 * The two-part layout: the picture on the left (on top on phones), the settings beside it. `below` goes under the
 * picture on wide screens and after the settings on phones (results, meta tags).
 */
export function Studio({ label, stage, panel, head, below }: { label: string; stage: ReactNode; panel: ReactNode; head?: ReactNode; below?: ReactNode }) {
  // Set once the tool has mounted and takes input (tests wait for it).
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  return (
    <div className="isx" aria-label={label} data-ready={ready || undefined}>
      {head}
      <div className={below ? 'isx__body isx__body--below' : 'isx__body'}>
        <div className="isx__stage">{stage}</div>
        <div className="isx__panel">{panel}</div>
        {below ? <div className="isx__below">{below}</div> : null}
      </div>
    </div>
  );
}

/** Before a file is open: one wide drop area. */
export function Start({ onFile, title, hint, error }: { onFile: (f: File | null) => void; title: string; hint: string; error?: string | null }) {
  return (
    <div className="isx-start">
      <Dropzone onFiles={(f) => onFile(f[0] ?? null)} accept={ACCEPT.IMAGES.label} acceptTypes={ACCEPT.IMAGES.types} multiple={false} title={title} hint={hint} buttonLabel="Choose an image" />
      {error ? <Alert tone="danger" title="Could not open this file">{error}</Alert> : null}
    </div>
  );
}

/** The open file's name and size, with Choose another. */
export function FileBar({ file, src, onFile }: { file: File; src: Source | null; onFile: (f: File | null) => void }) {
  return (
    <div className="isx-file">
      <div className="isx-file__doc">
        <FileName name={file.name} className="isx-file__name" />
        <span className="isx-file__meta">{src ? `${src.width} × ${src.height} px, ${formatBytes(file.size)}` : formatBytes(file.size)}</span>
      </div>
      <Button variant="ghost" size="sm" icon="refresh" onClick={() => onFile(null)}>Choose another</Button>
    </div>
  );
}

/** A small control to add an optional image (a logo, a background photo), show its name, and remove it. */
export function ImagePick({ label, file, onFile, id }: { label: string; file: File | null; onFile: (f: File | null) => void; id: string }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="field">
      <span className="field__label" id={`${id}-label`}>{label}</span>
      <div className="isx-pick">
        <input ref={input} id={id} type="file" className="lc-sr" accept={ACCEPT.IMAGES.types} aria-labelledby={`${id}-label`}
          onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ''; }} />
        {file ? <FileName name={file.name} className="isx-pick__name" /> : <span className="isx-pick__none">None</span>}
        <Button size="sm" onClick={() => input.current?.click()}>{file ? 'Change' : 'Open image'}</Button>
        {file ? <Button size="sm" variant="ghost" onClick={() => onFile(null)}>Remove</Button> : null}
      </div>
    </div>
  );
}

/** A canvas that is redrawn by `draw` whenever `deps` change, at most once per frame. */
export function useDraw(ref: RefObject<HTMLCanvasElement | null>, draw: (c: HTMLCanvasElement) => void, deps: unknown[]) {
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const f = requestAnimationFrame(() => draw(c));
    return () => cancelAnimationFrame(f);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

/** Copies text, reporting whether the browser allowed it. */
export async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

/** Image files for a picker or handoff: only the first that the browser can draw. */
export const firstImage = (files: File[]) => files.find((f) => /^image\//.test(f.type) || /\.(jpe?g|png|webp|avif|gif|bmp)$/i.test(f.name)) ?? null;
