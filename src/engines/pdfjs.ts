// Rendering and text extraction with pdf.js (Apache-2.0). Its worker and assets are served from Locraft itself.
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { ToolError } from './errors';
import { encodeCanvas, makeCanvas, type OutputType } from './image';
import { baseName } from '@/lib/format';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
const VENDOR = '/vendor/pdfjs/';

async function open(file: File) {
  const data = new Uint8Array(await file.arrayBuffer());
  try {
    return await pdfjs.getDocument({
      data,
      standardFontDataUrl: `${VENDOR}standard_fonts/`,
      cMapUrl: `${VENDOR}cmaps/`,
      wasmUrl: `${VENDOR}wasm/`,
      iccUrl: `${VENDOR}iccs/`,
      enableScripting: false,
    } as Parameters<typeof pdfjs.getDocument>[0]).promise;
  } catch (e) {
    const name = (e as Error)?.name;
    if (name === 'PasswordException') throw new ToolError('password_protected', `“${file.name}” is password-protected. Remove the password first, then try again.`);
    throw new ToolError('damaged_file', `“${file.name}” could not be read as a PDF. It may be damaged.`);
  }
}

export async function renderPdf(file: File, type: OutputType, scale: number, onProgress: (f: number) => void) {
  const doc = await open(file);
  const outputs: { blob: Blob; name: string }[] = [];
  const digits = String(doc.numPages).length;
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const viewport = page.getViewport({ scale });
      const { canvas, ctx } = makeCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvas, canvasContext: ctx, viewport }).promise;
      const ext = type === 'image/png' ? 'png' : 'jpg';
      outputs.push({ blob: await encodeCanvas(canvas, type, type === 'image/jpeg' ? 0.9 : undefined), name: `${baseName(file.name)}-page-${String(n).padStart(digits, '0')}.${ext}` });
      page.cleanup();
      onProgress(n / doc.numPages);
    }
  } finally {
    await doc.loadingTask.destroy();
  }
  return outputs;
}

export async function pdfToText(file: File, onProgress: (f: number) => void): Promise<string> {
  const doc = await open(file);
  const pages: string[] = [];
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      let text = '';
      for (const item of content.items) {
        if (!('str' in item)) continue;
        text += item.str + (item.hasEOL ? '\n' : '');
      }
      pages.push(text.replace(/[ \t]+\n/g, '\n').trim());
      onProgress(n / doc.numPages);
    }
  } finally {
    await doc.loadingTask.destroy();
  }
  const all = pages.join('\n\n');
  if (!all.trim()) throw new ToolError('unsupported_format', 'This PDF has no selectable text. It may be a scan; PDF OCR is coming soon.');
  return all;
}
