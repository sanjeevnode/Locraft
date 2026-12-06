// PDF tools built on pdf-lib (MIT). This module loads only when a PDF tool is used.
import { PDFDocument } from 'pdf-lib';
import { ToolError } from './errors';
import { decodeImage, encodeCanvas, makeCanvas } from './image';
import { extensionOf } from '@/lib/format';

type Progress = (fraction: number) => void;

async function loadPdf(file: File): Promise<PDFDocument> {
  const bytes = await file.arrayBuffer();
  try {
    return await PDFDocument.load(bytes, { updateMetadata: false });
  } catch (e) {
    const msg = String((e as Error)?.message || e);
    if (/encrypt/i.test(msg)) throw new ToolError('password_protected', `“${file.name}” is password-protected. Remove the password first, then try again.`);
    throw new ToolError('damaged_file', `“${file.name}” could not be read as a PDF. It may be damaged.`);
  }
}

export async function mergePdfs(files: File[], onProgress: Progress): Promise<Blob> {
  const out = await PDFDocument.create();
  for (let i = 0; i < files.length; i++) {
    const src = await loadPdf(files[i]);
    const pages = await out.copyPages(src, src.getPageIndices());
    pages.forEach((p) => out.addPage(p));
    onProgress((i + 1) / (files.length + 1));
  }
  out.setProducer('Locraft');
  out.setCreator('Locraft (locraft, runs in your browser)');
  const bytes = await out.save();
  onProgress(1);
  return new Blob([bytes as BlobPart], { type: 'application/pdf' });
}

const PAGE_SIZES = { a4: [595.28, 841.89], letter: [612, 792] } as const;
export type PageSize = 'fit' | keyof typeof PAGE_SIZES;

async function imageBytes(file: File): Promise<{ bytes: ArrayBuffer; kind: 'jpg' | 'png' }> {
  const ext = extensionOf(file.name);
  if (file.type === 'image/jpeg' || ext === 'jpg' || ext === 'jpeg') return { bytes: await file.arrayBuffer(), kind: 'jpg' };
  if (file.type === 'image/png' || ext === 'png') return { bytes: await file.arrayBuffer(), kind: 'png' };
  // Other formats (WebP, AVIF, GIF, BMP…): draw them and embed as JPG.
  const img = await decodeImage(file, 2);
  try {
    const { canvas, ctx } = makeCanvas(img.width, img.height);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img.source, 0, 0, img.width, img.height);
    const blob = await encodeCanvas(canvas, 'image/jpeg', 0.92);
    return { bytes: await blob.arrayBuffer(), kind: 'jpg' };
  } finally {
    img.close();
  }
}

export async function imagesToPdf(files: File[], size: PageSize, margin: number, onProgress: Progress): Promise<Blob> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < files.length; i++) {
    const { bytes, kind } = await imageBytes(files[i]);
    let image;
    try {
      image = kind === 'jpg' ? await doc.embedJpg(bytes) : await doc.embedPng(bytes);
    } catch {
      throw new ToolError('damaged_file', `“${files[i].name}” could not be read as an image. It may be damaged.`);
    }
    const iw = image.width;
    const ih = image.height;
    let pw: number;
    let ph: number;
    if (size === 'fit') { pw = iw + margin * 2; ph = ih + margin * 2; }
    else {
      const [w, h] = PAGE_SIZES[size];
      [pw, ph] = iw > ih ? [h, w] : [w, h];
    }
    const scale = Math.min((pw - margin * 2) / iw, (ph - margin * 2) / ih, size === 'fit' ? 1 : Infinity);
    const dw = iw * scale;
    const dh = ih * scale;
    const page = doc.addPage([pw, ph]);
    page.drawImage(image, { x: (pw - dw) / 2, y: (ph - dh) / 2, width: dw, height: dh });
    onProgress((i + 1) / (files.length + 1));
  }
  doc.setProducer('Locraft');
  const bytes = await doc.save();
  onProgress(1);
  return new Blob([bytes as BlobPart], { type: 'application/pdf' });
}
