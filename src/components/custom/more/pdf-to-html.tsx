// PDF to HTML: the text and links of a PDF as semantic HTML (headings from font sizes, paragraphs from line
// gaps, lists from bullets), optionally with images as data URIs. Layout and complex tables are not kept.
import { useEffect, useMemo, useState } from 'react';
import { Workbench } from '@/components/custom/shared';
import { Alert } from '@/components/ui/Alert';
import { messageFor } from '@/engines/errors';
import { downloadBlob } from '@/lib/download';
import { formatBytes } from '@/lib/format';
import { escapeHtml, linesToHtml, type HtmlImage, type TextLine, type TextRun } from '@/engines/more/lib/pdf-more';
import { BatchStyle, Progress, Stats, copyText, useRecordOnce } from '@/engines/more/lib/pdf-more-ui';

type Doc = Awaited<ReturnType<typeof import('@/engines/pdfjs')['open']>>;
const IMAGE_BUDGET = 25 * 1024 * 1024;

interface Extracted { lines: TextLine[]; images: HtmlImage[]; pages: number; links: number; skippedImages: number; title: string }

async function extract(file: File, withImages: boolean, progress: (f: number) => void, alive: () => boolean): Promise<Extracted> {
  const { open } = await import('@/engines/pdfjs');
  const pdfjs = await import('pdfjs-dist');
  const doc: Doc = await open(file);
  const lines: TextLine[] = [];
  const images: HtmlImage[] = [];
  let links = 0, budget = IMAGE_BUDGET, skipped = 0;
  let title = '';
  try {
    const meta = await doc.getMetadata().catch(() => null);
    title = String((meta?.info as { Title?: string } | undefined)?.Title ?? '').trim();
    for (let p = 1; p <= doc.numPages && alive(); p++) {
      const page = await doc.getPage(p);
      const content = await page.getTextContent();
      const annots = (await page.getAnnotations().catch(() => [])) as { subtype?: string; url?: string; rect?: number[] }[];
      const linkRects = annots.filter((a) => a.subtype === 'Link' && a.url && a.rect).map((a) => ({ url: a.url!, r: a.rect! }));
      links += linkRects.length;
      // Group text items into lines by their baseline.
      let cur: TextLine | null = null;
      const pageLines: TextLine[] = [];
      for (const it of content.items) {
        if (!('str' in it)) continue;
        const [, , c, d, x, y] = it.transform as number[];
        const size = Math.hypot(c, d) || it.height || 10;
        const href = linkRects.find(({ r }) => x + (it.width || 0) / 2 >= Math.min(r[0], r[2]) - 1 && x + (it.width || 0) / 2 <= Math.max(r[0], r[2]) + 1 && y + size / 3 >= Math.min(r[1], r[3]) - 1 && y + size / 3 <= Math.max(r[1], r[3]) + 1)?.url;
        const fontName = it.fontName ? (content.styles as Record<string, { fontFamily?: string }>)[it.fontName]?.fontFamily ?? '' : '';
        if (!cur || Math.abs(cur.y - y) > size * 0.5) {
          if (it.str === '' && !it.hasEOL) continue;
          cur = { page: p, x, y, size, runs: [], bold: /bold|black|heavy/i.test(fontName) };
          pageLines.push(cur);
        }
        if (it.str) {
          const last = cur.runs[cur.runs.length - 1] as TextRun | undefined;
          if (last && last.href === href) last.text += it.str; else cur.runs.push({ text: it.str, href });
          cur.size = Math.max(cur.size, size);
        }
        if (it.hasEOL) cur = null;
      }
      lines.push(...pageLines.filter((l) => l.runs.some((r) => r.text.trim())));
      if (withImages && budget > 0) {
        const ops = await page.getOperatorList();
        const vp = page.getViewport({ scale: 1 });
        const seen = new Set<string>();
        for (let i = 0; i < ops.fnArray.length; i++) {
          if (ops.fnArray[i] !== pdfjs.OPS.paintImageXObject) continue;
          const id = ops.argsArray[i][0];
          if (typeof id !== 'string' || seen.has(id)) continue;
          seen.add(id);
          const store = id.startsWith('g_') ? page.commonObjs : page.objs;
          const img = await new Promise<{ width: number; height: number; bitmap?: ImageBitmap } | null>((ok) => { try { store.get(id, ok); } catch { ok(null); } });
          if (!img?.bitmap || img.width < 24 || img.height < 24) continue;
          const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
          const canvas = document.createElement('canvas');
          canvas.width = Math.round(img.width * scale); canvas.height = Math.round(img.height * scale);
          const ctx = canvas.getContext('2d')!;
          ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img.bitmap, 0, 0, canvas.width, canvas.height);
          const src = canvas.toDataURL('image/jpeg', 0.85);
          if (src.length > budget) { skipped++; continue; }
          budget -= src.length;
          // Images go after the text of their page, in the order they are drawn.
          images.push({ page: p, y: -1, src, width: Math.min(canvas.width, Math.round(vp.width)), height: Math.round(Math.min(canvas.width, vp.width) * canvas.height / canvas.width), alt: `Image ${images.filter((m) => m.page === p).length + 1} on page ${p}` });
        }
      }
      page.cleanup();
      progress(p / doc.numPages);
      if (p % 10 === 0) await new Promise((r) => setTimeout(r, 0));
    }
    return { lines, images, pages: doc.numPages, links, skippedImages: skipped, title };
  } finally {
    await doc.loadingTask.destroy();
  }
}

const PAGE_CSS = 'body{max-width:44rem;margin:2rem auto;padding:0 1rem;font:16px/1.6 Georgia,serif;color:#1d1d1f;background:#fff}h1,h2,h3{font-family:system-ui,sans-serif;line-height:1.25}a{color:#0a58ca}img{max-width:100%;height:auto}figure{margin:1.5rem 0}hr{border:0;border-top:1px solid #ddd;margin:2rem 0}';

function wrapDocument(body: string, title: string) {
  return `<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>${escapeHtml(title)}</title>\n<style>${PAGE_CSS}</style>\n</head>\n<body>\n${body}\n</body>\n</html>\n`;
}

export default function PdfToHtml({ slug, name }: { slug: string; name: string }) {
  const [file, setFile] = useState<File | null>(null);
  const [withImages, setWithImages] = useState(false);
  const [breaks, setBreaks] = useState(true);
  const [data, setData] = useState<Extracted | null>(null);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<'preview' | 'source'>('preview');
  const [copied, setCopied] = useState(false);
  const record = useRecordOnce(slug);

  useEffect(() => {
    setData(null); setError(null); setProgress(0);
    if (!file) return;
    let alive = true;
    (async () => {
      try {
        const d = await extract(file, withImages, (f) => { if (alive) setProgress(f); }, () => alive);
        if (alive) { setData(d); record(); }
      } catch (e) { if (alive) setError(messageFor(e).message); }
    })();
    return () => { alive = false; };
  }, [file, withImages, record]);

  const base = file ? file.name.replace(/\.[^.]+$/, '') : 'document';
  const html = useMemo(() => {
    if (!data) return '';
    return wrapDocument(linesToHtml(data.lines, data.images, breaks), data.title || base);
  }, [data, breaks, base]);
  const noText = !!data && !data.lines.length;

  return (
    <>
      <BatchStyle />
      <Workbench
        label={name} file={file} onFile={setFile} accept="PDF" acceptTypes="application/pdf,.pdf" dropTitle="Drop a PDF here"
        dropHint="Its text and links become a clean web page. Layout and complex tables are not kept."
        meta={file ? `${formatBytes(file.size)}${data ? `, ${data.pages} ${data.pages === 1 ? 'page' : 'pages'}` : ''}` : undefined}
        download={{ onClick: () => downloadBlob(new Blob([html], { type: 'text/html;charset=utf-8' }), `${base}.html`), disabled: !data || noText }}
        tools={file ? (
          <div className="ph-options">
            <label className="ph-check"><input type="checkbox" checked={withImages} onChange={(e) => setWithImages(e.target.checked)} /> Include images</label>
            <label className="ph-check"><input type="checkbox" checked={breaks} onChange={(e) => setBreaks(e.target.checked)} /> Mark page breaks</label>
            <span className="seg ph-view" role="radiogroup" aria-label="Show">
              <button type="button" role="radio" aria-checked={view === 'preview'} className={view === 'preview' ? 'on' : undefined} onClick={() => setView('preview')}>Preview</button>
              <button type="button" role="radio" aria-checked={view === 'source'} className={view === 'source' ? 'on' : undefined} onClick={() => setView('source')}>HTML</button>
            </span>
          </div>
        ) : undefined}
        below={error ? <Alert tone="danger" title="Could not convert this file">{error}</Alert> : null}
      >
        <div className="ph">
          {!data && !error ? <Progress value={progress} label="Reading the text of every page…" /> : null}
          {data ? (
            <>
              <Stats items={[['Pages', String(data.pages)], ['Lines of text', data.lines.length.toLocaleString('en-US')], ['Links', String(data.links)], ['Images', String(data.images.length)]]} />
              {noText ? <Alert tone="warning" title="No text was found">This PDF may be a scan. Use PDF OCR to add a text layer first, then convert it.</Alert>
                : <Alert tone="info" title="Text and structure only">Headings, paragraphs, lists and links are rebuilt from the text. The page layout, columns and complex tables are not kept.</Alert>}
              {data.skippedImages ? <Alert tone="warning" title={`${data.skippedImages} images were left out`}>The page would be over 25 MB with them.</Alert> : null}
              {view === 'preview'
                ? <iframe className="ph-frame" title="Preview of the HTML" sandbox="" srcDoc={html} />
                : (
                  <div className="ph-source-wrap">
                    <button type="button" className="pv-btn ph-copy" onClick={async () => { if (await copyText(html)) { setCopied(true); setTimeout(() => setCopied(false), 1500); } }}>{copied ? 'Copied' : 'Copy HTML'}</button>
                    <textarea className="input ph-source" readOnly value={html} aria-label="HTML source" spellCheck={false} />
                  </div>
                )}
            </>
          ) : null}
        </div>
      </Workbench>
    </>
  );
}
