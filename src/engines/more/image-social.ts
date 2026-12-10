// Engines for src/tools/more/image-social.ts. The reference table is a live calculator; Add Caption to Image is a
// file tool. The hands-on tools live in src/components/custom/more/. Canvas work loads inside run() only.
import { ACCEPT, area, col, plural, rng, seg, sel, txt, type Engine } from '../kit';
import type { TextEngine } from '../text';
import { PLATFORMS, SIZES_NOTE, filterSizes, sizesTsv } from './lib/image-social-sizes';
import type { CaptionPosition } from './lib/image-social';
import type { Align, FontKey } from './lib/image-social-draw';

const FONT_OPTIONS: [FontKey, string][] = [['sans', 'Instrument Sans'], ['display', 'Bricolage Grotesque'], ['serif', 'Instrument Serif italic'], ['mono', 'JetBrains Mono']];
/** Browsers cannot reliably draw images much larger than this; bigger results are scaled down to fit. */
const MAX_PIXELS = 16_000_000;

export const TEXT_ENGINES: Record<string, () => TextEngine> = {
  'social-media-image-sizes': () => ({
    input: 'none', live: true,
    options: [
      sel('platform', 'Platform', 'all', [['all', 'All platforms'], ...PLATFORMS.map((p): [string, string] => [p, p])]),
      seg('shape', 'Shape', 'all', [['all', 'Any'], ['square', 'Square'], ['portrait', 'Portrait'], ['landscape', 'Landscape']]),
      txt('q', 'Search', '', 'Story, banner, 1080…'),
    ],
    run: (_s, o) => {
      const list = filterSizes(String(o.platform), String(o.q), String(o.shape));
      if (!list.length) return { message: { tone: 'info', title: 'No sizes match', text: 'Try fewer words, or choose All platforms.' } };
      return {
        stats: [['Sizes', String(list.length)], ['Platforms', String(new Set(list.map((s) => s.platform)).size)]],
        output: sizesTsv(list),
        outputName: 'social-media-image-sizes.tsv',
        message: { tone: 'info', title: 'Sizes change', text: SIZES_NOTE },
      };
    },
  }),
};

export const FILE_ENGINES: Record<string, () => Engine> = {
  'add-caption-to-image': () => ({
    mode: 'each',
    accept: ACCEPT.IMAGES.types,
    acceptLabel: ACCEPT.IMAGES.label,
    action: (n) => `Add caption to ${plural(n, 'image')}`,
    note: 'Saves in the same format as each image (JPG, PNG or WebP; others save as PNG). Long captions wrap onto more lines. Images over 16 megapixels are scaled down to fit what browsers can draw.',
    options: [
      area('text', 'Caption', 'Sunrise over the harbour, June 2026', 'Type the caption', 3),
      sel('position', 'Position', 'below', [['below', 'Bar below the image'], ['above', 'Bar above the image'], ['bottom', 'Over the bottom of the image'], ['top', 'Over the top of the image']]),
      sel('font', 'Font', 'sans', FONT_OPTIONS),
      rng('size', 'Text size', 2, 12, 4.5, '% of width', 0.5),
      seg('align', 'Alignment', 'center', [['left', 'Left'], ['center', 'Centre'], ['right', 'Right']]),
      col('color', 'Text colour', '#ffffff'),
      col('band', 'Bar colour', '#111111'),
      rng('opacity', 'Bar opacity', 0, 100, 65, '%', 5, (o) => o.position === 'top' || o.position === 'bottom'),
      rng('padding', 'Padding', 0, 10, 3, '% of width', 0.5),
    ],
    run: async (file, o, progress) => {
      const { ToolError } = await import('../errors');
      const text = String(o.text ?? '').trim();
      if (!text) throw new ToolError('invalid_input', 'Type a caption first.');
      const { decodeImage, encodeCanvas, sameFormat } = await import('../image');
      const { baseName } = await import('@/lib/format');
      const { captionLayout } = await import('./lib/image-social');
      const { canvasOf, drawLines, fontCss, layoutText, loadFonts } = await import('./lib/image-social-draw');
      const font = (String(o.font) as FontKey) in { sans: 1, display: 1, serif: 1, mono: 1 } ? (String(o.font) as FontKey) : 'sans';
      await loadFonts([font]);
      progress(0.15);
      const img = await decodeImage(file, 2);
      try {
        const position = String(o.position) as CaptionPosition;
        const plan = (scale: number) => {
          const W = Math.max(1, Math.round(img.width * scale)), H = Math.max(1, Math.round(img.height * scale));
          const size = Math.max(6, (W * Number(o.size)) / 100);
          const pad = Math.round((W * Number(o.padding)) / 100);
          const { ctx } = canvasOf(1, 1);
          const t = layoutText(ctx, text, Math.max(10, W - pad * 2 - size * 0.4), { font, size, color: '' });
          return { W, H, size, pad, lines: t.lines, layout: captionLayout(W, H, position, t.lines.length, size, pad, 1.25) };
        };
        let p = plan(1);
        if (p.layout.width * p.layout.height > MAX_PIXELS) p = plan(Math.sqrt(MAX_PIXELS / (p.layout.width * p.layout.height)) * 0.995);
        const { W, H, size, pad, lines, layout } = p;
        // Over the picture, a caption taller than the picture would be cut off: say so instead.
        if ((position === 'top' || position === 'bottom') && layout.band.h > H) {
          throw new ToolError('invalid_input', 'The caption is taller than this picture. Shorten it, lower the text size, or put it in a bar above or below.');
        }
        const { canvas, ctx } = canvasOf(layout.width, layout.height);
        let type = sameFormat(file);
        if (type === 'image/jpeg') { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, layout.width, layout.height); }
        ctx.drawImage(img.source, 0, layout.imageY, W, H);
        progress(0.5);
        const overlay = position === 'top' || position === 'bottom';
        ctx.save();
        ctx.globalAlpha = overlay ? Math.max(0, Math.min(1, Number(o.opacity) / 100)) : 1;
        ctx.fillStyle = String(o.band);
        ctx.fillRect(layout.band.x, layout.band.y, layout.band.w, layout.band.h);
        ctx.restore();
        ctx.font = fontCss(font, size);
        drawLines(ctx, lines, pad + size * 0.2, layout.textTop, W - pad * 2 - size * 0.4, String(o.align) as Align, { font, size, color: String(o.color), lineGap: 1.25 });
        progress(0.8);
        let blob: Blob;
        try { blob = await encodeCanvas(canvas, type, type === 'image/png' ? undefined : 0.92); }
        catch (e) {
          // Some browsers cannot write WebP: save a PNG instead of failing.
          if (type !== 'image/webp') throw e;
          type = 'image/png';
          blob = await encodeCanvas(canvas, type);
        }
        const ext = type === 'image/jpeg' ? 'jpg' : type === 'image/webp' ? 'webp' : 'png';
        return { blob, name: `${baseName(file.name)}-caption.${ext}` };
      } finally { img.close(); }
    },
  }),
};
