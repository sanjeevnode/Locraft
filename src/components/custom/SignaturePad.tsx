import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { ACCEPT } from '@/engines/kit';

type Sig = { png: Uint8Array; src: string; aspect: number };
const INKS = [['#111111', 'Black'], ['#1f3a93', 'Blue']] as const;

/** Crops a canvas to its drawn pixels and returns it as a transparent PNG. */
async function trimToPng(source: HTMLCanvasElement): Promise<Sig | null> {
  const ctx = source.getContext('2d')!;
  const { width: w, height: h } = source;
  const d = ctx.getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 10) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return null;
  const pad = 6;
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(w - 1, x1 + pad); y1 = Math.min(h - 1, y1 + pad);
  const out = document.createElement('canvas');
  out.width = x1 - x0 + 1; out.height = y1 - y0 + 1;
  out.getContext('2d')!.drawImage(source, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
  const blob = await new Promise<Blob | null>((r) => out.toBlob(r, 'image/png'));
  if (!blob) return null;
  return { png: new Uint8Array(await blob.arrayBuffer()), src: out.toDataURL('image/png'), aspect: out.width / out.height };
}

export function SignaturePad({ onDone, onCancel }: { onDone: (s: Sig) => void; onCancel: () => void }) {
  const [tab, setTab] = useState<'draw' | 'type' | 'upload'>('draw');
  const [ink, setInk] = useState<string>(INKS[0][0]);
  const [typed, setTyped] = useState('');
  const [empty, setEmpty] = useState(true);
  const [upload, setUpload] = useState<Sig | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const last = useRef<{ x: number; y: number } | null>(null);
  const dialog = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const r = c.getBoundingClientRect();
    c.width = Math.round(r.width * 2); c.height = Math.round(r.height * 2);
    setEmpty(true);
  }, [tab]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onCancel(); };
    window.addEventListener('keydown', onKey);
    dialog.current?.focus();
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  // Typed signatures are drawn in the handwriting-like italic serif.
  useEffect(() => {
    if (tab !== 'type' || !canvasRef.current) return;
    const c = canvasRef.current, ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, c.width, c.height);
    if (!typed.trim()) { setEmpty(true); return; }
    let size = c.height * 0.5;
    ctx.font = `italic ${size}px "Instrument Serif", Georgia, serif`;
    while (ctx.measureText(typed).width > c.width * 0.9 && size > 12) { size -= 4; ctx.font = `italic ${size}px "Instrument Serif", Georgia, serif`; }
    ctx.fillStyle = ink;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(typed, c.width / 2, c.height / 2);
    setEmpty(false);
  }, [typed, ink, tab]);

  const pos = (e: PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * e.currentTarget.width, y: ((e.clientY - r.top) / r.height) * e.currentTarget.height };
  };
  const draw = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!last.current) return;
    const p = pos(e);
    const ctx = e.currentTarget.getContext('2d')!;
    ctx.strokeStyle = ink;
    ctx.lineWidth = Math.max(3, e.currentTarget.width / 180) * (e.pressure && e.pointerType === 'pen' ? 0.6 + e.pressure : 1);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(last.current.x, last.current.y);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    last.current = p;
    setEmpty(false);
  };

  async function uploadImage(file: File) {
    const { decodeImage } = await import('@/engines/image');
    const img = await decodeImage(file);
    try {
      const c = document.createElement('canvas');
      const s = Math.min(1, 1200 / Math.max(img.width, img.height));
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      const ctx = c.getContext('2d')!;
      ctx.drawImage(img.source, 0, 0, c.width, c.height);
      // Photos of signatures on paper: make the paper transparent.
      const data = ctx.getImageData(0, 0, c.width, c.height);
      const d = data.data;
      for (let i = 0; i < d.length; i += 4) {
        const l = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
        if (l > 200) d[i + 3] = 0; else if (l > 150) d[i + 3] = Math.round(d[i + 3] * (200 - l) / 50);
      }
      ctx.putImageData(data, 0, 0);
      setUpload(await trimToPng(c));
    } finally { img.close(); }
  }

  async function done() {
    if (tab === 'upload') { if (upload) onDone(upload); return; }
    const s = canvasRef.current ? await trimToPng(canvasRef.current) : null;
    if (s) onDone(s);
  }

  return (
    <div className="modal" role="presentation" onPointerDown={(e) => { if (e.target === e.currentTarget) onCancel(); }}>
      <div className="modal__box" role="dialog" aria-modal="true" aria-label="Create your signature" tabIndex={-1} ref={dialog}>
        <div className="modal__head">
          <h2 className="h-section">Your signature</h2>
          <IconButton icon="x" label="Close" onClick={onCancel} />
        </div>
        <div className="seg" role="tablist" aria-label="How to make it">
          {(['draw', 'type', 'upload'] as const).map((t) => <button key={t} type="button" role="tab" aria-selected={tab === t} className={tab === t ? 'on' : undefined} onClick={() => setTab(t)}>{t === 'draw' ? 'Draw' : t === 'type' ? 'Type' : 'Upload'}</button>)}
        </div>
        {tab === 'type' ? <input className="textfield" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Type your name" autoFocus aria-label="Your name" /> : null}
        {tab !== 'upload' ? (
          <canvas ref={canvasRef} className={['sigpad', tab === 'draw' ? 'sigpad--draw' : ''].join(' ')} aria-label={tab === 'draw' ? 'Draw your signature here' : 'Preview of your typed signature'}
            onPointerDown={(e) => { if (tab !== 'draw') return; e.currentTarget.setPointerCapture(e.pointerId); last.current = pos(e); }}
            onPointerMove={tab === 'draw' ? draw : undefined}
            onPointerUp={() => { last.current = null; }} onPointerCancel={() => { last.current = null; }} />
        ) : (
          <div className="sigpad sigpad--upload">
            {upload ? <img src={upload.src} alt="Your signature" /> : <Button variant="secondary" icon="upload" onClick={() => document.getElementById('sig-upload')?.click()}>Choose an image</Button>}
            <input id="sig-upload" type="file" className="lc-sr" tabIndex={-1} aria-hidden="true" accept={ACCEPT.IMAGES.types} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) uploadImage(f); }} />
          </div>
        )}
        <div className="modal__row">
          {tab !== 'upload' ? (
            <div className="inks" role="radiogroup" aria-label="Ink colour">
              {INKS.map(([c, label]) => <button key={c} type="button" role="radio" aria-checked={ink === c} aria-label={label} className={['ink', ink === c ? 'on' : ''].join(' ')} style={{ background: c }} onClick={() => setInk(c)} />)}
            </div>
          ) : <span />}
          <div className="modal__actions">
            {tab === 'draw' ? <Button variant="ghost" onClick={() => { const c = canvasRef.current; c?.getContext('2d')?.clearRect(0, 0, c.width, c.height); setEmpty(true); }}>Clear</Button> : null}
            <Button variant="primary" onClick={done} disabled={tab === 'upload' ? !upload : empty}>Use this signature</Button>
          </div>
        </div>
      </div>
    </div>
  );
}
