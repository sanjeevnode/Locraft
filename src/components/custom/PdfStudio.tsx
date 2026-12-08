import { useCallback, useEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Icon, type IconName } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { ACCEPT } from '@/engines/kit';
import { messageFor } from '@/engines/errors';
import { downloadBlob } from '@/lib/download';
import { recordUse } from '@/lib/history';
import { countRun } from '@/lib/stats';
import { useHandoff } from '@/lib/handoff';
import { baseName, formatBytes } from '@/lib/format';
import { Workbench } from './shared';
import { SignaturePad } from './SignaturePad';
import { ContinueWith } from '@/components/tool/ContinueWith';

type Kind = 'text' | 'box' | 'whiteout' | 'highlight' | 'ellipse' | 'image' | 'redact';
type Tool = 'select' | Kind | 'signature' | 'date';
interface Obj { id: string; page: number; kind: Kind; x: number; y: number; w: number; h: number; text?: string; size?: number; color?: string; font?: 'sans' | 'serif' | 'mono'; bold?: boolean; src?: string; png?: Uint8Array; aspect?: number }
type Mode = 'pdf-editor' | 'pdf-signer' | 'pdf-redactor';

const TOOLS: Record<Mode, [Tool, string, IconName][]> = {
  'pdf-editor': [['select', 'Select', 'arrow-up'], ['text', 'Text', 'type'], ['whiteout', 'Whiteout', 'eraser'], ['highlight', 'Highlight', 'pen'], ['box', 'Rectangle', 'square'], ['ellipse', 'Ellipse', 'ellipse'], ['image', 'Image', 'image']],
  'pdf-signer': [['select', 'Select', 'arrow-up'], ['signature', 'Signature', 'pen'], ['text', 'Text', 'type'], ['date', 'Date', 'clock']],
  'pdf-redactor': [['select', 'Select', 'arrow-up'], ['redact', 'Redact area', 'square']],
};
const DRAG_KINDS = new Set<Tool>(['whiteout', 'highlight', 'box', 'ellipse', 'redact']);
const KIND_LABEL: Record<Kind, string> = { text: 'Text', box: 'Rectangle', whiteout: 'Whiteout', highlight: 'Highlight', ellipse: 'Ellipse', image: 'Image', redact: 'Redaction' };
let seq = 0;
const nid = () => `o${++seq}`;
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

type PdfDoc = Awaited<ReturnType<typeof import('@/engines/pdfjs').open>>;

async function imageToPng(file: File): Promise<{ png: Uint8Array; src: string; aspect: number }> {
  const { decodeImage, makeCanvas, encodeCanvas } = await import('@/engines/image');
  const img = await decodeImage(file);
  try {
    const s = Math.min(1, 1600 / Math.max(img.width, img.height));
    const { canvas, ctx } = makeCanvas(Math.round(img.width * s), Math.round(img.height * s));
    ctx.drawImage(img.source, 0, 0, canvas.width, canvas.height);
    const blob = await encodeCanvas(canvas, 'image/png');
    return { png: new Uint8Array(await blob.arrayBuffer()), src: canvas.toDataURL('image/png'), aspect: canvas.width / canvas.height };
  } finally { img.close(); }
}

/** One rendered page with the objects placed on it. */
function PageView({ doc, pageNo, objects, selected, tool, zoom, onCreate, onSelect, onChange, onBegin }: {
  doc: PdfDoc; pageNo: number; objects: Obj[]; selected: string | null; tool: Tool; zoom: number;
  onCreate: (o: Omit<Obj, 'id'>, pageAspect: number) => void; onSelect: (id: string | null) => void; onChange: (id: string, patch: Partial<Obj>) => void; onBegin: () => void;
}) {
  const holder = useRef<HTMLDivElement>(null);
  const overlay = useRef<HTMLDivElement>(null);
  const [aspect, setAspect] = useState(1.414);
  const [draft, setDraft] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const drag = useRef<{ kind: 'new' | 'move' | 'resize'; id?: string; sx: number; sy: number; start: { x: number; y: number; w: number; h: number } } | null>(null);

  useEffect(() => {
    let cancelled = false;
    let task: { cancel(): void; promise: Promise<void> } | null = null;
    (async () => {
      const page = await doc.getPage(pageNo + 1);
      const base = page.getViewport({ scale: 1 });
      if (cancelled) return;
      setAspect(base.height / base.width);
      const width = Math.min(holder.current?.clientWidth || 800, 2400);
      const scale = (width / base.width) * Math.min(2, window.devicePixelRatio || 1);
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      const t = page.render({ canvas, canvasContext: ctx, viewport });
      task = t;
      try { await t.promise; } catch { return; }
      if (cancelled || !holder.current) return;
      canvas.className = 'pdfpage__canvas';
      holder.current.querySelector('canvas')?.remove();
      holder.current.prepend(canvas);
    })();
    return () => { cancelled = true; task?.cancel(); };
  }, [doc, pageNo, zoom]);

  const point = (e: RPointerEvent) => {
    const r = overlay.current!.getBoundingClientRect();
    return { x: clamp01((e.clientX - r.left) / r.width), y: clamp01((e.clientY - r.top) / r.height) };
  };
  const down = (e: RPointerEvent) => {
    if (e.button !== 0) return;
    const p = point(e);
    if (tool === 'select') { onSelect(null); return; }
    e.preventDefault();
    overlay.current!.setPointerCapture(e.pointerId);
    if (DRAG_KINDS.has(tool)) { drag.current = { kind: 'new', sx: p.x, sy: p.y, start: { x: p.x, y: p.y, w: 0, h: 0 } }; setDraft({ x: p.x, y: p.y, w: 0, h: 0 }); }
    else onCreate({ page: pageNo, kind: 'text', x: p.x, y: p.y, w: 0.3, h: 0.04 }, aspect);
  };
  const startObj = (e: RPointerEvent, o: Obj, kind: 'move' | 'resize') => {
    e.stopPropagation();
    e.preventDefault();
    onBegin();
    onSelect(o.id);
    overlay.current!.setPointerCapture(e.pointerId);
    const p = point(e);
    drag.current = { kind, id: o.id, sx: p.x, sy: p.y, start: { x: o.x, y: o.y, w: o.w, h: o.h } };
  };
  const move = (e: RPointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const p = point(e);
    const dx = p.x - d.sx, dy = p.y - d.sy;
    if (d.kind === 'new') setDraft({ x: Math.min(d.sx, p.x), y: Math.min(d.sy, p.y), w: Math.abs(dx), h: Math.abs(dy) });
    else if (d.kind === 'move') onChange(d.id!, { x: clamp01(Math.min(d.start.x + dx, 1 - d.start.w)), y: clamp01(Math.min(d.start.y + dy, 1 - d.start.h)) });
    else {
      const o = objects.find((x) => x.id === d.id);
      let w = Math.max(0.01, Math.min(d.start.w + dx, 1 - d.start.x));
      let h = Math.max(0.01, Math.min(d.start.h + dy, 1 - d.start.y));
      if (o?.aspect) h = (w / o.aspect) / aspect;
      if (o?.kind === 'text') { onChange(d.id!, { size: Math.max(0.006, (o.size ?? 0.02) * (1 + dy / Math.max(0.02, d.start.h))) }); return; }
      onChange(d.id!, { w, h });
    }
  };
  const up = () => {
    const d = drag.current;
    drag.current = null;
    if (d?.kind === 'new' && draft) {
      if (draft.w > 0.005 && draft.h > 0.005) onCreate({ page: pageNo, kind: tool as Kind, ...draft, color: tool === 'highlight' ? '#ffe14d' : '#d22d2d' }, aspect);
      setDraft(null);
    }
  };

  const pct = (v: number) => `${v * 100}%`;
  return (
    <div className="pdfpage" ref={holder} style={{ aspectRatio: `1 / ${aspect}`, width: `${zoom * 100}%`, maxWidth: zoom === 1 ? undefined : 'none' }}>
      <div ref={overlay} className={['pdfpage__overlay', tool !== 'select' ? 'pdfpage__overlay--create' : ''].join(' ')} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        {objects.map((o) => (
          <div key={o.id} className={['pobj', `pobj--${o.kind}`, selected === o.id ? 'pobj--selected' : ''].join(' ')}
            style={{ left: pct(o.x), top: pct(o.y), width: o.kind === 'text' ? undefined : pct(o.w), height: o.kind === 'text' ? undefined : pct(o.h), color: o.color, borderColor: o.kind === 'box' || o.kind === 'ellipse' ? o.color : undefined, background: o.kind === 'highlight' ? o.color : undefined, fontSize: o.kind === 'text' ? `${(o.size ?? 0.02) * aspect * 100}cqw` : undefined }}
            onPointerDown={(e) => startObj(e, o, 'move')}>
            {o.kind === 'text' ? <span className={`pobj__text pobj__text--${o.font ?? 'sans'}`} style={{ fontWeight: o.bold ? 700 : 400 }}>{o.text || 'Text'}</span> : null}
            {o.kind === 'image' && o.src ? <img src={o.src} alt="" draggable={false} /> : null}
            {selected === o.id ? <span className="pobj__handle" onPointerDown={(e) => startObj(e, o, 'resize')} aria-hidden="true" /> : null}
          </div>
        ))}
        {draft ? <div className={`pobj pobj--${tool} pobj--draft`} style={{ left: pct(draft.x), top: pct(draft.y), width: pct(draft.w), height: pct(draft.h) }} /> : null}
      </div>
    </div>
  );
}

/** A page in the rail: drawn small when it scrolls into view. */
function Thumb({ doc, n, current, edited, onPick }: { doc: PdfDoc; n: number; current: boolean; edited: boolean; onPick: (n: number) => void }) {
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let done = false;
    let task: { cancel(): void; promise: Promise<void> } | null = null;
    const io = new IntersectionObserver(async ([entry]) => {
      if (!entry.isIntersecting || done) return;
      done = true;
      io.disconnect();
      const page = await doc.getPage(n + 1);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: 176 / base.width });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      task = page.render({ canvas, canvasContext: ctx, viewport });
      try { await task.promise; } catch { return; }
      el.style.aspectRatio = '';
      el.replaceChildren(canvas);
    }, { rootMargin: '200px' });
    io.observe(el);
    return () => { io.disconnect(); task?.cancel(); };
  }, [doc, n]);
  return (
    <button type="button" className="thumb" aria-current={current ? 'page' : undefined} aria-label={`Page ${n + 1}${edited ? ', edited' : ''}`} onClick={() => onPick(n)}>
      <span className="thumb__page" ref={box} style={{ aspectRatio: '1 / 1.414' }} />
      <span>{n + 1}</span>
      {edited ? <span className="thumb__edited">Edited</span> : null}
    </button>
  );
}

const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2];
const DROP_HINT: Record<Mode, string> = {
  'pdf-editor': 'Add text, whiteout, highlights, shapes and images, then download the new PDF.',
  'pdf-signer': 'Draw or upload your signature, place it and add a date, then download the signed PDF.',
  'pdf-redactor': 'Black out text or areas for good, then download the redacted PDF.',
};

export default function PdfStudio({ slug, name }: { slug: string; name: string }) {
  const mode = slug as Mode;
  const [file, setFile] = useState<File | null>(null);
  useHandoff((files) => setFile(files[0] ?? null));
  const [doc, setDoc] = useState<PdfDoc | null>(null);
  const [pages, setPages] = useState(0);
  const [pageNo, setPageNo] = useState(0);
  const [objects, setObjects] = useState<Obj[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [tool, setTool] = useState<Tool>(mode === 'pdf-signer' ? 'signature' : mode === 'pdf-redactor' ? 'redact' : 'text');
  const [signature, setSignature] = useState<{ png: Uint8Array; src: string; aspect: number } | null>(null);
  const [padOpen, setPadOpen] = useState(false);
  const [pendingImage, setPendingImage] = useState<{ png: Uint8Array; src: string; aspect: number } | null>(null);
  const [find, setFind] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Blob | null>(null);
  const [zoom, setZoom] = useState(1);
  const imageInput = useRef<HTMLInputElement>(null);

  // Undo and redo: snapshots of the changes, taken when an action starts.
  const past = useRef<Obj[][]>([]);
  const future = useRef<Obj[][]>([]);
  const [, setHistoryTick] = useState(0);
  const latest = useRef(objects);
  latest.current = objects;
  const checkpoint = useCallback(() => {
    past.current.push(latest.current);
    if (past.current.length > 100) past.current.shift();
    future.current = [];
    setHistoryTick((t) => t + 1);
  }, []);
  const undo = () => {
    const prev = past.current.pop();
    if (!prev) return;
    future.current.push(latest.current);
    setObjects(prev); setSelected(null); setHistoryTick((t) => t + 1);
  };
  const redo = () => {
    const next = future.current.pop();
    if (!next) return;
    past.current.push(latest.current);
    setObjects(next); setSelected(null); setHistoryTick((t) => t + 1);
  };

  useEffect(() => {
    setObjects([]); setSelected(null); setResult(null); setError(null); setPageNo(0); setPages(0); setZoom(1);
    past.current = []; future.current = [];
    if (!file) { setDoc(null); return; }
    let alive = true;
    let opened: PdfDoc | null = null;
    import('@/engines/pdfjs').then(({ open }) => open(file)).then((d) => {
      opened = d;
      if (!alive) { d.loadingTask.destroy(); return; }
      setDoc(d); setPages(d.numPages);
    }).catch((e) => alive && setError(messageFor(e).message));
    return () => { alive = false; opened?.loadingTask.destroy(); };
  }, [file]);

  useEffect(() => { setResult(null); }, [objects]);

  const sel = objects.find((o) => o.id === selected) ?? null;
  const update = useCallback((id: string, patch: Partial<Obj>) => setObjects((list) => list.map((o) => (o.id === id ? { ...o, ...patch } : o))), []);
  const remove = (id: string) => { checkpoint(); setObjects((list) => list.filter((o) => o.id !== id)); setSelected(null); };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).closest('input, textarea, select');
      if ((e.key === 'Delete' || e.key === 'Backspace') && selected && !typing) { e.preventDefault(); remove(selected); }
      if ((e.ctrlKey || e.metaKey) && !typing && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
      if ((e.ctrlKey || e.metaKey) && !typing && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const create = (o: Omit<Obj, 'id'>, pageAspect: number) => {
    const id = nid();
    let obj: Obj = { ...o, id };
    if (tool === 'text' || tool === 'date') obj = { ...obj, kind: 'text', text: tool === 'date' ? new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : 'Your text', size: 0.018, color: '#111111', font: 'sans' };
    else if (tool === 'signature' || tool === 'image') {
      const src = tool === 'signature' ? signature : pendingImage;
      if (!src) { if (tool === 'signature') setPadOpen(true); else imageInput.current?.click(); return; }
      const w = tool === 'signature' ? 0.28 : 0.4;
      obj = { ...obj, kind: 'image', w, h: w / (src.aspect * pageAspect), png: src.png, src: src.src, aspect: src.aspect };
    }
    checkpoint();
    setObjects((list) => [...list, obj]);
    setSelected(id);
    if (obj.kind !== 'redact' && obj.kind !== 'whiteout' && obj.kind !== 'highlight' && obj.kind !== 'box' && obj.kind !== 'ellipse') setTool('select');
  };

  async function findAndRedact() {
    if (!file || !find.trim()) return;
    setBusy(true); setError(null);
    try {
      const { findText } = await import('@/engines/pdfjs');
      const presets: Record<string, string> = { '@emails': '[\\w.+-]+@[\\w-]+\\.[\\w.-]+', '@phones': '\\+?\\d[\\d\\s().-]{7,}\\d', '@numbers': '\\d{4,}' };
      const source = presets[find.trim()] ?? find.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const found = await findText(file, new RegExp(source, 'gi'));
      const added: Obj[] = [];
      for (const [page, rects] of found) for (const r of rects) added.push({ id: nid(), page, kind: 'redact', x: r.x - 0.002, y: r.y, w: r.w + 0.004, h: r.h });
      if (!added.length) setError(`No matches for “${find.trim()}”. Scanned pages have no text to search: draw boxes instead.`);
      else checkpoint();
      setObjects((list) => [...list, ...added]);
    } catch (e) { setError(messageFor(e).message); }
    setBusy(false);
  }

  /** Makes the new PDF from the changes on this device. */
  async function build(): Promise<Blob | null> {
    if (!file) return null;
    try {
      let out: Blob;
      if (mode === 'pdf-redactor') {
        const boxes = new Map<number, { x: number; y: number; w: number; h: number }[]>();
        for (const o of objects) if (o.kind === 'redact') boxes.set(o.page, [...(boxes.get(o.page) ?? []), o]);
        const { rasterizePdf } = await import('@/engines/pdfjs');
        out = await rasterizePdf(file, { scale: 2.5, gray: false, quality: 0.9, boxes, only: new Set(boxes.keys()) }, () => {});
      } else {
        const { applyEdits } = await import('@/engines/pdfedit');
        out = await applyEdits(file, objects.map((o) => ({ page: o.page, kind: o.kind as never, x: o.x, y: o.y, w: o.w, h: o.h, text: o.text, size: o.size, color: o.color, font: o.font, bold: o.bold, image: o.png ? { bytes: o.png, type: 'png' } : undefined })));
      }
      recordUse(slug, 1);
      setResult(out);
      return out;
    } catch (e) { setError(messageFor(e).message); countRun(slug, 0, 1); return null; }
  }

  const outName = file ? `${baseName(file.name)}-${mode === 'pdf-signer' ? 'signed' : mode === 'pdf-redactor' ? 'redacted' : 'edited'}.pdf` : 'edited.pdf';
  const count = objects.length;
  // One step: make the PDF with the changes, then save it.
  async function download() {
    if (!count) return;
    setBusy(true); setError(null);
    const blob = result ?? await build();
    setBusy(false);
    if (blob) downloadBlob(blob, outName);
  }

  const pickTool = (t: Tool) => { setTool(t); if (t === 'signature' && !signature) setPadOpen(true); if (t === 'image' && !pendingImage) imageInput.current?.click(); };
  const toolName = TOOLS[mode].find(([t]) => t === tool)?.[1] ?? '';
  const hint = `${toolName}: ${tool === 'select' ? 'drag to move, use the corner to resize'
    : DRAG_KINDS.has(tool) ? 'drag over the page to draw the area'
    : tool === 'signature' ? 'choose where your signature goes on the page'
    : tool === 'image' ? 'choose where the image goes on the page'
    : tool === 'date' ? 'choose where the date goes on the page'
    : 'choose where the text goes on the page'}`;
  const editedPages = new Set(objects.map((o) => o.page));
  const zoomBy = (dir: 1 | -1) => setZoom((z) => ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, ZOOMS.indexOf(z) + dir))]);

  const tools = doc ? (
    <>
      {TOOLS[mode].map(([t, label, icon]) => (
        <button key={t} type="button" className="bench__tool" aria-pressed={tool === t} onClick={() => pickTool(t)}>
          <Icon name={icon} size={18} /><span className="bench__tool-label">{label}</span>
        </button>
      ))}
      {mode === 'pdf-signer' && signature ? <button type="button" className="bench__tool" onClick={() => setPadOpen(true)}><Icon name="pen" size={18} /><span className="bench__tool-label">New signature</span></button> : null}
      <button type="button" className="bench__tool bench__tool--phone" onClick={undo} disabled={!past.current.length}><Icon name="undo" size={18} /><span className="bench__tool-label">Undo</span></button>
      <button type="button" className="bench__tool bench__tool--phone" onClick={redo} disabled={!future.current.length}><Icon name="redo" size={18} /><span className="bench__tool-label">Redo</span></button>
    </>
  ) : undefined;

  const actions = doc ? (
    <>
      <IconButton icon="undo" label="Undo" onClick={undo} disabled={!past.current.length} />
      <IconButton icon="redo" label="Redo" onClick={redo} disabled={!future.current.length} />
      <span className="bench__sep" aria-hidden="true" />
      <IconButton icon="zoom-out" label="Zoom out" onClick={() => zoomBy(-1)} disabled={zoom === ZOOMS[0]} />
      <span className="bench__zoom">{Math.round(zoom * 100)}%</span>
      <IconButton icon="zoom-in" label="Zoom in" onClick={() => zoomBy(1)} disabled={zoom === ZOOMS[ZOOMS.length - 1]} />
    </>
  ) : undefined;

  const subbar = mode === 'pdf-redactor' && doc ? (
    <>
      <label className="bench__props-label" htmlFor="find">Find and redact</label>
      <input id="find" className="textfield" value={find} placeholder="Word or number" onChange={(e) => setFind(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') findAndRedact(); }} />
      <Button variant="secondary" size="sm" onClick={findAndRedact} disabled={!doc || busy}>Find</Button>
      {[['@emails', 'Emails'], ['@phones', 'Phones'], ['@numbers', 'Long numbers']].map(([k, l]) => <button key={k} type="button" className="lc-chip" onClick={() => setFind(k)}>{l}</button>)}
      <span className="bench__note"><Icon name="info" size={16} />Redacted pages turn into pictures: the text is gone for good</span>
    </>
  ) : undefined;

  // Settings for the selected item, floating over the page.
  const props = sel ? (
    <div onPointerDownCapture={checkpoint} onKeyDownCapture={(e) => { if (e.key.length === 1 || e.key === 'Backspace') { /* one undo step per edit session */ } }} style={{ display: 'contents' }}>
      {sel.kind === 'text' ? (
        <>
          <input id="obj-text" className="textfield" aria-label="Text" value={sel.text ?? ''} onFocus={checkpoint} onChange={(e) => update(sel.id, { text: e.target.value })} />
          <label className="bench__props-label" htmlFor="obj-size">Size</label>
          <input id="obj-size" className="range" type="range" min={0.008} max={0.08} step={0.001} value={sel.size ?? 0.02} onChange={(e) => update(sel.id, { size: Number(e.target.value) })} />
          <span className="bench__zoom">{Math.round((sel.size ?? 0.02) * 800)}</span>
          <div className="seg" role="radiogroup" aria-label="Font">
            {(['sans', 'serif', 'mono'] as const).map((f) => <button key={f} type="button" role="radio" aria-checked={(sel.font ?? 'sans') === f} className={(sel.font ?? 'sans') === f ? 'on' : undefined} onClick={() => update(sel.id, { font: f })}>{f === 'sans' ? 'Sans' : f === 'serif' ? 'Serif' : 'Mono'}</button>)}
          </div>
          <button type="button" className="bench__tool bench__bold" aria-pressed={Boolean(sel.bold)} aria-label="Bold" onClick={() => update(sel.id, { bold: !sel.bold })}><b>B</b></button>
        </>
      ) : <span className="bench__props-label">{KIND_LABEL[sel.kind]}</span>}
      {sel.kind === 'text' || sel.kind === 'box' || sel.kind === 'ellipse' || sel.kind === 'highlight' ? (
        <input id="obj-color" className="bench__swatch" type="color" aria-label="Colour" value={sel.color ?? '#000000'} onChange={(e) => update(sel.id, { color: e.target.value })} />
      ) : null}
      <span className="bench__sep" aria-hidden="true" />
      <IconButton icon="trash" label="Remove" onClick={() => remove(sel.id)} />
    </div>
  ) : undefined;

  const foot = doc ? (
    <>
      <span className="pager">
        <IconButton icon="arrow-left" label="Previous page" size="sm" onClick={() => setPageNo((p) => Math.max(0, p - 1))} disabled={pageNo === 0} />
        <span>Page {pageNo + 1} of {pages}</span>
        <IconButton icon="arrow-right" label="Next page" size="sm" onClick={() => setPageNo((p) => Math.min(pages - 1, p + 1))} disabled={pageNo >= pages - 1} />
      </span>
      <span>{count ? `${count} change${count === 1 ? '' : 's'} on ${editedPages.size} page${editedPages.size === 1 ? '' : 's'}` : 'No changes yet'}</span>
    </>
  ) : undefined;

  const below = (
    <>
      {error ? <Alert tone="danger" title="Something needs attention">{error}</Alert> : null}
      {result ? <Alert tone="success" title={`${outName} is ready`}>{formatBytes(result.size)}, made on this device.</Alert> : null}
      {result ? <ContinueWith slug={slug} results={[{ blob: result, name: outName }]} /> : null}
      <input ref={imageInput} type="file" className="lc-sr" tabIndex={-1} aria-hidden="true" accept={ACCEPT.IMAGES.types}
        onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) { try { setPendingImage(await imageToPng(f)); setTool('image'); } catch (err) { setError(messageFor(err).message); } } }} />
      {padOpen ? <SignaturePad onCancel={() => setPadOpen(false)} onDone={(s) => { setSignature(s); setPadOpen(false); setTool('signature'); }} /> : null}
    </>
  );

  return (
    <Workbench
      label={name}
      file={file}
      onFile={setFile}
      accept={ACCEPT.PDF.label}
      acceptTypes={ACCEPT.PDF.types}
      dropTitle="Drop a PDF here"
      dropHint={DROP_HINT[mode]}
      meta={pages ? `${pages} page${pages === 1 ? '' : 's'}, ${formatBytes(file?.size ?? 0)}` : undefined}
      actions={actions}
      download={doc ? { onClick: download, disabled: !count, busy } : undefined}
      tools={tools}
      hint={doc ? hint : undefined}
      subbar={subbar}
      rail={doc && pages > 1 ? Array.from({ length: pages }, (_, n) => <Thumb key={n} doc={doc} n={n} current={n === pageNo} edited={editedPages.has(n)} onPick={setPageNo} />) : undefined}
      props={props}
      foot={foot}
      loading={Boolean(file && !doc && !error)}
      below={below}
    >
      {doc ? <PageView doc={doc} pageNo={pageNo} zoom={zoom} objects={objects.filter((o) => o.page === pageNo)} selected={selected} tool={tool} onCreate={create} onSelect={setSelected} onChange={update} onBegin={checkpoint} /> : null}
    </Workbench>
  );
}
