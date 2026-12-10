// PDF Presentation Mode: one slide at a time, full screen on request, with arrow keys, Space, clicks, a page
// counter, a black screen (B), a timer, and a preview of the next slide beside the stage when not full screen.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Workbench } from '@/components/custom/shared';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { messageFor } from '@/engines/errors';
import { formatBytes } from '@/lib/format';
import { BatchStyle, useRecordOnce } from '@/engines/more/lib/pdf-more-ui';

type Doc = Awaited<ReturnType<typeof import('@/engines/pdfjs')['open']>>;

const clock = (ms: number) => {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return `${h ? `${h}:` : ''}${String(m).padStart(h ? 2 : 1, '0')}:${String(r).padStart(2, '0')}`;
};

/** Renders page `n` into `holder`, as large as `w × h` allows, sharp on high-density screens. */
async function paint(doc: Doc, n: number, holder: HTMLElement, w: number, h: number, alive: () => boolean) {
  const page = await doc.getPage(n);
  const v1 = page.getViewport({ scale: 1 });
  const scale = Math.max(0.05, Math.min(w / v1.width, h / v1.height));
  const dpr = Math.max(0.25, Math.min(2, window.devicePixelRatio || 1, Math.sqrt(16_000_000 / Math.max(1, v1.width * v1.height * scale * scale))));
  const vp = page.getViewport({ scale: scale * dpr });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(vp.width)); canvas.height = Math.max(1, Math.floor(vp.height));
  canvas.style.width = `${Math.floor(vp.width / dpr)}px`; canvas.style.height = `${Math.floor(vp.height / dpr)}px`;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise;
  if (alive()) holder.replaceChildren(canvas);
}

export default function PdfPresentationMode({ slug, name }: { slug: string; name: string }) {
  const [file, setFile] = useState<File | null>(null);
  const [doc, setDoc] = useState<Doc | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [n, setN] = useState(1);
  const [black, setBlack] = useState(false);
  const [full, setFull] = useState(false);
  const [started, setStarted] = useState<number | null>(null);
  const [paused, setPaused] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [running, setRunning] = useState(false);
  const [size, setSize] = useState(0);
  const stage = useRef<HTMLDivElement>(null);
  const slide = useRef<HTMLDivElement>(null);
  const next = useRef<HTMLDivElement>(null);
  const record = useRecordOnce(slug);

  useEffect(() => {
    setDoc(null); setError(null); setN(1); setBlack(false); setStarted(null); setPaused(0); setRunning(false);
    if (!file) return;
    let alive = true;
    let opened: Doc | null = null;
    (async () => {
      try {
        const { open } = await import('@/engines/pdfjs');
        opened = await open(file);
        if (!alive) { await opened.loadingTask.destroy(); return; }
        setDoc(opened); record();
      } catch (e) { if (alive) setError(messageFor(e).message); }
    })();
    return () => { alive = false; void opened?.loadingTask.destroy(); };
  }, [file, record]);

  const total = doc?.numPages ?? 0;
  const go = useCallback((to: number) => {
    if (!total) return;
    setBlack(false);
    setN(Math.max(1, Math.min(total, to)));
    setStarted((s) => { if (s === null) { setRunning(true); return Date.now(); } return s; });
  }, [total]);

  // Timer.
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, [running]);
  const elapsed = started === null ? 0 : (running ? now - started : 0) + paused;
  const toggleTimer = () => {
    if (running) { setPaused(elapsed); setRunning(false); setStarted(Date.now()); }
    else { setStarted(Date.now()); setNow(Date.now()); setRunning(true); }
  };
  const resetTimer = () => { setPaused(0); setStarted(running ? Date.now() : null); setNow(Date.now()); };

  // Full screen.
  useEffect(() => {
    const on = () => setFull(document.fullscreenElement === stage.current);
    document.addEventListener('fullscreenchange', on);
    return () => { document.removeEventListener('fullscreenchange', on); if (document.fullscreenElement) void document.exitFullscreen().catch(() => {}); };
  }, []);
  const toggleFull = () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    else void stage.current?.requestFullscreen?.().catch(() => {});
    stage.current?.focus();
  };

  // Keys work on the slides, the presenter panel and the bare page while a PDF is open (not while typing).
  useEffect(() => {
    if (!doc) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest?.('input, select, textarea, [contenteditable="true"]')) return;
      // Only on the slides, the presenter panel or the bare page: links and buttons elsewhere keep their keys.
      const onShow = !!document.fullscreenElement || !t || t === document.body || t === document.documentElement || !!t.closest?.('.ps');
      if (!onShow) return;
      const k = e.key;
      if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter', 'n', 'N'].includes(k)) {
        if ((k === 'Enter' || k === ' ') && t?.closest?.('button, a')) return;
        e.preventDefault(); go(n + 1);
      } else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace', 'p', 'P'].includes(k)) { e.preventDefault(); go(n - 1); }
      else if (k === 'Home') { e.preventDefault(); go(1); }
      else if (k === 'End') { e.preventDefault(); go(total); }
      else if (k === 'b' || k === 'B' || k === '.') { e.preventDefault(); setBlack((b) => !b); }
      else if (k === 'f' || k === 'F') { e.preventDefault(); toggleFull(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [doc, n, total, go]);

  // Re-render when the stage changes size.
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize(el.clientWidth * 10000 + el.clientHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, [doc]);

  useEffect(() => {
    if (!doc || !stage.current || !slide.current) return;
    let alive = true;
    const w = stage.current.clientWidth, h = stage.current.clientHeight;
    void paint(doc, n, slide.current, w, h, () => alive).catch(() => {});
    return () => { alive = false; };
  }, [doc, n, size, full]);

  useEffect(() => {
    if (!doc || !next.current || full) return;
    let alive = true;
    if (n >= total) { next.current.replaceChildren(); return; }
    const box = next.current;
    void paint(doc, n + 1, box, box.clientWidth, box.clientHeight, () => alive).catch(() => {});
    return () => { alive = false; };
  }, [doc, n, total, full]);

  return (
    <>
      <BatchStyle />
      <Workbench
        label={name} file={file} onFile={setFile} accept="PDF" acceptTypes="application/pdf,.pdf" dropTitle="Drop your slides here"
        dropHint="A PDF of slides, shown one at a time. It stays on this device."
        meta={file ? `${formatBytes(file.size)}${doc ? `, ${total} ${total === 1 ? 'slide' : 'slides'}` : ''}` : undefined}
        loading={!!file && !doc && !error}
        below={error ? <Alert tone="danger" title="Could not open this file">{error}</Alert> : null}
      >
        {doc ? (
          <div className="ps">
            <div ref={stage} className={['ps-stage', black ? 'ps-stage--black' : ''].join(' ')} tabIndex={0} role="region"
              aria-label={`Slide ${n} of ${total}`} aria-roledescription="slide show" data-testid="ps-stage"
              onClick={(e) => { if (e.detail > 0) go(n + 1); }}
              onContextMenu={(e) => { e.preventDefault(); go(n - 1); }}>
              <div ref={slide} className="ps-slide" />
              {black ? <div className="ps-black">Black screen. Press B to show the slide.</div> : null}
              <span className="ps-hud" aria-hidden="true">{n} / {total}<span>{clock(elapsed)}</span></span>
            </div>
            <aside className="ps-side" aria-label="Presenter">
              <div className="ps-row">
                <span className="ps-count" aria-live="polite" data-testid="ps-count">Slide {n} of {total}</span>
              </div>
              <div className="ps-row">
                <Button size="sm" variant="secondary" onClick={() => go(n - 1)} disabled={n <= 1}>Previous</Button>
                <Button size="sm" variant="secondary" onClick={() => go(n + 1)} disabled={n >= total}>Next</Button>
                <Button size="sm" variant="primary" onClick={toggleFull}>{full ? 'Exit full screen' : 'Full screen'}</Button>
              </div>
              <div>
                <p className="ps-label">Next slide</p>
                <div className="ps-next" ref={next} aria-label={n < total ? `Slide ${n + 1}` : 'End of the slides'} />
                {n >= total ? <p className="ps-next__end">This is the last slide.</p> : null}
              </div>
              <div>
                <p className="ps-label">Time</p>
                <p className="ps-clock" data-testid="ps-clock" aria-live="off">{clock(elapsed)}</p>
                <div className="ps-row">
                  <Button size="sm" variant="secondary" onClick={toggleTimer}>{running ? 'Pause' : started === null && !paused ? 'Start' : 'Resume'}</Button>
                  <Button size="sm" variant="ghost" onClick={resetTimer}>Reset</Button>
                  <Button size="sm" variant="ghost" onClick={() => setBlack((b) => !b)} aria-pressed={black}>Black screen</Button>
                </div>
              </div>
              <ul className="ps-keys" aria-label="Keys">
                <li><kbd>Right</kbd></li><li>Next slide (also Space, Down, Page Down, a click)</li>
                <li><kbd>Left</kbd></li><li>Previous slide (also Up, Page Up)</li>
                <li><kbd>B</kbd></li><li>Black screen on or off</li>
                <li><kbd>F</kbd></li><li>Full screen; Esc leaves it</li>
              </ul>
            </aside>
          </div>
        ) : null}
      </Workbench>
    </>
  );
}
