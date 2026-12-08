// Image editing and utility tools (the hands-on cropper and colour picker live in components/custom).
import { ACCEPT, col, num, plural, rng, seg, sel, tog, txt, type CombineEngine, type EachEngine, type Engine, type InspectEngine, type Options, type OptionSpec } from '../kit';
import type { Pixels } from '../pixels';
import { ToolError } from '../errors';
import { baseName } from '@/lib/format';

const image = () => import('../image');
const pixels = () => import('../pixels');
const tools = () => import('../imagetools');

/** Decode → change pixels → save in the same format. */
function pixelEdit(verb: string, options: OptionSpec[], apply: (img: ImageData, o: Options, p: Pixels) => ImageData | Promise<ImageData>, extra: Partial<EachEngine> = {}): EachEngine {
  return {
    mode: 'each', accept: ACCEPT.IMAGES.types, acceptLabel: ACCEPT.IMAGES.label, options,
    action: (n) => `${verb} ${plural(n, 'image')}`,
    run: async (file, o, progress) => {
      const { readPixels, writePixels } = await pixels();
      const { sameFormat, outputName } = await image();
      const p = await readPixels(file);
      progress(0.35);
      const out = await apply(p.image, o, p);
      progress(0.8);
      const type = sameFormat(file);
      return { blob: await writePixels(p, out, type, type === 'image/png' ? undefined : 0.92), name: outputName(file, type) };
    },
    ...extra,
  };
}

function imagesIn(verb: string, min: number, options: OptionSpec[], run: CombineEngine['run'], extra: Partial<CombineEngine> = {}): CombineEngine {
  return { mode: 'combine', minFiles: min, accept: ACCEPT.IMAGES.types, acceptLabel: ACCEPT.IMAGES.label, options, action: (n) => `${verb} ${plural(n, 'image')}`, run, ...extra };
}

function inspectImages(verb: string, accept: { types: string; label: string }, run: InspectEngine['run'], extra: Partial<InspectEngine> = {}): InspectEngine {
  return { mode: 'inspect', accept: accept.types, acceptLabel: accept.label, options: [], action: (n) => `${verb} ${plural(n, 'image')}`, run, ...extra };
}

const POSITIONS: [string, string][] = [['middle-center', 'Centre'], ['tile', 'Repeat across the image'], ['bottom-right', 'Bottom right'], ['bottom-left', 'Bottom left'], ['bottom-center', 'Bottom centre'], ['top-right', 'Top right'], ['top-left', 'Top left'], ['top-center', 'Top centre']];

export const IMAGE_ENGINES: Record<string, () => Engine> = {
  'compress-image-to-kb': () => ({
    mode: 'each', accept: ACCEPT.IMAGES.types, acceptLabel: ACCEPT.IMAGES.label,
    options: [
      seg('target', 'Size limit in KB', '100', [['20', '20'], ['50', '50'], ['100', '100'], ['200', '200'], ['500', '500'], ['custom', 'Other']]),
      num('kb', 'Your limit', 5, 20000, 150, 'KB', (o) => o.target === 'custom'),
      seg('format', 'Save as', 'image/jpeg', [['image/jpeg', 'JPG'], ['image/webp', 'WebP']]),
    ],
    note: 'Each file comes out just under the limit, at the best quality that fits. A photo gets fewer pixels only when lower quality is not enough.',
    action: (n) => `Compress ${plural(n, 'image')}`,
    run: async (file, o, progress) => {
      const { compressToSize, KB } = await import('../tosize');
      const kb = o.target === 'custom' ? Math.max(1, Number(o.kb) || 0) : Number(o.target);
      const type = o.format as 'image/jpeg' | 'image/webp';
      const name = `${baseName(file.name)}-${kb}kb.${type === 'image/webp' ? 'webp' : 'jpg'}`;
      // Already small enough and in the right format: hand it back as it is, with no quality lost.
      if (file.type === type && file.size <= kb * KB) return { blob: file, name };
      progress(0.1);
      const { blob } = await compressToSize(file, kb * KB, type, progress);
      return { blob, name };
    },
  }),
  'image-sharpener': () => pixelEdit('Sharpen', [
    rng('amount', 'Strength', 10, 300, 80, '%', 5),
    seg('radius', 'Detail size', '1', [['0.6', 'Fine'], ['1', 'Normal'], ['2', 'Large']]),
  ], async (img, o) => (await pixels()).sharpen(img, Number(o.amount) / 100, Number(o.radius))),

  'image-blur-tool': () => pixelEdit('Blur', [rng('radius', 'Blur strength', 1, 50, 6, 'px')], async (img, o, p) => {
    // Scale the blur with the picture so the preview strength matches large and small photos alike.
    const k = Math.max(1, Math.max(p.width, p.height) / 1500);
    return (await pixels()).blur(img, Number(o.radius) * k);
  }),

  'image-brightness-adjuster': () => pixelEdit('Adjust', [rng('brightness', 'Brightness', -100, 100, 20, '', 1)], async (img, o) => (await pixels()).adjust(img, { brightness: Number(o.brightness) * 0.7 })),

  'image-contrast-adjuster': () => pixelEdit('Adjust', [rng('contrast', 'Contrast', -100, 100, 20, '', 1)], async (img, o) => (await pixels()).adjust(img, { contrast: Number(o.contrast) * 0.8 })),

  'image-color-adjuster': () => pixelEdit('Adjust', [
    rng('saturation', 'Saturation', -100, 100, 20),
    rng('warmth', 'Warmth', -100, 100, 0),
    rng('hue', 'Hue shift', -180, 180, 0, '°'),
  ], async (img, o) => (await pixels()).adjust(img, { saturation: Number(o.saturation), warmth: Number(o.warmth), hue: Number(o.hue) })),

  'image-enhancer': () => pixelEdit('Enhance', [
    seg('strength', 'Strength', '0.7', [['0.4', 'Gentle'], ['0.7', 'Normal'], ['1', 'Strong']]),
    tog('denoise', 'Smooth out grain', false),
    tog('sharpen', 'Sharpen details', true),
  ], async (img, o) => {
    const px = await pixels();
    const s = Number(o.strength);
    if (o.denoise) px.denoise(img, s);
    px.autoLevels(img, s);
    px.vibrance(img, 0.25 * s);
    if (o.sharpen) px.sharpen(img, 0.5 * s, 1, 3);
    return img;
  }, { note: 'Fixes dull levels, colour casts and softness automatically.' }),

  'image-watermark-tool': () => ({
    mode: 'each', accept: ACCEPT.IMAGES.types, acceptLabel: ACCEPT.IMAGES.label,
    options: [
      txt('text', 'Watermark text', '© Your name', 'Your name or brand'),
      sel('position', 'Position', 'bottom-right', POSITIONS),
      rng('size', 'Size', 2, 30, 6, '%'),
      rng('opacity', 'Opacity', 10, 100, 60, '%'),
      col('color', 'Colour', '#ffffff'),
      seg('angle', 'Angle', '0', [['0', 'Level'], ['-30', 'Diagonal']]),
    ],
    action: (n) => `Watermark ${plural(n, 'image')}`,
    run: async (file, o, progress) => {
      progress(0.3);
      return (await tools()).watermarkImage(file, { text: String(o.text), size: Number(o.size), opacity: Number(o.opacity), color: String(o.color), position: String(o.position), angle: Number(o.angle) });
    },
  }),

  'image-border-tool': () => ({
    mode: 'each', accept: ACCEPT.IMAGES.types, acceptLabel: ACCEPT.IMAGES.label,
    options: [
      seg('unit', 'Border width in', 'percent', [['percent', '% of image'], ['px', 'Pixels']]),
      rng('size', 'Width', 1, 25, 4, '%', 1, (o) => o.unit === 'percent'),
      num('px', 'Width', 1, 2000, 40, 'px', (o) => o.unit === 'px'),
      col('color', 'Colour', '#ffffff'),
      rng('radius', 'Rounded corners', 0, 50, 0, '%'),
    ],
    action: (n) => `Add border to ${plural(n, 'image')}`,
    run: async (file, o, progress) => {
      progress(0.3);
      return (await tools()).borderImage(file, { size: o.unit === 'px' ? Number(o.px) : Number(o.size), unit: String(o.unit), color: String(o.color), radius: Number(o.radius) });
    },
  }),

  'image-upscaler': () => ({
    mode: 'each', accept: ACCEPT.IMAGES.types, acceptLabel: ACCEPT.IMAGES.label,
    options: [
      seg('scale', 'Enlarge', '2', [['1.5', '1.5×'], ['2', '2×'], ['3', '3×'], ['4', '4×']]),
      seg('mode', 'Type of image', 'photo', [['photo', 'Photo or drawing'], ['pixel', 'Pixel art']]),
    ],
    note: 'Smooth enlargement with sharpening. It cannot invent detail that was never in the photo.',
    action: (n) => `Upscale ${plural(n, 'image')}`,
    run: async (file, o, progress) => (await tools()).upscaleImage(file, Number(o.scale), o.mode as 'photo' | 'pixel', progress),
  }),

  'image-background-remover': () => ({
    mode: 'each', accept: ACCEPT.IMAGES.types, acceptLabel: ACCEPT.IMAGES.label,
    options: [
      rng('tolerance', 'Tolerance', 1, 100, 25, ''),
      rng('softness', 'Edge softness', 0, 100, 30, ''),
      seg('mode', 'Remove', 'edges', [['edges', 'Around subject'], ['all', 'Everywhere']]),
      seg('format', 'Save as', 'image/png', [['image/png', 'PNG'], ['image/webp', 'WebP']]),
    ],
    note: 'Works best on photos with a plain, even background (product shots, logos, portraits on a wall). Raise the tolerance if some background is left.',
    action: (n) => `Remove background from ${plural(n, 'image')}`,
    run: async (file, o, progress) => {
      const px = await pixels();
      const p = await px.readPixels(file);
      progress(0.3);
      const { alpha, color } = px.backgroundMask(p.image, { tolerance: Number(o.tolerance), softness: Number(o.softness), mode: o.mode as 'edges' | 'all' });
      progress(0.6);
      px.applyMask(p.image, px.featherMask(alpha, p.width, p.height, 0.7), color);
      const type = o.format as 'image/png' | 'image/webp';
      return { blob: await px.writePixels(p, p.image, type, type === 'image/webp' ? 0.95 : undefined), name: `${baseName(file.name)}-no-background.${type === 'image/png' ? 'png' : 'webp'}` };
    },
  }),

  'image-background-changer': () => ({
    mode: 'each', accept: ACCEPT.IMAGES.types, acceptLabel: ACCEPT.IMAGES.label,
    options: [
      seg('fill', 'New background', 'color', [['color', 'Colour'], ['blur', 'Blurred photo']]),
      col('color', 'Colour', '#ffffff', (o) => o.fill === 'color'),
      rng('tolerance', 'Tolerance', 1, 100, 25),
      rng('softness', 'Edge softness', 0, 100, 30),
    ],
    note: 'Works best on photos with a plain, even background.',
    action: (n) => `Change background of ${plural(n, 'image')}`,
    run: async (file, o, progress) => {
      const px = await pixels();
      const { sameFormat, outputName, makeCanvas } = await image();
      const p = await px.readPixels(file);
      const original = new ImageData(new Uint8ClampedArray(p.image.data), p.width, p.height);
      progress(0.3);
      const { alpha, color } = px.backgroundMask(p.image, { tolerance: Number(o.tolerance), softness: Number(o.softness), mode: 'edges' });
      px.applyMask(p.image, px.featherMask(alpha, p.width, p.height, 0.7), color);
      progress(0.6);
      const fg = makeCanvas(p.width, p.height);
      fg.ctx.putImageData(p.image, 0, 0);
      const ctx = p.ctx;
      if (o.fill === 'blur') ctx.putImageData(px.blur(original, Math.max(p.width, p.height) / 80), 0, 0);
      else { ctx.fillStyle = String(o.color); ctx.fillRect(0, 0, p.width, p.height); }
      ctx.drawImage(fg.canvas, 0, 0);
      const type = sameFormat(file);
      const { encodeCanvas } = await image();
      return { blob: await encodeCanvas(p.canvas, type, 0.92), name: outputName(file, type) };
    },
  }),

  'image-to-base64': () => inspectImages('Encode', { types: `${ACCEPT.IMAGES.types},image/svg+xml,.svg,image/x-icon,.ico`, label: `${ACCEPT.IMAGES.label} · SVG · ICO` }, async (file) => (await tools()).imageToBase64(file)),

  'image-metadata-viewer': () => inspectImages('Read', ACCEPT.PHOTOS, async (file, _o, progress) => { progress(0.3); return (await tools()).readMetadata(file); }),

  'image-metadata-remover': () => ({
    mode: 'each', accept: `${ACCEPT.PHOTOS.types},image/gif,image/bmp,.gif,.bmp`, acceptLabel: ACCEPT.PHOTOS.label,
    options: [tog('keepColor', 'Keep the colour profile', true)],
    note: 'JPG, PNG and WebP are cleaned without re-compressing, so quality is untouched. Photos stay the right way up.',
    action: (n) => `Clean ${plural(n, 'image')}`,
    run: async (file, o, progress) => { progress(0.3); return (await tools()).removeMetadata(file, Boolean(o.keepColor)); },
  }),

  'image-dimensions-viewer': () => inspectImages('Measure', { types: `${ACCEPT.PHOTOS.types},image/gif,image/bmp,image/svg+xml,.gif,.bmp,.svg`, label: 'JPG · PNG · WebP · AVIF · GIF · SVG · HEIC' }, async (file) => (await tools()).imageDimensions(file), {
    summary: (files) => `${plural(files.length, 'image')} measured.`,
  }),

  'image-to-text-ocr': () => ({
    mode: 'each', accept: ACCEPT.IMAGES.types, acceptLabel: ACCEPT.IMAGES.label,
    options: [seg('layout', 'Line breaks', 'keep', [['keep', 'Keep as in the image'], ['join', 'Join into paragraphs']])],
    note: 'Reads English text. The first time, the reading engine (about 6 MB) loads from Locraft, then it is cached on this device.',
    action: (n) => `Read text in ${plural(n, 'image')}`,
    run: async (file, o, progress) => {
      const { decodeImage, makeCanvas } = await image();
      const img = await decodeImage(file);
      let canvas: HTMLCanvasElement;
      try {
        // Small screenshots read better a little larger; huge photos are scaled down.
        const longest = Math.max(img.width, img.height);
        const s = longest < 1000 ? 2 : longest > 4000 ? 4000 / longest : 1;
        const c = makeCanvas(Math.round(img.width * s), Math.round(img.height * s));
        c.ctx.fillStyle = '#fff';
        c.ctx.fillRect(0, 0, c.canvas.width, c.canvas.height);
        c.ctx.drawImage(img.source, 0, 0, c.canvas.width, c.canvas.height);
        canvas = c.canvas;
      } finally { img.close(); }
      progress(0.1);
      const { recognize } = await import('../ocr');
      const r = await recognize(canvas, (f) => progress(0.1 + f * 0.85));
      let text = r.text.trim();
      if (!text) throw new ToolError('invalid_input', 'No text was found in this image.');
      if (o.layout === 'join') text = text.split(/\n{2,}/).map((p) => p.replace(/-\n(?=\p{Ll})/gu, '').replace(/\s*\n\s*/g, ' ')).join('\n\n');
      return { blob: new Blob([`${text}\n`], { type: 'text/plain;charset=utf-8' }), name: `${baseName(file.name)}.txt` };
    },
  }),

  'image-comparison': () => imagesIn('Compare', 2, [rng('sensitivity', 'Sensitivity', 1, 100, 70, '')],
    async (files, o) => (await tools()).compareImages(files[0], files[1], Number(o.sensitivity)),
    { maxFiles: 2, note: 'Add two images. Differences are marked in pink on a difference map.', action: () => 'Compare the images' }),

  'image-collage-maker': () => imagesIn('Make a collage from', 2, [
      num('columns', 'Columns (0 = automatic)', 0, 10, 0),
      seg('cell', 'Cell shape', '1:1', [['1:1', 'Square'], ['4:3', '4:3'], ['3:4', '3:4'], ['16:9', '16:9']]),
      seg('fit', 'Photos', 'cover', [['cover', 'Fill the cell'], ['contain', 'Show whole photo']]),
      rng('gap', 'Spacing', 0, 80, 16, 'px'),
      col('background', 'Background', '#ffffff'),
      num('width', 'Collage width', 400, 8000, 2400, 'px'),
    ], async (files, o, progress) => (await tools()).collage(files, { columns: Number(o.columns), cell: String(o.cell), gap: Number(o.gap), background: String(o.background), width: Number(o.width), fit: o.fit as 'cover' | 'contain' }, progress)),

  'image-joiner': () => imagesIn('Join', 2, [
      seg('direction', 'Direction', 'horizontal', [['horizontal', 'Side by side'], ['vertical', 'Stacked']]),
      tog('match', 'Make them the same size', true),
      seg('align', 'Align', 'center', [['start', 'Start'], ['center', 'Centre'], ['end', 'End']], (o) => !o.match),
      rng('gap', 'Spacing', 0, 100, 0, 'px'),
      col('background', 'Background', '#ffffff'),
    ], async (files, o, progress) => (await tools()).joinImages(files, { direction: o.direction as 'horizontal' | 'vertical', gap: Number(o.gap), background: String(o.background), match: Boolean(o.match), align: String(o.align) }, progress)),

  'image-splitter': () => ({
    mode: 'expand', accept: ACCEPT.IMAGES.types, acceptLabel: ACCEPT.IMAGES.label,
    options: [num('rows', 'Rows', 1, 20, 3), num('cols', 'Columns', 1, 20, 3)],
    action: (n) => `Split ${plural(n, 'image')}`,
    run: async (file, o, progress) => (await tools()).splitImage(file, Number(o.rows), Number(o.cols), progress),
  }),

  'favicon-generator': () => ({
    mode: 'expand', accept: `${ACCEPT.IMAGES.types},image/svg+xml,.svg`, acceptLabel: `${ACCEPT.IMAGES.label} · SVG`,
    options: [
      tog('transparent', 'Transparent background', true),
      col('background', 'Background', '#2a2633', (o) => !o.transparent),
      rng('radius', 'Rounded corners', 0, 100, 20, '%', 1, (o) => !o.transparent),
      rng('padding', 'Padding', 0, 30, 0, '%'),
      txt('name', 'Site name (for the app manifest)', '', 'My site'),
    ],
    note: 'Use a square image or SVG of at least 512 px for the sharpest icons.',
    action: (n) => `Make favicons from ${plural(n, 'image')}`,
    run: async (file, o, progress) => (await tools()).favicons(file, { padding: Number(o.padding), background: String(o.background), transparent: Boolean(o.transparent), radius: Number(o.radius), name: String(o.name) }, progress),
  }),

  'qr-code-reader': () => inspectImages('Scan', ACCEPT.IMAGES, async (file) => (await tools()).readQr(file)),
};
