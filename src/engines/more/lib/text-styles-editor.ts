// The Markdown Editor's pure parts: toolbar edits on a text and its selection, list continuation on Enter,
// URL checks, and an allow-list HTML sanitizer for the preview. Only the sanitizer needs a browser (DOMParser).
import { Slugger } from './text-styles-markdown';

/** Replace text[from, to) with `insert`, then select `select` (offsets in the new text). */
export interface Edit { from: number; to: number; insert: string; select: [number, number] }

export const applyEdit = (text: string, e: Edit) => text.slice(0, e.from) + e.insert + text.slice(e.to);

const lineStart = (text: string, at: number) => text.lastIndexOf('\n', at - 1) + 1;
const lineEnd = (text: string, at: number) => { const i = text.indexOf('\n', at); return i < 0 ? text.length : i; };

/**
 * Wraps the selection in a marker (** for bold, _ for italic, ` for code), or removes the marker when the
 * selection already has it. Spaces at the ends stay outside: "**word **" would not be bold.
 */
export function inlineWrap(text: string, start: number, end: number, mark: string, placeholder: string): Edit {
  let s = start, e = end;
  while (s < e && /\s/.test(text[s])) s++;
  while (e > s && /\s/.test(text[e - 1])) e--;
  const sel = text.slice(s, e);
  const n = mark.length;
  if (s >= n && text.slice(s - n, s) === mark && text.slice(e, e + n) === mark) {
    return { from: s - n, to: e + n, insert: sel, select: [s - n, e - n] };
  }
  if (sel.length >= 2 * n + 1 && sel.startsWith(mark) && sel.endsWith(mark)) {
    const inner = sel.slice(n, sel.length - n);
    return { from: s, to: e, insert: inner, select: [s, s + inner.length] };
  }
  if (!sel) {
    const at = start;
    return { from: at, to: end, insert: mark + placeholder + mark, select: [at + n, at + n + placeholder.length] };
  }
  if (sel.includes('\n')) {
    // Emphasis cannot run across lines in a list or past a blank line, so each line gets its own markers.
    const insert = sel.split('\n').map((l) => (l.trim() ? l.replace(/^(\s*)(.*?)(\s*)$/, (_m, a: string, b: string, c: string) => `${a}${mark}${b}${mark}${c}`) : l)).join('\n');
    return { from: s, to: e, insert, select: [s, s + insert.length] };
  }
  return { from: s, to: e, insert: mark + sel + mark, select: [s + n, e + n] };
}

/** Inline code for part of a line; a fenced code block for whole lines. */
export function codeEdit(text: string, start: number, end: number): Edit {
  const sel = text.slice(start, end);
  if (!sel.includes('\n')) return inlineWrap(text, start, end, '`', 'code');
  const ls = lineStart(text, start);
  const le = lineEnd(text, end > start && text[end - 1] === '\n' ? end - 1 : end);
  const block = text.slice(ls, le);
  const fenced = /^```[^\n]*\n([\s\S]*)\n```$/.exec(block);
  const insert = fenced ? fenced[1] : `\`\`\`\n${block}\n\`\`\``;
  return { from: ls, to: le, insert, select: [ls, ls + insert.length] };
}

export type LineKind = 'quote' | 'bullet' | 'number' | 'heading' | 'h1' | 'h2' | 'h3';

const BULLET = /^(\s*)[-*+]\s+/;
const NUMBER = /^(\s*)\d{1,9}[.)]\s+/;
const QUOTE = /^ {0,3}> ?/;
const HEADING = /^ {0,3}(#{1,6})(?:\s+|$)/;

/**
 * Adds or removes a line prefix on every line the selection touches: a quote, a bullet, a number or a heading.
 * If every line already has it, it comes off; otherwise every line gets it.
 */
export function linePrefix(text: string, start: number, end: number, kind: LineKind): Edit {
  const ls = lineStart(text, start);
  const le = lineEnd(text, end > start && text[end - 1] === '\n' ? end - 1 : end);
  const lines = text.slice(ls, le).split('\n');
  const filled = lines.filter((l) => l.trim());
  const all = (re: RegExp) => filled.length > 0 && filled.every((l) => re.test(l));
  let out: string[];
  switch (kind) {
    case 'quote':
      out = all(QUOTE) ? lines.map((l) => l.replace(QUOTE, '')) : lines.map((l) => (l.trim() ? `> ${l}` : '>'));
      break;
    case 'bullet':
      out = all(BULLET) ? lines.map((l) => l.replace(BULLET, '$1')) : lines.map((l) => (l.trim() ? l.replace(NUMBER, '$1').replace(/^(\s*)/, '$1- ') : l));
      break;
    case 'number': {
      let n = 0;
      out = all(NUMBER) ? lines.map((l) => l.replace(NUMBER, '$1')) : lines.map((l) => (l.trim() ? l.replace(BULLET, '$1').replace(/^(\s*)/, `$1${++n}. `) : l));
      break;
    }
    default: {
      const want = kind === 'heading' ? 0 : Number(kind.slice(1));
      out = lines.map((l) => {
        if (!l.trim() && lines.length > 1) return l;
        const cur = HEADING.exec(l)?.[1].length ?? 0;
        const body = l.replace(HEADING, '').trimStart();
        // The H button goes # → ## → ### → plain; Ctrl+Alt+1–3 set a level, or take it off when it is already set.
        const level = kind === 'heading' ? (cur === 0 ? 1 : cur >= 3 ? 0 : cur + 1) : cur === want ? 0 : want;
        return level ? `${'#'.repeat(level)} ${body}` : body;
      });
    }
  }
  const insert = out.join('\n');
  // A caret keeps its distance from the end of its line; a selection covers the changed lines.
  const select: [number, number] = start === end
    ? [Math.max(ls, ls + insert.length - (le - start)), Math.max(ls, ls + insert.length - (le - start))]
    : [ls, ls + insert.length];
  return { from: ls, to: le, insert, select };
}

/** A link around the selection. A selected address becomes the link's target instead of its text. */
export function makeLink(text: string, start: number, end: number): Edit {
  let s = start, e = end;
  while (s < e && /\s/.test(text[s])) s++;
  while (e > s && /\s/.test(text[e - 1])) e--;
  const sel = text.slice(s, e);
  if (!sel || sel.includes('\n')) {
    const at = sel ? e : start;
    return { from: at, to: sel ? e : end, insert: '[link text](https://)', select: [at + 1, at + 10] };
  }
  if (/^(?:https?:\/\/|www\.|mailto:)\S+$/i.test(sel)) return { from: s, to: e, insert: `[link text](${sel})`, select: [s + 1, s + 10] };
  const insert = `[${sel}](https://)`;
  return { from: s, to: e, insert, select: [s + sel.length + 3, s + sel.length + 11] };
}

/**
 * Enter inside a list item starts the next item (the next number, an empty task box); Enter on an empty item
 * ends the list. Quotes continue the same way. Returns null when Enter should just start a new line.
 */
export function continueList(text: string, caret: number): Edit | null {
  const ls = lineStart(text, caret);
  const line = text.slice(ls, lineEnd(text, caret));
  const m = /^(\s*)(?:([-*+])|(\d{1,9})([.)]))(\s+)(\[[ xX]\]\s+)?/.exec(line);
  if (m && caret >= ls + m[0].length) {
    if (!line.slice(m[0].length).trim()) return { from: ls, to: ls + line.length, insert: '', select: [ls, ls] };
    const marker = m[2] ?? `${Number(m[3]) + 1}${m[4]}`;
    const insert = `\n${m[1]}${marker}${m[5].length > 4 ? ' ' : m[5]}${m[6] ? '[ ] ' : ''}`;
    return { from: caret, to: caret, insert, select: [caret + insert.length, caret + insert.length] };
  }
  const q = /^ {0,3}(?:> ?)+/.exec(line);
  if (q && caret >= ls + q[0].length) {
    if (!line.slice(q[0].length).trim()) return { from: ls, to: ls + line.length, insert: '', select: [ls, ls] };
    const insert = `\n${q[0].replace(/>$/, '> ')}`;
    return { from: caret, to: caret, insert, select: [caret + insert.length, caret + insert.length] };
  }
  return null;
}

/** A file name from the first heading: "# Trip Notes" → trip-notes. */
export function fileBase(md: string): string {
  const h = /^ {0,3}#{1,6}[ \t]+(.+?)[ \t]*#*[ \t]*$/m.exec(md)?.[1] ?? '';
  const base = h.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+/, '').slice(0, 60).replace(/-+$/, '');
  return base || 'document';
}

// ---------- making HTML safe ----------

/** Schemes a link may use. Everything else (javascript:, vbscript:, data: and the rest) is dropped. */
const LINK_SCHEMES = new Set(['http', 'https', 'mailto', 'tel']);

/**
 * The URL if it is safe for this attribute, else null. Browsers ignore spaces and control characters inside
 * a scheme ("java\tscript:"), so they are removed before the scheme is read. Relative URLs are kept.
 */
export function safeUrl(value: string, attr: 'href' | 'src'): string | null {
  const v = value.trim();
  const squashed = v.replace(/[\u0000- \u007f-\u009f]+/g, '');
  const scheme = /^([a-z][a-z\d+.-]*):/i.exec(squashed)?.[1]?.toLowerCase();
  if (!scheme) return squashed.startsWith('\\') ? null : v;
  if (attr === 'href') return LINK_SCHEMES.has(scheme) ? v : null;
  if (scheme === 'http' || scheme === 'https') return v;
  return scheme === 'data' && /^data:image\/(?:png|gif|jpe?g|webp|avif)[;,]/i.test(squashed) ? v : null;
}

/** Elements kept, with the attributes each may keep. Anything not listed is unwrapped (its text stays). */
export const ALLOWED: Record<string, string[]> = {
  a: ['href', 'title'], abbr: ['title'], b: [], blockquote: [], br: [], caption: [], code: ['class'], col: [], colgroup: [], dd: [], del: [],
  details: ['open'], div: [], dl: [], dt: [], em: [], figcaption: [], figure: [], h1: [], h2: [], h3: [], h4: [], h5: [], h6: [], hr: [], i: [],
  img: ['src', 'alt', 'title', 'width', 'height'], input: ['type', 'checked'], ins: [], kbd: [], li: ['value'], mark: [], ol: ['start', 'reversed'],
  p: [], pre: [], q: [], s: [], samp: [], small: [], span: [], strong: [], sub: [], summary: [], sup: [], table: [], tbody: [],
  td: ['align', 'colspan', 'rowspan'], tfoot: [], th: ['align', 'colspan', 'rowspan', 'scope'], thead: [], tr: [], u: [], ul: [], var: [],
};
/** Elements removed with everything inside them. */
export const DROPPED = new Set([
  'script', 'style', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet', 'param', 'noscript', 'noembed', 'noframes', 'template', 'link', 'meta',
  'base', 'head', 'title', 'form', 'textarea', 'select', 'option', 'button', 'svg', 'math', 'audio', 'video', 'source', 'track', 'canvas', 'portal',
  'dialog', 'xmp', 'plaintext', 'slot',
]);

/** Checks one attribute's value; returns the value to keep, or null to drop it. */
export function cleanAttr(tag: string, name: string, value: string): string | null {
  switch (name) {
    case 'href': return safeUrl(value, 'href');
    case 'src': return safeUrl(value, 'src');
    case 'class': {
      const langs = value.split(/\s+/).filter((c) => /^language-[\w+#.-]{1,40}$/.test(c));
      return langs.length ? langs.join(' ') : null;
    }
    case 'align': return /^(?:left|center|right)$/i.test(value) ? value.toLowerCase() : null;
    case 'colspan': case 'rowspan': case 'width': case 'height': return /^\d{1,4}$/.test(value.trim()) ? value.trim() : null;
    case 'start': case 'value': return /^-?\d{1,9}$/.test(value.trim()) ? value.trim() : null;
    case 'scope': return /^(?:row|col|rowgroup|colgroup)$/.test(value) ? value : null;
    case 'type': return tag === 'input' && value.toLowerCase() === 'checkbox' ? 'checkbox' : null;
    case 'checked': case 'open': case 'reversed': return '';
    case 'title': case 'alt': return value.slice(0, 500);
    default: return null;
  }
}

export interface SanitizeOptions {
  /** 'preview': images become labelled placeholders (nothing is fetched) and links open in a new tab. */
  mode: 'preview' | 'export';
  /** Prefix for heading ids, so they cannot clash with ids on the page. */
  idPrefix?: string;
}

/**
 * Rebuilds HTML from an allow-list: only known elements and attributes are copied into a fresh tree, so
 * scripts, styles, frames, event handlers and javascript: URLs never get through. Browser only.
 */
export function sanitizeHtml(html: string, o: SanitizeOptions): string {
  const doc = new DOMParser().parseFromString(`<!DOCTYPE html><html><head></head><body>${html}</body></html>`, 'text/html');
  const root = doc.createElement('div');
  const slugger = new Slugger();
  const HTML_NS = 'http://www.w3.org/1999/xhtml';
  const copy = (from: Node, to: Node) => {
    for (const node of Array.from(from.childNodes)) {
      if (node.nodeType === 3) { to.appendChild(doc.createTextNode(node.nodeValue ?? '')); continue; }
      if (node.nodeType !== 1) continue; // comments and the like
      const el = node as Element;
      const tag = el.localName.toLowerCase();
      if (el.namespaceURI !== HTML_NS || DROPPED.has(tag)) continue;
      const allowed = ALLOWED[tag];
      if (!allowed) { copy(el, to); continue; }
      if (tag === 'input' && (el.getAttribute('type') ?? '').toLowerCase() !== 'checkbox') continue;
      if (tag === 'img' && o.mode === 'preview') {
        const alt = el.getAttribute('alt')?.trim() ?? '';
        const ph = doc.createElement('span');
        ph.setAttribute('class', 'mde__img');
        ph.setAttribute('role', 'img');
        ph.setAttribute('aria-label', alt ? `Image: ${alt}` : 'Image with no description');
        const label = doc.createElement('span');
        label.setAttribute('class', 'mde__img-tag');
        label.setAttribute('aria-hidden', 'true');
        label.textContent = 'Image';
        ph.appendChild(label);
        if (alt) ph.appendChild(doc.createTextNode(alt));
        to.appendChild(ph);
        continue;
      }
      const out = doc.createElement(tag);
      for (const a of Array.from(el.attributes)) {
        const name = a.name.toLowerCase();
        if (!allowed.includes(name)) continue;
        const v = cleanAttr(tag, name, a.value);
        if (v !== null) out.setAttribute(name, v);
      }
      if (tag === 'input') out.setAttribute('disabled', '');
      if (tag === 'img' && !out.hasAttribute('src')) continue;
      if (tag === 'a') {
        const href = out.getAttribute('href');
        if (href && !href.startsWith('#')) out.setAttribute('rel', 'noopener noreferrer');
        if (href && !href.startsWith('#') && o.mode === 'preview') out.setAttribute('target', '_blank');
      }
      if (/^h[1-6]$/.test(tag)) out.setAttribute('id', (o.idPrefix ?? '') + slugger.slug((el.textContent ?? '').trim()));
      copy(el, out);
      to.appendChild(out);
    }
  };
  copy(doc.body, root);
  return root.innerHTML;
}

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** A complete, standalone HTML page around the sanitised body, with a small readable style. */
export function htmlDocument(title: string, body: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
body { max-width: 44rem; margin: 2rem auto; padding: 0 1rem; font: 16px/1.6 system-ui, sans-serif; color: #222; }
h1, h2, h3 { line-height: 1.25; }
pre { padding: 1rem; overflow: auto; background: #f4f4f5; border-radius: 6px; }
code { font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 0.9em; }
:not(pre) > code { padding: 0.1em 0.3em; background: #f4f4f5; border-radius: 4px; }
blockquote { margin: 0; padding-left: 1rem; border-left: 4px solid #ddd; color: #555; }
table { border-collapse: collapse; }
th, td { padding: 0.4rem 0.75rem; border: 1px solid #ddd; }
img { max-width: 100%; }
</style>
</head>
<body>
${body}
</body>
</html>
`;
}
