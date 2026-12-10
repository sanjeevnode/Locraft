import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Dropzone } from '@/components/ui/Dropzone';
import { IconButton } from '@/components/ui/IconButton';
import { FileName } from '@/components/custom/shared';
import { formatBytes } from '@/lib/format';
import { readSvg } from '@/engines/more/design-graphics';
import { localName, walk } from '@/engines/more/lib/design-graphics-xml';
import { Choice, CopyButton, useRecordOnce } from '@/engines/more/lib/design-graphics-ui';
import css from './design-graphics.css?inline';

type Bg = 'checks' | 'light' | 'dark';
const BG_COLOR: Record<Bg, string | undefined> = { checks: undefined, light: '#ffffff', dark: '#16161a' };
const ZOOMS = [0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8, 12, 16];
const UNIT: Record<string, number> = { px: 1, '': 1, pt: 4 / 3, pc: 16, mm: 96 / 25.4, cm: 96 / 2.54, in: 96, em: 16, ex: 8 };

/** A length in CSS pixels ("10mm" → 37.8), or null for percentages and nonsense. */
function toPx(v: string | undefined): number | null {
  const m = /^\s*([\d.]+(?:e[-+]?\d+)?)\s*(px|pt|pc|mm|cm|in|em|ex)?\s*$/i.exec(v ?? '');
  if (!m) return null;
  const n = Number(m[1]) * UNIT[(m[2] ?? '').toLowerCase()];
  return Number.isFinite(n) && n > 0 ? n : null;
}

interface Opened { text: string; name: string; size: number }

export default function SvgViewer({ slug, name }: { slug: string; name: string }) {
  const [svg, setSvg] = useState<Opened | null>(null);
  const [paste, setPaste] = useState('');
  const [zoom, setZoom] = useState<number | 'fit'>('fit');
  const [bg, setBg] = useState<Bg>('checks');
  const [broken, setBroken] = useState(false);
  const [box, setBox] = useState({ w: 800, h: 480 });
  const viewRef = useRef<HTMLDivElement>(null);
  const record = useRecordOnce(slug);

  const facts = useMemo(() => {
    if (!svg) return null;
    const read = readSvg(svg.text);
    if ('error' in read) return { error: read.error };
    const root = read.root;
    if (localName(root.name) !== 'svg') return { error: `Its outer element is <${root.name}>, not <svg>.` };
    const attr = (n: string) => root.attrs.find((a) => a.name === n)?.value;
    const vb = (attr('viewBox') ?? '').trim().split(/[\s,]+/).map(Number);
    const hasVb = vb.length === 4 && vb.every(Number.isFinite) && vb[2] > 0 && vb[3] > 0;
    let w = toPx(attr('width')), h = toPx(attr('height'));
    if (w && !h && hasVb) h = (w * vb[3]) / vb[2];
    if (h && !w && hasVb) w = (h * vb[2]) / vb[3];
    if (!w || !h) { w = hasVb ? vb[2] : 300; h = hasVb ? vb[3] : 150; }
    let elements = 0;
    walk(root, () => { elements++; });
    return { w, h, width: attr('width'), height: attr('height'), viewBox: hasVb ? attr('viewBox') : undefined, elements, error: undefined as string | undefined, namespace: attr('xmlns') === 'http://www.w3.org/2000/svg' };
  }, [svg]);

  const url = useMemo(() => (svg && facts && !facts.error ? URL.createObjectURL(new Blob([svg.text], { type: 'image/svg+xml' })) : null), [svg, facts]);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  useEffect(() => { setBroken(false); setZoom('fit'); }, [svg]);
  useEffect(() => { if (url) record(); }, [url, record]);

  useLayoutEffect(() => {
    const el = viewRef.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [url]);

  const base = facts && !facts.error ? { w: facts.w!, h: facts.h! } : { w: 1, h: 1 };
  const pad = box.w < 640 ? 24 : 48;
  const fit = Math.max(0.01, Math.min((box.w - pad) / base.w, (box.h - pad) / base.h));
  const scale = zoom === 'fit' ? fit : zoom;
  const step = (dir: 1 | -1) => {
    const cur = scale;
    const next = dir > 0 ? ZOOMS.find((z) => z > cur + 1e-6) ?? ZOOMS[ZOOMS.length - 1] : [...ZOOMS].reverse().find((z) => z < cur - 1e-6) ?? ZOOMS[0];
    setZoom(next);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === '+' || e.key === '=') { e.preventDefault(); step(1); }
    else if (e.key === '-' || e.key === '_') { e.preventDefault(); step(-1); }
    else if (e.key === '0') { e.preventDefault(); setZoom('fit'); }
    else if (e.key === '1') { e.preventDefault(); setZoom(1); }
  };

  const open = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 50 * 1024 * 1024) { setSvg({ text: '', name: file.name, size: file.size }); return; }
    setSvg({ text: await file.text(), name: file.name, size: file.size });
  };

  if (!svg) {
    return (
      <div className="dg">
        <style>{css}</style>
        <Dropzone onFiles={(f) => open(f[0])} accept="SVG" acceptTypes=".svg,image/svg+xml" multiple={false} title="Drop an SVG here" hint="It is shown as a picture on this device, so nothing inside it runs." buttonLabel="Choose a file" />
        <section className="dg-card dg-paste" aria-label="Paste SVG code">
          <label className="dg-card__title" htmlFor="dg-paste">Or paste SVG code</label>
          <textarea id="dg-paste" className="textarea textarea--mono dg-code__area" value={paste} spellCheck={false} placeholder="<svg xmlns=&quot;http://www.w3.org/2000/svg&quot; …" onChange={(e) => setPaste(e.target.value)} />
          <div className="dg-actions dg-actions--end">
            <Button variant="primary" disabled={!paste.trim()} onClick={() => setSvg({ text: paste, name: 'Pasted SVG', size: new Blob([paste]).size })}>Show it</Button>
          </div>
        </section>
      </div>
    );
  }

  const tooBig = svg.text === '' && svg.size > 0;
  return (
    <div className="dg">
      <style>{css}</style>
      <section className="dg-card dg-viewer" aria-label={name}>
        <div className="dg-viewer__bar">
          <div className="dg-viewer__name"><FileName name={svg.name} /></div>
          <Button variant="ghost" size="sm" icon="refresh" onClick={() => { setSvg(null); }}>Choose another</Button>
          {url ? (
            <>
              <div className="dg-zoom" role="group" aria-label="Zoom">
                <IconButton icon="zoom-out" label="Zoom out" size="sm" onClick={() => step(-1)} disabled={scale <= ZOOMS[0] + 1e-6} />
                <span className="dg-zoom__value" aria-live="polite">{Math.round(scale * 100)}%</span>
                <IconButton icon="zoom-in" label="Zoom in" size="sm" onClick={() => step(1)} disabled={scale >= ZOOMS[ZOOMS.length - 1] - 1e-6} />
                <Button variant={zoom === 'fit' ? 'secondary' : 'ghost'} size="sm" aria-pressed={zoom === 'fit'} onClick={() => setZoom('fit')}>Fit</Button>
                <Button variant={zoom === 1 ? 'secondary' : 'ghost'} size="sm" aria-pressed={zoom === 1} onClick={() => setZoom(1)}>100%</Button>
              </div>
              <Choice label="Background" hideLabel value={bg} onChange={setBg} options={[['checks', 'Checks'], ['light', 'Light'], ['dark', 'Dark']]} />
            </>
          ) : null}
        </div>
        {tooBig ? <div className="dg-card"><Alert tone="danger" title="This file is too large">SVG files up to 50 MB can be shown here.</Alert></div> : facts?.error ? (
          <div className="dg-card"><Alert tone="danger" title="This SVG cannot be shown">{facts.error}</Alert></div>
        ) : url ? (
          <div ref={viewRef} className="dg-viewport" data-bg={bg} style={{ background: BG_COLOR[bg] }} tabIndex={0} onKeyDown={onKey} aria-label="SVG preview. Press plus or minus to zoom, 0 to fit, 1 for actual size.">
            <div className="dg-viewport__inner">
              {broken ? <Alert tone="danger" title="This SVG could not be drawn">{facts?.namespace === false ? 'It lacks xmlns="http://www.w3.org/2000/svg", which browsers need to show an SVG as a picture.' : 'The browser could not draw it as a picture.'}</Alert>
                : <img src={url} alt={`Preview of ${svg.name}`} width={Math.max(1, Math.round(base.w * scale))} height={Math.max(1, Math.round(base.h * scale))} onError={() => setBroken(true)} draggable={false} />}
            </div>
          </div>
        ) : null}
        {facts && !facts.error ? (
          <p className="dg-meta dg-viewer__foot">
            <b>{Math.round(facts.w!)} × {Math.round(facts.h!)}</b> px{facts.viewBox ? `, viewBox ${facts.viewBox}` : ', no viewBox'}. {(facts.elements ?? 0).toLocaleString('en-US')} elements, {formatBytes(svg.size)}.
          </p>
        ) : null}
      </section>
      {svg.text ? (
        <details className="dg-card dg-toggle">
          <summary>Source</summary>
          <div className="dg-actions dg-actions--end"><CopyButton text={svg.text} label="Copy code" /></div>
          <textarea className="textarea textarea--mono dg-output" readOnly value={svg.text.length > 2_000_000 ? `${svg.text.slice(0, 2_000_000)}\n…` : svg.text} aria-label="SVG source" spellCheck={false} />
        </details>
      ) : null}
      <p className="dg-note">Shown as a picture: scripts in the file do not run, and it does not load fonts or images from other places.</p>
    </div>
  );
}
