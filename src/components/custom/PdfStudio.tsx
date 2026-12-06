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
import { SingleFile, Studio } from './shared';
import { SignaturePad } from './SignaturePad';
import { ContinueWith } from '@/components/tool/ContinueWith';

type Kind = 'text' | 'box' | 'whiteout' | 'highlight' | 'ellipse' | 'image' | 'redact';
type Tool = 'select' | Kind | 'signature' | 'date';
interface Obj { id: string; page: number; kind: Kind; x: number; y: number; w: number; h: number; text?: string; size?: number; color?: string; font?: 'sans' | 'serif' | 'mono'; bold?: boolean; src?: string; png?: Uint8Array; aspect?: number }
type Mode = 'pdf-editor' | 'pdf-signer' | 'pdf-redactor';

const TOOLS: Record<Mode, [Tool, string, IconName][]> = {
  'pdf-editor': [['select', 'Select', 'arrow-up'], ['text', 'Text', 'type'], ['whiteout', 'Whiteout', 'eraser'], ['highlight', 'Highlight', 'pen'], ['box', 'Rectangle', 'square'], ['ellipse', 'Ellipse', 'globe'], ['image', 'Image', 'image']],
  'pdf-signer': [['select', 'Select', 'arrow-up'], ['signature', 'Signature', 'pen'], ['text', 'Text', 'type'], ['date', 'Date', 'clock']],
  'pdf-redactor': [['select', 'Select', 'arrow-up'], ['redact', 'Redact area', 'square']],
};
const DRAG_KINDS = new Set<Tool>(['whiteout', 'highlight', 'box', 'ellipse', 'redact']);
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
function PageView({ doc, pageNo, objects, selected, tool, onCreate, onSelect, onChange }: {
  doc: PdfDoc; pageNo: number; objects: Obj[]; selected: string | null; tool: Tool;
  onCreate: (o: Omit<Obj, 'id'>, pageAspect: number) => void; onSelect: (id: string | null) => void; onChange: (id: string, patch: Partial<Obj>) => void;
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
      const width = Math.min(holder.current?.clientWidth || 800, 1000);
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
  }, [doc, pageNo]);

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
    <div className="pdfpage" ref={holder} style={{ aspectRatio: `1 / ${aspect}` }}>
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
  const imageInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setObjects([]); setSelected(null); setResult(null); setError(null); setPageNo(0); setPages(0);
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
  const remove = (id: string) => { setObjects((list) => list.filter((o) => o.id !== id)); setSelected(null); };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.key === 'Delete' || e.key === 'Backspace') && selected && !(e.target as HTMLElement).closest('input, textarea, select')) { e.preventDefault(); remove(selected); }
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
      setObjects((list) => [...list, ...added]);
    } catch (e) { setError(messageFor(e).message); }
    setBusy(false);
  }

  async function save() {
    if (!file) return;
    setBusy(true); setError(null);
    try {
      if (mode === 'pdf-redactor') {
        const boxes = new Map<number, { x: number; y: number; w: number; h: number }[]>();
        for (const o of objects) if (o.kind === 'redact') boxes.set(o.page, [...(boxes.get(o.page) ?? []), o]);
        const { rasterizePdf } = await import('@/engines/pdfjs');
        setResult(await rasterizePdf(file, { scale: 2.5, gray: false, quality: 0.9, boxes, only: new Set(boxes.keys()) }, () => {}));
      } else {
        const { applyEdits } = await import('@/engines/pdfedit');
        setResult(await applyEdits(file, objects.map((o) => ({ page: o.page, kind: o.kind as never, x: o.x, y: o.y, w: o.w, h: o.h, text: o.text, size: o.size, color: o.color, font: o.font, bold: o.bold, image: o.png ? { bytes: o.png, type: 'png' } : undefined }))));
      }
      recordUse(slug, 1);
    } catch (e) { setError(messageFor(e).message); countRun(slug, 0, 1); }
    setBusy(false);
  }

  const outName = file ? `${baseName(file.name)}-${mode === 'pdf-signer' ? 'signed' : mode === 'pdf-redactor' ? 'redacted' : 'edited'}.pdf` : 'edited.pdf';
  const count = objects.length;
  const primary = result
    ? <Button variant="primary" size="lg" block icon="download" onClick={() => downloadBlob(result, outName)}>Download {outName}</Button>
    : <Button variant="primary" size="lg" block disabled={!doc || !count || busy} onClick={save} iconRight="arrow-right">{busy ? 'Working…' : mode === 'pdf-signer' ? 'Save signed PDF' : mode === 'pdf-redactor' ? `Redact ${count || ''} area${count === 1 ? '' : 's'}`.replace('  ', ' ') : 'Save PDF'}</Button>;

  const stage = (
    <div className="studio__stack">
      <SingleFile file={file} onFile={setFile} accept={ACCEPT.PDF.label} acceptTypes={ACCEPT.PDF.types} title="Drop a PDF here" />
      {error ? <Alert tone="danger" title="Something needs attention">{error}</Alert> : null}
      {doc ? (
        <>
          <div className="pdftools" role="toolbar" aria-label="Tools">
            {TOOLS[mode].map(([t, label, icon]) => (
              <button key={t} type="button" className={['pdftools__btn', tool === t ? 'on' : ''].join(' ')} aria-pressed={tool === t}
                onClick={() => { setTool(t); if (t === 'signature' && !signature) setPadOpen(true); if (t === 'image' && !pendingImage) imageInput.current?.click(); }}>
                <Icon name={icon} size={18} />{label}
              </button>
            ))}
          </div>
          <p className="muted pdfhint">{tool === 'select' ? 'Drag things to move them; drag the corner to resize. Press Delete to remove.' : DRAG_KINDS.has(tool) ? 'Drag on the page to draw the area.' : 'Click the page where it should go.'}</p>
          <PageView doc={doc} pageNo={pageNo} objects={objects.filter((o) => o.page === pageNo)} selected={selected} tool={tool} onCreate={create} onSelect={setSelected} onChange={update} />
          <div className="pdfnav">
            <IconButton icon="arrow-left" label="Previous page" onClick={() => setPageNo((p) => Math.max(0, p - 1))} disabled={pageNo === 0} />
            <span>Page {pageNo + 1} of {pages}</span>
            <IconButton icon="arrow-right" label="Next page" onClick={() => setPageNo((p) => Math.min(pages - 1, p + 1))} disabled={pageNo >= pages - 1} />
          </div>
        </>
      ) : null}
      {result ? <Alert tone="success" title={`${outName} is ready`} action={<Button size="sm" variant="secondary" icon="download" onClick={() => downloadBlob(result, outName)}>Download</Button>}>{formatBytes(result.size)} · made on this device.</Alert> : null}
      {result ? <ContinueWith slug={slug} results={[{ blob: result, name: outName }]} /> : null}
      <input ref={imageInput} type="file" className="lc-sr" tabIndex={-1} aria-hidden="true" accept={ACCEPT.IMAGES.types}
        onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) { try { setPendingImage(await imageToPng(f)); setTool('image'); } catch (err) { setError(messageFor(err).message); } } }} />
      {padOpen ? <SignaturePad onCancel={() => setPadOpen(false)} onDone={(s) => { setSignature(s); setPadOpen(false); setTool('signature'); }} /> : null}
    </div>
  );

  const panel = (
    <>
      <h2 className="h-section">{mode === 'pdf-redactor' ? 'Redact' : sel ? 'Selected' : 'Edit'}</h2>
      {mode === 'pdf-redactor' ? (
        <>
          <div className="field">
            <label className="field__label" htmlFor="find">Find and redact text</label>
            <div className="colorfield">
              <input id="find" className="textfield" value={find} placeholder="Name, number or word" onChange={(e) => setFind(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') findAndRedact(); }} />
              <Button variant="secondary" onClick={findAndRedact} disabled={!doc || busy}>Find</Button>
            </div>
            <div className="chips-inline">
              {[['@emails', 'Emails'], ['@phones', 'Phone numbers'], ['@numbers', 'Long numbers']].map(([k, l]) => <button key={k} type="button" className="lc-chip" onClick={() => setFind(k)}>{l}</button>)}
            </div>
          </div>
          <p className="runner__hint"><Icon name="info" size={16} />Redacted pages are turned into pictures, so the hidden text is truly gone and cannot be copied back. Other pages stay as they are.</p>
        </>
      ) : null}
      {sel && sel.kind === 'text' ? (
        <>
          <div className="field">
            <label className="field__label" htmlFor="obj-text">Text</label>
            <textarea id="obj-text" className="textfield textfield--area" rows={3} value={sel.text ?? ''} onChange={(e) => update(sel.id, { text: e.target.value })} autoFocus />
          </div>
          <div className="field">
            <div className="field__row"><label className="field__label" htmlFor="obj-size">Size</label><span className="field__value">{Math.round((sel.size ?? 0.02) * 800)}</span></div>
            <input id="obj-size" className="range" type="range" min={0.008} max={0.08} step={0.001} value={sel.size ?? 0.02} onChange={(e) => update(sel.id, { size: Number(e.target.value) })} />
          </div>
          <div className="field">
            <span className="field__label">Font</span>
            <div className="seg" role="radiogroup" aria-label="Font">
              {(['sans', 'serif', 'mono'] as const).map((f) => <button key={f} type="button" role="radio" aria-checked={(sel.font ?? 'sans') === f} className={(sel.font ?? 'sans') === f ? 'on' : undefined} onClick={() => update(sel.id, { font: f })}>{f === 'sans' ? 'Sans' : f === 'serif' ? 'Serif' : 'Mono'}</button>)}
            </div>
          </div>
          <div className="field field__row"><span className="field__label">Bold</span><button type="button" role="switch" aria-checked={Boolean(sel.bold)} aria-label="Bold" className="switch" onClick={() => update(sel.id, { bold: !sel.bold })} /></div>
        </>
      ) : null}
      {sel && (sel.kind === 'text' || sel.kind === 'box' || sel.kind === 'ellipse' || sel.kind === 'highlight') ? (
        <div className="field">
          <label className="field__label" htmlFor="obj-color">Colour</label>
          <div className="colorfield"><input id="obj-color" type="color" value={sel.color ?? '#000000'} onChange={(e) => update(sel.id, { color: e.target.value })} /><code>{sel.color}</code></div>
        </div>
      ) : null}
      {sel ? <Button variant="secondary" icon="trash" onClick={() => remove(sel.id)}>Remove</Button> : null}
      {mode === 'pdf-signer' && signature ? <Button variant="ghost" icon="pen" onClick={() => setPadOpen(true)}>New signature</Button> : null}
      {!sel && mode !== 'pdf-redactor' ? <p className="muted">{doc ? 'Pick a tool, then click or drag on the page.' : 'Open a PDF to start.'}</p> : null}
      {count ? <p className="muted">{count} change{count === 1 ? '' : 's'} on {new Set(objects.map((o) => o.page)).size} page{new Set(objects.map((o) => o.page)).size === 1 ? '' : 's'}.</p> : null}
      <div className="runner__primary">{primary}</div>
    </>
  );

  return <Studio label={name} stage={stage} panel={panel} bar={doc ? primary : undefined} />;
}
