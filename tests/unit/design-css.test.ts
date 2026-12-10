// Batch design-css: colour maths, gradient geometry, shadows, radii, blobs, patterns, noise and the CSS formatter.
import { describe, expect, it } from 'vitest';
import { defaultOptions } from '@/engines/kit';
import type { TextResult } from '@/engines/text';
import { MAX_CSS, TEXT_ENGINES, formatCss } from '@/engines/more/design-css';
import {
  BOX_PRESETS, BRUTAL_PRESETS, PATTERNS, blobPath, canvasStops, lerpPremul, splitTopLevel, blobRadius, blobSvg, boxShadowValue, brutalCss, buttonCss, checkCss, colorAt, contrast,
  declBlock, declStyle, farthestCorner, fillCss, glassDecls, gradientCss, hslHex, linearLine, looksLikeCss, meshCss, meshLayers, mix, n,
  neumorph, noiseSvg, normHex, paintGradient, paintMesh, parseHex, patternBlock, patternCss, px, radiusValue, randomMesh, readableOn, seeded,
  shade, shortFour, sortStops, svgDataUri, textPreset, textShadowValue, toHex, withAlpha, type Gradient, type Paint2D, type Stop,
} from '@/engines/more/lib/design-css';

const stops: Stop[] = [{ id: 1, color: '#ff0000', alpha: 1, pos: 0 }, { id: 2, color: '#0000ff', alpha: 0.5, pos: 100 }];
const G = (patch: Partial<Gradient>): Gradient => ({ type: 'linear', angle: 90, shape: 'circle', x: 50, y: 50, stops, ...patch });

/** A canvas stand-in that records what is drawn. */
function fakeCtx(conic = true) {
  const log: string[] = [];
  const grad = (kind: string, args: number[]) => {
    log.push(`${kind}(${args.map((a) => n(a, 3)).join(',')})`);
    return { addColorStop: (o: number, c: string) => log.push(`stop ${n(o, 3)} ${c}`) } as unknown as CanvasGradient;
  };
  const ctx: Paint2D = {
    fillStyle: '',
    createLinearGradient: (...a: number[]) => grad('linear', a),
    createRadialGradient: (...a: number[]) => grad('radial', a),
    ...(conic ? { createConicGradient: (...a: number[]) => grad('conic', a) } : {}),
    fillRect: (...a: number[]) => { log.push(`fill(${a.map((v) => n(v, 1)).join(',')}) ${typeof ctx.fillStyle === 'string' ? ctx.fillStyle : 'gradient'}`); },
    save: () => log.push('save'), restore: () => log.push('restore'),
    translate: (x: number, y: number) => log.push(`translate(${n(x)},${n(y)})`),
    scale: (x: number, y: number) => log.push(`scale(${n(x, 3)},${n(y, 3)})`),
  };
  return { ctx, log };
}

describe('colours', () => {
  it('parses and writes hex colours', () => {
    expect(parseHex('#3a7')).toEqual({ r: 0x33, g: 0xaa, b: 0x77 });
    expect(parseHex('FF8800')).toEqual({ r: 255, g: 136, b: 0 });
    expect(parseHex('#12345')).toBeNull();
    expect(parseHex('red')).toBeNull();
    expect(toHex({ r: 300, g: -4, b: 15.6 })).toBe('#ff0010');
    expect(normHex(' #ABC ')).toBe('#aabbcc');
    expect(normHex('nope', '#123456')).toBe('#123456');
  });
  it('adds opacity only when it is needed', () => {
    expect(withAlpha('#ff0000', 1)).toBe('#ff0000');
    expect(withAlpha('#ff0000', 0.256)).toBe('rgb(255 0 0 / 0.26)');
    expect(withAlpha('#ff0000', 0)).toBe('rgb(255 0 0 / 0)');
    expect(withAlpha('#ff0000', 7)).toBe('#ff0000');
  });
  it('shades, mixes and converts HSL', () => {
    expect(shade('#808080', -0.5)).toBe('#404040');
    expect(shade('#808080', 0.5)).toBe('#c0c0c0');
    expect(shade('#ffffff', 0.5)).toBe('#ffffff');
    expect(shade('#000000', 0.2)).toBe('#1a1a1a');
    expect(mix('#000000', '#ffffff', 0.5)).toBe('#808080');
    expect(mix('#ff0000', '#0000ff', 0)).toBe('#ff0000');
    expect(hslHex(0, 100, 50)).toBe('#ff0000');
    expect(hslHex(120, 100, 25)).toBe('#008000');
    expect(hslHex(240, 100, 50)).toBe('#0000ff');
    expect(hslHex(-120, 100, 50)).toBe('#0000ff');
  });
  it('matches the WCAG contrast ratios', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrast('#ffffff', '#ffffff')).toBe(1);
    expect(contrast('#777777', '#ffffff')).toBeCloseTo(4.48, 2);
    expect(contrast('#6b5b8c', '#ffffff')).toBeGreaterThan(4.5);
    expect(readableOn('#f2c14e')).toBe('#000000');
    expect(readableOn('#28282e')).toBe('#ffffff');
  });
  it('writes CSS numbers without noise', () => {
    expect(n(1 / 3)).toBe('0.33');
    expect(n(-0.001)).toBe('0');
    expect(px(0)).toBe('0');
    expect(px(-4.5)).toBe('-4.5px');
  });
  it('repeats seeded random numbers', () => {
    const a = seeded(42), b = seeded(42);
    const xs = Array.from({ length: 5 }, a);
    expect(xs).toEqual(Array.from({ length: 5 }, b));
    for (const x of xs) expect(x >= 0 && x < 1).toBe(true);
  });
});

describe('gradients', () => {
  it('writes linear, radial and conic CSS', () => {
    expect(gradientCss(G({}))).toBe('linear-gradient(90deg, #ff0000 0%, rgb(0 0 255 / 0.5) 100%)');
    expect(gradientCss(G({ type: 'radial', shape: 'ellipse', x: 20, y: 30.5 }))).toBe('radial-gradient(ellipse at 20% 30.5%, #ff0000 0%, rgb(0 0 255 / 0.5) 100%)');
    expect(gradientCss(G({ type: 'conic', angle: 45 }))).toBe('conic-gradient(from 45deg at 50% 50%, #ff0000 0%, rgb(0 0 255 / 0.5) 100%)');
  });
  it('sorts stops by position whatever order they were added in', () => {
    const s = sortStops([{ id: 3, color: '#000000', alpha: 1, pos: 60 }, ...stops]);
    expect(s.map((x) => x.pos)).toEqual([0, 60, 100]);
    expect(gradientCss(G({ stops: [stops[1], stops[0]] }))).toBe(gradientCss(G({})));
  });
  it('finds the colour between stops', () => {
    // Premultiplied, as CSS mixes: alpha 0.75, red 255 * 0.5 / 0.75 = 170, blue 255 * 0.25 / 0.75 = 85.
    expect(colorAt(stops, 50)).toEqual({ color: '#aa0055', alpha: 0.75 });
    expect(colorAt(stops, -10).color).toBe('#ff0000');
    expect(colorAt(stops, 200)).toEqual({ color: '#0000ff', alpha: 0.5 });
    expect(colorAt([], 50).color).toBe('#000000');
  });
  it('places the linear gradient line as CSS does', () => {
    const right = linearLine(90, 200, 100);
    expect([right.x0, right.y0, right.x1, right.y1].map((v) => n(v))).toEqual(['0', '50', '200', '50']);
    const up = linearLine(0, 200, 100);
    expect([up.x0, up.y0, up.x1, up.y1].map((v) => n(v))).toEqual(['100', '100', '100', '0']);
    expect(linearLine(45, 100, 100).len).toBeCloseTo(100 * Math.SQRT2, 6);
    expect(linearLine(180, 10, 10).y1).toBeCloseTo(10, 6);
  });
  it('sizes radial gradients to the farthest corner', () => {
    expect(farthestCorner(50, 50, 100, 100).circle).toBeCloseTo(Math.hypot(50, 50), 6);
    expect(farthestCorner(0, 0, 300, 400).circle).toBe(500);
    const e = farthestCorner(100, 50, 200, 100);
    expect(e.rx).toBeCloseTo(100 * Math.SQRT2, 6);
    expect(e.ry).toBeCloseTo(50 * Math.SQRT2, 6);
  });
  it('paints the same gradient onto a canvas', () => {
    const { ctx, log } = fakeCtx();
    expect(paintGradient(ctx, G({}), 200, 100)).toBe(true);
    // The stops differ in opacity, so 23 stops in between carry the premultiplied mix.
    expect(log).toHaveLength(1 + 25 + 1);
    expect([log[0], log[1], log[13], log[25], log[26]]).toEqual(['linear(0,50,200,50)', 'stop 0 rgba(255, 0, 0, 1)', 'stop 0.5 rgba(170, 0, 85, 0.75)', 'stop 1 rgba(0, 0, 255, 0.5)', 'fill(0,0,200,100) gradient']);
    const c = fakeCtx();
    paintGradient(c.ctx, G({ type: 'conic', angle: 0 }), 100, 100);
    expect(c.log[0]).toBe(`conic(${n(-Math.PI / 2, 3)},50,50)`);
    const r = fakeCtx();
    paintGradient(r.ctx, G({ type: 'radial', shape: 'circle', x: 0, y: 0 }), 300, 400);
    expect(r.log[0]).toBe('radial(0,0,0,0,0,500)');
    const el = fakeCtx();
    paintGradient(el.ctx, G({ type: 'radial', shape: 'ellipse' }), 200, 100);
    expect(el.log.slice(0, 4)).toEqual(['save', 'translate(100,50)', 'scale(1,0.5)', `radial(0,0,0,0,0,${n(100 * Math.SQRT2, 3)})`]);
    expect(el.log.at(-1)).toBe('restore');
  });
  it('says when the browser cannot draw a conic gradient', () => {
    const { ctx, log } = fakeCtx(false);
    expect(paintGradient(ctx, G({ type: 'conic' }), 10, 10)).toBe(false);
    expect(log).toEqual([]);
  });
});

describe('see-through gradient stops', () => {
  it('mixes colours in premultiplied alpha, as CSS does', () => {
    // Opaque red to fully clear blue: halfway is red at half opacity, with no blue in it.
    expect(lerpPremul({ color: '#ff0000', alpha: 1 }, { color: '#0000ff', alpha: 0 }, 0.5)).toEqual({ color: '#ff0000', alpha: 0.5 });
    // Red at 1 to blue at 0.5, a quarter of the way: alpha 0.875, red 255*0.75/0.875 = 218.6, blue 255*0.125/0.875 = 36.4.
    expect(lerpPremul({ color: '#ff0000', alpha: 1 }, { color: '#0000ff', alpha: 0.5 }, 0.25)).toEqual({ color: '#db0024', alpha: 0.875 });
    // Same opacity: a plain mix.
    expect(lerpPremul({ color: '#000000', alpha: 0.4 }, { color: '#ffffff', alpha: 0.4 }, 0.5).color).toBe(mix('#000000', '#ffffff', 0.5));
    expect(lerpPremul({ color: '#ff0000', alpha: 0 }, { color: '#0000ff', alpha: 0 }, 0.5).alpha).toBe(0);
    // A stop added by clicking the bar takes the colour CSS shows there.
    expect(colorAt([{ id: 1, color: '#ff0000', alpha: 1, pos: 0 }, { id: 2, color: '#0000ff', alpha: 0, pos: 100 }], 50)).toEqual({ color: '#ff0000', alpha: 0.5 });
  });
  it('adds canvas stops only between stops of different opacity', () => {
    const same = canvasStops([{ id: 1, color: '#ff0000', alpha: 1, pos: 0 }, { id: 2, color: '#0000ff', alpha: 1, pos: 100 }]);
    expect(same).toEqual([[0, 'rgba(255, 0, 0, 1)'], [1, 'rgba(0, 0, 255, 1)']]);
    const fade = canvasStops([{ id: 1, color: '#ff0000', alpha: 1, pos: 20 }, { id: 2, color: '#0000ff', alpha: 0, pos: 60 }]);
    expect(fade).toHaveLength(25);
    expect(fade[0]).toEqual([0.2, 'rgba(255, 0, 0, 1)']);
    expect(fade[12]).toEqual([0.4, 'rgba(255, 0, 0, 0.5)']);
    expect(fade.at(-1)).toEqual([0.6, 'rgba(0, 0, 255, 0)']);
    // Offsets never go backwards, which canvas would reject.
    expect(fade.every(([o], i) => i === 0 || o >= fade[i - 1][0])).toBe(true);
    // A hard stop (two stops at one place) adds nothing.
    expect(canvasStops([{ id: 1, color: '#ff0000', alpha: 1, pos: 50 }, { id: 2, color: '#0000ff', alpha: 0.2, pos: 50 }])).toHaveLength(2);
  });
});

describe('mesh gradients', () => {
  const pts = [{ id: 1, x: 10, y: 20, color: '#ff0000' }, { id: 2, x: 90, y: 80, color: '#00ff00' }];
  it('layers radial gradients that fade to the same colour, clear', () => {
    expect(meshLayers(pts, 60)[0]).toBe('radial-gradient(circle at 10% 20%, #ff0000 0%, rgb(255 0 0 / 0) 60%)');
    const css = meshCss('#ABCDEF', pts, 50);
    expect(css.startsWith('background-color: #abcdef;')).toBe(true);
    expect(css).toContain('rgb(0 255 0 / 0) 50%');
  });
  it('paints the base first and the first layer last, as CSS stacks them', () => {
    const { ctx, log } = fakeCtx();
    paintMesh(ctx, '#ffffff', pts, 60, 100, 100);
    expect(log[0]).toBe('fill(0,0,100,100) #ffffff');
    expect(log[1]).toBe(`radial(90,80,0,90,80,${n(Math.hypot(90, 80), 3)})`);
    expect(log.filter((l) => l.startsWith('radial'))[1]).toBe(`radial(10,20,0,10,20,${n(Math.hypot(90, 80), 3)})`);
    expect(log).toContain('stop 0.6 rgba(255, 0, 0, 0)');
  });
  it('randomises 3 to 6 points inside the box, the same way for the same seed', () => {
    const a = randomMesh(7, 9), b = randomMesh(7, 9);
    expect(a).toEqual(b);
    expect(a.points).toHaveLength(6);
    expect(randomMesh(7, 1).points).toHaveLength(3);
    for (const p of a.points) { expect(p.x).toBeGreaterThanOrEqual(5); expect(p.x).toBeLessThanOrEqual(95); expect(p.color).toMatch(/^#[0-9a-f]{6}$/); }
  });
});

describe('shadows', () => {
  it('writes layered box shadows', () => {
    expect(boxShadowValue([{ id: 1, x: 0, y: 4, blur: 8, spread: -2, color: '#000000', alpha: 0.2, inset: false }, { id: 2, x: 1, y: 1, blur: 0, spread: 0, color: '#ff0000', alpha: 1, inset: true }]))
      .toBe('0 4px 8px -2px rgb(0 0 0 / 0.2),\n    inset 1px 1px 0 0 #ff0000');
    expect(boxShadowValue([])).toBe('none');
    expect(Object.keys(BOX_PRESETS)).toEqual(['soft', 'sharp', 'floating', 'inner']);
    expect(BOX_PRESETS.inner.every((l) => l.inset)).toBe(true);
  });
  it('writes text shadows and builds each preset', () => {
    expect(textShadowValue([{ id: 1, x: 2, y: 2, blur: 4, color: '#000000', alpha: 0.3 }])).toBe('2px 2px 4px rgb(0 0 0 / 0.3)');
    expect(textShadowValue([])).toBe('none');
    expect(textPreset('long').layers).toHaveLength(24);
    expect(textPreset('long').layers.at(-1)).toMatchObject({ x: 24, y: 24, blur: 0 });
    expect(textPreset('outline').layers.every((l) => l.blur === 0)).toBe(true);
    expect(textPreset('neon').layers.every((l) => l.x === 0 && l.y === 0)).toBe(true);
    expect(textPreset('3d').layers).toHaveLength(7);
    expect(textPreset('glow').layers.length).toBeGreaterThan(0);
  });
});

describe('border radius', () => {
  it('shortens four values the way CSS reads them', () => {
    expect(shortFour(['4px', '4px', '4px', '4px'])).toBe('4px');
    expect(shortFour(['4px', '8px', '4px', '8px'])).toBe('4px 8px');
    expect(shortFour(['4px', '8px', '2px', '8px'])).toBe('4px 8px 2px');
    expect(shortFour(['1px', '2px', '3px', '4px'])).toBe('1px 2px 3px 4px');
  });
  it('writes the 8-value elliptical form only when the heights differ', () => {
    const h = { tl: 48, tr: 12, br: 48, bl: 12 };
    expect(radiusValue(h, 'px')).toBe('48px 12px');
    expect(radiusValue(h, '%', h)).toBe('48% 12%');
    expect(radiusValue(h, 'px', { tl: 24, tr: 12, br: 24, bl: 0 })).toBe('48px 12px / 24px 12px 24px 0');
    expect(radiusValue({ tl: 0, tr: 0, br: 0, bl: 0 }, 'px')).toBe('0');
  });
});

describe('blobs', () => {
  it('pairs radii so each side adds up to 100%', () => {
    for (const seed of [1, 2, 3, 99, 123456]) {
      const { h, v, css } = blobRadius(seed, 80);
      expect(h.tl + h.tr).toBe(100);
      expect(h.bl + h.br).toBe(100);
      expect(v.tl + v.bl).toBe(100);
      expect(v.tr + v.br).toBe(100);
      expect(css).toMatch(/^(\d+% ){4}\/ \d+% \d+% \d+% \d+%$/);
    }
    expect(blobRadius(5, 0).css).toBe('50% 50% 50% 50% / 50% 50% 50% 50%');
    expect(blobRadius(5, 60)).toEqual(blobRadius(5, 60));
  });
  it('draws a smooth closed SVG path inside the box', () => {
    const d = blobPath(9, { points: 7, wobble: 100, size: 200 });
    expect(d.startsWith('M')).toBe(true);
    expect(d.endsWith('Z')).toBe(true);
    expect(d.match(/C/g)).toHaveLength(7);
    const nums = d.match(/-?\d+(\.\d+)?/g)!.map(Number);
    const ends = d.split('C').slice(1).map((seg) => seg.replace('Z', '').trim().split(' ').at(-1)!.split(',').map(Number));
    for (const [x, y] of ends) { expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThanOrEqual(200); expect(y).toBeGreaterThanOrEqual(0); expect(y).toBeLessThanOrEqual(200); }
    expect(nums.length).toBeGreaterThan(40);
    expect(blobPath(3, { points: 1 }).match(/C/g)).toHaveLength(3);
    expect(blobPath(3, { points: 99 }).match(/C/g)).toHaveLength(12);
  });
  it('writes an SVG file with a solid or gradient fill', () => {
    const solid = blobSvg('M0,0Z', { kind: 'solid', a: '#F00', b: '#000', angle: 0 });
    expect(solid).toBe('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" width="200" height="200"><path d="M0,0Z" fill="#ff0000"/></svg>');
    const grad = blobSvg('M0,0Z', { kind: 'gradient', a: '#ff0000', b: '#0000ff', angle: 90 });
    expect(grad).toContain('<linearGradient id="g" gradientUnits="userSpaceOnUse" x1="0" y1="100" x2="200" y2="100">');
    expect(grad).toContain('fill="url(#g)"');
    expect(fillCss({ kind: 'gradient', a: '#ff0000', b: '#0000ff', angle: 135 })).toBe('linear-gradient(135deg, #ff0000, #0000ff)');
  });
});

describe('buttons, glass, neumorphism and neo-brutalism', () => {
  it('writes every button state', () => {
    const css = buttonCss({ label: 'Go', padX: 24, padY: 12, radius: 8, fontSize: 16, weight: '600', bg: '#6b5b8c', ink: '#ffffff', borderW: 0, borderC: '#000000', shadow: 'hard', hoverBg: '#584a76', lift: true, focus: '#f2c14e' });
    for (const s of ['.button {', '.button:hover {', '.button:active {', '.button:focus-visible {', 'prefers-reduced-motion']) expect(css).toContain(s);
    expect(css).toContain('padding: 12px 24px;');
    expect(css).toContain('border: none;');
    expect(css).toContain('transform: translate(4px, 4px);');
    expect(css).toContain('font-family: inherit;');
    expect(css).not.toMatch(/font: .*inherit/);
  });
  it('frosts glass with and without the -webkit- prefix', () => {
    const d = glassDecls({ blur: 12, alpha: 20, saturate: 160, tint: '#ffffff', borderAlpha: 30, borderW: 1, radius: 16, shadow: false });
    expect(declBlock('.glass', d)).toBe('.glass {\n  background: rgb(255 255 255 / 0.2);\n  backdrop-filter: blur(12px) saturate(160%);\n  -webkit-backdrop-filter: blur(12px) saturate(160%);\n  border: 1px solid rgb(255 255 255 / 0.3);\n  border-radius: 16px;\n}');
    expect(declStyle(d)).toMatchObject({ backdropFilter: 'blur(12px) saturate(160%)', WebkitBackdropFilter: 'blur(12px) saturate(160%)', borderRadius: '16px' });
  });
  it('lights neumorphic shapes from the chosen corner', () => {
    const base = { color: '#e0e5ec', size: 200, radius: 40, distance: 16, intensity: 0.15, blur: 32, light: 'top-left' as const };
    const flat = neumorph({ ...base, shape: 'flat' });
    expect(flat.background).toBe('#e0e5ec');
    expect(flat.dark).toBe(shade('#e0e5ec', -0.15));
    expect(flat.boxShadow).toBe(`16px 16px 32px ${flat.dark},\n    -16px -16px 32px ${flat.light}`);
    expect(neumorph({ ...base, shape: 'pressed' }).boxShadow.startsWith('inset 16px 16px 32px')).toBe(true);
    expect(neumorph({ ...base, shape: 'flat', light: 'bottom-right' }).boxShadow.startsWith('-16px -16px')).toBe(true);
    expect(neumorph({ ...base, shape: 'concave' }).background).toMatch(/^linear-gradient\(145deg, #[0-9a-f]{6}, #[0-9a-f]{6}\)$/);
    const cv = neumorph({ ...base, shape: 'convex' }).background, cc = neumorph({ ...base, shape: 'concave' }).background;
    expect(cv).not.toBe(cc);
  });
  it('moves the pressed neo-brutalist button onto its shadow', () => {
    const css = brutalCss({ ...BRUTAL_PRESETS.tomato });
    expect(css).toContain('box-shadow: 8px 8px 0 #111111;');
    expect(css).toContain('.brutal-button:active {\n  transform: translate(8px, 8px);\n  box-shadow: 0 0 0 #111111;\n}');
    expect(css).toContain('border: 3px solid #111111;');
  });
});

describe('patterns', () => {
  it('makes every pattern from gradients over the background', () => {
    expect(PATTERNS).toHaveLength(9);
    for (const [kind] of PATTERNS) {
      const c = patternCss({ kind, fg: '#000000', bg: '#ffffff', size: 40, opacity: 50 });
      expect(c.color).toBe('#ffffff');
      expect(c.image).toMatch(/gradient\(/);
      expect(c.image).not.toMatch(/NaN|undefined/);
      if (kind !== 'cross') expect(c.image).toContain('rgb(0 0 0 / 0.5)');
      const block = patternBlock(c);
      expect(block).toContain('background-size:');
      expect((block.match(/gradient\(/g) ?? []).length).toBe((c.image.match(/gradient\(/g) ?? []).length);
    }
  });
  it('uses the right tile for each pattern', () => {
    expect(patternCss({ kind: 'triangles', fg: '#000000', bg: '#ffffff', size: 40, opacity: 100 }).size).toBe('40px 20px');
    expect(patternCss({ kind: 'polka', fg: '#000000', bg: '#ffffff', size: 40, opacity: 100 }).position).toBe('0 0, 20px 20px');
    expect(patternCss({ kind: 'checks', fg: '#000000', bg: '#ffffff', size: 10_000, opacity: 100 }).size).toBe('400px 400px');
    expect(patternCss({ kind: 'diagonal', fg: '#000000', bg: '#ffffff', size: 2, opacity: 100 }).size).toBe('4px 4px');
    expect(patternCss({ kind: 'grid', fg: '#000000', bg: '#ffffff', size: 32, opacity: 100 }).image).toBe('linear-gradient(#000000 2px, transparent 2px), linear-gradient(90deg, #000000 2px, transparent 2px)');
  });
});

describe('noise', () => {
  const base = { frequency: 0.8, octaves: 4, opacity: 45, tint: '#28282e', mono: true, size: 200, seed: 7 };
  it('builds an feTurbulence tile', () => {
    const svg = noiseSvg(base);
    expect(svg).toContain('<feTurbulence type="fractalNoise" baseFrequency="0.8" numOctaves="4" seed="7" stitchTiles="stitch"/>');
    expect(svg).toContain('type="saturate" values="0"');
    expect(svg).toContain('opacity="0.45"');
    expect(svg).toContain('width="200" height="200"');
    const tinted = noiseSvg({ ...base, mono: false, tint: '#ff0000', octaves: 99, size: 5 });
    expect(tinted).toContain('values="0 0 0 0 1 0 0 0 0 0 0 0 0 0 0 1.6 0 0 0 -0.4"');
    expect(tinted).toContain('numOctaves="8"');
    expect(tinted).toContain('width="16"');
  });
  it('escapes the SVG for a CSS url() without double quotes', () => {
    const uri = svgDataUri(noiseSvg(base));
    expect(uri.startsWith('data:image/svg+xml,%3Csvg ')).toBe(true);
    expect(uri).not.toMatch(/["<>#]/);
    expect(uri).toContain('url(%23n)');
    expect(decodeURIComponent(uri.slice('data:image/svg+xml,'.length))).toBe(noiseSvg(base).replace(/"/g, "'"));
  });
});

describe('CSS Formatter', () => {
  const opts = { indent: '2', blank: true, selectors: true };
  it('finds structural problems with their line', () => {
    expect(checkCss('.a { color: red; }\n.b { }')).toBeNull();
    expect(checkCss('.a { content: "}"; }\n/* { */')).toBeNull();
    expect(checkCss('.a { color: red;\n.b { color: blue; }')).toEqual({ line: 1, message: 'A { opened here is never closed.' });
    expect(checkCss('.a { }\n}')).toEqual({ line: 2, message: 'There is a } here with no { before it.' });
    expect(checkCss('.a {}\n/* note')?.line).toBe(2);
    expect(checkCss('.a { content: "x;\n}')?.message).toContain('not closed on this line');
    expect(checkCss('a{b{c{')?.message).toContain('3 blocks are open');
    expect(checkCss('')).toBeNull();
  });
  it('tells CSS from other text', () => {
    expect(looksLikeCss('.a{}')).toBe(true);
    expect(looksLikeCss('color: red;\nmargin: 0')).toBe(true);
    expect(looksLikeCss('Hello there, how are you')).toBe(false);
  });
  it('formats with the chosen options', async () => {
    const src = '.card,.card--wide{padding:16px;color:#28282e}.card:hover>.title{text-decoration:underline}@media (min-width:768px){.card{padding:24px}}';
    const r = await formatCss(src, opts);
    expect(r.output).toBe('.card,\n.card--wide {\n  padding: 16px;\n  color: #28282e\n}\n\n.card:hover > .title {\n  text-decoration: underline\n}\n\n@media (min-width:768px) {\n  .card {\n    padding: 24px\n  }\n}\n');
    expect(r.outputName).toBe('formatted.css');
    expect(r.stats?.find(([k]) => k === 'Blocks')?.[1]).toBe('4');
    const tabs = await formatCss(src, { indent: 'tab', blank: false, selectors: false });
    expect(tabs.output!.startsWith('.card, .card--wide {\n\tpadding: 16px;')).toBe(true);
    expect(tabs.output).not.toContain('\n\n');
    const four = await formatCss('.a{color:red}', { ...opts, indent: '4' });
    expect(four.output).toBe('.a {\n    color: red\n}\n');
  });
  it('refuses broken CSS and plain text with a clear message', async () => {
    const broken = await formatCss('.a { color: red;\n.b { color: blue; }', opts);
    expect(broken.message).toMatchObject({ tone: 'danger', title: 'This CSS cannot be formatted: line 1' });
    expect(broken.output).toBeUndefined();
    const text = await formatCss('Just some words here', opts);
    expect(text.message?.title).toBe('This does not look like CSS');
    expect(await formatCss('   ', opts)).toEqual({});
  });
  it('formats a large stylesheet', async () => {
    const big = Array.from({ length: 4000 }, (_, i) => `.c${i}{margin:${i}px;padding:0}`).join('');
    const r = await formatCss(big, opts);
    expect(r.stats?.find(([k]) => k === 'Blocks')?.[1]).toBe('4,000');
  });
  it('splits only after top-level blocks, never inside strings or comments', () => {
    const src = '/* } */ .a { content: "}"; }\n@media print { .b { color: red } }\n.c { x: 1 }';
    const parts = splitTopLevel(src, 1);
    expect(parts.join('')).toBe(src);
    expect(parts).toEqual(['/* } */ .a { content: "}"; }', '\n@media print { .b { color: red } }', '\n.c { x: 1 }']);
    expect(splitTopLevel(src)).toEqual([src]);
    expect(splitTopLevel('')).toEqual([]);
  });
  it('formats in pieces with the same result as in one go', async () => {
    // 120 rules of about 200 characters: several pieces of 16,000 characters.
    const rule = (i: number) => `.r${i}{margin:${i}px;padding:0;background:url("a}b.png");/* ${'x'.repeat(140)} */}`;
    const many = Array.from({ length: 120 }, (_, i) => rule(i)).join('');
    expect(splitTopLevel(many).length).toBeGreaterThan(1);
    const m = await import('js-beautify');
    const lib = (m as unknown as { default?: typeof m }).default ?? m;
    for (const blank of [true, false]) {
      const whole = lib.css(many, { indent_size: 2, indent_char: ' ', newline_between_rules: blank, selector_separator_newline: true, space_around_combinator: true, end_with_newline: true });
      expect((await formatCss(many, { indent: '2', blank, selectors: true })).output).toBe(whole);
    }
  });
  it('says when the CSS is too large to format', async () => {
    const r = await formatCss(`.a{b:c}${' '.repeat(MAX_CSS)}`, opts);
    expect(r.message).toMatchObject({ tone: 'danger', title: 'This CSS is too large to format here' });
    expect(r.output).toBeUndefined();
  });
  it('counts lines inside a string continued with a backslash', () => {
    expect(checkCss('.a { content: "x\\\ny"; }\n.b {')).toEqual({ line: 3, message: 'A { opened here is never closed.' });
  });
  it('runs through the engine with its default options and sample', async () => {
    const e = TEXT_ENGINES['css-formatter']();
    const r = (await e.run(e.sample!, defaultOptions(e))) as TextResult;
    expect(r.output).toContain('.card,\n.card--wide {');
    expect(r.output).toContain('@media (min-width:768px) {');
    expect(r.message).toBeUndefined();
  });
});
