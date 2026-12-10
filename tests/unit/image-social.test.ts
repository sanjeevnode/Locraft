// Batch image-social: the shared size table, crops and fits, grid and carousel cuts, text wrapping, caption
// layout and the meta tags, against hand-checked values. Canvas drawing is covered by the e2e suite.
import { describe, expect, it } from 'vitest';
import { defaultOptions, type EachEngine, type Options } from '@/engines/kit';
import type { TextResult } from '@/engines/text';
import { FILE_ENGINES, TEXT_ENGINES } from '@/engines/more/image-social';
import { PLATFORMS, SIZES_NOTE, SOCIAL_SIZES, aspectText, filterSizes, shapeOf, sizeById, sizeLabel, sizesTsv } from '@/engines/more/lib/image-social-sizes';
import {
  applyCase, captionLayout, carouselPlan, containRect, contrast, coverCrop, escapeAttr, fitFontSize, gridPlan, hexToRgb, luminance, metaTags,
  keepInside, postingOrder, slugName, splitRect, suggestedSlides, upscaleFactor, wrapText,
} from '@/engines/more/lib/image-social';
import { shade } from '@/engines/more/lib/image-social-compose';

function run(slug: string, opts: Options = {}): TextResult {
  const engine = TEXT_ENGINES[slug]();
  return engine.run('', { ...defaultOptions(engine), ...opts }) as TextResult;
}
const stat = (r: TextResult, label: string) => r.stats?.find(([k]) => k === label)?.[1];
const mono = (s: string) => s.length * 10;

describe('the size table', () => {
  it('has every platform and use the tools promise, with the standard sizes', () => {
    const want: Record<string, [number, number]> = {
      'ig-square': [1080, 1080], 'ig-portrait': [1080, 1350], 'ig-landscape': [1080, 566], 'ig-story': [1080, 1920], 'ig-reel': [1080, 1920],
      'fb-post': [1080, 1350], 'fb-cover': [851, 315], 'fb-event': [1920, 1005], 'x-post': [1600, 900], 'x-header': [1500, 500],
      'li-post': [1200, 627], 'li-banner': [1584, 396], 'li-company': [1128, 191], 'yt-thumb': [1280, 720], 'yt-banner': [2560, 1440],
      pin: [1000, 1500], 'tt-cover': [1080, 1920], threads: [1080, 1350], 'wa-status': [1080, 1920], og: [1200, 630],
    };
    for (const [id, [w, h]] of Object.entries(want)) expect([id, sizeById(id)?.width, sizeById(id)?.height]).toEqual([id, w, h]);
    expect(SOCIAL_SIZES).toHaveLength(Object.keys(want).length);
    expect(PLATFORMS).toEqual(['Instagram', 'Facebook', 'X', 'LinkedIn', 'YouTube', 'Pinterest', 'TikTok', 'Threads', 'WhatsApp', 'Web']);
  });
  it('keeps ids unique, sizes whole and positive, and every note a short sentence', () => {
    expect(new Set(SOCIAL_SIZES.map((s) => s.id)).size).toBe(SOCIAL_SIZES.length);
    for (const s of SOCIAL_SIZES) {
      expect(Number.isInteger(s.width) && s.width > 0 && Number.isInteger(s.height) && s.height > 0, s.id).toBe(true);
      expect(s.notes, s.id).toMatch(/^[A-Z].*\.$/);
      expect(s.notes, s.id).not.toMatch(/!/);
    }
  });
  it('says when it was checked', () => {
    expect(SIZES_NOTE).toContain('December 2026');
    expect(SIZES_NOTE).toMatch(/change/);
  });
  it('names sizes in sentence case', () => {
    expect(sizeLabel(sizeById('ig-square')!)).toBe('Instagram post, square');
    expect(sizeLabel(sizeById('og')!)).toBe('Web link preview (Open Graph)');
  });
});

describe('aspect ratios', () => {
  it('reduces to small whole numbers where they exist', () => {
    expect(aspectText(1080, 1080)).toBe('1:1');
    expect(aspectText(1080, 1350)).toBe('4:5');
    expect(aspectText(1600, 900)).toBe('16:9');
    expect(aspectText(1080, 1920)).toBe('9:16');
    expect(aspectText(1500, 500)).toBe('3:1');
    expect(aspectText(1584, 396)).toBe('4:1');
    expect(aspectText(1000, 1500)).toBe('2:3');
  });
  it('falls back to a decimal ratio for awkward sizes', () => {
    expect(aspectText(1080, 566)).toBe('1.91:1');
    expect(aspectText(1200, 627)).toBe('1.91:1');
    expect(aspectText(851, 315)).toBe('2.7:1');
    expect(aspectText(1128, 191)).toBe('5.91:1');
    expect(aspectText(191, 1128)).toBe('1:5.91');
  });
  it('gives nothing for an empty size', () => {
    expect(aspectText(0, 100)).toBe('');
    expect(aspectText(100, -1)).toBe('');
    expect(aspectText(NaN, 1)).toBe('');
  });
  it('knows the shape', () => {
    expect(shapeOf({ width: 10, height: 10 })).toBe('square');
    expect(shapeOf({ width: 20, height: 10 })).toBe('landscape');
    expect(shapeOf({ width: 10, height: 20 })).toBe('portrait');
  });
});

describe('Social Media Image Sizes', () => {
  it('filters by platform, shape and words in any order', () => {
    expect(filterSizes('Instagram', '').map((s) => s.id)).toEqual(['ig-square', 'ig-portrait', 'ig-landscape', 'ig-story', 'ig-reel']);
    expect(filterSizes('all', 'story').map((s) => s.id)).toEqual(['ig-story']);
    expect(filterSizes('all', '1080x1920').map((s) => s.id)).toEqual(['ig-story', 'ig-reel', 'tt-cover', 'wa-status']);
    expect(filterSizes('all', 'banner linkedin').map((s) => s.id)).toEqual(['li-banner']);
    // Search covers every column: "covers" in a note counts too.
    expect(filterSizes('all', 'COVER', 'landscape').map((s) => s.id)).toEqual(['fb-cover', 'fb-event', 'x-header', 'li-banner', 'li-company']);
    expect(filterSizes('all', '', 'square').map((s) => s.id)).toEqual(['ig-square']);
    expect(filterSizes('all', '16:9').map((s) => s.id)).toEqual(['x-post', 'yt-thumb', 'yt-banner']);
  });
  it('finds nothing for unknown or very long searches without failing', () => {
    expect(filterSizes('all', 'mastodon')).toEqual([]);
    expect(filterSizes('Nowhere', '')).toEqual([]);
    expect(filterSizes('all', 'x '.repeat(5000))).toHaveLength(SOCIAL_SIZES.filter((s) => /x/i.test(`${s.platform} ${s.use} ${s.width}x${s.height} ${s.notes}`)).length);
  });
  it('writes a table with a header row', () => {
    const tsv = sizesTsv(filterSizes('X', '')).split('\n');
    expect(tsv[0]).toBe('Platform\tUse\tWidth (px)\tHeight (px)\tAspect ratio\tNotes');
    expect(tsv[1]).toBe('X\tPost\t1600\t900\t16:9\tSquare 1080 × 1080 also works.');
    expect(tsv[2].split('\t')).toHaveLength(6);
  });
  it('shows every size by default, with the date it was checked', () => {
    const r = run('social-media-image-sizes');
    expect(stat(r, 'Sizes')).toBe(String(SOCIAL_SIZES.length));
    expect(stat(r, 'Platforms')).toBe('10');
    expect(r.outputName).toBe('social-media-image-sizes.tsv');
    expect(r.output!.split('\n')).toHaveLength(SOCIAL_SIZES.length + 1);
    expect(r.message?.text).toContain('December 2026');
  });
  it('says so when nothing matches', () => {
    const r = run('social-media-image-sizes', { q: 'fax machine' });
    expect(r.output).toBeUndefined();
    expect(r.message).toMatchObject({ tone: 'info', title: 'No sizes match' });
    expect(stat(run('social-media-image-sizes', { platform: 'YouTube' }), 'Sizes')).toBe('2');
  });
});

describe('crops and fits', () => {
  it('fills a frame from the middle by default', () => {
    expect(coverCrop(4000, 3000, 1080, 1080)).toEqual({ x: 500, y: 0, w: 3000, h: 3000 });
    expect(coverCrop(3000, 4000, 1600, 900)).toEqual({ x: 0, y: 1156.25, w: 3000, h: 1687.5 });
  });
  it('moves the crop toward the focal point, never past the edge', () => {
    expect(coverCrop(4000, 3000, 1080, 1080, 0, 0.5).x).toBe(0);
    expect(coverCrop(4000, 3000, 1080, 1080, 1, 0.5).x).toBe(1000);
    expect(coverCrop(4000, 3000, 1080, 1080, 0.6, 0.5).x).toBe(900);
    expect(coverCrop(4000, 3000, 1080, 1080, 0.5, 0).y).toBe(0);
  });
  it('uses the whole image when the shapes already match', () => {
    expect(coverCrop(2160, 2700, 1080, 1350, 0.1, 0.9)).toEqual({ x: 0, y: 0, w: 2160, h: 2700 });
  });
  it('fits a whole image, centred', () => {
    expect(containRect(400, 300, 1080, 1080)).toEqual({ x: 0, y: 135, w: 1080, h: 810 });
    expect(containRect(100, 400, 1600, 900)).toEqual({ x: 687.5, y: 0, w: 225, h: 900 });
  });
  it('keeps meme text whole on the picture when it is moved near a side', () => {
    // 1000 px picture, text 300 px wide (150 each side): its centre stays between 150 and 850.
    expect(keepInside(50, 150, 1000)).toBe(150);
    expect(keepInside(990, 150, 1000)).toBe(850);
    expect(keepInside(400, 150, 1000)).toBe(400);
    // Wider than the picture: centred.
    expect(keepInside(100, 600, 1000)).toBe(500);
    expect(keepInside(0, 0, 0)).toBe(0);
  });
  it('reports how much a crop is enlarged', () => {
    expect(upscaleFactor({ x: 0, y: 0, w: 540, h: 540 }, 1080)).toBe(2);
    expect(upscaleFactor({ x: 0, y: 0, w: 2160, h: 2160 }, 1080)).toBe(0.5);
  });
});

describe('grids and carousels', () => {
  it('cuts cells that share their edges exactly', () => {
    const cells = splitRect({ x: 10, y: 20, w: 100, h: 50 }, 2, 3);
    expect(cells).toHaveLength(6);
    expect(cells[0].x).toBe(10);
    expect(cells[1].x).toBeCloseTo(10 + 100 / 3, 10);
    expect(cells[0].x + cells[0].w).toBe(cells[1].x);
    expect(cells[2].x + cells[2].w).toBe(110);
    expect(cells[3].y).toBe(45);
    expect(cells[5].y + cells[5].h).toBe(70);
  });
  it('numbers tiles in posting order: the bottom-right tile first, the top-left last', () => {
    expect(postingOrder(3, 3)).toEqual([9, 8, 7, 6, 5, 4, 3, 2, 1]);
    expect(postingOrder(1, 3)).toEqual([3, 2, 1]);
    expect(postingOrder(4, 3)[11]).toBe(1);
    expect(postingOrder(4, 3)[0]).toBe(12);
  });
  it('plans a 3 × 3 square grid on a square image', () => {
    const p = gridPlan(3240, 3240, 3, 3, 'square');
    expect(p.crop).toEqual({ x: 0, y: 0, w: 3240, h: 3240 });
    expect([p.tileW, p.tileH]).toEqual([1080, 1080]);
    expect(p.cells[4]).toEqual({ x: 1080, y: 1080, w: 1080, h: 1080 });
  });
  it('plans a 3 × 2 portrait grid on a landscape photo, cropping the sides', () => {
    const p = gridPlan(6000, 4000, 2, 3, 'portrait');
    // The grid is 3240 × 2700, so 6:5: the photo's 4000 height gives a 4800 wide crop.
    expect(p.crop).toEqual({ x: 600, y: 0, w: 4800, h: 4000 });
    expect(p.cells[0].w).toBe(1600);
    expect(p.cells[0].h).toBe(2000);
    expect([p.tileW, p.tileH]).toEqual([1080, 1350]);
    expect(p.order).toEqual([6, 5, 4, 3, 2, 1]);
  });
  it('cuts a seamless carousel', () => {
    const p = carouselPlan(3240, 1080, 3, 'square');
    expect(p.crop).toEqual({ x: 0, y: 0, w: 3240, h: 1080 });
    expect(p.slides.map((s) => s.x)).toEqual([0, 1080, 2160]);
    for (let i = 0; i < 2; i++) expect(p.slides[i].x + p.slides[i].w).toBe(p.slides[i + 1].x);
    const q = carouselPlan(5000, 1000, 2, 'portrait', 0);
    expect(q.crop).toEqual({ x: 1700, y: 0, w: 1600, h: 1000 });
    expect([q.slideW, q.slideH]).toEqual([1080, 1350]);
  });
  it('suggests a number of slides from the shape, between 2 and 10', () => {
    expect(suggestedSlides(3240, 1080, 'square')).toBe(3);
    expect(suggestedSlides(4320, 1350, 'portrait')).toBe(4);
    expect(suggestedSlides(100000, 500, 'square')).toBe(10);
    expect(suggestedSlides(500, 1000, 'square')).toBe(2);
  });
});

describe('text', () => {
  it('wraps at the width, keeps typed line breaks and drops empty ends', () => {
    expect(wrapText('hello world foo', 100, mono)).toEqual(['hello', 'world foo']);
    expect(wrapText('one\n\ntwo three', 100, mono)).toEqual(['one', '', 'two three']);
    expect(wrapText('\n\n  spaced   out  \n\n', 200, mono)).toEqual(['spaced out']);
    expect(wrapText('', 100, mono)).toEqual([]);
    expect(wrapText('   ', 100, mono)).toEqual([]);
  });
  it('breaks a word longer than the line', () => {
    expect(wrapText('abcdefghijklmnop', 100, mono)).toEqual(['abcdefghij', 'klmnop']);
    expect(wrapText('go https://example.com/a/very/long/path', 100, mono)).toEqual(['go', 'https://ex', 'ample.com/', 'a/very/lon', 'g/path']);
  });
  it('wraps a very long text without losing words', () => {
    const text = Array.from({ length: 5000 }, (_, i) => `w${i}`).join(' ');
    const lines = wrapText(text, 300, mono);
    expect(lines.every((l) => mono(l) <= 300)).toBe(true);
    expect(lines.join(' ').split(' ')).toHaveLength(5000);
  });
  it('finds the largest size that fits in the lines allowed', () => {
    const at = (size: number) => (s: string) => s.length * size * 0.5;
    const r = fitFontSize('one two three four five six', 300, 2, 10, 100, at);
    expect(r.lines.length).toBeLessThanOrEqual(2);
    expect(r.size).toBeGreaterThan(10);
    expect(r.lines.every((l) => at(r.size)(l) <= 300)).toBe(true);
    expect(fitFontSize('x'.repeat(500), 100, 1, 10, 50, at).size).toBe(10);
  });
  it('changes case', () => {
    expect(applyCase('when the code works', 'upper')).toBe('WHEN THE CODE WORKS');
    expect(applyCase('ONE more', 'lower')).toBe('one more');
    expect(applyCase("it's a well-known (old) joke", 'title')).toBe("It's A Well-Known (Old) Joke");
    expect(applyCase('Mixed Case', 'as-typed')).toBe('Mixed Case');
  });
});

describe('Add Caption to Image', () => {
  it('lays out a bar below or above, adding height', () => {
    expect(captionLayout(1000, 800, 'below', 2, 40, 30)).toEqual({ width: 1000, height: 960, imageY: 0, band: { x: 0, y: 800, w: 1000, h: 160 }, textTop: 830, lineHeight: 50 });
    expect(captionLayout(1000, 800, 'above', 2, 40, 30)).toMatchObject({ height: 960, imageY: 160, band: { y: 0, h: 160 }, textTop: 30 });
  });
  it('refuses an empty caption with a clear message', async () => {
    const engine = FILE_ENGINES['add-caption-to-image']() as EachEngine;
    // Runs in node, without a canvas: the empty-caption check comes before any drawing.
    await expect(engine.run(new File([new Uint8Array(1)], 'a.png', { type: 'image/png' }), { ...defaultOptions(engine), text: '   ' }, () => {})).rejects.toThrow('Type a caption first.');
  });
  it('lays a band over the top or bottom without changing the size', () => {
    expect(captionLayout(1000, 800, 'top', 1, 40, 20)).toMatchObject({ height: 800, imageY: 0, band: { y: 0, h: 90 }, textTop: 20 });
    expect(captionLayout(1000, 800, 'bottom', 1, 40, 20)).toMatchObject({ height: 800, band: { y: 710, h: 90 }, textTop: 730 });
  });
  it('keeps a band for empty text so nothing collapses', () => {
    expect(captionLayout(10, 10, 'below', 0, 10, 0).band.h).toBe(13);
  });
  it('has its options and a clear note', () => {
    const e = FILE_ENGINES['add-caption-to-image']();
    expect(e.mode).toBe('each');
    expect(e.options.map((o) => o.id)).toEqual(['text', 'position', 'font', 'size', 'align', 'color', 'band', 'opacity', 'padding']);
    expect(e.action(2)).toBe('Add caption to 2 images');
    expect(e.note).toMatch(/same format/);
    const opacity = e.options.find((o) => o.id === 'opacity')!;
    expect(opacity.when?.({ position: 'below' })).toBe(false);
    expect(opacity.when?.({ position: 'top' })).toBe(true);
  });
});

describe('meta tags', () => {
  const base = { title: 'Fish & "chips"', description: 'Best <b>in</b> town', siteName: 'Example', pageUrl: 'https://example.com/a', imageUrl: 'https://example.com/og.png', imageAlt: 'Fish & chips', width: 1200, height: 630 };
  it('writes Open Graph and X card tags, escaped', () => {
    const t = metaTags(base);
    expect(t).toContain('<meta property="og:title" content="Fish &amp; &quot;chips&quot;">');
    expect(t).toContain('<meta property="og:description" content="Best &lt;b&gt;in&lt;/b&gt; town">');
    expect(t).toContain('<meta property="og:image" content="https://example.com/og.png">');
    expect(t).toContain('<meta property="og:image:width" content="1200">');
    expect(t).toContain('<meta name="twitter:card" content="summary_large_image">');
    expect(t).toContain('<meta name="twitter:image" content="https://example.com/og.png">');
    expect(t.split('\n')).toHaveLength(13);
  });
  it('leaves out empty values and folds line breaks', () => {
    const t = metaTags({ ...base, description: '', siteName: '  ', pageUrl: '', title: 'Two\nlines' });
    expect(t).not.toContain('og:description');
    expect(t).not.toContain('og:site_name');
    expect(t).not.toContain('og:url');
    expect(t).toContain('content="Two lines"');
  });
  it('escapes attribute text', () => {
    expect(escapeAttr(`a&b"c<d>e'`)).toBe(`a&amp;b&quot;c&lt;d&gt;e'`);
  });
  it('makes safe file names', () => {
    expect(slugName('How we cut our build time in half!')).toBe('how-we-cut-our-build-time-in-half');
    expect(slugName('Café déjà vu')).toBe('cafe-deja-vu');
    expect(slugName('  ***  ', 'image')).toBe('image');
    expect(slugName('a'.repeat(200))).toHaveLength(48);
  });
});

describe('colours', () => {
  it('reads hex colours, long and short, and treats bad ones as black', () => {
    expect(hexToRgb('#ff8000')).toEqual([255, 128, 0]);
    expect(hexToRgb('#fff')).toEqual([255, 255, 255]);
    expect(hexToRgb('nope')).toEqual([0, 0, 0]);
  });
  it('matches WCAG luminance and contrast', () => {
    expect(luminance('#ffffff')).toBeCloseTo(1, 10);
    expect(luminance('#000000')).toBe(0);
    expect(contrast('#ffffff', '#000000')).toBeCloseTo(21, 10);
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 10);
    expect(contrast('#767676', '#ffffff')).toBeCloseTo(4.54, 2);
  });
  it('shades colours lighter and darker', () => {
    expect(shade('#808080', -0.5)).toBe('#404040');
    expect(shade('#000000', 0.5)).toBe('#808080');
    expect(shade('#ffffff', 0.5)).toBe('#ffffff');
    expect(shade('bad', 0.5)).toBe('bad');
  });
});
