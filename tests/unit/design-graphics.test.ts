// Batch design-graphics: the XML parser, the SVG optimiser (checked for unchanged rendering on real-world
// samples), the inspector, data URIs, pattern tiles, noise, backgrounds, placeholders and the font reader.
import { readFileSync } from 'node:fs';
import { brotliDecompressSync, inflateSync, deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { parseXml, serializeXml, walk, localName, attr, XmlError, type XElement } from '@/engines/more/lib/design-graphics-xml';
import {
  absolutePoints, canonicalColour, coloursIn, decodeSvgDataUri, fmtNum, inspectSvg, joinNums, minifyColor, multiply, neededDecimals, optimizeSvg,
  parsePath, parseStyle, parseTransform, roundPath, svgDataUris, transformMatrix, IDENTITY, type Matrix, OPTIMIZE_DEFAULTS,
} from '@/engines/more/lib/design-graphics-svg';
import {
  blobPath, fitFontSize, gradientLine, gradientT, hexToRgb, hslToHex, lowPolyTriangles, noisePixels, patternTile, placeholderSvg, randomPalette,
  rgbToHex, rotationsFor, sampleStops, seeded, sizeProblem, triangleArea, wavePaths, type PatternKind,
} from '@/engines/more/lib/design-graphics-gen';
import { readFont, fontKind, weightName, isVariable } from '@/engines/more/lib/design-graphics-font';
import { TEXT_ENGINES } from '@/engines/more/design-graphics';

// ---------- real-world-like SVG samples ----------

const INKSCAPE = `<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<!-- Created with Inkscape (http://www.inkscape.org/) -->
<svg
   width="210mm"
   height="148mm"
   viewBox="0 0 210 148"
   version="1.1"
   id="svg5"
   inkscape:version="1.2.2 (b0a8486541, 2022-12-01)"
   sodipodi:docname="drawing.svg"
   xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape"
   xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd"
   xmlns="http://www.w3.org/2000/svg"
   xmlns:svg="http://www.w3.org/2000/svg"
   xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"
   xmlns:cc="http://creativecommons.org/ns#"
   xmlns:dc="http://purl.org/dc/elements/1.1/">
  <sodipodi:namedview
     id="namedview7"
     pagecolor="#ffffff"
     bordercolor="#666666"
     inkscape:zoom="0.73"
     inkscape:current-layer="layer1" />
  <defs
     id="defs2">
    <linearGradient
       inkscape:collect="always"
       id="linearGradient1">
      <stop
         style="stop-color:#ff6600;stop-opacity:1;"
         offset="0"
         id="stop1" />
      <stop
         style="stop-color:#ffcc00;stop-opacity:1"
         offset="1"
         id="stop2" />
    </linearGradient>
    <linearGradient
       xlink:href="#linearGradient1"
       id="linearGradient2"
       x1="20.123456"
       y1="30.987654"
       x2="180.55555"
       y2="110.44444"
       gradientUnits="userSpaceOnUse"
       xmlns:xlink="http://www.w3.org/1999/xlink" />
  </defs>
  <metadata
     id="metadata5">
    <rdf:RDF>
      <cc:Work
         rdf:about="">
        <dc:format>image/svg+xml</dc:format>
      </cc:Work>
    </rdf:RDF>
  </metadata>
  <g
     inkscape:label="Layer 1"
     inkscape:groupmode="layer"
     id="layer1"
     transform="translate(-12.345678,-4.5678901)">
    <rect
       style="fill:url(#linearGradient2);fill-opacity:1;stroke:#000000;stroke-width:0.765432;stroke-opacity:1"
       id="rect1"
       width="120.33333"
       height="80.666664"
       x="40.111111"
       y="30.222222"
       ry="8.4567891" />
    <path
       style="fill:none;stroke:#3355aa;stroke-width:1.5;stroke-linecap:round"
       d="m 50.123456,130.98765 c 10.111111,-20.222222 30.333333,-20.444444 40.555555,0 10.222222,20.333333 30.444444,20.555555 40.666666,0 l 20.123456,-0.876543 z"
       id="path1"
       sodipodi:nodetypes="ccc" />
    <g
       id="g12">
      <circle
         style="fill:#aa3366;fill-opacity:1"
         id="circle1"
         cx="170.98765"
         cy="40.123457"
         r="12.345679" />
    </g>
  </g>
</svg>`;

const ILLUSTRATOR = `<?xml version="1.0" encoding="utf-8"?>
<!-- Generator: Adobe Illustrator 27.0.0, SVG Export Plug-In . SVG Version: 6.00 Build 0)  -->
<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd" [
	<!ENTITY ns_extend "http://ns.adobe.com/Extensibility/1.0/">
	<!ENTITY ns_ai "http://ns.adobe.com/AdobeIllustrator/10.0/">
	<!ENTITY ns_graphs "http://ns.adobe.com/Graphs/1.0/">
	<!ENTITY ns_svg "http://www.w3.org/2000/svg">
	<!ENTITY ns_xlink "http://www.w3.org/1999/xlink">
]>
<svg version="1.1" id="Layer_1" xmlns:x="&ns_extend;" xmlns:i="&ns_ai;" xmlns:graph="&ns_graphs;"
	 xmlns="&ns_svg;" xmlns:xlink="&ns_xlink;" x="0px" y="0px" viewBox="0 0 100 100"
	 style="enable-background:new 0 0 100 100;" xml:space="preserve">
<style type="text/css">
	.st0{fill:#E94E1B;}
	.st1{fill:none;stroke:#1D1D1B;stroke-width:2.5;stroke-miterlimit:10;}
</style>
<metadata>
	<sfw  xmlns="&ns_sfw;">
		<slices></slices>
	</sfw>
</metadata>
<g i:extraneous="self">
	<circle class="st0" cx="50.000001" cy="50.000001" r="30.123456"/>
	<polyline class="st1" points="20.5,80.25 50.123,20.987 79.4999,80.0001 "/>
	<text transform="matrix(1 0 0 1 32.4512 92.1035)" font-family="'Georgia'" font-size="9.5px">Hello  world</text>
</g>
</svg>`.replace('xmlns="&ns_sfw;"', '');

const FIGMA = `<svg width="64" height="64" viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
<g clip-path="url(#clip0_12_34)">
<rect width="64" height="64" rx="12" fill="#1E1E2A"/>
<path d="M17.3333 32.0000L28.0000 42.6667L46.6667 21.3333" stroke="white" stroke-width="5.33333" stroke-linecap="round" stroke-linejoin="round"/>
<circle cx="52" cy="12" r="6" fill="url(#paint0_linear_12_34)"/>
</g>
<defs>
<linearGradient id="paint0_linear_12_34" x1="46" y1="6" x2="58" y2="18" gradientUnits="userSpaceOnUse">
<stop stop-color="#FFB800"/>
<stop offset="1" stop-color="#FF5C00"/>
</linearGradient>
<clipPath id="clip0_12_34">
<rect width="64" height="64" fill="white"/>
</clipPath>
</defs>
</svg>`;

const SKETCH = `<?xml version="1.0" encoding="UTF-8"?>
<svg width="48px" height="48px" viewBox="0 0 48 48" version="1.1" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:sketch="http://www.bohemiancoding.com/sketch/ns">
    <!-- Generator: Sketch 52.6 (67491) - http://www.bohemiancoding.com/sketch -->
    <title>icon/heart</title>
    <desc>Created with Sketch.</desc>
    <g id="Page-1" stroke="none" stroke-width="1" fill="none" fill-rule="evenodd" sketch:type="MSPage">
        <g id="Artboard" transform="translate(-120.000000, -80.000000)" fill="#E0245E">
            <g id="icon/heart" transform="translate(120.000000, 80.000000)">
                <g>
                    <path d="M24,42.0000 L21.1,39.36 C10.8,30.0800 4,23.92 4,16.4 C4,10.24 8.84,5.4 15,5.4 C18.48,5.4 21.82,7.02 24,9.58 C26.18,7.02 29.52,5.4 33,5.4 C39.16,5.4 44,10.24 44,16.4 C44,23.92 37.2,30.08 26.9,39.38 L24,42 Z" id="Shape" opacity="1"></path>
                </g>
                <g opacity="0.5" transform="translate(30, 30) scale(0.25)"><circle cx="20" cy="20" r="16" fill="#ffffff"/></g>
                <g></g>
            </g>
        </g>
    </g>
</svg>`;

const TEXTY = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 60" xml:space="preserve">
  <g fill="#333" font-family="serif">
    <text x="10" y="30">One   <tspan fill="red">two</tspan> three</text>
  </g>
  <g transform="scale(10)"><path d="M1.23456 1.23456h0.5v0.5h-0.5z" fill="#00f"/></g>
</svg>`;

const SPRITE = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 100 50">
  <symbol id="dot" viewBox="0 0 1 1"><circle cx="0.5" cy="0.5" r="0.43219" fill="#000"/></symbol>
  <use xlink:href="#dot" x="0" y="0" width="50" height="50" fill="red"/>
  <use href="#dot" x="50" y="0" width="50" height="50"/>
</svg>`;

const SAMPLES: Record<string, string> = { INKSCAPE, ILLUSTRATOR, FIGMA, SKETCH, TEXTY, SPRITE };

// ---------- a renderer-free check that an SVG draws the same ----------

const INHERITED_PROPS = ['fill', 'fill-opacity', 'fill-rule', 'stroke', 'stroke-width', 'stroke-opacity', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'font-family', 'font-size', 'visibility'];
const INITIAL: Record<string, string> = { fill: '#000', 'fill-opacity': '1', 'fill-rule': 'nonzero', stroke: 'none', 'stroke-width': '1', 'stroke-opacity': '1', 'stroke-linecap': 'butt', 'stroke-linejoin': 'miter', 'stroke-miterlimit': '4', visibility: 'visible' };
const normVal = (v: string) => {
  const t = minifyColor(v.trim().toLowerCase());
  // Numbers compare to two decimals: rounding stroke widths to the drawing's precision is allowed.
  return /^[-+]?[\d.]+(px)?$/.test(t) ? String(Math.round(Number(t.replace('px', '')) * 100) / 100) : t;
};
const own = (el: XElement, prop: string) => {
  const st = attr(el, 'style');
  const fromStyle = st ? parseStyle(st).filter(([k]) => k === prop).pop()?.[1] : undefined;
  return fromStyle ?? attr(el, prop);
};
interface Leaf { tag: string; props: Record<string, string>; pts: number[]; text?: string; extra: string }
/** Every drawn element with its final transform, its inherited values and its points in root coordinates. */
function flatten(svg: string): Leaf[] {
  const out: Leaf[] = [];
  const visit = (el: XElement, m: Matrix, inh: Record<string, string>, chain: string) => {
    const tag = localName(el.name);
    const tf = attr(el, 'transform');
    const mm = tf ? multiply(m, transformMatrix(parseTransform(tf)!)) : m;
    const props = { ...inh };
    for (const p of INHERITED_PROPS) { const v = own(el, p); if (v !== undefined) props[p] = normVal(v); }
    const ch = chain + ['opacity', 'clip-path', 'mask', 'filter', 'class'].map((k) => (attr(el, k) !== undefined && !(k === 'opacity' && Number(attr(el, k)) === 1) ? `${k}=${k === 'opacity' ? Number(attr(el, k)) : attr(el, k)}` : '')).join('');
    const map = (x: number, y: number) => [mm[0] * x + mm[2] * y + mm[4], mm[1] * x + mm[3] * y + mm[5]];
    const num = (k: string, d = 0) => Number.parseFloat(attr(el, k) ?? String(d));
    let pts: number[] | null = null;
    if (tag === 'path') pts = absolutePoints(parsePath(attr(el, 'd')!)!).flatMap((p) => (p.length === 7 ? [...p.slice(0, 2), ...map(p[5], p[6])] : p.flatMap((_, i) => (i % 2 ? [] : map(p[i], p[i + 1])))));
    else if (tag === 'rect') pts = [...map(num('x'), num('y')), ...map(num('x') + num('width'), num('y') + num('height')), num('rx', num('ry')), num('ry', num('rx'))];
    else if (tag === 'circle') pts = [...map(num('cx'), num('cy')), num('r')];
    else if (tag === 'polyline' || tag === 'polygon') { const n = attr(el, 'points')!.trim().split(/[\s,]+/).map(Number); pts = n.flatMap((_, i) => (i % 2 ? [] : map(n[i], n[i + 1]))); }
    else if (tag === 'use' || tag === 'text') pts = [...map(num('x'), num('y')), num('width'), num('height')];
    else if (tag === 'stop') pts = [num('offset')];
    else if (tag === 'linearGradient') pts = ['x1', 'y1', 'x2', 'y2'].map((k) => num(k, k === 'x2' ? 1 : 0));
    if (pts) {
      const resolved: Record<string, string> = {};
      for (const p of INHERITED_PROPS) resolved[p] = props[p] ?? INITIAL[p] ?? '';
      const extra = tag === 'stop' ? `${normVal(own(el, 'stop-color') ?? '#000')}|${own(el, 'stop-opacity') ?? '1'}` : tag === 'use' ? (attr(el, 'href') ?? attr(el, 'xlink:href') ?? '') : '';
      out.push({ tag, props: resolved, pts, text: tag === 'text' ? el.children.map((c) => (c.type === 'text' ? c.value : c.type === 'element' ? c.children.map((x) => (x.type === 'text' ? x.value : '')).join('') : '')).join('') : undefined, extra: `${extra}${ch}` });
    }
    for (const c of el.children) if (c.type === 'element' && localName(c.name) !== 'metadata') visit(c, mm, props, ch);
  };
  visit(parseXml(svg).root, IDENTITY, {}, '');
  return out;
}
function expectSameDrawing(before: string, after: string, tol: number) {
  const a = flatten(before), b = flatten(after);
  expect(b.map((l) => l.tag)).toEqual(a.map((l) => l.tag));
  a.forEach((la, i) => {
    const lb = b[i];
    expect(lb.props, `${la.tag} #${i}`).toEqual(la.props);
    expect(lb.text).toEqual(la.text);
    expect(lb.extra.replace(/class=[^a-z]*/g, '')).toEqual(la.extra.replace(/class=[^a-z]*/g, ''));
    expect(lb.pts.length, `${la.tag} #${i} points`).toBe(la.pts.length);
    la.pts.forEach((v, k) => expect(Math.abs(lb.pts[k] - v), `${la.tag} #${i} point ${k}: ${v} vs ${lb.pts[k]}`).toBeLessThanOrEqual(tol));
  });
}

// ---------- XML ----------

describe('XML parser and serializer', () => {
  it('reads elements, attributes, text, CDATA, comments and entities, and writes them back', () => {
    const doc = parseXml('<?xml version="1.0"?><!-- hi --><a x="1 &amp; 2" y=\'say "hi"\'><b/>t&lt;x&#65;&#x42;<![CDATA[<raw>]]></a>');
    expect(doc.root.name).toBe('a');
    expect(attr(doc.root, 'x')).toBe('1 & 2');
    expect(attr(doc.root, 'y')).toBe('say "hi"');
    expect(serializeXml(doc)).toBe('<?xml version="1.0"?><!-- hi --><a x="1 &amp; 2" y="say &quot;hi&quot;"><b/>t&lt;xAB<![CDATA[<raw>]]></a>');
  });
  it('expands entities declared in the doctype', () => {
    const doc = parseXml('<!DOCTYPE svg [ <!ENTITY ns "http://www.w3.org/2000/svg"> <!ENTITY a "&#38;"> ]><svg xmlns="&ns;"/>');
    expect(attr(doc.root, 'xmlns')).toBe('http://www.w3.org/2000/svg');
  });
  it('refuses broken XML with a line number', () => {
    expect(() => parseXml('<a><b></a>')).toThrow(XmlError);
    expect(() => parseXml('<a>\n<b x=1/></a>')).toThrow(/line 2/);
    expect(() => parseXml('<a>&nbsp;</a>')).toThrow(/Unknown entity/);
    expect(() => parseXml('<a x="1" x="2"/>')).toThrow(/twice/);
    // "Billion laughs": nested entities that would expand to gigabytes stop with an error instead.
    const laughs = ['<!ENTITY l0 "lollollollollollollollollollol">'];
    for (let k = 1; k <= 8; k++) laughs.push(`<!ENTITY l${k} "${`&l${k - 1};`.repeat(10)}">`);
    expect(() => parseXml(`<!DOCTYPE svg [${laughs.join('')}]><svg>&l8;</svg>`)).toThrow(/too much text/);

    expect(() => parseXml('')).toThrow(/no root/);
    expect(() => parseXml('<a/><b/>')).toThrow(/one root/);
  });
  it('normalises tabs and newlines in attribute values, as XML parsers do', () => {
    expect(attr(parseXml('<a d="M0\n0\tL1 1"/>').root, 'd')).toBe('M0 0 L1 1');
  });
});

// ---------- numbers, paths and transforms ----------

describe('path and number maths', () => {
  it('writes numbers short', () => {
    expect(fmtNum(0.5, 3)).toBe('.5');
    expect(fmtNum(-0.25, 3)).toBe('-.25');
    expect(fmtNum(3.0004, 3)).toBe('3');
    expect(fmtNum(-0.0001, 3)).toBe('0');
    expect(fmtNum(12.34567, 2)).toBe('12.35');
    expect(joinNums(['1.5', '.5', '-2', '3'])).toBe('1.5.5-2 3');
    expect(neededDecimals(24)).toBe(3);
    expect(neededDecimals(1)).toBe(4);
    expect(neededDecimals(1000)).toBe(1);
  });
  it('parses every path command, arc flags written together, and refuses broken data', () => {
    const segs = parsePath('M10-5.5.5 1l1,2 3 4H7v-1C1 2 3 4 5 6s1 2 3 4Q1 1 2 2t3 3a2 2 0 1004 0z')!;
    expect(segs.map((s) => s.cmd).join('')).toBe('MLllHvCsQtaz');
    expect(segs[0].args).toEqual([10, -5.5]);
    expect(segs[1].args).toEqual([0.5, 1]);
    expect(segs[segs.length - 2].args).toEqual([2, 2, 0, 1, 0, 4, 0]);
    expect(parsePath('L1 2')).toBeNull();
    expect(parsePath('M1 2 L3')).toBeNull();
    expect(parsePath('M0 0 L10 10, L20 20')).toBeNull();
    expect(parsePath('M0 0 a1 1 0 2 0 1 1')).toBeNull();
  });
  it('rounds relative paths without letting errors build up', () => {
    // 1000 steps of 0.0004: each rounds to 0 alone, but the end point must still land at 0.4.
    const d = `M0 0${' l0.0004 0'.repeat(1000)}`;
    const out = roundPath(parsePath(d)!, 3);
    const pts = absolutePoints(parsePath(out)!);
    expect(pts[pts.length - 1][0]).toBeCloseTo(0.4, 3);
    expect(out.length).toBeLessThan(d.length);
  });
  it('keeps the path the same after rounding', () => {
    const d = 'm 50.123456,130.98765 c 10.111111,-20.222222 30.333333,-20.444444 40.555555,0 10.222222,20.333333 30.444444,20.555555 40.666666,0 l 20.123456,-0.876543 z m 5 5 h 3.33333 v 3.33333 A 5.55555 5.55555 0 0 1 60 140 z';
    const a = absolutePoints(parsePath(d)!), b = absolutePoints(parsePath(roundPath(parsePath(d)!, 3))!);
    a.forEach((p, i) => p.forEach((v, k) => expect(Math.abs(b[i][k] - v)).toBeLessThan(0.001)));
  });
  it('multiplies transforms in order', () => {
    const m = transformMatrix(parseTransform('translate(10 20) scale(2) rotate(90)')!);
    // (1, 0) → rotate → (0, 1) → scale → (0, 2) → translate → (10, 22)
    expect(m[0] * 1 + m[4]).toBeCloseTo(10);
    expect(m[1] * 1 + m[5]).toBeCloseTo(22);
    expect(parseTransform('translate(1) foo(2)')).toBeNull();
    expect(parseTransform('')).toEqual([]);
  });
  it('shortens colours', () => {
    expect(minifyColor('#FFFFFF')).toBe('#fff');
    expect(minifyColor('#ff0000')).toBe('red');
    expect(minifyColor('rgb(0, 0, 255)')).toBe('#00f');
    expect(minifyColor('white')).toBe('#fff');
    expect(minifyColor('url(#a)')).toBe('url(#a)');
    expect(minifyColor('#e0245e')).toBe('#e0245e');
  });
});

// ---------- optimiser ----------

describe('SVG Optimizer', () => {
  for (const [name, svg] of Object.entries(SAMPLES)) {
    it(`keeps the ${name.toLowerCase()} sample's drawing and makes it smaller`, () => {
      const r = optimizeSvg(svg, OPTIMIZE_DEFAULTS);
      expect(r.after).toBeLessThan(r.before);
      expect(() => parseXml(r.output)).not.toThrow();
      const size = name === 'SPRITE' ? 1 : 100;
      expectSameDrawing(svg, r.output, size * 2e-4);
    });
  }
  it('removes editor data, metadata, comments and the doctype', () => {
    const out = optimizeSvg(INKSCAPE).output;
    expect(out).not.toMatch(/inkscape|sodipodi|metadata|rdf:|<!--|<\?xml/);
    expect(out).toMatch(/^<svg /);
    const ai = optimizeSvg(ILLUSTRATOR).output;
    expect(ai).not.toMatch(/DOCTYPE|i:extraneous|xmlns:i=|xmlns:x=|xmlns:graph|enable-background|version=/);
    expect(ai).toContain('xmlns="http://www.w3.org/2000/svg"');
    // It has a stylesheet, so its groups and class names stay.
    expect(ai).toContain('class="st0"');
  });
  it('keeps text spacing and the xml:space it depends on', () => {
    const out = optimizeSvg(TEXTY).output;
    expect(out).toContain('One   <tspan fill="red">two</tspan> three');
    expect(out).toContain('xml:space="preserve"');
    const ai = optimizeSvg(ILLUSTRATOR).output;
    expect(ai).toContain('>Hello  world</text>');
  });
  it('rounds more finely inside scaled groups', () => {
    const out = optimizeSvg(TEXTY).output;
    // scale(10) in a 200-unit drawing: the path keeps three decimals where the drawing itself gets two.
    expect(out).toMatch(/M1\.235 1\.235/);
    expect(optimizeSvg(TEXTY.replace('x="10"', 'x="10.12345"')).output).toContain('x="10.12"');
  });
  it('collapses groups only when safe', () => {
    const out = optimizeSvg(SKETCH).output;
    expect(out).not.toContain('<g></g>');
    expect((out.match(/<g/g) ?? []).length).toBeLessThan((SKETCH.match(/<g/g) ?? []).length);
    // The half-transparent group keeps its own opacity.
    expect(out).toContain('opacity=".5"');
    expect(out).not.toContain('Created with Sketch');
    expect(out).toContain('<title>icon/heart</title>');
  });
  it('keeps the ids that are used and drops the rest', () => {
    const out = optimizeSvg(FIGMA).output;
    expect(out).toContain('id="clip0_12_34"');
    expect(out).toContain('id="paint0_linear_12_34"');
    const ink = optimizeSvg(INKSCAPE).output;
    expect(ink).not.toContain('id="rect1"');
    expect(ink).toContain('id="linearGradient2"');
    // A sprite's symbols keep their ids: other files may point at them.
    expect(optimizeSvg(SPRITE).output).toContain('id="dot"');
  });
  it('never drops a default a <use> could override', () => {
    expect(optimizeSvg(SPRITE).output).toContain('fill="#000"');
  });
  it('can keep numbers as they are, and pretty-print', () => {
    const r = optimizeSvg(FIGMA, { ...OPTIMIZE_DEFAULTS, precision: null, pretty: true });
    expect(r.output).toContain('5.33333');
    expect(r.output.split('\n').length).toBeGreaterThan(5);
    expect(r.decimals).toBeNull();
  });
  it('refuses what is not an SVG', () => {
    expect(() => optimizeSvg('<html></html>')).toThrow(/not an SVG/);
    expect(() => optimizeSvg('<svg')).toThrow(XmlError);
  });
  it('copes with a large file quickly', () => {
    const big = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000">${'<g><path d="M10.123456 20.654321 L30.111111 40.999999" stroke="#000000"/></g>'.repeat(20000)}</svg>`;
    const t = Date.now();
    const r = optimizeSvg(big);
    expect(Date.now() - t).toBeLessThan(5000);
    expect(r.after).toBeLessThan(r.before * 0.65);
  });
});

// ---------- inspector ----------

describe('SVG Inspector', () => {
  it('counts elements and finds colours, fonts, ids and risks', () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="10" viewBox="0 0 10 10" onload="x()">
      <style>@import url(https://x.test/a.css); .a { fill: rgb(1, 2, 3) } text { font-family: "Fira Sans", sans-serif }</style>
      <script>alert(1)</script>
      <rect id="r" fill="#ABC" stroke="tomato" style="stop-color: hsl(10 50% 50%)"/>
      <a href="javascript:alert(2)"><circle id="c" fill="url(#g) red"/></a>
      <image xlink:href="data:image/png;base64,iVBORw0KGgo=" />
      <image href="https://example.com/a.png"/>
      <foreignObject><div xmlns="http://www.w3.org/1999/xhtml">hi</div></foreignObject>
    </svg>`;
    const r = inspectSvg(parseXml(svg).root);
    expect(r.width).toBe('10');
    expect(r.height).toBeUndefined();
    expect(r.counts.find(([t]) => t === 'image')?.[1]).toBe(2);
    expect(r.total).toBe(10);
    expect(r.colours).toEqual(expect.arrayContaining(['#abc', 'tomato', 'rgb(1,2,3)', 'red', 'hsl(1050%50%)']));
    expect(r.fonts).toEqual(['Fira Sans', 'sans-serif']);
    expect(r.ids).toEqual(['r', 'c']);
    expect(r.scripts).toBe(1);
    expect(r.handlers).toEqual(['onload on <svg>']);
    expect(r.jsUrls).toBe(1);
    expect(r.foreignObjects).toBe(1);
    expect(r.externalLinks).toEqual(expect.arrayContaining(['https://x.test/a.css', 'https://example.com/a.png']));
    expect(r.images[0]).toEqual({ kind: 'image/png', size: '8 B', external: false });
  });
  it('reads colour names and short forms', () => {
    expect(coloursIn('url(#a) RebeccaPurple')).toEqual(['rebeccapurple']);
    expect(canonicalColour('#abc')).toBe('#aabbcc');
    expect(canonicalColour('white')).toBe('#ffffff');
    expect(canonicalColour('rgb(255,0,0)')).toBe('#ff0000');
  });
  it('reports through the text engine, with a table of elements', async () => {
    const e = TEXT_ENGINES['svg-inspector']();
    const r = await e.run(e.sample!, {});
    expect(r.stats?.[0]).toEqual(['Elements', '9']);
    expect(r.output?.split('\n')[0]).toBe('Element\tCount');
    expect(r.message?.tone).toBe('warning');
    expect(r.message?.title).toContain('1 event handler');
    const clean = await e.run('<svg xmlns="http://www.w3.org/2000/svg"><rect width="1" height="1"/></svg>', {});
    expect(clean.message?.tone).toBe('success');
    expect((await e.run('<svg><rect></svg>', {})).message?.tone).toBe('danger');
    expect((await e.run('<html/>', {})).message?.title).toBe('This is not an SVG');
    expect(await e.run('   ', {})).toEqual({});
  });
});

// ---------- data URIs ----------

describe('SVG to Data URI', () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">\n  <circle cx="5" cy="5" r="4" fill="#f2c14e"/>\n  <text>100% café</text>\n</svg>';
  it('makes a smaller URL-encoded URI that decodes to the same drawing, and a Base64 one', () => {
    const u = svgDataUris(svg);
    expect(u.encoded.startsWith('data:image/svg+xml,')).toBe(true);
    expect(u.encoded).not.toMatch(/[#<>"%\n](?![0-9A-F]{2})/);
    expect(u.encoded).toContain("xmlns='http://www.w3.org/2000/svg'");
    expect(u.encoded.length).toBeLessThan(u.base64.length);
    expect(decodeSvgDataUri(u.encoded)).toBe(svg.replace(/\s+/g, ' ').replace(/"/g, "'"));
    expect(decodeSvgDataUri(u.base64)).toBe(svg);
    expect(u.quotes).toBe('swapped');
  });
  it('encodes double quotes when the file also uses single ones, and keeps preserved spacing', () => {
    const u = svgDataUris(`<svg xmlns="http://www.w3.org/2000/svg" xml:space="preserve"><text font-family="'A B'">a\n  b</text></svg>`);
    expect(u.quotes).toBe('encoded');
    expect(u.encoded).toContain('%22');
    expect(decodeSvgDataUri(u.encoded)).toContain('a\n  b');
  });
  it('never changes quotes that are part of the text', () => {
    const quoted = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 90 20"><text x="0" y="15">He said "hi"</text></svg>';
    const u = svgDataUris(quoted);
    expect(u.quotes).toBe('encoded');
    expect(decodeSvgDataUri(u.encoded)).toBe(quoted);
    const cdata = svgDataUris('<svg xmlns="http://www.w3.org/2000/svg"><text><![CDATA["x"]]></text></svg>');
    expect(decodeSvgDataUri(cdata.encoded)).toContain('<![CDATA["x"]]>');
    // Quotes only in attributes and comments may still be swapped.
    expect(svgDataUris('<svg xmlns="http://www.w3.org/2000/svg"><!-- "a" --><text x="1">hi</text></svg>').quotes).toBe('swapped');
  });
  it('writes & as &amp; inside the HTML image tag, so the browser reads the same URI back', async () => {
    const amp = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 90 20"><text x="0" y="15">A &amp; B</text></svg>';
    const r = await TEXT_ENGINES['svg-to-data-uri']().run(amp, { as: 'img', enc: 'url' });
    const src = /src="([^"]*)"/.exec(String(r.output))![1];
    expect(src).toContain('A &amp;amp; B');
    expect(decodeSvgDataUri(src.replace(/&amp;/g, '&'))).toBe(amp.replace(/"/g, "'"));
    const css = await TEXT_ENGINES['svg-to-data-uri']().run(amp, { as: 'css', enc: 'url' });
    expect(String(css.output)).toContain('A &amp; B');
  });
  it('builds the CSS snippet through the engine', async () => {
    const e = TEXT_ENGINES['svg-to-data-uri']();
    const r = await e.run(svg, { as: 'css', enc: 'url' });
    expect(r.output).toMatch(/^background-image: url\("data:image\/svg\+xml,%3Csvg /);
    expect(r.stats?.map(([k]) => k)).toEqual(['Original', 'URL-encoded', 'Base64']);
    expect(r.rows?.[0]).toEqual(['Smaller', expect.stringMatching(/^URL-encoded, by \d+ B$/)]);
    const b = await e.run(svg, { as: 'img', enc: 'base64' });
    expect(b.output).toMatch(/^<img src="data:image\/svg\+xml;base64,/);
    expect((await e.run('not svg', { as: 'css', enc: 'url' })).message?.tone).toBe('danger');
  });
});

// ---------- makers ----------

describe('pattern tiles', () => {
  const kinds: PatternKind[] = ['dots', 'stripes', 'grid', 'checks', 'waves', 'triangles', 'hexagons', 'plus', 'circles'];
  it('makes a valid SVG tile for every pattern and turn', () => {
    for (const kind of kinds) {
      for (const rotation of rotationsFor(kind)) {
        const t = patternTile({ kind, size: 24, weight: 3, rotation, fg: '#112233', bg: '#ffffff', transparent: false });
        const root = parseXml(t.svg).root;
        expect(attr(root, 'width')).toBe(String(t.width));
        expect(Number.isInteger(t.width) && Number.isInteger(t.height)).toBe(true);
        let shapes = 0;
        walk(root, (e) => { if (['circle', 'rect', 'path'].includes(localName(e.name))) shapes++; });
        expect(shapes, `${kind} ${rotation}`).toBeGreaterThan(1);
      }
    }
  });
  it('sizes turned tiles so they repeat exactly', () => {
    expect(patternTile({ kind: 'stripes', size: 20, weight: 4, rotation: 45, fg: '#000', bg: '#fff', transparent: false }).width).toBe(28);
    const hex = patternTile({ kind: 'hexagons', size: 20, weight: 2, rotation: 0, fg: '#000', bg: '#fff', transparent: true });
    expect([hex.width, hex.height]).toEqual([30, 17]);
    expect(hex.svg).not.toContain('<rect width="30" height="17" fill');
    const turned = patternTile({ kind: 'hexagons', size: 20, weight: 2, rotation: 90, fg: '#000', bg: '#fff', transparent: false });
    expect([turned.width, turned.height]).toEqual([17, 30]);
    // A turn hexagons cannot make is not used.
    expect(patternTile({ kind: 'hexagons', size: 20, weight: 2, rotation: 45, fg: '#000', bg: '#fff', transparent: false }).rotation).toBe(0);
  });
});

describe('noise', () => {
  const base = { width: 64, height: 32, base: '#808080', mono: true, intensity: 50, scale: 1, tileable: false, transparent: false, seed: 7 };
  it('is the same for the same seed and spreads round the base colour', () => {
    const a = noisePixels(base), b = noisePixels(base);
    expect(a).toEqual(b);
    let sum = 0;
    for (let i = 0; i < a.length; i += 4) { expect(a[i]).toBe(a[i + 1]); sum += a[i]; }
    expect(Math.abs(sum / (a.length / 4) - 128)).toBeLessThan(8);
    expect(a[3]).toBe(255);
  });
  it('wraps at the edges when tileable', () => {
    const px = noisePixels({ ...base, scale: 8, tileable: true, mono: false });
    const at = (x: number, y: number, c: number) => px[(y * 64 + x) * 4 + c];
    // The column after the last one would be column 0 again: neighbours across the edge differ no more than inside.
    let edge = 0, inside = 0;
    for (let y = 0; y < 32; y++) for (let c = 0; c < 3; c++) { edge = Math.max(edge, Math.abs(at(63, y, c) - at(0, y, c))); inside = Math.max(inside, Math.abs(at(31, y, c) - at(32, y, c))); }
    expect(edge).toBeLessThanOrEqual(inside + 2);
  });
  it('makes see-through grain with the chosen strength', () => {
    const px = noisePixels({ ...base, transparent: true, intensity: 40 });
    expect(px[3]).toBe(102);
  });
});

describe('backgrounds', () => {
  it('gives the same numbers for the same seed', () => {
    const a = seeded(42), b = seeded(42);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
    expect(seeded(1)()).not.toBe(seeded(2)());
  });
  it('makes palettes of valid colours', () => {
    const r = seeded(5);
    for (let i = 0; i < 20; i++) for (const c of randomPalette(r)) expect(c).toMatch(/^#[0-9a-f]{6}$/);
    expect(hslToHex(0, 1, 0.5)).toBe('#ff0000');
    expect(rgbToHex(hexToRgb('#7d6ca0'))).toBe('#7d6ca0');
    expect(sampleStops(['#000000', '#ffffff'], 0.5).map(Math.round)).toEqual([128, 128, 128]);
  });
  it('covers the whole picture with low-poly triangles', () => {
    const tris = lowPolyTriangles(1920, 1080, 16, seeded(3));
    const area = tris.reduce((s, t) => s + triangleArea(t), 0);
    expect(area).toBeCloseTo(1920 * 1080, 0);
  });
  it('runs gradients corner to corner like CSS', () => {
    expect(gradientLine(100, 100, 90).map((v) => Math.round(v))).toEqual([0, 50, 100, 50]);
    expect(gradientT(100, 50, 180, 50, 0)).toBeCloseTo(0);
    expect(gradientT(100, 50, 180, 50, 50)).toBeCloseTo(1);
  });
  it('draws waves and blobs as valid closed paths', () => {
    for (const d of wavePaths(800, 600, 4, seeded(9))) { const p = parsePath(d)!; expect(p[p.length - 1].cmd).toBe('Z'); }
    const blob = parsePath(blobPath(50, 50, 20, seeded(1)))!;
    expect(blob.filter((s) => s.cmd === 'C')).toHaveLength(7);
  });
  it('checks sizes', () => {
    expect(sizeProblem(1920, 1080)).toBeNull();
    expect(sizeProblem(10, 1080)).toMatch(/at least 16/);
    expect(sizeProblem(9000, 100)).toMatch(/at most 8,192/);
    expect(sizeProblem(8000, 8000)).toMatch(/64 megapixels/);
  });
});

describe('Placeholder Image Generator', () => {
  it('fits the label and escapes it', () => {
    expect(fitFontSize(1200, 630, '1200 × 630')).toBe(138);
    expect(fitFontSize(728, 90, '728 × 90')).toBe(19);
    const svg = placeholderSvg({ width: 300, height: 250, bg: '#eee', fg: '#333', label: 'A & <B>', fontSize: 20 });
    expect(attr(parseXml(svg).root, 'width')).toBe('300');
    expect(svg).toContain('A &amp; &lt;B&gt;');
  });
  it('makes an SVG with a data URI through the engine', async () => {
    const e = TEXT_ENGINES['placeholder-image-generator']();
    const r = await e.run('', { preset: 'social', width: 1200, height: 630, label: '', bg: '#d9d4e0', fg: '#4a4554', autoSize: true, fontSize: 64, format: 'svg' });
    expect(r.file?.name).toBe('placeholder-1200x630.svg');
    expect(await r.file!.blob.text()).toContain('>1200 × 630</text>');
    expect(r.output).toMatch(/^data:image\/svg\+xml,/);
    const bad = await e.run('', { preset: 'custom', width: 8000, height: 8000, label: '', bg: '#fff', fg: '#000', autoSize: true, fontSize: 64, format: 'svg' });
    expect(bad.message?.tone).toBe('danger');
  });
});

// ---------- fonts ----------

describe('font reader', () => {
  const unpack = { inflate: (d: Uint8Array) => new Uint8Array(inflateSync(d)), brotli: (d: Uint8Array) => new Uint8Array(brotliDecompressSync(d)) };
  const ttf = new Uint8Array(readFileSync('node_modules/pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf'));
  it('reads a TrueType font', async () => {
    const f = await readFont(ttf);
    expect(fontKind(ttf)).toBe('TrueType');
    expect(f.family).toBe('Liberation Sans');
    expect(f.style).toBe('Regular');
    expect(f.glyphs).toBeGreaterThan(600);
    expect(f.unitsPerEm).toBe(2048);
    expect(f.weight).toBe(400);
    expect(f.codepoints).toContain(65);
    expect(f.codepoints).toContain(0x20ac);
    expect(f.axes).toEqual([]);
  });
  it('reads a variable WOFF2 font when Brotli is available, and its directory when not', async () => {
    const bytes = new Uint8Array(readFileSync('public/fonts/BricolageGrotesque-Variable.woff2'));
    const full = await readFont(bytes, unpack);
    expect(full.container).toBe('WOFF2');
    expect(full.family).toMatch(/^Bricolage Grotesque/);
    expect(full.axes.map((a) => a.tag)).toEqual(expect.arrayContaining(['wght']));
    const wght = full.axes.find((a) => a.tag === 'wght')!;
    expect([wght.min, wght.max]).toEqual([200, 800]);
    expect(full.instances.length).toBeGreaterThan(0);
    expect(full.glyphs).toBeGreaterThan(100);
    const part = await readFont(bytes);
    expect(part.partial).toBe(true);
    expect(isVariable(part)).toBe(true);
    expect(part.family).toBeUndefined();
  });
  it('reads a WOFF font made from the TrueType one', async () => {
    const woff = makeWoff(ttf);
    const f = await readFont(woff, unpack);
    expect(f.container).toBe('WOFF');
    expect(f.family).toBe('Liberation Sans');
    expect(f.glyphs).toBe((await readFont(ttf)).glyphs);
  });
  it('refuses files that are not fonts', async () => {
    await expect(readFont(new TextEncoder().encode('hello, this is not a font'))).rejects.toThrow(/not a TrueType/);
    expect(weightName(650)).toBe('Semibold');
  });
});

/** Wraps a TrueType font as WOFF 1.0, compressing each table with zlib. */
function makeWoff(ttf: Uint8Array): Uint8Array {
  const v = new DataView(ttf.buffer, ttf.byteOffset, ttf.byteLength);
  const n = v.getUint16(4);
  const entries: { tag: number; data: Uint8Array; orig: number; sum: number }[] = [];
  for (let i = 0; i < n; i++) {
    const r = 12 + i * 16;
    const off = v.getUint32(r + 8), len = v.getUint32(r + 12);
    const raw = ttf.subarray(off, off + len);
    const z = new Uint8Array(deflateSync(raw));
    entries.push({ tag: v.getUint32(r), data: z.length < len ? z : raw, orig: len, sum: v.getUint32(r + 4) });
  }
  const head = 44 + n * 20;
  let size = head;
  const offs = entries.map((e) => { const o = size; size += (e.data.length + 3) & ~3; return o; });
  const out = new Uint8Array(size);
  const w = new DataView(out.buffer);
  w.setUint32(0, 0x774f4646); w.setUint32(4, 0x00010000); w.setUint32(8, size); w.setUint16(12, n);
  entries.forEach((e, i) => {
    const r = 44 + i * 20;
    w.setUint32(r, e.tag); w.setUint32(r + 4, offs[i]); w.setUint32(r + 8, e.data.length); w.setUint32(r + 12, e.orig); w.setUint32(r + 16, e.sum);
    out.set(e.data, offs[i]);
  });
  return out;
}
