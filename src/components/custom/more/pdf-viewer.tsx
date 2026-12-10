// PDF Viewer: thumbnails, zoom (fit width, fit page, percent), search with highlights, go to page, rotate,
// keyboard navigation and a selectable text layer. Pages render only near the visible part, so large files stay fast.
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Workbench } from '@/components/custom/shared';
import { Alert } from '@/components/ui/Alert';
import { messageFor } from '@/engines/errors';
import { formatBytes } from '@/lib/format';
import { BatchStyle, useRecordOnce } from '@/engines/more/lib/pdf-more-ui';

type PdfjsLib = typeof import('pdfjs-dist');
type Doc = Awaited<ReturnType<typeof import('@/engines/pdfjs')['open']>>;
type Page = Awaited<ReturnType<Doc['getPage']>>;
type TextContent = Awaited<ReturnType<Page['getTextContent']>>;

const ZOOMS: [string, string][] = [['width', 'Fit width'], ['page', 'Fit page'], ['0.5', '50%'], ['0.75', '75%'], ['1', '100%'], ['1.25', '125%'], ['1.5', '150%'], ['2', '200%'], ['3', '300%']];
const NEAR = 2; // pages rendered above and below the visible ones
const MAX_RENDERED = 12;

const strOf = (c: TextContent) => c.items.map((it) => ('str' in it ? it.str : '')).filter(Boolean);

function countIn(text: string, q: string) {
  if (!q) return 0;
  let n = 0, i = 0;
  const t = text.toLowerCase();
  while ((i = t.indexOf(q, i)) >= 0) { n++; i += q.length; }
  return n;
}

/** Wraps every match of `q` in the text layer's spans with <mark>. Returns the marks in order. */
function highlight(layer: HTMLElement, q: string): HTMLElement[] {
  layer.querySelectorAll('mark.pv-hit').forEach((m) => m.replaceWith(document.createTextNode(m.textContent ?? '')));
  layer.normalize();
  if (!q) return [];
  const marks: HTMLElement[] = [];
  for (const span of Array.from(layer.querySelectorAll('span'))) {
    const node = span.firstChild;
    if (!node || node.nodeType !== 3 || span.childNodes.length !== 1) continue;
    const text = node.textContent ?? '';
    const low = text.toLowerCase();
    let i = low.indexOf(q);
    if (i < 0) continue;
    const frag = document.createDocumentFragment();
    let last = 0;
    while (i >= 0) {
      frag.append(text.slice(last, i));
      const m = document.createElement('mark');
      m.className = 'pv-hit';
      m.textContent = text.slice(i, i + q.length);
      frag.append(m); marks.push(m);
      last = i + q.length;
      i = low.indexOf(q, last);
    }
    frag.append(text.slice(last));
    span.replaceChildren(frag);
  }
  return marks;
}

export default function PdfViewer({ slug, name }: { slug: string; name: string }) {
  const [file, setFile] = useState<File | null>(null);
  const [doc, setDoc] = useState<Doc | null>(null);
  const [lib, setLib] = useState<PdfjsLib | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [size1, setSize1] = useState<[number, number]>([612, 792]);
  const [zoom, setZoom] = useState('width');
  const [rotate, setRotate] = useState(0);
  const [current, setCurrent] = useState(1);
  const [gotoText, setGotoText] = useState('1');
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<{ page: number; n: number }[]>([]);
  const [hit, setHit] = useState(0);
  const [searching, setSearching] = useState(false);
  const [boxW, setBoxW] = useState(800);
  const [boxH, setBoxH] = useState(600);
  const [visible, setVisible] = useState<Set<number>>(new Set([1]));
  const scrollRef = useRef<HTMLDivElement>(null);
  const pageEls = useRef(new Map<number, HTMLDivElement>());
  const texts = useRef(new Map<number, TextContent>());
  const record = useRecordOnce(slug);

  // Open the file.
  useEffect(() => {
    setDoc(null); setError(null); texts.current.clear(); setHits([]); setQuery(''); setCurrent(1); setGotoText('1'); setRotate(0);
    if (!file) return;
    let alive = true;
    let opened: Doc | null = null;
    (async () => {
      try {
        const [{ open }, pdfjs] = await Promise.all([import('@/engines/pdfjs'), import('pdfjs-dist')]);
        opened = await open(file);
        const p1 = await opened.getPage(1);
        const vp = p1.getViewport({ scale: 1 });
        if (!alive) { await opened.loadingTask.destroy(); return; }
        setLib(pdfjs); setSize1([vp.width, vp.height]); setDoc(opened); record();
      } catch (e) { if (alive) setError(messageFor(e).message); }
    })();
    return () => { alive = false; void opened?.loadingTask.destroy(); };
  }, [file, record]);

  // Track the scroll box size for the fit zooms.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => { setBoxW(el.clientWidth); setBoxH(el.clientHeight); });
    ro.observe(el);
    return () => ro.disconnect();
  }, [doc]);

  const turned = rotate % 180 !== 0;
  const [baseW, baseH] = turned ? [size1[1], size1[0]] : size1;
  const scale = useMemo(() => {
    if (zoom === 'width') return Math.max(0.1, (boxW - 32) / baseW);
    if (zoom === 'page') return Math.max(0.1, Math.min((boxW - 32) / baseW, (boxH - 32) / baseH));
    return Number(zoom);
  }, [zoom, boxW, boxH, baseW, baseH]);

  // Which pages are on screen.
  useEffect(() => {
    const root = scrollRef.current;
    if (!doc || !root) return;
    const io = new IntersectionObserver((entries) => {
      setVisible((prev) => {
        const next = new Set(prev);
        for (const e of entries) {
          const n = Number((e.target as HTMLElement).dataset.page);
          if (e.isIntersecting) next.add(n); else next.delete(n);
        }
        return next;
      });
    }, { root, rootMargin: '200px 0px' });
    pageEls.current.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [doc]);

  useEffect(() => {
    if (!visible.size) return;
    const n = Math.min(...visible);
    // The current page is the first one whose middle is on screen.
    const root = scrollRef.current;
    if (!root) return;
    let best = n;
    for (const p of [...visible].sort((a, b) => a - b)) {
      const el = pageEls.current.get(p);
      if (!el) continue;
      const r = el.getBoundingClientRect(), box = root.getBoundingClientRect();
      if (r.top + r.height / 2 >= box.top) { best = p; break; }
    }
    setCurrent(best); setGotoText(String(best));
  }, [visible]);

  const wanted = useMemo(() => {
    const s = new Set<number>();
    if (!doc) return s;
    for (const p of visible) for (let k = p - NEAR; k <= p + NEAR; k++) if (k >= 1 && k <= doc.numPages) s.add(k);
    return new Set([...s].sort((a, b) => Math.abs(a - current) - Math.abs(b - current)).slice(0, MAX_RENDERED));
  }, [visible, doc, current]);

  const getText = useCallback(async (n: number) => {
    const have = texts.current.get(n);
    if (have) return have;
    const page = await doc!.getPage(n);
    const t = await page.getTextContent();
    texts.current.set(n, t);
    return t;
  }, [doc]);

  // Search every page's text.
  useEffect(() => {
    const q = query.trim().toLowerCase();
    if (!doc || !q) { setHits([]); setHit(0); return; }
    let alive = true;
    setSearching(true);
    const timer = setTimeout(async () => {
      const found: { page: number; n: number }[] = [];
      for (let p = 1; p <= doc.numPages && alive; p++) {
        const t = await getText(p);
        const c = strOf(t).reduce((s, str) => s + countIn(str, q), 0);
        for (let i = 0; i < c; i++) found.push({ page: p, n: i });
      }
      if (alive) { setHits(found); setHit(0); setSearching(false); if (found.length) goTo(found[0].page); }
    }, 250);
    return () => { alive = false; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, doc, getText]);

  const goTo = useCallback((n: number) => {
    if (!doc) return;
    const p = Math.max(1, Math.min(doc.numPages, Math.round(n)));
    const el = pageEls.current.get(p);
    const root = scrollRef.current;
    if (el && root) root.scrollTop = el.offsetTop - 8;
    setCurrent(p); setGotoText(String(p));
  }, [doc]);

  const step = (d: number) => goTo(current + d);
  const stepHit = (d: number) => {
    if (!hits.length) return;
    const i = (hit + d + hits.length) % hits.length;
    setHit(i);
    goTo(hits[i].page);
  };

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('input, select, textarea')) return;
    const map: Record<string, () => void> = {
      ArrowRight: () => step(1), ArrowLeft: () => step(-1), PageDown: () => step(1), PageUp: () => step(-1),
      Home: () => goTo(1), End: () => goTo(doc?.numPages ?? 1),
    };
    const fn = map[e.key];
    if (fn) { e.preventDefault(); fn(); }
  };

  const q = query.trim().toLowerCase();
  const activeHit = hits[hit];
  const pageCount = doc?.numPages ?? 0;
  const pageList = useMemo(() => Array.from({ length: pageCount }, (_, i) => i + 1), [pageCount]);

  return (
    <>
      <BatchStyle />
      <Workbench
        label={name} file={file} onFile={setFile} accept="PDF" acceptTypes="application/pdf,.pdf" dropTitle="Drop a PDF here"
        dropHint="Read it with thumbnails, zoom, search and selectable text. It stays on this device."
        meta={file ? `${formatBytes(file.size)}${doc ? `, ${doc.numPages.toLocaleString('en-US')} ${doc.numPages === 1 ? 'page' : 'pages'}` : ''}` : undefined}
        loading={!!file && !doc && !error}
        tools={doc ? (
          <div className="pv-tools">
            <span className="pv-group">
              <button type="button" className="pv-btn" onClick={() => step(-1)} disabled={current <= 1} aria-label="Previous page">Prev</button>
              <input className="pv-input pv-goto" aria-label="Page number" inputMode="numeric" value={gotoText}
                onChange={(e) => setGotoText(e.target.value.replace(/\D/g, ''))}
                onKeyDown={(e) => { if (e.key === 'Enter') goTo(Number(gotoText) || 1); }}
                onBlur={() => setGotoText(String(current))} />
              <span className="pv-of">of {pageCount}</span>
              <button type="button" className="pv-btn" onClick={() => step(1)} disabled={current >= pageCount} aria-label="Next page">Next</button>
            </span>
            <select className="pv-zoom" aria-label="Zoom" value={zoom} onChange={(e) => setZoom(e.target.value)}>
              {ZOOMS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
            <button type="button" className="pv-btn" onClick={() => setRotate((r) => (r + 90) % 360)}>Rotate</button>
          </div>
        ) : undefined}
        subbar={doc ? (
          <div className="pv-search" role="search">
            <input className="pv-input" type="search" aria-label="Find in the PDF" placeholder="Find text" value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); stepHit(e.shiftKey ? -1 : 1); } }} />
            <button type="button" className="pv-btn" onClick={() => stepHit(-1)} disabled={!hits.length}>Previous</button>
            <button type="button" className="pv-btn" onClick={() => stepHit(1)} disabled={!hits.length}>Next</button>
            <span className="pv-count" aria-live="polite">{!q ? '' : searching ? 'Searching…' : hits.length ? `${hit + 1} of ${hits.length}` : 'No matches'}</span>
          </div>
        ) : undefined}
        rail={doc ? <Thumbs doc={doc} pages={pageList} current={current} onPick={goTo} rotate={rotate} /> : undefined}
        foot={doc ? `Page ${current} of ${pageCount}. Arrow keys, Page Up and Page Down move between pages.` : undefined}
        below={error ? <Alert tone="danger" title="Could not open this file">{error}</Alert> : null}
      >
        {doc && lib ? (
          <div className="pv-scroll" ref={scrollRef} tabIndex={0} onKeyDown={onKey} aria-label="Pages" data-testid="pv-scroll">
            <div className="pv-pages">
              {pageList.map((n) => (
                <PageView key={n} n={n} doc={doc} lib={lib} scale={scale} rotate={rotate} base={size1} render={wanted.has(n)}
                  query={q} activeIndex={activeHit && activeHit.page === n ? activeHit.n : -1}
                  getText={getText}
                  refEl={(el) => { if (el) pageEls.current.set(n, el); else pageEls.current.delete(n); }} />
              ))}
            </div>
          </div>
        ) : null}
      </Workbench>
    </>
  );
}

function PageView({ n, doc, lib, scale, rotate, base, render, query, activeIndex, getText, refEl }: {
  n: number; doc: Doc; lib: PdfjsLib; scale: number; rotate: number; base: [number, number]; render: boolean; query: string; activeIndex: number;
  getText: (n: number) => Promise<TextContent>; refEl: (el: HTMLDivElement | null) => void;
}) {
  const [size, setSize] = useState<[number, number] | null>(null);
  const holder = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(0);

  useEffect(() => {
    if (!render) {
      holder.current?.replaceChildren();
      textRef.current?.replaceChildren();
      return;
    }
    let alive = true;
    let task: { cancel: () => void } | null = null;
    (async () => {
      try {
        const page = await doc.getPage(n);
        const vp = page.getViewport({ scale, rotation: (page.rotate + rotate) % 360 });
        if (!alive) return;
        setSize([vp.width / scale, vp.height / scale]);
        // Sharp on dense screens, but at most about 16 million pixels, so a poster at 300% cannot exhaust memory.
        const dpr = Math.max(0.25, Math.min(2, window.devicePixelRatio || 1, Math.sqrt(16_000_000 / Math.max(1, vp.width * vp.height))));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.floor(vp.width * dpr));
        canvas.height = Math.max(1, Math.floor(vp.height * dpr));
        const ctx = canvas.getContext('2d')!;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        const rt = page.render({ canvas, canvasContext: ctx, viewport: vp, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined });
        task = rt;
        await rt.promise;
        if (!alive) return;
        holder.current?.replaceChildren(canvas);
        const layer = textRef.current;
        if (layer) {
          layer.replaceChildren();
          const tl = new lib.TextLayer({ textContentSource: await getText(n), container: layer, viewport: vp });
          await tl.render();
          if (alive) setReady((r) => r + 1);
        }
      } catch { /* a cancelled render */ }
    })();
    return () => { alive = false; task?.cancel(); };
  }, [render, doc, n, scale, rotate, lib, getText]);

  useEffect(() => {
    const layer = textRef.current;
    if (!layer || !render) return;
    const marks = highlight(layer, query);
    const on = marks[activeIndex];
    if (on) {
      on.classList.add('pv-hit--on');
      // Scroll only the pages box, and only up or down, so the page itself never moves sideways.
      const box = on.closest('.pv-scroll');
      if (box) box.scrollTop += on.getBoundingClientRect().top - box.getBoundingClientRect().top - box.clientHeight / 2;
    }
  }, [query, activeIndex, ready, render]);

  const turned = rotate % 180 !== 0;
  const [w, h] = size ?? (turned ? [base[1], base[0]] : base);
  return (
    <div className="pv-page" data-page={n} ref={refEl} style={{ width: Math.round(w * scale), height: Math.round(h * scale), ['--total-scale-factor' as string]: scale, ['--scale-factor' as string]: scale }} aria-label={`Page ${n}`}>
      <div ref={holder} className="pv-canvas" />
      {!render ? <span className="pv-page__num">{n}</span> : null}
      <div ref={textRef} className="pv-text" />
    </div>
  );
}

function Thumbs({ doc, pages, current, onPick, rotate }: { doc: Doc; pages: number[]; current: number; onPick: (n: number) => void; rotate: number }) {
  const root = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState<Set<number>>(new Set());
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const io = new IntersectionObserver((entries) => {
      setShown((prev) => {
        const next = new Set(prev);
        for (const e of entries) if (e.isIntersecting) next.add(Number((e.target as HTMLElement).dataset.thumb));
        return next;
      });
    }, { root: el.closest('.bench__rail') as Element | null, rootMargin: '300px 0px' });
    el.querySelectorAll('[data-thumb]').forEach((t) => io.observe(t));
    return () => io.disconnect();
  }, [pages]);
  useEffect(() => {
    root.current?.querySelector(`[data-thumb="${current}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [current]);
  return (
    <div className="pv-thumbs" ref={root}>
      {pages.map((n) => (
        <button key={n} type="button" data-thumb={n} className={['pv-thumb', n === current ? 'pv-thumb--on' : ''].join(' ')} aria-label={`Page ${n}`} aria-current={n === current ? 'page' : undefined} onClick={() => onPick(n)}>
          <Thumb doc={doc} n={n} show={shown.has(n)} rotate={rotate} />
          <span className="pv-thumb__n">{n}</span>
        </button>
      ))}
    </div>
  );
}

function Thumb({ doc, n, show, rotate }: { doc: Doc; n: number; show: boolean; rotate: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!show) return;
    let alive = true;
    let task: { cancel: () => void } | null = null;
    (async () => {
      try {
        const page = await doc.getPage(n);
        const v1 = page.getViewport({ scale: 1, rotation: (page.rotate + rotate) % 360 });
        const vp = page.getViewport({ scale: 160 / v1.width, rotation: (page.rotate + rotate) % 360 });
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(vp.width); canvas.height = Math.ceil(vp.height);
        const ctx = canvas.getContext('2d')!;
        ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
        const rt = page.render({ canvas, canvasContext: ctx, viewport: vp });
        task = rt;
        await rt.promise;
        if (alive) ref.current?.replaceChildren(canvas);
      } catch { /* cancelled */ }
    })();
    return () => { alive = false; task?.cancel(); };
  }, [show, doc, n, rotate]);
  return <span className="pv-thumb__img" ref={ref} />;
}
