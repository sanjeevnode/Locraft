// Image effects: the pixel maths checked against hand-worked values.
import { describe, expect, it } from 'vitest';
import {
  Aborted, CVD_MATRICES, EFFECTS, blurChannel, defaultsOf, dotRadius, duotone, edges, emboss, fromLinear, grain, halftone, invert,
  lumaHistogram, makeTick, otsu, pencil, pixelate, posterize, posterizeTable, sepia, simulateCvd, simulateRgb, solarizeTable,
  threshold, toLinear, vignette, type Img,
} from '@/engines/more/lib/image-effects';
import { CHARSETS, asciiHtml, asciiRuns, rampFor, rowsFor, toAscii } from '@/engines/more/lib/image-effects-ascii';
import { FILE_ENGINES } from '@/engines/more/image-effects';
import { sections } from '@/tools/more/image-effects';
import { slugify } from '@/tools/registry';

/** An image filled by a function of x and y returning [r, g, b, a]. */
function make(w: number, h: number, f: (x: number, y: number) => number[]): Img {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set(f(x, y), (y * w + x) * 4);
  return { data, width: w, height: h };
}
const px = (img: Img, x: number, y: number) => Array.from(img.data.slice((y * img.width + x) * 4, (y * img.width + x) * 4 + 4));
const solid = (w: number, h: number, c: number[]) => make(w, h, () => c);

describe('point effects', () => {
  it('inverts fully and partly', async () => {
    const img = solid(2, 2, [10, 128, 250, 77]);
    await invert(img, 100);
    expect(px(img, 0, 0)).toEqual([245, 127, 5, 77]);
    const half = solid(1, 1, [0, 255, 100, 255]);
    await invert(half, 50);
    expect(px(half, 0, 0)).toEqual([128, 128, 128, 255]);
  });

  it('applies the standard sepia matrix', async () => {
    const white = solid(1, 1, [255, 255, 255, 255]);
    await sepia(white, 100);
    expect(px(white, 0, 0)).toEqual([255, 255, 239, 255]); // 0.272 + 0.534 + 0.131 = 0.937 of 255
    const grey = solid(1, 1, [100, 100, 100, 255]);
    await sepia(grey, 0);
    expect(px(grey, 0, 0)).toEqual([100, 100, 100, 255]);
  });

  it('finds the Otsu cutoff between two groups', () => {
    const hist = new Uint32Array(256);
    hist[50] = 100; hist[200] = 100;
    expect(otsu(hist)).toBe(50);
    const skewed = new Uint32Array(256);
    for (let v = 20; v <= 40; v++) skewed[v] = 10;
    for (let v = 180; v <= 220; v++) skewed[v] = 5;
    const t = otsu(skewed);
    expect(t).toBeGreaterThanOrEqual(40);
    expect(t).toBeLessThan(180);
    expect(otsu(new Uint32Array(256))).toBe(127);
  });

  it('thresholds by hand and automatically', async () => {
    const img = make(4, 1, (x) => [[50, 50, 50, 255], [200, 200, 200, 255], [127, 127, 127, 255], [128, 128, 128, 255]][x]);
    const manual = { ...img, data: new Uint8ClampedArray(img.data) };
    expect(await threshold(manual, 128)).toBe(128);
    expect([0, 1, 2, 3].map((x) => px(manual, x, 0)[0])).toEqual([0, 255, 0, 255]);
    const two = make(10, 1, (x) => (x < 5 ? [50, 50, 50, 255] : [200, 200, 200, 128]));
    expect(lumaHistogram(two)[50]).toBe(5);
    const cut = await threshold(two, 'auto');
    expect(cut).toBe(51);
    expect(px(two, 0, 0)).toEqual([0, 0, 0, 255]);
    expect(px(two, 9, 0)).toEqual([255, 255, 255, 128]); // alpha kept
  });

  it('posterizes to evenly spaced levels', async () => {
    expect(Array.from(new Set(posterizeTable(4)))).toEqual([0, 85, 170, 255]);
    const t2 = posterizeTable(2);
    expect([t2[0], t2[127], t2[128], t2[255]]).toEqual([0, 0, 255, 255]);
    const img = solid(1, 1, [100, 30, 220, 255]);
    await posterize(img, 4);
    expect(px(img, 0, 0)).toEqual([85, 0, 255, 255]);
  });

  it('solarizes tones above the threshold', () => {
    const t = solarizeTable(128);
    expect([t[0], t[100], t[127], t[128], t[200], t[255]]).toEqual([0, 100, 127, 127, 55, 0]);
  });

  it('maps black to the shadow colour and white to the highlight colour', async () => {
    const img = make(2, 1, (x) => (x ? [255, 255, 255, 255] : [0, 0, 0, 255]));
    await duotone(img, [10, 20, 30], [240, 220, 200], 100);
    expect(px(img, 0, 0)).toEqual([10, 20, 30, 255]);
    expect(px(img, 1, 0)).toEqual([240, 220, 200, 255]);
  });
});

describe('neighbourhood effects', () => {
  it('finds no edges in a flat picture and strong ones at a step', async () => {
    const flat = solid(5, 5, [90, 90, 90, 255]);
    await edges(flat, { strength: 100, threshold: 0, invert: false, colour: false });
    expect(px(flat, 2, 2)).toEqual([0, 0, 0, 255]);
    const step = make(6, 6, (x) => (x < 3 ? [0, 0, 0, 255] : [255, 255, 255, 255]));
    await edges(step, { strength: 100, threshold: 0, invert: false, colour: false });
    expect(px(step, 2, 3)[0]).toBe(255); // gx = 4 × 255 = 1020, ÷ 4
    expect(px(step, 0, 3)[0]).toBe(0);
    const inv = make(6, 6, (x) => (x < 3 ? [0, 0, 0, 255] : [255, 255, 255, 255]));
    await edges(inv, { strength: 100, threshold: 10, invert: true, colour: false });
    expect(px(inv, 0, 0)[0]).toBe(255);
    expect(px(inv, 3, 3)[0]).toBe(0);
  });

  it('finds colour edges per channel', async () => {
    const img = make(6, 6, (x) => (x < 3 ? [255, 0, 0, 255] : [255, 0, 255, 255]));
    await edges(img, { strength: 100, threshold: 0, invert: false, colour: true });
    expect(px(img, 2, 2)).toEqual([0, 0, 255, 255]);
  });

  it('embosses flat areas to mid grey and lights edges from the chosen side', async () => {
    const flat = solid(4, 4, [200, 10, 10, 255]);
    await emboss(flat, 0, 100, false);
    expect(px(flat, 1, 1)).toEqual([128, 128, 128, 255]);
    const step = make(6, 3, (x) => (x < 3 ? [0, 0, 0, 255] : [255, 255, 255, 255]));
    await emboss(step, 0, 100, false);
    expect(px(step, 2, 1)[0]).toBeGreaterThan(200);
    const other = make(6, 3, (x) => (x < 3 ? [0, 0, 0, 255] : [255, 255, 255, 255]));
    await emboss(other, 180, 100, false);
    expect(other.data[(1 * 6 + 2) * 4]).toBeLessThan(60);
  });

  it('adds the same grain for the same settings, and none at amount 0', async () => {
    const a = solid(40, 30, [128, 128, 128, 255]), b = solid(40, 30, [128, 128, 128, 255]);
    await grain(a, { amount: 50, size: 1, colour: false });
    await grain(b, { amount: 50, size: 1, colour: false });
    expect(a.data).toEqual(b.data);
    let sum = 0, changed = 0;
    for (let i = 0; i < a.data.length; i += 4) { sum += a.data[i]; if (a.data[i] !== 128) changed++; expect(a.data[i]).toBe(a.data[i + 1]); }
    expect(Math.abs(sum / 1200 - 128)).toBeLessThan(4);
    expect(changed).toBeGreaterThan(1000);
    const none = solid(10, 10, [128, 128, 128, 255]);
    await grain(none, { amount: 0, size: 3, colour: true });
    expect(px(none, 5, 5)).toEqual([128, 128, 128, 255]);
    const coarse = solid(50, 50, [128, 128, 128, 255]);
    await grain(coarse, { amount: 80, size: 5, colour: true });
    expect(new Set(Array.from(coarse.data.filter((_, i) => i % 4 === 0))).size).toBeGreaterThan(10);
  });

  it('keeps the middle clear and darkens the corners', async () => {
    const img = solid(101, 61, [200, 200, 200, 255]);
    await vignette(img, { amount: 100, size: 40, roundness: 0, colour: [0, 0, 0] });
    expect(px(img, 50, 30)).toEqual([200, 200, 200, 255]);
    expect(px(img, 0, 0)[0]).toBeLessThan(30);
    const red = solid(21, 21, [255, 255, 255, 255]);
    await vignette(red, { amount: 100, size: 0, roundness: 100, colour: [255, 0, 0] });
    expect(px(red, 0, 0)[1]).toBeLessThan(40);
    expect(px(red, 0, 0)[0]).toBe(255);
  });

  it('pixelates blocks to their opacity-weighted average', async () => {
    const img = make(4, 2, (x) => (x % 2 ? [0, 0, 0, 255] : [255, 255, 255, 255]));
    await pixelate(img, 2);
    expect(px(img, 0, 0)).toEqual([128, 128, 128, 255]);
    expect(px(img, 3, 1)).toEqual([128, 128, 128, 255]);
    const seeThrough = make(2, 1, (x) => (x ? [255, 0, 0, 0] : [0, 0, 255, 255]));
    await pixelate(seeThrough, 2);
    expect(px(seeThrough, 1, 0)).toEqual([0, 0, 255, 128]);
    const odd = solid(5, 3, [9, 9, 9, 255]);
    await pixelate(odd, 4);
    expect(px(odd, 4, 2)).toEqual([9, 9, 9, 255]);
  });

  it('blurs one channel without changing a flat area or the total much', async () => {
    const flat = new Uint8ClampedArray(30 * 20).fill(77);
    expect(Array.from(new Set(await blurChannel(flat, 30, 20, 3)))).toEqual([77]);
    const dot = new Uint8ClampedArray(41 * 41);
    dot[20 * 41 + 20] = 255; dot[20 * 41 + 21] = 255; dot[21 * 41 + 20] = 255; dot[21 * 41 + 21] = 255;
    const soft = await blurChannel(dot, 41, 41, 2);
    const total = soft.reduce((s, v) => s + v, 0);
    expect(Math.abs(total - 1020)).toBeLessThan(200);
    expect(soft[20 * 41 + 20]).toBeLessThan(255);
    expect(dot[20 * 41 + 20]).toBe(255); // the source is left alone
  });

  it('sketches a flat picture as blank paper and keeps lines dark', async () => {
    const white = solid(20, 20, [255, 255, 255, 255]);
    await pencil(white, { blur: 1, darkness: 40, colour: false });
    expect(px(white, 10, 10)).toEqual([255, 255, 255, 255]);
    const line = make(40, 40, (x) => (x === 20 ? [0, 0, 0, 255] : [255, 255, 255, 255]));
    await pencil(line, { blur: 5, darkness: 40, colour: false });
    expect(px(line, 20, 20)[0]).toBeLessThan(60);
    expect(px(line, 2, 20)[0]).toBeGreaterThan(240);
  });
});

describe('halftone', () => {
  it('sizes dots by area, then grows them to fill the cell', () => {
    expect(dotRadius(0)).toBe(0);
    expect(Math.PI * dotRadius(0.25) ** 2).toBeCloseTo(0.25, 6);
    expect(dotRadius(1)).toBeCloseTo(Math.SQRT1_2, 6);
  });

  it('keeps white paper white, black solid, and mid grey about half covered', async () => {
    const white = solid(40, 40, [255, 255, 255, 255]);
    await halftone(white, { size: 8, angle: 45, mode: 'mono' });
    expect(new Set(Array.from(white.data))).toEqual(new Set([255]));
    const black = solid(40, 40, [0, 0, 0, 255]);
    await halftone(black, { size: 8, angle: 45, mode: 'mono' });
    let dark = 0;
    for (let i = 0; i < black.data.length; i += 4) if (black.data[i] < 128) dark++;
    expect(dark / 1600).toBeGreaterThan(0.97);
    const grey = solid(80, 80, [128, 128, 128, 255]);
    await halftone(grey, { size: 8, angle: 0, mode: 'mono' });
    let ink = 0;
    for (let i = 0; i < grey.data.length; i += 4) ink += 1 - grey.data[i] / 255;
    expect(ink / 6400).toBeGreaterThan(0.38);
    expect(ink / 6400).toBeLessThan(0.62);
  });

  it('prints red with magenta and yellow screens only', async () => {
    const red = solid(48, 48, [255, 0, 0, 255]);
    await halftone(red, { size: 6, angle: 45, mode: 'cmyk' });
    let reds = 0;
    for (let i = 0; i < red.data.length; i += 4) { expect(red.data[i]).toBeGreaterThan(200); if (red.data[i + 1] < 60 && red.data[i + 2] < 60) reds++; }
    expect(reds / (48 * 48)).toBeGreaterThan(0.5);
  });
});

describe('colour vision deficiency', () => {
  it('uses matrices whose rows add up to 1, so white and black stay put', () => {
    for (const M of Object.values(CVD_MATRICES)) for (let r = 0; r < 3; r++) expect(M[r * 3] + M[r * 3 + 1] + M[r * 3 + 2]).toBeCloseTo(1, 4);
    for (const t of ['protanopia', 'deuteranopia', 'tritanopia', 'protanomaly', 'achromatopsia'] as const) {
      expect(simulateRgb([255, 255, 255], t)).toEqual([255, 255, 255]);
      expect(simulateRgb([0, 0, 0], t)).toEqual([0, 0, 0]);
    }
  });

  it('converts sRGB and linear light both ways', () => {
    expect(toLinear(255)).toBeCloseTo(1, 6);
    expect(toLinear(128)).toBeCloseTo(0.2158605, 6);
    expect(fromLinear(0.2158605)).toBeCloseTo(128, 3);
  });

  it('matches hand-worked Machado values', () => {
    // Pure red for protanopia: linear (0.152286, 0.114503, -0.003882), back to sRGB ≈ (109, 95, 0).
    const [r, g, b] = simulateRgb([255, 0, 0], 'protanopia');
    expect(Math.abs(r - 109)).toBeLessThanOrEqual(1);
    expect(Math.abs(g - 95)).toBeLessThanOrEqual(1);
    expect(b).toBe(0);
    // Pure green for achromatopsia: Y = 0.7152 in linear light, which is 220 in sRGB.
    expect(simulateRgb([0, 255, 0], 'achromatopsia')).toEqual([220, 220, 220]);
  });

  it('matches the exact per-colour sums on every grey level and dark colours too', async () => {
    // The fast path uses an encoding table; it must agree with the exact maths even in the darkest tones.
    for (const t of ['protanopia', 'deuteranomaly', 'tritanopia', 'achromatopsia'] as const) {
      const img = make(256, 2, (x, y) => (y ? [x, (x * 7) & 63, (x * 3) & 31, 255] : [x, x, x, 255]));
      const want = Array.from({ length: 512 }, (_, p) => simulateRgb(px(img, p % 256, p >> 8).slice(0, 3) as [number, number, number], t));
      await simulateCvd(img, t);
      let off = 0, misses = 0;
      for (let p = 0; p < 512; p++) for (let k = 0; k < 3; k++) {
        const e = Math.abs(px(img, p % 256, p >> 8)[k] - want[p][k]);
        off = Math.max(off, e);
        if (e) misses++;
      }
      // Only values sitting right on a rounding boundary may differ, and by one level at most.
      expect(off).toBeLessThanOrEqual(1);
      expect(misses).toBeLessThan(16);
    }
  });

  it('works out deuteranopia of pure green by hand', () => {
    // Linear (0.860646, 0.672501, 0.04294) back to sRGB: 239, 214, 58.
    expect(simulateRgb([0, 255, 0], 'deuteranopia')).toEqual([239, 214, 58]);
  });

  it('simulates whole images the same as single colours', async () => {
    for (const t of ['protanopia', 'deuteranopia', 'tritanopia', 'tritanomaly', 'achromatopsia'] as const) {
      const img = make(3, 1, (x) => [[255, 0, 0, 255], [30, 160, 90, 200], [12, 34, 250, 0]][x]);
      await simulateCvd(img, t);
      for (const [x, c] of [[0, [255, 0, 0]], [1, [30, 160, 90]], [2, [12, 34, 250]]] as const) {
        const got = px(img, x, 0), want = simulateRgb([...c], t);
        for (let k = 0; k < 3; k++) expect(Math.abs(got[k] - want[k])).toBeLessThanOrEqual(1);
      }
      expect([px(img, 0, 0)[3], px(img, 1, 0)[3], px(img, 2, 0)[3]]).toEqual([255, 200, 0]);
    }
  });
});

describe('every effect', () => {
  const sample = () => make(23, 17, (x, y) => [(x * 37) % 256, (y * 53) % 256, ((x + y) * 19) % 256, 255 - ((x * y) % 200)]);

  it('runs with its defaults, keeps the size and transparency, and gives whole numbers', async () => {
    for (const e of EFFECTS) {
      const img = sample();
      const alpha = img.data.filter((_, i) => i % 4 === 3);
      await e.apply(img, defaultsOf(e), { scale: 1, tick: () => undefined });
      expect(img.data.length, e.id).toBe(23 * 17 * 4);
      if (e.id !== 'pixelate') expect(img.data.filter((_, i) => i % 4 === 3), e.id).toEqual(alpha);
    }
  });

  it('copes with a single pixel and with previews at a small scale', async () => {
    for (const e of EFFECTS) {
      const one = solid(1, 1, [120, 60, 30, 255]);
      await e.apply(one, defaultsOf(e), { scale: 1, tick: () => undefined });
      const small = sample();
      await e.apply(small, defaultsOf(e), { scale: 0.05, tick: () => undefined });
      expect(small.data.some((v) => Number.isNaN(v)), e.id).toBe(false);
    }
  });

  it('works through a 3-megapixel picture with the yielding tick', async () => {
    const big = make(2000, 1500, (x) => [x % 256, 128, 64, 255]);
    let calls = 0;
    await EFFECTS.find((e) => e.id === 'sepia')!.apply(big, { amount: 100 }, { scale: 1, tick: makeTick(() => { calls++; }, undefined, 0) });
    expect(calls).toBeGreaterThan(100);
    expect(px(big, 0, 0)).toEqual([111, 99, 77, 255]);
  });

  it('stops when the work is no longer wanted', async () => {
    const signal = { aborted: true };
    await expect(invert(solid(10, 10, [0, 0, 0, 255]), 100, makeTick(undefined, signal))).rejects.toBeInstanceOf(Aborted);
  });

  it('has a file tool for each catalogue row, with the slugs the names give', () => {
    const rows = sections.flatMap((s) => s.rows);
    for (const [name, , , , runner] of rows) {
      const slug = slugify(name);
      if (runner === 'file') expect(FILE_ENGINES[slug], slug).toBeTypeOf('function');
    }
    expect(Object.keys(FILE_ENGINES).sort()).toEqual(rows.filter((r) => r[4] === 'file').map((r) => slugify(r[0])).sort());
    for (const make of Object.values(FILE_ENGINES)) {
      const engine = make();
      expect(engine.options.at(-1)?.id).toBe('format');
    }
  });
});

describe('ASCII art', () => {
  it('uses dense characters for dark areas and blanks for light ones', () => {
    const img = make(4, 4, (x) => (x < 2 ? [0, 0, 0, 255] : [255, 255, 255, 255]));
    const art = toAscii(img, { columns: 2, charset: 'standard', invert: false, aspect: 1 });
    expect(art.rows).toBe(2);
    expect(art.lines).toEqual(['@', '@']); // trailing blanks are trimmed
    const dark = toAscii(img, { columns: 2, charset: 'standard', invert: true, aspect: 1 });
    expect(dark.lines).toEqual([' @', ' @']);
  });

  it('keeps the shape with characters twice as tall as wide', () => {
    expect(rowsFor({ width: 400, height: 300 }, 100)).toBe(38);
    expect(rowsFor({ width: 1000, height: 10 }, 100)).toBe(1);
  });

  it('treats transparent pixels as the background', () => {
    const img = solid(2, 2, [0, 0, 0, 0]);
    expect(toAscii(img, { columns: 2, charset: 'blocks', invert: false, aspect: 1 }).lines).toEqual(['', '']);
    expect(toAscii(img, { columns: 2, charset: 'blocks', invert: true, aspect: 1 }).lines).toEqual(['', '']);
  });

  it('accepts your own characters and falls back when there are too few', () => {
    expect(rampFor({ charset: 'custom', custom: 'X.' })).toBe('X.');
    expect(rampFor({ charset: 'custom', custom: 'X' })).toBe('');
    expect(rampFor({ charset: 'blocks' })).toBe(CHARSETS.blocks[1]);
    const img = make(3, 1, (x) => [x * 127, x * 127, x * 127, 255]);
    expect(toAscii(img, { columns: 3, charset: 'custom', custom: 'abc', invert: false, aspect: 1 }).lines).toEqual(['abc']);
    expect(toAscii(img, { columns: 3, charset: 'custom', custom: '', invert: false, aspect: 1 }).lines[0][0]).toBe('@');
  });

  it('never makes more columns than pixels, and handles huge widths', () => {
    const art = toAscii(solid(5, 5, [0, 0, 0, 255]), { columns: 300, charset: 'standard', invert: false });
    expect(art.columns).toBe(5);
  });

  it('splits lines into colour runs that rebuild the text exactly', () => {
    const img = make(4, 1, (x) => (x < 2 ? [0, 0, 0, 255] : [250, 10, 10, 255]));
    const art = toAscii(img, { columns: 4, charset: 'custom', custom: '<b>&', invert: false, aspect: 1 });
    const runs = asciiRuns(art);
    expect(runs.map((line) => line.map((r) => r.text).join(''))).toEqual(art.lines);
    expect(runs[0].map((r) => r.colour)).toEqual(['#000000', '#f80808']);
    expect(runs[0][0].text).toBe('<<');
  });

  it('automatic threshold splits two close greys the way the histogram does', async () => {
    // Luma 127.6 rounds to 128 in the histogram; it must land on the same side of the cutoff when painted.
    const img = make(4, 1, (x) => (x < 2 ? [120, 120, 120, 255] : [128, 128, 127, 255]));
    const cut = await threshold(img, 'auto');
    expect(cut).toBe(121);
    expect([0, 1, 2, 3].map((x) => px(img, x, 0)[0])).toEqual([0, 0, 255, 255]);
  });

  it('writes an HTML page that keeps colours and escapes markup', () => {
    const img = make(2, 1, (x) => (x ? [0, 0, 255, 255] : [255, 0, 0, 255]));
    const art = toAscii(img, { columns: 2, charset: 'custom', custom: '<&', invert: false, aspect: 1 });
    expect(art.lines).toEqual(['<<']);
    const html = asciiHtml(art, false, 'a <b>');
    expect(html).toContain('<title>a &lt;b&gt;</title>');
    expect(html).toContain('background: #ffffff');
    expect(html).toContain('<span style="color:#ff0000">&lt;</span><span style="color:#0000ff">&lt;</span>');
    expect(asciiHtml(art, true)).toContain('background: #000000');
    expect(html).not.toMatch(/<pre>[^]*<&/);
  });
});
