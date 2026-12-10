// Batch design-calc: colour maths against published values (sRGB, WCAG, OKLCH), the scales and the calculators.
import { describe, expect, it } from 'vitest';
import { defaultOptions, type Options } from '@/engines/kit';
import type { TextResult } from '@/engines/text';
import { TEXT_ENGINES } from '@/engines/more/design-calc';
import {
  clampAt, contrast, cssName, deltaE, dpiOnPaper, fluidClamp, gcd, goldenSplit, harmony, hslToRgb, luminance, makePalette, nearestCommon,
  num, oklchInGamut, oklchToRgb, paletteCss, paletteJson, paletteTailwind, parseColor, parseMultipliers, passingTextColors, PHI, ratioText,
  rgbToHsl, rgbToOklch, shadeScale, simplifyRatio, snap, spacingCss, spacingScale, spacingTailwind, toHex, toHslText, toOklchText,
  toRgbText, typeScale, typeScaleCss, wcagChecks, type RGB,
} from '@/engines/more/lib/design-calc';

const C = (s: string) => parseColor(s) as RGB;
function run(slug: string, opts: Options = {}): TextResult {
  const engine = TEXT_ENGINES[slug]();
  return engine.run('', { ...defaultOptions(engine), ...opts }) as TextResult;
}
const stat = (r: TextResult, label: string) => r.stats?.find(([k]) => k === label)?.[1];
const row = (r: TextResult, label: string) => r.rows?.find(([k]) => k === label)?.[1];

describe('reading colours', () => {
  it('reads hex in every length, with or without #', () => {
    expect(C('#fff')).toEqual({ r: 255, g: 255, b: 255, a: 1 });
    expect(C('336699')).toEqual({ r: 51, g: 102, b: 153, a: 1 });
    expect(C('#0f08').a).toBeCloseTo(0x88 / 255, 6);
    expect(C('#11223380').a).toBeCloseTo(128 / 255, 6);
  });
  it('reads rgb(), hsl(), oklch() and names in old and new syntax', () => {
    expect(C('rgb(255, 0, 0)')).toEqual({ r: 255, g: 0, b: 0, a: 1 });
    expect(C('rgba(0 128 255 / 50%)')).toEqual({ r: 0, g: 128, b: 255, a: 0.5 });
    expect(C('rgb(100% 50% 0%)')).toEqual({ r: 255, g: 127.5, b: 0, a: 1 });
    expect(toHex(C('hsl(210, 50%, 40%)'))).toBe('#336699');
    expect(toHex(C('hsl(120deg 100% 50%)'))).toBe('#00ff00');
    expect(toHex(C('hsl(0.5turn 100% 50%)'))).toBe('#00ffff');
    expect(toHex(C('oklch(0.627955 0.257683 29.2339)'))).toBe('#ff0000');
    expect(toHex(C('oklch(62.7955% 0.257683 29.2339)'))).toBe('#ff0000');
    expect(toHex(C('RebeccaPurple'))).toBe('#663399');
  });
  it('turns down what is not a colour', () => {
    for (const bad of ['', 'nope', '#12', '#12345', 'rgb(1, 2)', 'rgb(a, b, c)', 'hsl(10, 20%)', 'oklch(1 2)', 'url(x)']) expect(parseColor(bad), bad).toBeNull();
  });
  it('writes colours back as CSS', () => {
    expect(toHex({ r: 18.4, g: 52, b: 86, a: 1 })).toBe('#123456');
    expect(toHex({ r: 0, g: 0, b: 0, a: 0.5 })).toBe('#00000080');
    expect(toRgbText(C('#336699'))).toBe('rgb(51, 102, 153)');
    expect(toRgbText(C('#33669980'))).toBe('rgb(51 102 153 / 0.5)');
    expect(toHslText(C('#336699'))).toBe('hsl(210, 50%, 40%)');
    expect(toOklchText(C('#ffffff'))).toBe('oklch(1 0 0)');
  });
});

describe('HSL', () => {
  it('matches the CSS definitions', () => {
    expect(rgbToHsl(C('#ff0000'))).toEqual({ h: 0, s: 100, l: 50 });
    const h = rgbToHsl(C('#336699'));
    expect([h.h, h.s, h.l].map((x) => Math.round(x))).toEqual([210, 50, 40]);
    expect(rgbToHsl(C('#808080')).s).toBe(0);
    const back = hslToRgb(h.h, h.s, h.l);
    expect(toHex(back)).toBe('#336699');
    expect(toHex(hslToRgb(-90, 100, 50))).toBe(toHex(hslToRgb(270, 100, 50)));
  });
});

describe('WCAG contrast', () => {
  it('uses the sRGB transfer curve for relative luminance', () => {
    expect(luminance(C('#ffffff'))).toBeCloseTo(1, 10);
    expect(luminance(C('#000000'))).toBe(0);
    expect(luminance(C('#808080'))).toBeCloseTo(0.2158605, 6);
  });
  it('matches published ratios', () => {
    expect(contrast(C('#000'), C('#fff'))).toBeCloseTo(21, 10);
    expect(contrast(C('#fff'), C('#000'))).toBeCloseTo(21, 10);
    expect(contrast(C('#777'), C('#fff'))).toBeCloseTo(4.478, 3);
    expect(contrast(C('#767676'), C('#fff'))).toBeCloseTo(4.542, 3);
    expect(contrast(C('#595959'), C('#fff'))).toBeCloseTo(7.0, 1);
    expect(contrast(C('#336699'), C('#336699'))).toBe(1);
    expect(ratioText(contrast(C('#777'), C('#fff')))).toBe('4.47:1');
    expect(ratioText(21)).toBe('21:1');
    expect(ratioText(4.4999)).toBe('4.49:1');
  });
  it('never rounds a fail up to a pass', () => {
    const fails = wcagChecks(4.4999);
    expect(fails.find((c) => c.id === 'aa')?.pass).toBe(false);
    expect(fails.find((c) => c.id === 'aa-large')?.pass).toBe(true);
    expect(wcagChecks(7).every((c) => c.pass)).toBe(true);
    expect(wcagChecks(2.99).filter((c) => c.pass)).toEqual([]);
  });
  it('blends see-through colours before measuring', () => {
    // 50% black over white is about #808080.
    expect(contrast(C('rgb(0 0 0 / 0.5)'), C('#fff'))).toBeCloseTo(contrast(C('#808080'), C('#fff')), 1);
    // A fully see-through background is white.
    expect(contrast(C('#000'), C('#00000000'))).toBeCloseTo(21, 6);
  });
});

describe('OKLab and OKLCH', () => {
  it('matches the reference values for the sRGB primaries', () => {
    const red = rgbToOklch(C('#ff0000'));
    expect(red.l).toBeCloseTo(0.627955, 4); expect(red.c).toBeCloseTo(0.257683, 4); expect(red.h).toBeCloseTo(29.2339, 2);
    const green = rgbToOklch(C('#00ff00'));
    expect(green.l).toBeCloseTo(0.86644, 4); expect(green.c).toBeCloseTo(0.294827, 4); expect(green.h).toBeCloseTo(142.4953, 2);
    const blue = rgbToOklch(C('#0000ff'));
    expect(blue.l).toBeCloseTo(0.452014, 4); expect(blue.c).toBeCloseTo(0.313214, 4); expect(blue.h).toBeCloseTo(264.052, 2);
    const white = rgbToOklch(C('#fff'));
    expect(white.l).toBeCloseTo(1, 5); expect(white.c).toBeLessThan(1e-4);
  });
  it('goes there and back without drift', () => {
    for (const hex of ['#336699', '#ff7f50', '#00ffff', '#123456', '#fafafa', '#010203']) {
      expect(toHex(oklchToRgb(rgbToOklch(C(hex)))), hex).toBe(hex);
    }
  });
  it('brings colours outside sRGB back by lowering chroma only', () => {
    const wild = { l: 0.7, c: 0.4, h: 150 };
    expect(oklchInGamut(wild)).toBe(false);
    const fit = rgbToOklch(oklchToRgb(wild));
    expect(fit.l).toBeCloseTo(0.7, 2);
    expect(Math.abs(fit.h - 150)).toBeLessThan(1.5);
    expect(fit.c).toBeLessThan(0.4);
    expect(toHex(oklchToRgb({ l: 1.2, c: 0.1, h: 0 }))).toBe('#ffffff');
    expect(toHex(oklchToRgb({ l: 0, c: 0.1, h: 0 }))).toBe('#000000');
  });
  it('measures colour difference', () => {
    expect(deltaE(C('#336699'), C('#336699'))).toBe(0);
    expect(deltaE(C('#000'), C('#fff'))).toBeCloseTo(1, 4);
  });
});

describe('nearest passing text colour', () => {
  it('darkens grey text on white just enough for AA', () => {
    const s = passingTextColors(C('#777777'), C('#ffffff'), 4.5);
    expect(s).toHaveLength(1);
    expect(s[0].direction).toBe('darker');
    expect(contrast(C(s[0].hex), C('#fff'))).toBeGreaterThanOrEqual(4.5);
    expect(s[0].ratio).toBeLessThan(4.6);
    expect(['#767676', '#757575']).toContain(s[0].hex);
  });
  it('offers both directions on a mid background, nearest first, keeping the hue', () => {
    const fg = C('#3b6bdf'), bg = C('#5a5a5a');
    const s = passingTextColors(fg, bg, 3);
    expect(s.length).toBe(2);
    expect(Math.abs(s[0].deltaL)).toBeLessThanOrEqual(Math.abs(s[1].deltaL));
    for (const x of s) {
      expect(contrast(x.color, bg)).toBeGreaterThanOrEqual(3);
      if (rgbToOklch(x.color).c > 0.03) expect(Math.abs(rgbToOklch(x.color).h - rgbToOklch(fg).h)).toBeLessThan(4);
    }
  });
  it('says when no colour reaches the target', () => {
    expect(passingTextColors(C('#808080'), C('#808080'), 7)).toEqual([]);
  });
});

describe('palettes', () => {
  it('builds a 50 to 950 scale that gets darker at every step and keeps the base', () => {
    const scale = shadeScale(C('#3b6bdf'));
    expect(scale.map((s) => s.step)).toEqual([50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950]);
    const ls = scale.map((s) => rgbToOklch(s.color).l);
    for (let i = 1; i < ls.length; i++) expect(ls[i]).toBeLessThan(ls[i - 1]);
    expect(scale.filter((s) => s.base)).toHaveLength(1);
    expect(scale.find((s) => s.base)?.hex).toBe('#3b6bdf');
    // Every step is a real sRGB colour and keeps the hue (where it has colour at all).
    for (const s of scale) if (rgbToOklch(s.color).c > 0.03) expect(Math.abs(rgbToOklch(s.color).h - rgbToOklch(C('#3b6bdf')).h)).toBeLessThan(6);
  });
  it('places a light base near the top and a dark one near the bottom', () => {
    expect(shadeScale(C('#e0e7ff')).find((s) => s.base)?.step).toBeLessThanOrEqual(200);
    expect(shadeScale(C('#1e1b4b')).find((s) => s.base)?.step).toBeGreaterThanOrEqual(900);
  });
  it('turns hues for harmonies on the OKLCH wheel', () => {
    const base = C('#3b6bdf');
    const [a, b] = harmony(base, [0, 180]);
    expect(toHex(a)).toBe('#3b6bdf');
    const turned = (rgbToOklch(b).h - rgbToOklch(a).h + 360) % 360;
    expect(Math.abs(turned - 180)).toBeLessThan(3);
    expect(makePalette(base, 'x').harmonies.map((h) => h.colors.length)).toEqual([2, 3, 3, 4, 3]);
  });
  it('exports CSS variables, a Tailwind config and JSON', () => {
    const p = makePalette(C('#3b6bdf'), 'Brand Blue');
    expect(p.name).toBe('brand-blue');
    const css = paletteCss(p);
    expect(css).toMatch(/^:root \{\n {2}--color-brand-blue-50: #[0-9a-f]{6};/);
    expect(css).toContain(`--color-brand-blue-${p.scale.find((s) => s.base)?.step}: #3b6bdf;`);
    expect(css).toContain('--color-brand-blue-complementary-2:');
    expect(paletteCss(p, 'oklch')).toMatch(/--color-brand-blue-50: oklch\([\d.]+ [\d.]+ [\d.]+\);/);
    const tw = paletteTailwind(p);
    expect(tw).toContain("'brand-blue': {");
    expect(tw).toContain("DEFAULT: '#3b6bdf',");
    expect(tw).toContain("950: '#");
    const json = JSON.parse(paletteJson(p));
    expect(Object.values(json.scale)).toContain('#3b6bdf');
    expect(json.harmonies.tetradic).toHaveLength(4);
    expect(cssName('  ')).toBe('brand');
    expect(cssName('9 Tones')).toBe('c-9-tones');
  });
});

describe('type scale', () => {
  it('multiplies by the ratio at each step', () => {
    const s = typeScale(16, 1.25, 2, 1);
    expect(s.map((x) => x.px)).toEqual([25, 20, 16, 12.8]);
    expect(s.map((x) => x.rem)).toEqual([1.5625, 1.25, 1, 0.8]);
    expect(s.map((x) => x.name)).toEqual(['xl', 'lg', 'base', 'sm']);
    expect(typeScale(16, 1.5, 0, 0)).toHaveLength(1);
  });
  it('writes CSS in rem or px, named by size or by step', () => {
    const s = typeScale(16, 1.25, 1, 1);
    expect(typeScaleCss(s, 'size', 'rem')).toBe(':root {\n  --font-size-lg: 1.25rem; /* 20px */\n  --font-size-base: 1rem; /* 16px */\n  --font-size-sm: 0.8rem; /* 12.8px */\n}\n');
    expect(typeScaleCss(s, 'step', 'px', 'text')).toBe(':root {\n  --text-step-1: 20px;\n  --text-step-0: 16px;\n  --text-step--1: 12.8px;\n}\n');
  });
});

describe('spacing scale', () => {
  it('builds each kind of scale', () => {
    expect(spacingScale('linear', 4, 3).map((s) => s.px)).toEqual([0, 4, 8, 12]);
    expect(spacingScale('8pt', 99, 0).slice(0, 5).map((s) => [s.name, s.px])).toEqual([['0', 0], ['1', 4], ['2', 8], ['4', 16], ['6', 24]]);
    expect(spacingScale('4pt', 99, 0).every((s) => s.px % 4 === 0)).toBe(true);
    expect(spacingScale('tshirt', 4, 0).find((s) => s.name === 'md')?.px).toBe(16);
    expect(spacingScale('custom', 8, 0, [0, 0.5, 2]).map((s) => [s.name, s.px])).toEqual([['0', 0], ['0_5', 4], ['2', 16]]);
  });
  it('reads multipliers and skips what is not one', () => {
    expect(parseMultipliers('0, 0.5 1;2, x, -1')).toEqual({ values: [0, 0.5, 1, 2], skipped: 2 });
    expect(parseMultipliers('')).toEqual({ values: [], skipped: 0 });
    // Repeats would give two variables with one name.
    expect(parseMultipliers('1, 2, 1, 2.0')).toEqual({ values: [1, 2], skipped: 2 });
    expect(parseMultipliers(Array.from({ length: 150 }, (_, i) => i).join(',')).values).toHaveLength(100);
  });
  it('exports CSS and Tailwind', () => {
    const s = spacingScale('custom', 8, 0, [0, 0.5, 2]);
    expect(spacingCss(s, 'px')).toBe(':root {\n  --space-0: 0;\n  --space-0_5: 4px;\n  --space-2: 16px;\n}\n');
    expect(spacingCss(s, 'rem', 'gap')).toContain('--gap-2: 1rem;');
    expect(spacingTailwind(s, 'rem')).toContain("'0.5': '0.25rem',");
  });
});

describe('clamp()', () => {
  it('matches the hand-worked fluid size', () => {
    const c = fluidClamp(16, 24, 320, 1280, 16)!;
    expect(c.css).toBe('clamp(1rem, 0.8333rem + 0.8333vw, 1.5rem)');
    expect(clampAt(c, 320)).toBeCloseTo(16, 9);
    expect(clampAt(c, 800)).toBeCloseTo(20, 9);
    expect(clampAt(c, 1280)).toBeCloseTo(24, 9);
    expect(clampAt(c, 200)).toBe(16);
    expect(clampAt(c, 3000)).toBe(24);
  });
  it('handles shrinking, fixed and impossible sizes', () => {
    const down = fluidClamp(24, 16, 320, 1280)!;
    expect(down.css).toBe('clamp(1rem, 1.6667rem - 0.8333vw, 1.5rem)');
    expect(clampAt(down, 1280)).toBeCloseTo(16, 9);
    expect(fluidClamp(20, 20, 320, 1280)!.css).toBe('clamp(1.25rem, 1.25rem, 1.25rem)');
    expect(fluidClamp(16, 24, 1280, 320)).toBeNull();
    expect(fluidClamp(16, 24, 320, 320)).toBeNull();
    expect(fluidClamp(0, 32, 0, 1000)!.preferred).toBe('3.2vw');
  });
});

describe('ratios, grids, golden ratio and print', () => {
  it('simplifies ratios', () => {
    expect(simplifyRatio(1920, 1080)).toEqual([16, 9]);
    expect(simplifyRatio(1.5, 1)).toEqual([3, 2]);
    expect(simplifyRatio(1366, 768)).toEqual([683, 384]);
    expect(simplifyRatio(0, 5)).toBeNull();
    expect(gcd(48, 180)).toBe(12);
    const n = nearestCommon(1366, 768);
    expect([n.w, n.h]).toEqual([16, 9]);
    expect(n.off).toBeLessThan(0.002);
  });
  it('snaps to a grid', () => {
    expect(snap(13, 8, 'nearest')).toBe(16);
    expect(snap(12, 8, 'nearest')).toBe(16);
    expect(snap(11.9, 8, 'nearest')).toBe(8);
    expect(snap(9, 8, 'up')).toBe(16);
    expect(snap(16, 8, 'up')).toBe(16);
    expect(snap(15, 8, 'down')).toBe(8);
    expect(snap(-5, 4, 'nearest')).toBe(-4);
    expect(Object.is(snap(-1, 8, 'nearest'), 0)).toBe(true);
  });
  it('splits by phi', () => {
    expect(PHI).toBeCloseTo(1.6180339887, 9);
    const g = goldenSplit(100);
    expect(g.larger).toBeCloseTo(61.803, 3);
    expect(g.smaller).toBeCloseTo(38.197, 3);
    expect(g.larger + g.smaller).toBeCloseTo(100, 9);
  });
  it('works out the DPI on a sheet, turning the image to fit', () => {
    expect(dpiOnPaper(6000, 4000, 8, 10)).toBe(500);
    expect(dpiOnPaper(1200, 1800, 4, 6)).toBe(300);
  });
  it('formats numbers without float noise', () => {
    expect(num(0.1 + 0.2)).toBe('0.3');
    expect(num(-0.00001)).toBe('0');
    expect(num(2)).toBe('2');
    expect(num(1280)).toBe('1280');
    expect(num(100.10, 2)).toBe('100.1');
    expect(num(Infinity)).toBe('—');
  });
});

describe('the calculators', () => {
  it('CSS Clamp Generator', () => {
    const r = run('css-clamp-generator');
    expect(row(r, 'clamp()')).toBe('clamp(1rem, 0.8333rem + 0.8333vw, 1.5rem)');
    expect(row(r, 'CSS')).toBe('font-size: clamp(1rem, 0.8333rem + 0.8333vw, 1.5rem);');
    expect(r.outputName).toBe('clamp-sizes.tsv');
    expect(r.output).toContain('768px\t19.73\t1.2333');
    expect(run('css-clamp-generator', { unit: 'rem', minRem: 1, maxRem: 3, prop: 'margin' }).rows?.[0][1]).toBe('clamp(1rem, 0.3333rem + 3.3333vw, 3rem)');
    expect(run('css-clamp-generator', { minVw: 1280, maxVw: 320 }).message?.tone).toBe('danger');
    expect(run('css-clamp-generator', { minVw: 800, maxVw: 800 }).message?.title).toBe('The screen widths are the same');
    expect(run('css-clamp-generator', { minPx: 16, maxPx: 64 }).message?.tone).toBe('warning');
  });
  it('PX to REM Converter', () => {
    expect(stat(run('px-to-rem-converter'), 'Rem')).toBe('1.5rem');
    expect(stat(run('px-to-rem-converter', { px: 14, root: 10 }), 'Rem')).toBe('1.4rem');
    expect(stat(run('px-to-rem-converter', { from: 'rem', rem: 2.5 }), 'Pixels')).toBe('40px');
    expect(stat(run('px-to-rem-converter', { from: 'em', em: 1.5, parent: 20 }), 'Pixels')).toBe('30px');
    expect(run('px-to-rem-converter').output?.split('\n')[0]).toBe('Pixels\tRem\tEm');
  });
  it('Viewport Unit Converter', () => {
    const r = run('viewport-unit-converter');
    expect(stat(r, '50vh')).toBe('422px');
    const d = run('viewport-unit-converter', { unit: 'dvh', amount: 100 });
    expect(stat(d, '100dvh, bars shown')).toBe('732px');
    expect(stat(d, '100dvh, bars hidden')).toBe('844px');
    const back = run('viewport-unit-converter', { device: 'desktop', mode: 'from', px: 960 });
    expect(stat(back, 'In vw')).toBe('50vw');
    expect(back.message?.tone).toBe('info');
    expect(run('viewport-unit-converter', { device: 'custom' }).message).toBeUndefined();
    expect(run('viewport-unit-converter', { device: 'custom', h: 100, bars: 100 }).message?.tone).toBe('danger');
  });
  it('8pt Grid Calculator', () => {
    const r = run('8pt-grid-calculator');
    expect(row(r, 'Snapped list')).toBe('16, 24, 40, 48, 104');
    expect(stat(r, 'Changed')).toBe('5');
    const one = run('8pt-grid-calculator', { values: '13px', grid: '4', mode: 'down' });
    expect(stat(one, 'Snapped')).toBe('12px');
    expect(stat(one, 'Change')).toBe('-1px');
    expect(run('8pt-grid-calculator', { values: 'abc' }).message?.tone).toBe('danger');
    expect(run('8pt-grid-calculator', { values: '' })).toEqual({});
    expect(run('8pt-grid-calculator', { values: '10, x' }).message?.tone).toBe('warning');
    const many = Array.from({ length: 20000 }, (_, i) => i + 0.5).join(', ');
    const t0 = Date.now();
    expect(stat(run('8pt-grid-calculator', { values: many }), 'Values')).toBe('20,000');
    expect(Date.now() - t0).toBeLessThan(2000);
    // A huge paste is cut to the first 100,000 values instead of overflowing the call stack.
    const huge = run('8pt-grid-calculator', { values: Array.from({ length: 300000 }, (_, i) => i).join(' ') });
    expect(stat(huge, 'Values')).toBe('100,000');
    expect(huge.message?.title).toBe('Only the first 100,000 values are snapped');
    expect(run('8pt-grid-calculator', { values: '10, x, y' }).message?.title).toBe('Skipped 2 entries that are not numbers');
  });
  it('Golden Ratio Calculator', () => {
    const r = run('golden-ratio-calculator');
    expect(stat(r, 'Larger part')).toBe('593.31');
    expect(stat(r, 'Smaller part')).toBe('366.69');
    const fromSmall = run('golden-ratio-calculator', { know: 'smaller', length: 100 });
    expect(stat(fromSmall, 'Smaller part')).toBe('100');
    expect(stat(fromSmall, 'Whole')).toBe('261.8');
    expect(r.output).toContain('+1\t25.89');
  });
  it('Aspect Ratio Calculator', () => {
    const r = run('aspect-ratio-calculator');
    expect(stat(r, 'Ratio')).toBe('16:9');
    expect(stat(r, 'New size')).toBe('1280 × 720');
    expect(row(r, 'CSS aspect-ratio')).toBe('aspect-ratio: 16 / 9;');
    expect(row(r, 'Padding-top for older browsers')).toBe('padding-top: 56.25%;');
    const odd = run('aspect-ratio-calculator', { w: 1366, h: 768, to: 'height', newH: 1080 });
    expect(row(odd, 'Nearest common ratio')).toBe('About 16:9 (0.05% off)');
    expect(row(odd, 'New size')).toBe('1921 (1920.94 exactly) × 1080');
    expect(run('aspect-ratio-calculator', { w: 0 }).message?.tone).toBe('danger');
  });
  it('DPI and Print Size Calculator', () => {
    const r = run('dpi-and-print-size-calculator');
    expect(stat(r, 'Print width')).toBe('20 in');
    expect(stat(r, 'Print height')).toBe('13.33 in');
    expect(row(r, 'Largest print at 150 DPI')).toBe('40 × 26.67 in');
    const need = run('dpi-and-print-size-calculator', { solve: 'pixels', unit: 'cm', cmW: 10, cmH: 15, dpi: 300 });
    expect(stat(need, 'Width')).toBe('1,181px');
    expect(stat(need, 'Height')).toBe('1,772px');
    const got = run('dpi-and-print-size-calculator', { solve: 'dpi', pxW: 2400, pxH: 3000, inW: 8, inH: 10 });
    expect(stat(got, 'DPI')).toBe('300');
    expect(got.message).toBeUndefined();
    expect(got.output?.split('\n')[0]).toContain('Pixels for 300 DPI');
    expect(got.output).toContain('8 × 10 in photo\t8 × 10\t20.3 × 25.4\t2400 × 3000\t300');
    // A4 at 300 DPI is the well-known 2480 × 3508 pixels.
    const a4 = run('dpi-and-print-size-calculator', { solve: 'pixels', unit: 'cm', cmW: 21, cmH: 29.7, dpi: 300 });
    expect(row(a4, 'Pixels needed')).toBe('2480 × 3508');
    expect(a4.output).toContain('A4\t8.27 × 11.69\t21 × 29.7\t2480 × 3508\t300');
    // The default print is landscape, like the default image: 6000 × 4000 on 10 × 8 in is cropped a little, at 500 DPI.
    const dflt = run('dpi-and-print-size-calculator', { solve: 'dpi' });
    expect(stat(dflt, 'DPI')).toBe('500');
    expect(dflt.message?.tone).toBe('info');
  });
});
