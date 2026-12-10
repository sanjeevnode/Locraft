// A small, strict XML parser and serializer for the SVG tools of the design-graphics batch. It keeps what
// matters for re-writing an SVG without changing it: element and attribute names exactly as written
// (prefixes included), text, CDATA, comments, processing instructions and the doctype. Entities declared in
// the doctype (Illustrator writes them) are expanded, so the doctype can be dropped safely.

export interface XAttr { name: string; value: string }
export interface XElement { type: 'element'; name: string; attrs: XAttr[]; children: XNode[] }
export interface XText { type: 'text'; value: string }
export interface XCData { type: 'cdata'; value: string }
export interface XComment { type: 'comment'; value: string }
export interface XPI { type: 'pi'; target: string; value: string }
export interface XDoctype { type: 'doctype'; value: string }
export type XNode = XElement | XText | XCData | XComment | XPI | XDoctype;
export interface XDocument { children: XNode[]; root: XElement }

export class XmlError extends Error {
  constructor(message: string, readonly line: number) { super(`${message} (line ${line})`); }
}

const NAME_START = /[A-Za-z_:À-￿]/;
const NAME_CHAR = /[A-Za-z0-9_:.\-·À-￿]/;
const MAX_EXPANSION = 4_000_000;
const BUILTIN: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

/** Reads the general entities a doctype declares: <!ENTITY name "value">. Parameter entities are ignored. */
function doctypeEntities(doctype: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of doctype.matchAll(/<!ENTITY\s+([A-Za-z_][\w.:-]*)\s+(?:"([^"]*)"|'([^']*)')\s*>/g)) out[m[1]] = m[2] ?? m[3] ?? '';
  return out;
}

export function parseXml(source: string): XDocument {
  const s = source.replace(/\r\n?/g, '\n').replace(/^﻿/, '');
  let i = 0;
  const entities: Record<string, string> = { ...BUILTIN };
  let expanded = 0;
  const lineAt = (at: number) => { let n = 1; for (let k = 0; k < at && k < s.length; k++) if (s.charCodeAt(k) === 10) n++; return n; };
  const fail = (msg: string, at = i): never => { throw new XmlError(msg, lineAt(at)); };

  const decode = (raw: string, at: number, depth = 0): string => {
    if (!raw.includes('&')) return raw;
    return raw.replace(/&([^;\s&]*);?/g, (whole, name: string) => {
      if (!whole.endsWith(';')) fail('A “&” must start an entity such as &amp;amp;', at);
      if (name.startsWith('#x') || name.startsWith('#X')) {
        const cp = parseInt(name.slice(2), 16);
        if (!Number.isFinite(cp) || !/^[0-9a-f]+$/i.test(name.slice(2))) fail(`Bad character reference &${name};`, at);
        return String.fromCodePoint(cp);
      }
      if (name.startsWith('#')) {
        const cp = Number(name.slice(1));
        if (!Number.isInteger(cp) || !/^\d+$/.test(name.slice(1))) fail(`Bad character reference &${name};`, at);
        return String.fromCodePoint(cp);
      }
      if (!(name in entities)) fail(`Unknown entity &${name};`, at);
      const v = entities[name];
      if (BUILTIN[name] !== undefined) return v;
      if (depth > 8) fail('Entities nest too deeply', at);
      const out = decode(v, at, depth + 1);
      // A few nested entities can expand to gigabytes ("billion laughs"), so the expanded text is capped.
      expanded += out.length;
      if (expanded > MAX_EXPANSION) fail('Entities expand to too much text', at);
      return out;
    });
  };

  const readName = () => {
    const start = i;
    if (!NAME_START.test(s[i] ?? '')) fail('Expected a name');
    i++;
    while (i < s.length && NAME_CHAR.test(s[i])) i++;
    return s.slice(start, i);
  };
  const skipSpace = () => { while (i < s.length && /\s/.test(s[i])) i++; };
  const expect = (str: string) => { if (!s.startsWith(str, i)) fail(`Expected “${str}”`); i += str.length; };

  /** Comments, PIs, doctype and CDATA at position i, or null. */
  const misc = (): XNode | null => {
    if (s.startsWith('<!--', i)) {
      const end = s.indexOf('-->', i + 4);
      if (end < 0) fail('A comment is not closed');
      const value = s.slice(i + 4, end);
      i = end + 3;
      return { type: 'comment', value };
    }
    if (s.startsWith('<?', i)) {
      const end = s.indexOf('?>', i + 2);
      if (end < 0) fail('A processing instruction is not closed');
      const body = s.slice(i + 2, end);
      i = end + 2;
      const m = /^([^\s?]+)\s*([\s\S]*)$/.exec(body);
      return { type: 'pi', target: m?.[1] ?? '', value: m?.[2] ?? '' };
    }
    if (s.startsWith('<!DOCTYPE', i)) {
      // The doctype may hold an internal subset in [ ... ], which contains ">" characters.
      let k = i + 9, inSubset = false, quote = '';
      for (; k < s.length; k++) {
        const c = s[k];
        if (quote) { if (c === quote) quote = ''; continue; }
        if (c === '"' || c === "'") quote = c;
        else if (c === '[') inSubset = true;
        else if (c === ']') inSubset = false;
        else if (c === '>' && !inSubset) break;
      }
      if (k >= s.length) fail('The doctype is not closed');
      const value = s.slice(i, k + 1);
      i = k + 1;
      Object.assign(entities, doctypeEntities(value), BUILTIN);
      return { type: 'doctype', value };
    }
    if (s.startsWith('<![CDATA[', i)) {
      const end = s.indexOf(']]>', i + 9);
      if (end < 0) fail('A CDATA section is not closed');
      const value = s.slice(i + 9, end);
      i = end + 3;
      return { type: 'cdata', value };
    }
    return null;
  };

  const element = (): XElement => {
    const at = i;
    expect('<');
    const name = readName();
    const attrs: XAttr[] = [];
    const seen = new Set<string>();
    for (;;) {
      const before = i;
      skipSpace();
      if (s.startsWith('/>', i)) { i += 2; return { type: 'element', name, attrs, children: [] }; }
      if (s[i] === '>') { i++; break; }
      if (i >= s.length) fail(`The <${name}> tag is not closed`, at);
      if (i === before) fail(`Expected a space before the next attribute of <${name}>`);
      const an = readName();
      skipSpace(); expect('='); skipSpace();
      const q = s[i];
      if (q !== '"' && q !== "'") fail(`The value of ${an} needs quotes`);
      const end = s.indexOf(q, i + 1);
      if (end < 0) fail(`The value of ${an} is not closed`);
      const raw = s.slice(i + 1, end);
      if (raw.includes('<')) fail(`The value of ${an} contains “<”`);
      if (seen.has(an)) fail(`<${name}> has ${an} twice`);
      seen.add(an);
      // Attribute-value normalisation: literal tabs and newlines become spaces (character references stay).
      attrs.push({ name: an, value: decode(raw.replace(/[\t\n]/g, ' '), i) });
      i = end + 1;
    }
    const children: XNode[] = [];
    for (;;) {
      if (i >= s.length) fail(`<${name}> is not closed`, at);
      if (s.startsWith('</', i)) {
        i += 2;
        const close = readName();
        if (close !== name) fail(`Expected </${name}> but found </${close}>`);
        skipSpace(); expect('>');
        return { type: 'element', name, attrs, children };
      }
      const m = misc();
      if (m) { if (m.type === 'doctype') fail('A doctype cannot be inside an element'); children.push(m); continue; }
      if (s[i] === '<') { children.push(element()); continue; }
      const next = s.indexOf('<', i);
      const raw = s.slice(i, next < 0 ? s.length : next);
      if (raw.includes(']]>')) fail('“]]>” is not allowed in text');
      const value = decode(raw, i);
      const last = children[children.length - 1];
      if (last?.type === 'text') last.value += value; else children.push({ type: 'text', value });
      i = next < 0 ? s.length : next;
    }
  };

  const children: XNode[] = [];
  let root: XElement | null = null;
  while (i < s.length) {
    skipSpace();
    if (i >= s.length) break;
    const m = misc();
    if (m) {
      if (m.type === 'cdata') fail('Text is not allowed outside the root element');
      children.push(m);
      continue;
    }
    if (s[i] !== '<') fail('Text is not allowed outside the root element');
    if (root) fail('There can be only one root element');
    root = element();
    children.push(root);
  }
  if (!root) fail('There is no root element', 0);
  return { children, root: root! };
}

// ---------- serializing ----------

const escText = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;').replace(/\n/g, '&#10;').replace(/\t/g, '&#9;');

/** Elements whose text is shown or read as written, so no indentation is added inside them. */
const KEEP_SPACE = new Set(['text', 'tspan', 'textPath', 'title', 'desc', 'style', 'script', 'foreignObject', 'pre']);

export interface SerializeOptions { pretty?: boolean; indent?: string }

export function serializeNode(n: XNode, o: SerializeOptions = {}, depth = 0, keep = false): string {
  switch (n.type) {
    case 'text': return escText(n.value);
    case 'cdata': return `<![CDATA[${n.value}]]>`;
    case 'comment': return `<!--${n.value}-->`;
    case 'pi': return `<?${n.target}${n.value ? ` ${n.value}` : ''}?>`;
    case 'doctype': return n.value;
    default: break;
  }
  const attrs = n.attrs.map((a) => ` ${a.name}="${escAttr(a.value)}"`).join('');
  if (!n.children.length) return `<${n.name}${attrs}/>`;
  const local = n.name.replace(/^.*:/, '');
  const keepHere = keep || KEEP_SPACE.has(local) || n.attrs.some((a) => a.name === 'xml:space' && a.value === 'preserve');
  const pretty = o.pretty && !keepHere && n.children.every((c) => c.type !== 'text' && c.type !== 'cdata');
  if (!pretty) return `<${n.name}${attrs}>${n.children.map((c) => serializeNode(c, o, depth + 1, keepHere)).join('')}</${n.name}>`;
  const pad = (o.indent ?? '  ').repeat(depth + 1);
  const inner = n.children.map((c) => `\n${pad}${serializeNode(c, o, depth + 1, keepHere)}`).join('');
  return `<${n.name}${attrs}>${inner}\n${(o.indent ?? '  ').repeat(depth)}</${n.name}>`;
}

export function serializeXml(doc: XDocument | XNode[], o: SerializeOptions = {}): string {
  const nodes = Array.isArray(doc) ? doc : doc.children;
  return nodes.map((n) => serializeNode(n, o)).join(o.pretty ? '\n' : '');
}

// ---------- helpers ----------

export const attr = (el: XElement, name: string): string | undefined => el.attrs.find((a) => a.name === name)?.value;
export function setAttr(el: XElement, name: string, value: string) {
  const a = el.attrs.find((x) => x.name === name);
  if (a) a.value = value; else el.attrs.push({ name, value });
}
export function removeAttr(el: XElement, name: string) { el.attrs = el.attrs.filter((a) => a.name !== name); }
/** The local name: "svg:path" → "path". */
export const localName = (name: string) => name.slice(name.indexOf(':') + 1);
export const prefixOf = (name: string) => (name.includes(':') ? name.slice(0, name.indexOf(':')) : '');
export const elementsOf = (el: XElement) => el.children.filter((c): c is XElement => c.type === 'element');

/** Every element in document order, the root first. */
export function walk(el: XElement, visit: (e: XElement, ancestors: XElement[]) => void, ancestors: XElement[] = []) {
  visit(el, ancestors);
  const next = [...ancestors, el];
  for (const c of el.children) if (c.type === 'element') walk(c, visit, next);
}

/** All the text inside an element (text and CDATA), as written. */
export function textOf(el: XElement): string {
  return el.children.map((c) => (c.type === 'text' || c.type === 'cdata' ? c.value : c.type === 'element' ? textOf(c) : '')).join('');
}
