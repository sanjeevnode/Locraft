// Engines for src/tools/more/design-graphics.ts: the text-runner tools (Placeholder Image Generator, SVG Inspector,
// SVG to Data URI). The hands-on tools are in src/components/custom/more/; the maths is in ./lib/design-graphics-*.ts.
import { col, num, seg, sel, tog, txt } from '../kit';
import type { TextEngine, TextResult } from '../text';
import { PLACEHOLDER_FONT, PLACEHOLDER_PRESETS, fitFontSize, placeholderSvg } from './lib/design-graphics-gen';
import { canonicalColour, fmtBytes, inspectSvg, svgDataUris, utf8Length } from './lib/design-graphics-svg';
import { localName, parseXml, XmlError, type XElement, type XNode } from './lib/design-graphics-xml';

const bad = (title: string, text?: string): TextResult => ({ message: { tone: 'danger', title, text } });
const MAX_SVG = 30 * 1024 * 1024;
const preview = (items: string[], n = 12) => (items.length > n ? `${items.slice(0, n).join(', ')} and ${items.length - n} more` : items.join(', '));
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

// ---------- reading an SVG ----------

/** The browser's own parser (DOMParser), turned into the small tree the SVG maths reads. */
function fromDom(el: Element): XElement {
  const children: XNode[] = [];
  el.childNodes.forEach((n) => {
    if (n.nodeType === 1) children.push(fromDom(n as Element));
    else if (n.nodeType === 3) children.push({ type: 'text', value: n.nodeValue ?? '' });
    else if (n.nodeType === 4) children.push({ type: 'cdata', value: n.nodeValue ?? '' });
    else if (n.nodeType === 8) children.push({ type: 'comment', value: n.nodeValue ?? '' });
  });
  return { type: 'element', name: el.tagName, attrs: Array.from(el.attributes, (a) => ({ name: a.name, value: a.value })), children };
}

/** Parses SVG text with DOMParser in the browser (the XML parser of this batch elsewhere). Returns the root, or why not. */
export function readSvg(text: string): { root: XElement } | { error: string } {
  if (typeof DOMParser !== 'undefined') {
    const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
    const err = doc.getElementsByTagName('parsererror')[0];
    if (err) {
      const msg = /error on line (\d+) at column (\d+): ([^\n]*)/i.exec(err.textContent ?? '');
      return { error: msg ? `Line ${msg[1]}, column ${msg[2]}: ${msg[3].trim().replace(/\.?$/, '.')}` : 'The XML is not well formed.' };
    }
    return { root: fromDom(doc.documentElement) };
  }
  try { return { root: parseXml(text).root }; } catch (e) { return { error: e instanceof XmlError ? `${e.message}.` : 'The XML is not well formed.' }; }
}

// ---------- engines ----------

export const TEXT_ENGINES: Record<string, () => TextEngine> = {
  'placeholder-image-generator': () => ({
    input: 'none', live: true,
    options: [
      sel('preset', 'Size', 'social', PLACEHOLDER_PRESETS.map(([id, label]) => [id, label])),
      num('width', 'Width', 1, 8000, 1200, 'px', (o) => o.preset === 'custom'),
      num('height', 'Height', 1, 8000, 630, 'px', (o) => o.preset === 'custom'),
      txt('label', 'Label', '', 'Width × height'),
      col('bg', 'Background', '#d9d4e0'),
      col('fg', 'Text colour', '#4a4554'),
      tog('autoSize', 'Fit the text to the image', true),
      num('fontSize', 'Font size', 4, 2000, 64, 'px', (o) => !o.autoSize),
      seg('format', 'Format', 'png', [['png', 'PNG'], ['jpg', 'JPG'], ['webp', 'WebP'], ['svg', 'SVG']]),
    ],
    run: async (_s, o) => {
      const preset = PLACEHOLDER_PRESETS.find(([id]) => id === o.preset) ?? PLACEHOLDER_PRESETS[0];
      const w = preset[0] === 'custom' ? Math.round(Number(o.width)) : preset[2];
      const h = preset[0] === 'custom' ? Math.round(Number(o.height)) : preset[3];
      if (!(w >= 1 && h >= 1 && w <= 8000 && h <= 8000)) return bad('Use a size from 1 to 8,000 pixels');
      if (w * h > 40_000_000) return bad('That image is too large', 'Up to 40 megapixels can be made in a browser tab.');
      const label = String(o.label).trim() || `${w} × ${h}`;
      const size = o.autoSize ? fitFontSize(w, h, label) : Math.round(Number(o.fontSize));
      const bg = String(o.bg), fg = String(o.fg);
      const base = `placeholder-${w}x${h}`;
      const rows: [string, string][] = [['Size', `${w} × ${h} pixels`], ['Label', label], ['Font size', `${size} px`]];
      if (o.format === 'svg') {
        const svg = placeholderSvg({ width: w, height: h, bg, fg, label, fontSize: size });
        const blob = new Blob([svg], { type: 'image/svg+xml' });
        return {
          file: { blob, name: `${base}.svg` },
          stats: [['Size', `${w} × ${h}`], ['File size', fmtBytes(blob.size)]],
          rows,
          output: svgDataUris(svg).encoded, outputName: `${base}-data-uri.txt`,
          message: { tone: 'info', title: 'The SVG uses the fonts of the device that shows it', text: 'PNG, JPG and WebP keep this exact font.' },
        };
      }
      if (typeof document === 'undefined') return {};
      const canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return bad('This browser could not draw the image');
      const font = `600 ${size}px ${PLACEHOLDER_FONT}`;
      try { await document.fonts?.load(font, label); } catch { /* the fallback font is fine */ }
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = fg;
      ctx.font = font;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      const m = ctx.measureText(label);
      const asc = m.actualBoundingBoxAscent || size * 0.72, desc = m.actualBoundingBoxDescent || 0;
      ctx.fillText(label, w / 2, h / 2 + (asc - desc) / 2);
      const type = o.format === 'jpg' ? 'image/jpeg' : o.format === 'webp' ? 'image/webp' : 'image/png';
      const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, type, 0.92));
      canvas.width = canvas.height = 0;
      if (!blob) return bad('This browser could not make the image');
      const ext = blob.type === 'image/jpeg' ? 'jpg' : blob.type === 'image/webp' ? 'webp' : 'png';
      const uri = await new Promise<string>((res) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.readAsDataURL(blob); });
      return {
        file: { blob, name: `${base}.${ext}` },
        stats: [['Size', `${w} × ${h}`], ['File size', fmtBytes(blob.size)]],
        rows,
        output: uri, outputName: `${base}-data-uri.txt`,
        message: blob.type !== type ? { tone: 'warning', title: 'This browser cannot make WebP files', text: 'A PNG was made instead.' } : undefined,
      };
    },
  }),

  'svg-inspector': () => ({
    input: 'text', accept: '.svg,image/svg+xml',
    placeholder: 'Paste SVG code, or open an .svg file',
    sample: '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="120" height="120" viewBox="0 0 120 120">\n  <defs>\n    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">\n      <stop offset="0" stop-color="#7d6ca0"/>\n      <stop offset="1" stop-color="#f2c14e"/>\n    </linearGradient>\n  </defs>\n  <rect id="back" width="120" height="120" rx="16" fill="url(#sky)"/>\n  <circle cx="60" cy="52" r="22" fill="#fff" onclick="alert(1)"/>\n  <text x="60" y="104" font-family="Georgia, serif" font-size="14" fill="white" text-anchor="middle">Hello</text>\n  <image href="https://example.com/logo.png" width="10" height="10"/>\n</svg>',
    options: [],
    run: (input) => {
      if (!input.trim()) return {};
      if (input.length > MAX_SVG) return bad('This SVG is too large', 'Up to 30 MB can be inspected here.');
      const read = readSvg(input);
      if ('error' in read) return bad('This SVG cannot be read', read.error);
      if (localName(read.root.name) !== 'svg') return bad('This is not an SVG', `Its outer element is <${read.root.name}>, not <svg>.`);
      const r = inspectSvg(read.root);
      const risks: string[] = [];
      if (r.scripts) risks.push(plural(r.scripts, 'script'));
      if (r.handlers.length) risks.push(plural(r.handlers.length, 'event handler'));
      if (r.jsUrls) risks.push(plural(r.jsUrls, 'javascript: link'));
      if (r.externalLinks.length) risks.push(plural(r.externalLinks.length, 'link to another file', 'links to other files'));
      if (r.foreignObjects) risks.push(plural(r.foreignObjects, 'foreign object'));
      const colours = r.colours.map((c) => { const hex = canonicalColour(c); return hex !== c ? `${c} (${hex})` : c; });
      const rows: [string, string][] = [
        ['Width', r.width ?? 'Not set'],
        ['Height', r.height ?? 'Not set'],
        ['viewBox', r.viewBox ?? 'Not set'],
        ['Colours', colours.length ? preview(colours, 24) : 'None named'],
        ['Fonts', r.fonts.length ? preview(r.fonts) : 'None named'],
        ['IDs', r.ids.length ? preview(r.ids, 20) : 'None'],
        ['Embedded images', r.images.filter((i) => !i.external).map((i) => `${i.kind}, ${i.size}`).join('; ') || 'None'],
        ['Embedded fonts', r.embeddedFonts ? plural(r.embeddedFonts, '@font-face rule') : 'None'],
        ['Scripts', r.scripts ? plural(r.scripts, '<script> element') : 'None'],
        ['Event handlers', r.handlers.length ? preview(r.handlers, 8) : 'None'],
        ['Links to other files', r.externalLinks.length ? preview(r.externalLinks, 6) : 'None'],
        ['Foreign objects', r.foreignObjects ? plural(r.foreignObjects, '<foreignObject>') : 'None'],
      ];
      if (r.jsUrls) rows.splice(9, 0, ['javascript: links', String(r.jsUrls)]);
      if (!r.hasNamespace) rows.push(['Namespace', 'Missing xmlns="http://www.w3.org/2000/svg", so it will not show as an image']);
      return {
        stats: [['Elements', r.total.toLocaleString('en-US')], ['File size', fmtBytes(utf8Length(input))], ['Colours', String(r.colours.length)], ['IDs', String(r.ids.length)]],
        rows,
        output: ['Element\tCount', ...r.counts.map(([t, n]) => `${t}\t${n}`)].join('\n'),
        outputName: 'svg-elements.tsv',
        message: risks.length
          ? { tone: 'warning', title: `Take care: this SVG has ${risks.join(', ')}`, text: 'These can run code or load other files when the SVG is opened directly or placed inline in a page. Shown as an image (an <img> tag), they do nothing.' }
          : { tone: 'success', title: 'Nothing in this SVG runs code or loads other files' },
      };
    },
  }),

  'svg-to-data-uri': () => ({
    input: 'text', accept: '.svg,image/svg+xml',
    placeholder: 'Paste SVG code, or open an .svg file',
    sample: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">\n  <path d="M12 2l3 7h7l-5.5 4.5L18 21l-6-4-6 4 1.5-7.5L2 9h7z" fill="#f2c14e" stroke="#7d6ca0" stroke-width="1.5"/>\n</svg>',
    options: [
      seg('as', 'Copy as', 'css', [['css', 'CSS background'], ['uri', 'Data URI'], ['img', 'HTML image']]),
      seg('enc', 'Encoding', 'url', [['url', 'URL-encoded'], ['base64', 'Base64']]),
    ],
    run: (input, o) => {
      if (!input.trim()) return {};
      if (input.length > MAX_SVG) return bad('This SVG is too large', 'Up to 30 MB can be turned into a data URI here.');
      const read = readSvg(input);
      if ('error' in read) return bad('This SVG cannot be read', read.error);
      if (localName(read.root.name) !== 'svg') return bad('This is not an SVG', `Its outer element is <${read.root.name}>, not <svg>.`);
      const u = svgDataUris(input);
      const uri = o.enc === 'base64' ? u.base64 : u.encoded;
      // In an HTML attribute, "&" starts a character reference, so it is written as &amp; there.
      const out = o.as === 'uri' ? uri : o.as === 'img' ? `<img src="${uri.replace(/&/g, '&amp;')}" alt="">` : `background-image: url("${uri}");`;
      const original = utf8Length(input.trim());
      const smaller = u.encoded.length <= u.base64.length ? 'URL-encoded' : 'Base64';
      const notes: string[] = [];
      if (u.quotes === 'swapped') notes.push('double quotes became single quotes');
      if (u.tidied) notes.push('runs of white space became one space');
      const rows: [string, string][] = [['Smaller', `${smaller}, by ${fmtBytes(Math.abs(u.base64.length - u.encoded.length))}`]];
      const LIMIT = 6000;
      rows.push(['URL-encoded', u.encoded.length <= LIMIT ? u.encoded : `${fmtBytes(u.encoded.length)}: too long to show here. Choose URL-encoded above to copy it.`]);
      rows.push(['Base64', u.base64.length <= LIMIT ? u.base64 : `${fmtBytes(u.base64.length)}: too long to show here. Choose Base64 above to copy it.`]);
      return {
        stats: [['Original', fmtBytes(original)], ['URL-encoded', fmtBytes(u.encoded.length)], ['Base64', fmtBytes(u.base64.length)]],
        rows,
        output: out,
        outputName: o.as === 'css' ? 'svg-background.css' : o.as === 'img' ? 'svg-image.html' : 'svg-data-uri.txt',
        message: o.enc === 'url' && notes.length ? { tone: 'info', title: 'Tidied for the URL-encoded version', text: `In it, ${notes.join(' and ')}. The picture is the same.` } : undefined,
      };
    },
  }),
};
