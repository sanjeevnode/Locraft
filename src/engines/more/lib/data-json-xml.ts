// XML minifier. It works on the text itself rather than a re-serialized DOM, so entities, attribute quotes,
// CDATA sections, the DOCTYPE and processing instructions come out exactly as written.
// Whitespace-only text between tags goes; text with words in it is kept as it is; xml:space="preserve" is respected.
// One exception: spaces on a single line between two elements (`<b>a</b> <i>b</i>`) separate words in mixed text
// such as XHTML or SVG, so they stay. Indentation always has a line break, so it still goes.

export interface XmlMinified { xml: string; comments: number }
export class XmlScanError extends Error {
  constructor(message: string, public offset: number) { super(message); }
}

const isSpace = (c: string) => c === ' ' || c === '\t' || c === '\n' || c === '\r';

/** A tag with its spacing tightened: `<a  x = "1"   y='2' />` → `<a x="1" y='2'/>`. Quoted values are untouched. */
export function tightTag(tag: string): string {
  let out = '';
  let quote = '';
  let gap = false;
  for (let i = 0; i < tag.length; i++) {
    const c = tag[i];
    if (quote) { out += c; if (c === quote) quote = ''; continue; }
    if (isSpace(c)) { gap = true; continue; }
    if (gap) {
      const next = tag[i + 1];
      const last = out[out.length - 1];
      const before = c === '=' || c === '>' || ((c === '/' || c === '?') && next === '>');
      if (!before && last !== '=' && last !== '<') out += ' ';
      gap = false;
    }
    if (c === '"' || c === "'") quote = c;
    out += c;
  }
  return out;
}

/** Index just past the `>` that ends the markup starting at `from`, skipping quoted text (and [ ] in a DOCTYPE). */
function endOfMarkup(s: string, from: number, brackets: boolean): number {
  let quote = '', depth = 0;
  for (let i = from; i < s.length; i++) {
    const c = s[i];
    if (quote) { if (c === quote) quote = ''; continue; }
    if (c === '"' || c === "'") quote = c;
    else if (brackets && c === '[') depth++;
    else if (brackets && c === ']') depth--;
    else if (c === '>' && depth <= 0) return i + 1;
  }
  return -1;
}

const tagName = (tag: string) => /^<\/?\s*([^\s/>]+)/.exec(tag)?.[1] ?? '';

/** `comments`: drop comments. `collapse`: turn each run of spaces and line breaks inside text into one space. */
export function minifyXml(src: string, o: { comments: boolean; collapse?: boolean }): XmlMinified {
  const out: string[] = [];
  let comments = 0;
  // One entry per open element: does it (or a parent) say xml:space="preserve"?
  const preserve: boolean[] = [];
  const n = src.length;
  // True right after an element ends (`</b>` or `<br/>`), where a space before the next element can matter.
  let afterElement = false;
  let i = src.charCodeAt(0) === 0xfeff ? 1 : 0;
  while (i < n) {
    if (src[i] !== '<') {
      const next = src.indexOf('<', i);
      const end = next === -1 ? n : next;
      const text = src.slice(i, end);
      const keep = preserve[preserve.length - 1];
      const between = afterElement && preserve.length > 0 && next !== -1 && /^<[^/!?]/.test(src.slice(next, next + 2)) && !/[\r\n]/.test(text);
      if (keep || between || /\S/.test(text)) {
        if (!preserve.length) throw new XmlScanError('Text outside the root element', i + text.search(/\S/));
        out.push(o.collapse && !keep ? text.replace(/[ \t\r\n]+/g, ' ') : text);
      }
      afterElement = false;
      i = end;
      continue;
    }
    afterElement = false;
    if (src.startsWith('<!--', i)) {
      const end = src.indexOf('-->', i + 4);
      if (end === -1) throw new XmlScanError('This comment is never closed', i);
      if (o.comments) comments++; else out.push(src.slice(i, end + 3));
      i = end + 3;
    } else if (src.startsWith('<![CDATA[', i)) {
      const end = src.indexOf(']]>', i + 9);
      if (end === -1) throw new XmlScanError('This CDATA section is never closed', i);
      out.push(src.slice(i, end + 3));
      i = end + 3;
    } else if (src.startsWith('<?', i)) {
      const end = src.indexOf('?>', i + 2);
      if (end === -1) throw new XmlScanError('This processing instruction is never closed', i);
      // The XML declaration is name="value" pairs and can be tightened; other instructions are data, kept as written.
      const pi = src.slice(i, end + 2);
      out.push(/^<\?xml[\s?]/.test(pi) ? tightTag(pi) : pi);
      i = end + 2;
    } else if (src.startsWith('<!', i)) {
      const end = endOfMarkup(src, i + 2, true);
      if (end === -1) throw new XmlScanError('This declaration is never closed', i);
      out.push(src.slice(i, end));
      i = end;
    } else {
      const end = endOfMarkup(src, i + 1, false);
      if (end === -1) throw new XmlScanError('This tag is never closed', i);
      const tag = tightTag(src.slice(i, end));
      if (tag.startsWith('</')) { preserve.pop(); afterElement = true; } else if (tag.endsWith('/>')) afterElement = true;
      else {
        const space = /\sxml:space=(["'])(preserve|default)\1/.exec(tag)?.[2];
        preserve.push(space ? space === 'preserve' : (preserve[preserve.length - 1] ?? false));
      }
      if (!tagName(tag)) throw new XmlScanError('A tag name is missing', i);
      out.push(tag);
      i = end;
    }
  }
  return { xml: out.join(''), comments };
}

/** Checks XML with the browser's own parser: null when well formed, else "Line 3, column 7: …". */
export function xmlParseError(src: string): string | null {
  if (typeof DOMParser === 'undefined') return null;
  const doc = new DOMParser().parseFromString(src, 'application/xml');
  const err = doc.getElementsByTagName('parsererror')[0];
  if (!err) return null;
  const text = (err.textContent || '').replace(/\s+/g, ' ').trim();
  // Chrome and Safari: "error on line 3 at column 7: …". Firefox: "… Line Number 3, Column 7: …".
  const chrome = /error on line (\d+) at column (\d+):\s*(.*?)(?:\s*Below is a rendering.*)?$/i.exec(text);
  if (chrome) return `Line ${chrome[1]}, column ${chrome[2]}: ${chrome[3].replace(/^./, (c) => c.toUpperCase())}`;
  const firefox = /XML Parsing Error:\s*(.*?)\s*Location:.*?Line Number (\d+), Column (\d+)/i.exec(text);
  if (firefox) return `Line ${firefox[2]}, column ${firefox[3]}: ${firefox[1].replace(/^./, (c) => c.toUpperCase())}`;
  return text.replace(/^This page contains the following errors:\s*/i, '').replace(/Below is a rendering.*$/i, '').trim() || 'This is not well-formed XML.';
}
