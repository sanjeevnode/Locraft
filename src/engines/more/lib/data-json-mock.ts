// Mock JSON records from a small field list ("age: int 18-90"). Random numbers come from crypto.getRandomValues,
// or from a seeded mulberry32 generator when a seed is given, so the same seed always gives the same data.
// Emails use the example.com family of domains, phone numbers the 555-01xx range kept for fiction,
// and IP addresses the ranges set aside for documentation, so nothing points at a real person or machine.
import { setKey } from './data-json';
import { CITIES, COMPANY_ENDS, COUNTRIES, FIRST, LAST, STREETS, STREET_TYPES, WORDS } from './data-json-words';

export type Rand = () => number;

/** mulberry32: a small, fast seeded generator (not for secrets). */
export function mulberry32(seed: number): Rand {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** FNV-1a: turns any seed text into a 32-bit number. */
export function hashSeed(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}
/** Random numbers in [0, 1) from the browser's secure generator, drawn 1,024 at a time. */
export function cryptoRand(): Rand {
  const buf = new Uint32Array(1024);
  let i = buf.length;
  return () => { if (i >= buf.length) { crypto.getRandomValues(buf); i = 0; } return buf[i++] / 4294967296; };
}

const between = (r: Rand, lo: number, hi: number) => {
  const span = hi - lo + 1;
  // Two draws give 53 bits, for ranges wider than 32 bits.
  const x = span > 2 ** 32 ? (Math.floor(r() * 2 ** 21) * 2 ** 32 + Math.floor(r() * 2 ** 32)) / 2 ** 53 : r();
  return lo + Math.floor(x * span);
};
const pick = <T,>(r: Rand, list: readonly T[]) => list[Math.floor(r() * list.length)];
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const ascii = (s: string) => s.normalize('NFD').replace(/[^A-Za-z0-9]/g, '').toLowerCase();

/** What the fields of one record share: the person its name, email and username belong to. */
export interface RecordContext { person?: { first: string; last: string } }
export interface Field { path: string[]; optional: boolean; make: (r: Rand, index: number, ctx?: RecordContext) => unknown; line: number }
export type FieldList = { ok: true; fields: Field[] } | { ok: false; line: number; error: string };

export const TYPE_NAMES = ['fullName', 'firstName', 'lastName', 'email', 'username', 'phone', 'company', 'street', 'city', 'country', 'zip', 'url', 'ipv4',
  'color', 'uuid', 'int', 'float', 'bool', 'date', 'datetime', 'word', 'words', 'sentence', 'paragraph', 'oneOf', 'index', 'const', 'null'];
/** The most fields a list may have, and roughly the most text the records may add up to (10 MB). */
export const MAX_FIELDS = 200;
export const MAX_OUTPUT = 10 * 1024 * 1024;

const dayMs = 86_400_000;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
/** "2024-02-29" → that day. A year on its own is its first day, or its last when `end` is set. */
function parseDay(s: string, end = false): number | null {
  if (/^\d{4}$/.test(s)) return end ? Date.UTC(+s, 11, 31) : Date.UTC(+s, 0, 1);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  const t = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  return isoDay(t) === s ? t : null;
}
/** "-10-10", "1..5", "0 to 100" → [lo, hi]. */
function parseRange(s: string): [number, number] | null {
  const m = /^(-?\d+(?:\.\d+)?)\s*(?:\.\.|to|-|–)\s*(-?\d+(?:\.\d+)?)$/i.exec(s.trim());
  if (!m) return null;
  const a = Number(m[1]), b = Number(m[2]);
  return [Math.min(a, b), Math.max(a, b)];
}
/** A oneOf choice or const value: numbers, true, false and null keep their type; quotes are removed. */
function literal(s: string): unknown {
  const t = s.trim();
  if (/^-?\d+(\.\d+)?$/.test(t)) return Number(t);
  if (t === 'true' || t === 'false') return t === 'true';
  if (t === 'null') return null;
  const q = /^(["'])(.*)\1$/.exec(t);
  return q ? q[2] : t;
}

const words = (r: Rand, n: number) => Array.from({ length: n }, () => pick(r, WORDS)).join(' ');
const sentence = (r: Rand) => `${cap(words(r, between(r, 6, 12)))}.`;

type Maker = (r: Rand, i: number, ctx?: RecordContext) => unknown;
/** Builds the value maker for one type and its arguments, or returns an error message. */
function makerFor(type: string, args: string): Maker | string {
  // One person per record, so its name, email and username match ("Ada Lovelace", ada.lovelace@example.com).
  const person = (r: Rand, ctx: RecordContext = {}) => (ctx.person ??= { first: pick(r, FIRST), last: pick(r, LAST) });
  switch (type.toLowerCase()) {
    case 'fullname': case 'name': return (r, _i, ctx) => { const n = person(r, ctx); return `${n.first} ${n.last}`; };
    case 'firstname': return (r, _i, ctx) => person(r, ctx).first;
    case 'lastname': return (r, _i, ctx) => person(r, ctx).last;
    case 'email': return (r, _i, ctx) => { const n = person(r, ctx); const num = r() < 0.4 ? between(r, 1, 99) : ''; return `${ascii(n.first)}.${ascii(n.last)}${num}@${pick(r, ['example.com', 'example.org', 'example.net'])}`; };
    case 'username': return (r, _i, ctx) => `${ascii(person(r, ctx).first)}${pick(r, ['_', '.', ''])}${pick(r, WORDS)}${between(r, 1, 999)}`;
    case 'phone': return (r) => `+1 ${pick(r, ['212', '206', '303', '312', '415', '512', '617', '702'])}-555-01${String(between(r, 0, 99)).padStart(2, '0')}`;
    case 'company': return (r) => (r() < 0.5 ? `${pick(r, LAST)} ${pick(r, COMPANY_ENDS)}` : `${cap(pick(r, WORDS))} ${cap(pick(r, WORDS))} ${pick(r, COMPANY_ENDS)}`);
    case 'street': case 'address': return (r) => `${between(r, 1, 250)} ${pick(r, STREETS)} ${pick(r, STREET_TYPES)}`;
    case 'city': return (r) => pick(r, CITIES);
    case 'country': return (r) => pick(r, COUNTRIES);
    case 'zip': case 'postcode': return (r) => String(between(r, 10000, 99999));
    case 'url': return (r) => `https://${pick(r, ['example.com', 'example.org', 'example.net'])}/${pick(r, WORDS)}/${pick(r, WORDS)}-${between(r, 1, 999)}`;
    case 'ipv4': case 'ip': return (r) => `${pick(r, ['192.0.2', '198.51.100', '203.0.113'])}.${between(r, 1, 254)}`;
    case 'color': case 'colour': return (r) => `#${between(r, 0, 0xffffff).toString(16).padStart(6, '0')}`;
    case 'uuid': return (r) => {
      const b = Array.from({ length: 16 }, () => between(r, 0, 255));
      b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
      const h = b.map((x) => x.toString(16).padStart(2, '0')).join('');
      return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
    };
    case 'int': case 'integer': {
      const range = args ? parseRange(args) : [0, 100];
      if (!range || !range.every(Number.isSafeInteger)) return 'int needs whole numbers, like int 18-90';
      return (r) => between(r, range[0], range[1]);
    }
    case 'float': case 'number': case 'decimal': {
      // "1-100", "1 to 100" or "1-100 2": a range, then decimal places if given.
      const whole = args ? parseRange(args) : [0, 1];
      const m = /^(.*?)\s+(\d{1,2})$/.exec(args.trim());
      const range = whole ?? (m ? parseRange(m[1]) : null);
      if (!range) return 'float needs a range, like float 1-100 2 (2 decimal places)';
      const places = whole || !m ? 2 : Number(m[2]);
      return (r) => Number((range[0] + r() * (range[1] - range[0])).toFixed(places));
    }
    case 'bool': case 'boolean': {
      const p = args ? /^(\d{1,3})%$/.exec(args.trim()) : null;
      if (args && (!p || Number(p[1]) > 100)) return 'bool takes a chance of true, like bool 80%';
      const chance = p ? Number(p[1]) / 100 : 0.5;
      return (r) => r() < chance;
    }
    case 'date': case 'datetime': {
      const [a, b] = args ? args.split(/\s*\.\.\s*|\s+to\s+/) : ['2020-01-01', '2026-12-31'];
      const from = parseDay(a ?? ''), to = parseDay(b ?? '', true);
      if (from === null || to === null) return `${type} needs two dates, like ${type} 2020-01-01..2025-12-31 or ${type} 2020..2025`;
      const lo = Math.min(from, to), hi = Math.max(from, to);
      if (type.toLowerCase() === 'date') return (r) => isoDay(lo + between(r, 0, (hi - lo) / dayMs) * dayMs);
      return (r) => new Date(lo + between(r, 0, (hi - lo) / 1000 + 86_399) * 1000).toISOString().replace('.000Z', 'Z');
    }
    case 'word': return (r) => pick(r, WORDS);
    case 'words': {
      const range = args ? parseRange(args) ?? (/^\d+$/.test(args.trim()) ? [Number(args), Number(args)] : null) : [2, 4];
      if (!range) return 'words takes a count, like words 3 or words 2-5';
      return (r) => words(r, between(r, Math.min(range[0], 100), Math.min(range[1], 100)));
    }
    case 'sentence': return (r) => sentence(r);
    case 'paragraph': return (r) => Array.from({ length: between(r, 3, 5) }, () => sentence(r)).join(' ');
    case 'oneof': case 'enum': {
      const choices = args.split(/\s*[|,]\s*/).filter((c) => c !== '').map(literal);
      if (!choices.length) return 'oneOf needs choices, like oneOf new|paid|shipped';
      return (r) => pick(r, choices);
    }
    case 'index': case 'seq': case 'id': {
      const start = args ? Number(args) : 1;
      if (!Number.isSafeInteger(start)) return 'index takes a starting number, like index 100';
      return (_r, i) => start + i;
    }
    case 'const': case 'literal': return () => literal(args);
    case 'null': return () => null;
    default: return '';
  }
}

/**
 * Reads the field list, one field per line: "name: type arguments". A type ending in [n] or [min-max] makes
 * a list ("tags: word[1-3]"); a name ending in ? is left out of some records; dots in a name nest objects.
 */
export function parseFields(text: string): FieldList {
  const fields: Field[] = [];
  const lines = text.split(/\r?\n/);
  const paths = new Map<string, number>();
  for (let n = 0; n < lines.length; n++) {
    const raw = lines[n].trim();
    if (!raw || raw.startsWith('#') || raw.startsWith('//')) continue;
    const line = n + 1;
    const colon = raw.indexOf(':');
    if (colon <= 0) return { ok: false, line, error: 'Write each field as "name: type", for example "age: int 18-90"' };
    let key = raw.slice(0, colon).trim().replace(/^["']|["']$/g, '');
    const optional = key.endsWith('?');
    if (optional) key = key.slice(0, -1).trim();
    let spec = raw.slice(colon + 1).trim();
    if (!key) return { ok: false, line, error: 'The field name is missing' };
    if (!spec) return { ok: false, line, error: `Give "${key}" a type, for example "${key}: word"` };
    // A list: word[1-3], or int 1-6 [3] with the size at the end.
    let list: [number, number] | null = null;
    const tail = /\[(\d+)(?:\s*-\s*(\d+))?\]$/.exec(spec);
    const head = /^(\w+)\[(\d+)(?:\s*-\s*(\d+))?\]/.exec(spec);
    if (head) { list = [Number(head[2]), Number(head[3] ?? head[2])]; spec = `${head[1]}${spec.slice(head[0].length)}`; } else if (tail) {
      list = [Number(tail[1]), Number(tail[2] ?? tail[1])]; spec = spec.slice(0, tail.index).trim();
    }
    if (list && (list[0] > list[1] || list[1] > 100)) return { ok: false, line, error: 'A list can hold 0 to 100 items, like word[1-3]' };
    const sp = spec.search(/\s/);
    const type = sp === -1 ? spec : spec.slice(0, sp);
    const args = sp === -1 ? '' : spec.slice(sp + 1).trim();
    const make = makerFor(type, args);
    if (make === '') return { ok: false, line, error: `"${type}" is not a type here. Types: ${TYPE_NAMES.join(', ')}` };
    if (typeof make === 'string') return { ok: false, line, error: make };
    const path = key.split('.');
    // "a" and "a.b" cannot both be fields: a would be a value and a group of values at once.
    for (let i = 1; i <= path.length; i++) {
      const p = path.slice(0, i).join('.');
      const kind = i === path.length ? 1 : 2;
      const had = paths.get(p);
      if (had !== undefined && (had === 1 || kind === 1)) return { ok: false, line, error: `"${p}" is used twice. Give each field its own name.` };
      paths.set(p, kind);
    }
    const one = make;
    fields.push({
      path, optional, line,
      // Each item of a list is its own person ("friends: fullName[3]" gives three names).
      make: list ? (r, i) => Array.from({ length: between(r, list![0], list![1]) }, () => one(r, i, {})) : one,
    });
  }
  if (!fields.length) return { ok: false, line: 1, error: 'Add at least one field, for example "name: fullName"' };
  if (fields.length > MAX_FIELDS) return { ok: false, line: fields[MAX_FIELDS].line, error: `Use at most ${MAX_FIELDS} fields` };
  return { ok: true, fields };
}

/**
 * `count` records from the fields. Optional fields are left out of about a third of the records.
 * With `maxChars`, it stops early once the records written as JSON pass that many characters.
 */
export function mockRecords(fields: Field[], count: number, r: Rand, maxChars = Infinity): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  let size = 0;
  for (let i = 0; i < count && size < maxChars; i++) {
    const rec: Record<string, unknown> = {};
    const ctx: RecordContext = {};
    for (const f of fields) {
      // Every field draws the same numbers whether or not it is kept, so a seed gives the same data either way.
      const keep = !f.optional || r() >= 1 / 3;
      const v = f.make(r, i, ctx);
      if (!keep) continue;
      let obj = rec;
      for (const k of f.path.slice(0, -1)) {
        if (!Object.prototype.hasOwnProperty.call(obj, k)) setKey(obj, k, {});
        obj = obj[k] as Record<string, unknown>;
      }
      setKey(obj, f.path[f.path.length - 1], v);
    }
    out.push(rec);
    if (maxChars !== Infinity) size += JSON.stringify(rec).length;
  }
  return out;
}
