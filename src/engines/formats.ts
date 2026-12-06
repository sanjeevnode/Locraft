// Decoders for formats browsers cannot open natively. Each library loads only when its tool runs.
import { ToolError } from './errors';
import { encodeCanvas, makeCanvas, type OutputType } from './image';

/** HEIC/HEIF (iPhone photos) via libheif (heic-to, LGPL-3.0), loaded only on HEIC tools. */
export async function convertHeic(file: File, type: OutputType, quality?: number): Promise<Blob> {
  const { heicTo, isHeic } = await import('heic-to/csp');
  if (!(await isHeic(file).catch(() => true))) throw new ToolError('unsupported_format', 'This file is not a HEIC or HEIF image.');
  try {
    return await heicTo({ blob: file, type, quality: quality ?? 0.92 });
  } catch {
    throw new ToolError('damaged_file', 'This HEIC photo could not be decoded. It may be damaged or use an unusual variant.');
  }
}

/** TIFF via UTIF (MIT). Converts the first page. */
export async function convertTiff(file: File, type: OutputType, quality?: number): Promise<Blob> {
  const { default: UTIF } = await import('utif');
  const buf = await file.arrayBuffer();
  let ifds;
  try {
    ifds = UTIF.decode(buf);
    if (!ifds.length) throw new Error('no pages');
    UTIF.decodeImage(buf, ifds[0]);
  } catch {
    throw new ToolError('unsupported_format', 'This file could not be read as a TIFF image.');
  }
  const page = ifds[0];
  const rgba = UTIF.toRGBA8(page);
  const { canvas, ctx } = makeCanvas(page.width, page.height);
  if (type === 'image/jpeg') { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, page.width, page.height); }
  const tmp = makeCanvas(page.width, page.height);
  const pixels = new Uint8ClampedArray(page.width * page.height * 4);
  pixels.set(rgba.subarray(0, pixels.length));
  tmp.ctx.putImageData(new ImageData(pixels, page.width, page.height), 0, 0);
  ctx.drawImage(tmp.canvas, 0, 0);
  return encodeCanvas(canvas, type, quality);
}
