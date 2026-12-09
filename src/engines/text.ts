// Text and developer tools. Everything runs on this device; heavy libraries load only for the tools that need them.
import type { Options, OptionSpec } from './kit';
import { MORE_TEXT_ENGINES } from './defs/text-more';

export interface TextResult {
  output?: string;
  /** File name for "Download" (e.g. formatted.json). */
  outputName?: string;
  stats?: [label: string, value: string][];
  rows?: [label: string, value: string][];
  message?: { tone: 'success' | 'danger' | 'info' | 'warning'; title: string; text?: string };
  swatch?: string;
  /** A file result (QR code, decoded image…): previewed when it is an image, with a Download button. */
  file?: { blob: Blob; name: string };
  /** Differences between two texts, in order. */
  diff?: { parts: { value: string; added?: boolean; removed?: boolean }[]; lines: boolean };
  /** Parsed data shown as a collapsible tree. */
  tree?: unknown;
}

export interface TextEngine {
  /** 'none' = a generator with no input. 'pair' = two inputs to compare. */
  input: 'text' | 'none' | 'pair';
  /** Labels of the two inputs (pair only). */
  labels?: [string, string];
  /** Example for the second input (pair only). */
  sample2?: string;

  placeholder?: string;
  sample?: string;
  /** File types the "Open file" button accepts. */
  accept?: string;
  options: OptionSpec[];
  /** Label of the generate button (generators only). */
  action?: string;
  /** Calculators: the result updates as the settings change, with no Generate button. */
  live?: boolean;
  run: (input: string, o: Options, second?: string) => TextResult | Promise<TextResult>;
}

// ---------- pure helpers (unit tested) ----------

export const splitLines = (s: string) => s.replace(/\r\n?/g, '\n').split('\n');

export function words(s: string): string[] {
  return s
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

export function convertCase(s: string, mode: string): string {
  const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
  switch (mode) {
    case 'upper': return s.toUpperCase();
    case 'lower': return s.toLowerCase();
    case 'title': return s.toLowerCase().replace(/(^|[\s\-–—(\["'])(\p{L})/gu, (_m, p, c) => p + c.toUpperCase());
    case 'sentence': return s.toLowerCase().replace(/(^\s*|[.!?]\s+|\n\s*)(\p{L})/gu, (_m, p, c) => p + c.toUpperCase());
    default: break;
  }
  return splitLines(s).map((line) => {
    const w = words(line);
    if (mode === 'camel') return w.map((x, i) => (i ? cap(x) : x.toLowerCase())).join('');
    if (mode === 'pascal') return w.map(cap).join('');
    if (mode === 'snake') return w.map((x) => x.toLowerCase()).join('_');
    if (mode === 'kebab') return w.map((x) => x.toLowerCase()).join('-');
    if (mode === 'constant') return w.map((x) => x.toUpperCase()).join('_');
    return line;
  }).join('\n');
}

export function cleanText(s: string, o: { trim?: boolean; spaces?: boolean; blank?: boolean; join?: boolean; tags?: boolean }): string {
  let t = s.replace(/\r\n?/g, '\n').replace(/[​-‍﻿]/g, '').replace(/ /g, ' ');
  if (o.tags) t = t.replace(/<[^>]*>/g, '');
  let lines = t.split('\n');
  if (o.spaces) lines = lines.map((l) => l.replace(/[ \t]+/g, ' '));
  if (o.trim) lines = lines.map((l) => l.trim());
  if (o.blank) lines = lines.filter((l) => l.trim() !== '');
  return o.join ? lines.filter((l) => l.trim()).join(' ') : lines.join('\n');
}

export function dedupeLines(s: string, ignoreCase: boolean, trim: boolean): { text: string; removed: number; total: number } {
  const seen = new Set<string>();
  const lines = splitLines(s);
  const out = lines.filter((l) => {
    const key = (trim ? l.trim() : l);
    const k = ignoreCase ? key.toLowerCase() : key;
    if (k === '' ) return true;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  return { text: out.join('\n'), removed: lines.length - out.length, total: lines.length };
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
export function sortLines(s: string, order: string, ignoreCase: boolean, unique: boolean): string {
  let lines = splitLines(s);
  if (unique) lines = dedupeLines(lines.join('\n'), ignoreCase, false).text.split('\n');
  const cmp = ignoreCase ? (a: string, b: string) => collator.compare(a, b) : (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  switch (order) {
    case 'za': return lines.sort((a, b) => cmp(b, a)).join('\n');
    case 'short': return lines.sort((a, b) => a.length - b.length || cmp(a, b)).join('\n');
    case 'long': return lines.sort((a, b) => b.length - a.length || cmp(a, b)).join('\n');
    case 'natural': return lines.sort((a, b) => collator.compare(a, b)).join('\n');
    case 'reverse': return lines.reverse().join('\n');
    case 'shuffle': {
      for (let i = lines.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [lines[i], lines[j]] = [lines[j], lines[i]]; }
      return lines.join('\n');
    }
    default: return lines.sort(cmp).join('\n');
  }
}

const graphemes = (s: string) => {
  const Seg = (Intl as unknown as { Segmenter?: new (l?: string, o?: object) => { segment(s: string): Iterable<unknown> } }).Segmenter;
  return Seg ? [...new Seg(undefined, { granularity: 'grapheme' }).segment(s)].length : Array.from(s).length;
};
const minutes = (n: number) => (n < 1 ? 'under 1 min' : `${Math.round(n)} min`);

export function countWords(s: string) {
  const w = s.trim() ? s.trim().split(/\s+/).length : 0;
  const sentences = (s.match(/[^.!?…]+[.!?…]+(\s|$)/g) || []).length || (s.trim() ? 1 : 0);
  const paragraphs = s.split(/\n\s*\n/).filter((p) => p.trim()).length;
  return { words: w, characters: graphemes(s), noSpaces: graphemes(s.replace(/\s/g, '')), sentences, paragraphs, reading: minutes(w / 200), speaking: minutes(w / 130) };
}

export function countCharacters(s: string) {
  return {
    characters: graphemes(s),
    noSpaces: graphemes(s.replace(/\s/g, '')),
    letters: (s.match(/\p{L}/gu) || []).length,
    digits: (s.match(/\p{N}/gu) || []).length,
    spaces: (s.match(/\s/g) || []).length,
    lines: s ? splitLines(s).length : 0,
    bytes: new TextEncoder().encode(s).length,
  };
}

export function wrapText(s: string, width: number): string {
  if (!width) return s;
  return splitLines(s).map((line) => {
    if (line.length <= width) return line;
    const out: string[] = [];
    let cur = '';
    for (const word of line.split(/\s+/)) {
      if (!cur) cur = word;
      else if ((cur + ' ' + word).length <= width) cur += ' ' + word;
      else { out.push(cur); cur = word; }
    }
    if (cur) out.push(cur);
    return out.join('\n');
  }).join('\n');
}

/** Finds where and why JSON is invalid (browsers no longer report positions). Returns null for valid JSON. */
export function findJsonError(text: string): { offset: number; reason: string } | null {
  let i = 0;
  class Fail { constructor(public offset: number, public reason: string) {} }
  const fail = (reason: string): never => { throw new Fail(i, reason); };
  const ws = () => { while (i < text.length && ' \t\n\r'.includes(text[i])) i++; };
  const str = () => {
    i++;
    while (i < text.length) {
      const c = text[i];
      if (c === '"') { i++; return; }
      if (c === '\\') { i += 2; continue; }
      if (c < ' ') fail('Line break or control character inside a string');
      i++;
    }
    fail('This string is never closed');
  };
  const value = (): void => {
    ws();
    const c = text[i];
    if (c === '{') {
      i++; ws();
      if (text[i] === '}') { i++; return; }
      for (;;) {
        ws();
        if (text[i] === '}') fail('Trailing comma before "}"');
        if (text[i] !== '"') fail('Keys must be in "double quotes"');
        str(); ws();
        if (text[i] !== ':') fail('Expected ":" after the key');
        i++; value(); ws();
        if (text[i] === ',') { i++; continue; }
        if (text[i] === '}') { i++; return; }
        fail('Expected "," or "}"');
      }
    }
    if (c === '[') {
      i++; ws();
      if (text[i] === ']') { i++; return; }
      for (;;) {
        ws();
        if (text[i] === ']') fail('Trailing comma before "]"');
        value(); ws();
        if (text[i] === ',') { i++; continue; }
        if (text[i] === ']') { i++; return; }
        fail('Expected "," or "]"');
      }
    }
    if (c === '"') return str();
    if (c === '-' || (c >= '0' && c <= '9')) {
      const m = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/.exec(text.slice(i));
      if (!m) fail('Invalid number');
      i += m![0].length;
      return;
    }
    for (const lit of ['true', 'false', 'null']) if (text.startsWith(lit, i)) { i += lit.length; return; }
    if (c === undefined) fail('The JSON ends too early');
    if (c === '}' || c === ']') fail('A value is missing here');
    if (c === "'") fail('Strings must use "double quotes"');
    fail(`Unexpected character ${JSON.stringify(c)}`);
  };
  try {
    value(); ws();
    if (i < text.length) fail('Unexpected text after the JSON value');
    return null;
  } catch (e) {
    if (e instanceof Fail) return { offset: e.offset, reason: e.reason };
    throw e;
  }
}

/** "Line 3, column 8: A value is missing here" for invalid JSON. */
export function jsonErrorPosition(text: string, err?: unknown): string {
  const f = findJsonError(text);
  if (!f) return err ? String((err as Error)?.message || err) : '';
  const before = text.slice(0, f.offset);
  const line = before.split('\n').length;
  const col = f.offset - before.lastIndexOf('\n');
  return `Line ${line}, column ${col}: ${f.reason}`;
}

function sortKeys(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v as object).sort().map((k) => [k, sortKeys((v as Record<string, unknown>)[k])]));
  return v;
}

export function toBase64(s: string, urlSafe: boolean): string {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const b = btoa(bin);
  return urlSafe ? b.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : b;
}

export function fromBase64(s: string): string {
  let b = s.replace(/\s/g, '').replace(/-/g, '+').replace(/_/g, '/');
  if (/^data:[^,]*,/.test(s.trim())) b = s.trim().replace(/^data:[^,]*,/, '');
  while (b.length % 4) b += '=';
  const bin = atob(b);
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

export function encodeEntities(s: string, nonAscii: boolean): string {
  const basic = s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  return nonAscii ? basic.replace(/[^\x00-\x7F]/gu, (c) => `&#${c.codePointAt(0)};`) : basic;
}

export function uuid(version: string): string {
  if (version === 'v7') {
    const b = crypto.getRandomValues(new Uint8Array(16));
    const ts = Date.now();
    for (let i = 0; i < 6; i++) b[i] = Math.floor(ts / 2 ** (8 * (5 - i))) & 0xff;
    b[6] = (b[6] & 0x0f) | 0x70;
    b[8] = (b[8] & 0x3f) | 0x80;
    const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  }
  return crypto.randomUUID();
}

const LOREM = 'lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua ut enim ad minim veniam quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat duis aute irure dolor in reprehenderit in voluptate velit esse cillum dolore eu fugiat nulla pariatur excepteur sint occaecat cupidatat non proident sunt in culpa qui officia deserunt mollit anim id est laborum'.split(' ');
export function lorem(unit: string, count: number, classic: boolean, rand: () => number = Math.random): string {
  const word = () => LOREM[Math.floor(rand() * LOREM.length)];
  const sentence = () => {
    const n = 6 + Math.floor(rand() * 10);
    const s = Array.from({ length: n }, word).join(' ');
    return s.charAt(0).toUpperCase() + s.slice(1) + '.';
  };
  const paragraph = () => Array.from({ length: 4 + Math.floor(rand() * 4) }, sentence).join(' ');
  let out: string;
  if (unit === 'words') out = Array.from({ length: count }, word).join(' ');
  else if (unit === 'sentences') out = Array.from({ length: count }, sentence).join(' ');
  else out = Array.from({ length: count }, paragraph).join('\n\n');
  if (classic) {
    const start = 'Lorem ipsum dolor sit amet, consectetur adipiscing elit';
    out = unit === 'words' ? `${start.split(' ').slice(0, Math.max(count, 1)).join(' ')}` : `${start}. ${out}`;
  }
  return out;
}

export function relativeTime(ms: number, now = Date.now()): string {
  const diff = ms - now;
  const abs = Math.abs(diff);
  const units: [Intl.RelativeTimeFormatUnit, number][] = [['year', 31536e6], ['month', 2592e6], ['day', 864e5], ['hour', 36e5], ['minute', 6e4], ['second', 1e3]];
  const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
  for (const [u, size] of units) if (abs >= size || u === 'second') return rtf.format(Math.round(diff / size), u);
  return '';
}

export function parseTimestamp(input: string, now = Date.now()): number | null {
  const s = input.trim();
  if (!s || s.toLowerCase() === 'now') return now;
  if (/^-?\d+(\.\d+)?$/.test(s)) {
    const n = Number(s);
    return Math.abs(n) < 1e11 ? n * 1000 : n; // seconds vs milliseconds
  }
  const t = Date.parse(s);
  return Number.isNaN(t) ? null : t;
}

// Colour maths: sRGB ↔ HSL and OKLCH.
export function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, Math.round(l * 100)];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h *= 60;
  return [Math.round(h), Math.round(s * 100), Math.round(l * 100)];
}
export function rgbToOklch(r: number, g: number, b: number): [number, number, number] {
  const lin = (c: number) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const [R, G, B] = [lin(r), lin(g), lin(b)];
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const C = Math.sqrt(a * a + bb * bb);
  let H = (Math.atan2(bb, a) * 180) / Math.PI;
  if (H < 0) H += 360;
  return [L, C, C < 1e-4 ? 0 : H];
}
export function parseHexOrRgb(input: string): [number, number, number, number] | null {
  const s = input.trim().toLowerCase();
  let m = /^#?([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(s);
  if (m) {
    let h = m[1];
    if (h.length <= 4) h = [...h].map((c) => c + c).join('');
    const n = h.match(/../g)!.map((x) => parseInt(x, 16));
    return [n[0], n[1], n[2], n[3] !== undefined ? n[3] / 255 : 1];
  }
  m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)$/.exec(s);
  if (m) {
    const a = m[4] === undefined ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
    return [Number(m[1]), Number(m[2]), Number(m[3]), a];
  }
  return null;
}

// ---------- DOM helpers (browser only) ----------

function parseXml(text: string): Document {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  const err = doc.getElementsByTagName('parsererror')[0];
  if (err) throw new Error((err.textContent || 'This is not well-formed XML.').replace(/\s+/g, ' ').replace(/^This page contains the following errors:\s*/i, '').replace(/Below is a rendering.*$/i, '').trim());
  return doc;
}

function formatXml(doc: Document, keepDecl: boolean): string {
  const out: string[] = [];
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const attrs = (el: Element) => [...el.attributes].map((a) => ` ${a.name}="${esc(a.value).replace(/"/g, '&quot;')}"`).join('');
  const walk = (node: Node, depth: number) => {
    const pad = '  '.repeat(depth);
    if (node.nodeType === Node.ELEMENT_NODE) {
      const el = node as Element;
      const kids = [...el.childNodes].filter((n) => !(n.nodeType === Node.TEXT_NODE && !n.textContent!.trim()));
      if (!kids.length) out.push(`${pad}<${el.tagName}${attrs(el)}/>`);
      else if (kids.length === 1 && kids[0].nodeType === Node.TEXT_NODE) out.push(`${pad}<${el.tagName}${attrs(el)}>${esc(kids[0].textContent!.trim())}</${el.tagName}>`);
      else { out.push(`${pad}<${el.tagName}${attrs(el)}>`); kids.forEach((k) => walk(k, depth + 1)); out.push(`${pad}</${el.tagName}>`); }
    } else if (node.nodeType === Node.TEXT_NODE) out.push(pad + esc(node.textContent!.trim()));
    else if (node.nodeType === Node.CDATA_SECTION_NODE) out.push(`${pad}<![CDATA[${node.textContent}]]>`);
    else if (node.nodeType === Node.COMMENT_NODE) out.push(`${pad}<!--${node.textContent}-->`);
    else if (node.nodeType === Node.PROCESSING_INSTRUCTION_NODE) out.push(`${pad}<?${(node as ProcessingInstruction).target} ${(node as ProcessingInstruction).data}?>`);
  };
  [...doc.childNodes].forEach((n) => walk(n, 0));
  return (keepDecl ? '<?xml version="1.0" encoding="UTF-8"?>\n' : '') + out.join('\n');
}

function xmlToObject(el: Element): unknown {
  const obj: Record<string, unknown> = {};
  for (const a of el.attributes) obj[`@${a.name}`] = a.value;
  const children = [...el.children];
  const text = [...el.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE || n.nodeType === Node.CDATA_SECTION_NODE).map((n) => n.textContent).join('').trim();
  for (const c of children) {
    const v = xmlToObject(c);
    if (c.tagName in obj) { const cur = obj[c.tagName]; obj[c.tagName] = Array.isArray(cur) ? [...cur, v] : [cur, v]; }
    else obj[c.tagName] = v;
  }
  if (text) { if (!children.length && !el.attributes.length) return text; obj['#text'] = text; }
  return children.length || el.attributes.length || text ? obj : '';
}

function decodeEntities(s: string): string {
  const ta = document.createElement('textarea');
  ta.innerHTML = s;
  return ta.value;
}

// ---------- engines ----------

const sel = (id: string, label: string, def: string, choices: [string, string][]): OptionSpec => ({ kind: 'select', id, label, default: def, choices: choices.map(([value, l]) => ({ value, label: l })) });
const seg = (id: string, label: string, def: string, choices: [string, string][]): OptionSpec => ({ kind: 'segmented', id, label, default: def, choices: choices.map(([value, l]) => ({ value, label: l })) });
const tog = (id: string, label: string, def: boolean): OptionSpec => ({ kind: 'toggle', id, label, default: def });
const ok = (title: string, text?: string): TextResult['message'] => ({ tone: 'success', title, text });
const bad = (title: string, text?: string): TextResult['message'] => ({ tone: 'danger', title, text });
const TEXT_ACCEPT = '.txt,.md,.csv,.log,.json,.xml,.yaml,.yml,.html,.htm,text/*';
const fmtN = (n: number) => n.toLocaleString('en');

export const TEXT_ENGINES: Record<string, () => TextEngine> = {
  'text-case-converter': () => ({
    input: 'text', placeholder: 'Type or paste text…', sample: 'hello from locraft, every file tool on your device',
    options: [sel('mode', 'Convert to', 'title', [['upper', 'UPPER CASE'], ['lower', 'lower case'], ['title', 'Title Case'], ['sentence', 'Sentence case'], ['camel', 'camelCase'], ['pascal', 'PascalCase'], ['snake', 'snake_case'], ['kebab', 'kebab-case'], ['constant', 'CONSTANT_CASE']])],
    run: (s, o) => ({ output: convertCase(s, String(o.mode)), outputName: 'converted.txt' }),
  }),
  'text-formatter': () => ({
    input: 'text', placeholder: 'Paste messy text…',
    options: [{ kind: 'number', id: 'width', label: 'Wrap lines at (0 = no wrap)', min: 0, max: 400, default: 80, suffix: 'chars' }, tog('blank', 'Allow at most one blank line', true), tog('punct', 'Fix spaces around punctuation', true)],
    run: (s, o) => {
      let t = cleanText(s, { trim: true, spaces: true });
      if (o.punct) t = t.replace(/\s+([,.;:!?])/g, '$1').replace(/([,.;:!?])(?=\p{L})/gu, '$1 ');
      if (o.blank) t = t.replace(/\n{3,}/g, '\n\n');
      return { output: wrapText(t, Number(o.width)), outputName: 'formatted.txt' };
    },
  }),
  'text-cleaner': () => ({
    input: 'text', placeholder: 'Paste text to clean…',
    options: [tog('trim', 'Trim each line', true), tog('spaces', 'Collapse repeated spaces', true), tog('blank', 'Remove blank lines', false), tog('join', 'Join everything into one line', false), tog('tags', 'Remove HTML tags', false)],
    run: (s, o) => ({ output: cleanText(s, { trim: !!o.trim, spaces: !!o.spaces, blank: !!o.blank, join: !!o.join, tags: !!o.tags }), outputName: 'cleaned.txt' }),
  }),
  'duplicate-line-remover': () => ({
    input: 'text', placeholder: 'One item per line…',
    options: [tog('ignoreCase', 'Ignore upper and lower case', false), tog('trim', 'Ignore spaces at the ends', true)],
    run: (s, o) => {
      const r = dedupeLines(s, !!o.ignoreCase, !!o.trim);
      return { output: r.text, outputName: 'unique-lines.txt', stats: [['Lines', fmtN(r.total)], ['Removed', fmtN(r.removed)], ['Kept', fmtN(r.total - r.removed)]] };
    },
  }),
  'text-sorter': () => ({
    input: 'text', placeholder: 'One item per line…',
    options: [sel('order', 'Order', 'az', [['az', 'A to Z'], ['za', 'Z to A'], ['natural', 'Natural (2 before 10)'], ['short', 'Shortest first'], ['long', 'Longest first'], ['reverse', 'Reverse the order'], ['shuffle', 'Shuffle']]), tog('ignoreCase', 'Ignore upper and lower case', true), tog('unique', 'Remove duplicates', false)],
    run: (s, o) => ({ output: sortLines(s, String(o.order), !!o.ignoreCase, !!o.unique), outputName: 'sorted.txt' }),
  }),
  'word-counter': () => ({
    input: 'text', placeholder: 'Type or paste text to count…', options: [],
    run: (s) => { const c = countWords(s); return { stats: [['Words', fmtN(c.words)], ['Characters', fmtN(c.characters)], ['Without spaces', fmtN(c.noSpaces)], ['Sentences', fmtN(c.sentences)], ['Paragraphs', fmtN(c.paragraphs)], ['Reading time', c.reading], ['Speaking time', c.speaking]] }; },
  }),
  'character-counter': () => ({
    input: 'text', placeholder: 'Type or paste text to count…', options: [],
    run: (s) => { const c = countCharacters(s); return { stats: [['Characters', fmtN(c.characters)], ['Without spaces', fmtN(c.noSpaces)], ['Letters', fmtN(c.letters)], ['Digits', fmtN(c.digits)], ['Spaces', fmtN(c.spaces)], ['Lines', fmtN(c.lines)], ['Bytes (UTF-8)', fmtN(c.bytes)]] }; },
  }),
  'json-formatter': () => ({
    input: 'text', placeholder: 'Paste JSON…', sample: '{"name":"Locraft","tools":158,"private":true,"formats":["jpg","png","pdf"]}', accept: '.json,application/json,text/plain',
    options: [seg('indent', 'Indent', '2', [['2', '2 spaces'], ['4', '4 spaces'], ['tab', 'Tab']]), tog('sort', 'Sort keys A to Z', false)],
    run: (s, o) => {
      if (!s.trim()) return {};
      try {
        let v = JSON.parse(s);
        if (o.sort) v = sortKeys(v);
        return { output: JSON.stringify(v, null, o.indent === 'tab' ? '\t' : Number(o.indent)), outputName: 'formatted.json' };
      } catch (e) { return { message: bad('This is not valid JSON', jsonErrorPosition(s, e)) }; }
    },
  }),
  'json-validator': () => ({
    input: 'text', placeholder: 'Paste JSON to check…', accept: '.json,application/json,text/plain', options: [],
    run: (s) => {
      if (!s.trim()) return {};
      try {
        const v = JSON.parse(s);
        const kind = Array.isArray(v) ? `an array of ${v.length} items` : v && typeof v === 'object' ? `an object with ${Object.keys(v).length} keys` : `a ${typeof v}`;
        return { message: ok('Valid JSON', `The top level is ${kind}.`) };
      } catch (e) { return { message: bad('Invalid JSON', jsonErrorPosition(s, e)) }; }
    },
  }),
  'json-minifier': () => ({
    input: 'text', placeholder: 'Paste JSON…', accept: '.json,application/json,text/plain', options: [],
    run: (s) => {
      if (!s.trim()) return {};
      try {
        const out = JSON.stringify(JSON.parse(s));
        const a = new TextEncoder().encode(s).length, b = new TextEncoder().encode(out).length;
        return { output: out, outputName: 'minified.json', stats: [['Before', `${fmtN(a)} B`], ['After', `${fmtN(b)} B`], ['Saved', a ? `${Math.round((1 - b / a) * 100)}%` : '0%']] };
      } catch (e) { return { message: bad('This is not valid JSON', jsonErrorPosition(s, e)) }; }
    },
  }),
  'xml-formatter': () => ({
    input: 'text', placeholder: 'Paste XML…', sample: '<tools><tool id="1"><name>JPG to PNG</name></tool><tool id="2"><name>PDF Merger</name></tool></tools>', accept: '.xml,text/xml,application/xml,text/plain',
    options: [tog('decl', 'Add an XML declaration', false)],
    run: (s, o) => {
      if (!s.trim()) return {};
      try { return { output: formatXml(parseXml(s), !!o.decl), outputName: 'formatted.xml' }; } catch (e) { return { message: bad('This is not well-formed XML', (e as Error).message) }; }
    },
  }),
  'xml-validator': () => ({
    input: 'text', placeholder: 'Paste XML to check…', accept: '.xml,text/xml,application/xml,text/plain', options: [],
    run: (s) => {
      if (!s.trim()) return {};
      try { const d = parseXml(s); return { message: ok('Well-formed XML', `The root element is <${d.documentElement.tagName}> with ${d.documentElement.children.length} child elements.`) }; } catch (e) { return { message: bad('Not well-formed XML', (e as Error).message) }; }
    },
  }),
  'xml-to-json': () => ({
    input: 'text', placeholder: 'Paste XML…', accept: '.xml,text/xml,application/xml,text/plain', options: [],
    run: (s) => {
      if (!s.trim()) return {};
      try { const d = parseXml(s); return { output: JSON.stringify({ [d.documentElement.tagName]: xmlToObject(d.documentElement) }, null, 2), outputName: 'converted.json' }; } catch (e) { return { message: bad('This is not well-formed XML', (e as Error).message) }; }
    },
  }),
  'yaml-to-json': () => ({
    input: 'text', placeholder: 'Paste YAML…', sample: 'name: Locraft\ntools: 158\nformats:\n  - jpg\n  - pdf\n', accept: '.yaml,.yml,text/yaml,text/plain', options: [],
    run: async (s) => {
      if (!s.trim()) return {};
      const yaml = await import('js-yaml');
      try {
        const docs = yaml.loadAll(s);
        return { output: JSON.stringify(docs.length === 1 ? docs[0] : docs, null, 2), outputName: 'converted.json' };
      } catch (e) { return { message: bad('This is not valid YAML', (e as Error).message.split('\n')[0]) }; }
    },
  }),
  'base64-encoder': () => ({
    input: 'text', placeholder: 'Type or paste text…', options: [tog('url', 'URL-safe (no + / =)', false)],
    run: (s, o) => ({ output: toBase64(s, !!o.url), outputName: 'encoded.txt' }),
  }),
  'base64-decoder': () => ({
    input: 'text', placeholder: 'Paste Base64…', options: [],
    run: (s) => {
      if (!s.trim()) return {};
      try { return { output: fromBase64(s), outputName: 'decoded.txt' }; } catch { return { message: bad('Could not decode this', 'It is not valid Base64, or it decodes to binary data rather than text.') }; }
    },
  }),
  'url-encoder': () => ({
    input: 'text', placeholder: 'Type or paste text or a URL…', options: [seg('mode', 'Encode', 'component', [['component', 'A value (encode everything)'], ['full', 'A full URL']])],
    run: (s, o) => ({ output: o.mode === 'full' ? encodeURI(s) : encodeURIComponent(s), outputName: 'encoded.txt' }),
  }),
  'url-decoder': () => ({
    input: 'text', placeholder: 'Paste encoded text…', options: [tog('plus', 'Treat + as a space', true)],
    run: (s, o) => {
      try { return { output: decodeURIComponent(o.plus ? s.replace(/\+/g, ' ') : s), outputName: 'decoded.txt' }; } catch { return { message: bad('Could not decode this', 'It contains a broken % sequence.') }; }
    },
  }),
  'html-entity-encoder': () => ({
    input: 'text', placeholder: 'Type or paste text…', sample: '<p>Fish & chips "today"</p>', options: [tog('all', 'Also encode non-ASCII characters', false)],
    run: (s, o) => ({ output: encodeEntities(s, !!o.all), outputName: 'encoded.txt' }),
  }),
  'html-entity-decoder': () => ({
    input: 'text', placeholder: 'Paste text with entities…', sample: '&lt;p&gt;Fish &amp; chips &quot;today&quot; &#8212; &copy; 2026&lt;/p&gt;', options: [],
    run: (s) => ({ output: decodeEntities(s), outputName: 'decoded.txt' }),
  }),
  'markdown-to-html': () => ({
    input: 'text', placeholder: 'Write or paste Markdown…', sample: '# Locraft\n\nEvery file tool, **on your device**.\n\n- No uploads\n- No account', accept: '.md,.markdown,text/markdown,text/plain', options: [],
    run: async (s) => { const { marked } = await import('marked'); return { output: await marked.parse(s, { gfm: true }), outputName: 'converted.html' }; },
  }),
  'html-to-markdown': () => ({
    input: 'text', placeholder: 'Paste HTML…', sample: '<h1>Locraft</h1><p>Every file tool, <strong>on your device</strong>.</p><ul><li>No uploads</li><li>No account</li></ul>', accept: '.html,.htm,text/html,text/plain', options: [],
    run: async (s) => {
      const { default: Turndown } = await import('turndown');
      const td = new Turndown({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-' });
      return { output: td.turndown(s), outputName: 'converted.md' };
    },
  }),
  'regex-tester': () => ({
    input: 'text', placeholder: 'Text to test against…', sample: 'Contact: hello@example.com, team@example.org',
    options: [{ kind: 'text', id: 'pattern', label: 'Pattern', default: '[\\w.]+@[\\w.]+', mono: true }, { kind: 'text', id: 'flags', label: 'Flags', default: 'g', mono: true }],
    run: (s, o) => {
      const pattern = String(o.pattern);
      if (!pattern) return {};
      let re: RegExp;
      try { re = new RegExp(pattern, String(o.flags).replace(/[^dgimsuyv]/g, '')); } catch (e) { return { message: bad('Invalid pattern', (e as Error).message) }; }
      const rows: [string, string][] = [];
      if (re.global || re.sticky) {
        for (const m of s.matchAll(re)) { rows.push([`Match ${rows.length + 1} · index ${m.index}`, m[0] + (m.length > 1 ? `   groups: ${m.slice(1).map((g) => g ?? '∅').join(', ')}` : '')]); if (rows.length >= 500) break; }
      } else { const m = re.exec(s); if (m) rows.push([`Match · index ${m.index}`, m[0]]); }
      return { message: rows.length ? ok(`${rows.length} ${rows.length === 1 ? 'match' : 'matches'}`) : { tone: 'info', title: 'No matches' }, rows };
    },
  }),
  'lorem-ipsum-generator': () => ({
    input: 'none', action: 'Generate',
    options: [seg('unit', 'Generate', 'paragraphs', [['paragraphs', 'Paragraphs'], ['sentences', 'Sentences'], ['words', 'Words']]), { kind: 'number', id: 'count', label: 'How many', min: 1, max: 100, default: 3 }, tog('classic', 'Start with "Lorem ipsum dolor sit amet"', true)],
    run: (_s, o) => ({ output: lorem(String(o.unit), Number(o.count), !!o.classic), outputName: 'lorem-ipsum.txt' }),
  }),
  'uuid-generator': () => ({
    input: 'none', action: 'Generate',
    options: [seg('version', 'Version', 'v4', [['v4', 'v4 (random)'], ['v7', 'v7 (time-ordered)']]), { kind: 'number', id: 'count', label: 'How many', min: 1, max: 500, default: 5 }, tog('upper', 'Upper case', false), tog('plain', 'Without hyphens', false)],
    run: (_s, o) => {
      const list = Array.from({ length: Number(o.count) }, () => { let u = uuid(String(o.version)); if (o.plain) u = u.replace(/-/g, ''); return o.upper ? u.toUpperCase() : u; });
      return { output: list.join('\n'), outputName: 'uuids.txt' };
    },
  }),
  'jwt-decoder': () => ({
    input: 'text', placeholder: 'Paste a JWT (eyJ…)', options: [],
    run: (s) => {
      const t = s.trim();
      if (!t) return {};
      const parts = t.split('.');
      if (parts.length < 2) return { message: bad('This does not look like a JWT', 'A JWT has three parts separated by dots.') };
      try {
        const header = JSON.parse(fromBase64(parts[0]));
        const payload = JSON.parse(fromBase64(parts[1]));
        const rows: [string, string][] = [['Algorithm', String(header.alg ?? '—')]];
        const date = (v: unknown) => (typeof v === 'number' ? `${new Date(v * 1000).toISOString()} (${relativeTime(v * 1000)})` : '—');
        if (payload.sub) rows.push(['Subject', String(payload.sub)]);
        if (payload.iss) rows.push(['Issuer', String(payload.iss)]);
        if (payload.iat) rows.push(['Issued', date(payload.iat)]);
        if (payload.exp) rows.push(['Expires', date(payload.exp)]);
        const expired = typeof payload.exp === 'number' && payload.exp * 1000 < Date.now();
        return {
          output: `// Header\n${JSON.stringify(header, null, 2)}\n\n// Payload\n${JSON.stringify(payload, null, 2)}`,
          outputName: 'jwt.json', rows,
          message: { tone: expired ? 'warning' : 'info', title: expired ? 'This token has expired' : 'Decoded', text: 'The signature is not checked: never trust a token just because it decodes.' },
        };
      } catch { return { message: bad('Could not decode this token', 'The header or payload is not valid Base64 JSON.') }; }
    },
  }),
  'url-parser': () => ({
    input: 'text', placeholder: 'Paste a URL…', sample: 'https://locraft.sanjeevnode.in/tools/jpg-to-png?quality=90&lang=en#settings', options: [],
    run: (s) => {
      const t = s.trim();
      if (!t) return {};
      let u: URL;
      try { u = new URL(t); } catch { return { message: bad('This is not a valid URL', 'Include the scheme, for example https://') }; }
      const rows: [string, string][] = [['Protocol', u.protocol], ['Host', u.host], ['Hostname', u.hostname], ['Port', u.port || '(default)'], ['Path', decodeURIComponent(u.pathname)], ['Query', u.search || '—'], ['Fragment', u.hash || '—'], ['Origin', u.origin]];
      for (const [k, v] of u.searchParams) rows.push([`Parameter: ${k}`, v]);
      return { rows };
    },
  }),
  'hash-generator': () => ({
    input: 'text', placeholder: 'Type or paste text to hash…', options: [],
    run: async (s) => {
      const h = await import('hash-wasm');
      const [md5, sha1, sha256, sha384, sha512] = await Promise.all([h.md5(s), h.sha1(s), h.sha256(s), h.sha384(s), h.sha512(s)]);
      return { rows: [['MD5', md5], ['SHA-1', sha1], ['SHA-256', sha256], ['SHA-384', sha384], ['SHA-512', sha512]] };
    },
  }),
  'timestamp-converter': () => ({
    input: 'text', placeholder: 'Unix time (seconds or ms) or a date, e.g. 1767225600 or 2026-12-06 14:30', options: [],
    run: (s) => {
      const ms = parseTimestamp(s);
      if (ms === null) return { message: bad('Could not read this date', 'Try a Unix timestamp or a date like 2026-12-06T14:30:00Z.') };
      const d = new Date(ms);
      return {
        rows: [['Unix seconds', String(Math.floor(ms / 1000))], ['Unix milliseconds', String(ms)], ['ISO 8601 (UTC)', d.toISOString()], ['UTC', d.toUTCString()], ['Your local time', d.toLocaleString('en', { dateStyle: 'full', timeStyle: 'long' })], ['Relative', relativeTime(ms)]],
        message: s.trim() ? undefined : { tone: 'info', title: 'Showing the current time', text: 'Type a timestamp or date to convert it.' },
      };
    },
  }),
  'color-converter': () => ({
    input: 'text', placeholder: 'A colour: #6b5b8c, rgb(107 91 140), hsl(260 21% 45%), oklch(…) or a name', sample: '#6b5b8c', options: [],
    run: (s) => {
      const t = s.trim();
      if (!t) return {};
      let rgba = parseHexOrRgb(t);
      if (!rgba) {
        const ctx = document.createElement('canvas').getContext('2d')!;
        ctx.fillStyle = '#010203';
        ctx.fillStyle = t;
        const v = String(ctx.fillStyle);
        if (v === '#010203' && t.toLowerCase() !== '#010203') return { message: bad('Could not read this colour', 'Try a HEX code, rgb(), hsl(), oklch() or a CSS colour name.') };
        rgba = parseHexOrRgb(v);
      }
      if (!rgba) return { message: bad('Could not read this colour') };
      const [r, g, b, a] = rgba.map((x, i) => (i < 3 ? Math.round(x) : x)) as [number, number, number, number];
      const hex = `#${[r, g, b].map((x) => x.toString(16).padStart(2, '0')).join('')}${a < 1 ? Math.round(a * 255).toString(16).padStart(2, '0') : ''}`;
      const [h, sl, l] = rgbToHsl(r, g, b);
      const [L, C, H] = rgbToOklch(r, g, b);
      const alpha = a < 1 ? ` / ${+a.toFixed(3)}` : '';
      return {
        swatch: `rgba(${r}, ${g}, ${b}, ${a})`,
        rows: [['HEX', hex], ['RGB', `rgb(${r} ${g} ${b}${alpha})`], ['HSL', `hsl(${h} ${sl}% ${l}%${alpha})`], ['OKLCH', `oklch(${(L * 100).toFixed(1)}% ${C.toFixed(3)} ${H.toFixed(1)}${alpha})`]],
      };
    },
  }),
};

export const textEngineFor = (slug: string) => (TEXT_ENGINES[slug] ?? MORE_TEXT_ENGINES[slug])?.();
