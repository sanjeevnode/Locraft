// Reads the shape of sample JSON (which types appear where, which keys every object has, string formats)
// and writes it out as a JSON Schema (draft 2020-12) or as TypeScript types. Pure functions, unit tested.
import { isObject, setKey } from './data-json';

export const FORMATS = ['uuid', 'date-time', 'date', 'email', 'uri'] as const;
export type Format = (typeof FORMATS)[number];

const DAY = '\\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\\d|3[01])';
const FORMAT_TESTS: Record<Format, RegExp> = {
  uuid: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
  // RFC 3339: a date, T, a time and a time zone (Z or ±hh:mm).
  'date-time': new RegExp(`^${DAY}[Tt](?:[01]\\d|2[0-3]):[0-5]\\d:(?:[0-5]\\d|60)(?:\\.\\d+)?(?:[Zz]|[+-](?:[01]\\d|2[0-3]):[0-5]\\d)$`),
  date: new RegExp(`^${DAY}$`),
  email: /^[^\s@"(),:;<>[\\\]]+@[^\s@"(),:;<>[\\\]]+\.[A-Za-z]{2,}$/,
  uri: /^(?:[a-z][a-z\d+.-]*:\/\/[^\s/?#]+[^\s]*|(?:mailto|urn|tel):[^\s]+)$/i,
};
/** The format a string has, if any (uuid, date-time, date, email, uri). */
export function formatOf(s: string): Format | null {
  if (s.length > 2048) return null;
  for (const f of FORMATS) if (FORMAT_TESTS[f].test(s)) return f;
  return null;
}

export interface Shape {
  /** Values seen at this place (for an object key: the objects that had the key). */
  seen: number;
  nulls: number; bools: number; ints: number; nums: number; strs: number; arrays: number; objects: number;
  /** How many strings had each format. */
  formats: Partial<Record<Format, number>>;
  /** Every array item seen here, merged into one shape. */
  items: Shape | null;
  /** Keys of the objects seen here, in the order they first appeared. */
  props: Map<string, Shape>;
}

export const emptyShape = (): Shape => ({ seen: 0, nulls: 0, bools: 0, ints: 0, nums: 0, strs: 0, arrays: 0, objects: 0, formats: {}, items: null, props: new Map() });

export class TooDeep extends Error {}
export const MAX_DEPTH = 400;

/** Adds one sample value to a shape. */
export function addSample(shape: Shape, v: unknown, depth = 0): Shape {
  if (depth > MAX_DEPTH) throw new TooDeep(`More than ${MAX_DEPTH} levels deep`);
  shape.seen++;
  if (v === null) shape.nulls++;
  else if (typeof v === 'boolean') shape.bools++;
  else if (typeof v === 'number') { if (Number.isInteger(v)) shape.ints++; else shape.nums++; } else if (typeof v === 'string') {
    shape.strs++;
    const f = formatOf(v);
    if (f) shape.formats[f] = (shape.formats[f] ?? 0) + 1;
  } else if (Array.isArray(v)) {
    shape.arrays++;
    if (v.length) { shape.items ??= emptyShape(); for (const x of v) addSample(shape.items, x, depth + 1); }
  } else if (isObject(v)) {
    shape.objects++;
    for (const [k, x] of Object.entries(v)) {
      let p = shape.props.get(k);
      if (!p) { p = emptyShape(); shape.props.set(k, p); }
      addSample(p, x, depth + 1);
    }
  }
  return shape;
}
export const shapeOf = (v: unknown) => addSample(emptyShape(), v);

/** The format every string at this place has, or null. */
const commonFormat = (s: Shape): Format | null => FORMATS.find((f) => s.strs > 0 && s.formats[f] === s.strs) ?? null;

// ---------- JSON Schema ----------

export interface SchemaOptions { title: string; formats: boolean; required: boolean; additional: boolean }

function schemaNode(s: Shape, o: SchemaOptions, count: { props: number; required: number }): Record<string, unknown> {
  const types: string[] = [];
  if (s.objects) types.push('object');
  if (s.arrays) types.push('array');
  if (s.strs) types.push('string');
  if (s.nums) types.push('number'); else if (s.ints) types.push('integer');
  if (s.bools) types.push('boolean');
  if (s.nulls) types.push('null');
  const out: Record<string, unknown> = {};
  // Nothing seen here (the items of empty arrays): {} allows any value.
  if (types.length) out.type = types.length === 1 ? types[0] : types;
  const f = o.formats ? commonFormat(s) : null;
  if (f) out.format = f;
  if (s.objects) {
    const props: Record<string, unknown> = {};
    const required: string[] = [];
    for (const [k, p] of s.props) {
      setKey(props, k, schemaNode(p, o, count));
      count.props++;
      if (p.seen === s.objects) required.push(k);
    }
    if (s.props.size) out.properties = props;
    if (o.required && required.length) { out.required = required; count.required += required.length; }
    if (!o.additional) out.additionalProperties = false;
  }
  if (s.items) out.items = schemaNode(s.items, o, count);
  return out;
}

/** A draft 2020-12 schema that the sample is valid against. */
export function toJsonSchema(shape: Shape, o: SchemaOptions): { schema: Record<string, unknown>; props: number; required: number } {
  const count = { props: 0, required: 0 };
  const head: Record<string, unknown> = { $schema: 'https://json-schema.org/draft/2020-12/schema' };
  if (o.title.trim()) head.title = o.title.trim();
  return { schema: { ...head, ...schemaNode(shape, o, count) }, ...count };
}

// ---------- TypeScript ----------

export interface TsOptions { root: string; kind: 'interface' | 'type'; exported: boolean }

// Names that would hide a built-in type if a JSON key used them.
const RESERVED = new Set(['Array', 'Boolean', 'Date', 'Error', 'Function', 'Map', 'Math', 'Number', 'Object', 'Promise', 'Record', 'RegExp', 'Set', 'String', 'Symbol',
  'JSON', 'Partial', 'Required', 'Readonly', 'Pick', 'Omit', 'Exclude', 'Extract', 'Element', 'Node', 'Event', 'Response', 'Request', 'Headers', 'Text',
  'Document', 'Window', 'Location', 'File', 'Blob', 'URL', 'Image', 'Response', 'Storage', 'Range', 'Selection', 'Option', 'Audio', 'Credential', 'Uppercase',
  'Lowercase', 'Capitalize', 'Awaited', 'BigInt', 'Iterator', 'Generator', 'Proxy', 'Reflect', 'Intl', 'Atomics', 'WeakMap', 'WeakSet', 'ArrayBuffer', 'DataView']);
// A name TypeScript accepts without quotes: x² or a-b need them, 名前 does not.
const IDENT = /^[\p{ID_Start}_$][\p{ID_Continue}$\u200c\u200d]*$/u;

/** "shipping_address" → "ShippingAddress"; "2fa" → "Type2fa". */
export function pascal(s: string): string {
  // Letters and decimal digits only, so the result is always a valid type name (x² → X).
  const words = s.replace(/([\p{Ll}\p{Nd}])(\p{Lu})/gu, '$1 $2').split(/[^\p{L}\p{Nd}]+/u).filter(Boolean);
  const out = words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join('');
  return !out ? '' : /^\p{Nd}/u.test(out) ? `Type${out}` : out;
}

/** "categories" → "category", "addresses" → "address", "data" → "dataItem". */
export function singular(s: string): string {
  if (/[^aeiou]ies$/i.test(s)) return s.slice(0, -3) + 'y';
  if (/(?:x|ch|sh|ss|zz)es$/i.test(s)) return s.slice(0, -2);
  if (/[^su]s$/i.test(s) && !/(?:ss|us|is|ics)$/i.test(s)) return s.slice(0, -1);
  return `${s} item`;
}

const propName = (k: string) => (IDENT.test(k) ? k : JSON.stringify(k));

/** TypeScript interfaces (or type aliases) that the sample fits. Nested objects are named after their keys. */
export function toTypeScript(shape: Shape, o: TsOptions): { code: string; count: number } {
  const used = new Set<string>();
  const decls: ({ name: string; body: string } | null)[] = [];
  const byBody = new Map<string, string>();
  const exp = o.exported ? 'export ' : '';
  const rootName = pascal(o.root) || 'Root';

  const pickName = (hint: string, parent: string) => {
    const base = pascal(hint) || 'Item';
    const tries = [base, parent && !base.startsWith(parent) ? parent + base : '', `${base}Type`].filter(Boolean);
    for (const t of tries) if (!used.has(t) && !RESERVED.has(t)) return t;
    for (let n = 2; ; n++) if (!used.has(`${base}${n}`)) return `${base}${n}`;
  };

  const objectType = (s: Shape, hint: string, parent: string, fixed?: string): string => {
    if (!s.props.size) return 'Record<string, unknown>';
    const name = fixed ?? pickName(hint, parent);
    used.add(name);
    const slot = decls.length;
    decls.push(null); // keeps the declaration where it was first met: parents before children
    const lines = [...s.props].map(([k, p]) => `  ${propName(k)}${p.seen < s.objects ? '?' : ''}: ${typeOf(p, k, name)};`);
    const body = lines.join('\n');
    // The same shape met again (a billing and a shipping address) reuses the first type.
    const same = byBody.get(body);
    if (same && !fixed) { used.delete(name); return same; }
    decls[slot] = { name, body };
    if (!byBody.has(body)) byBody.set(body, name);
    return name;
  };

  function typeOf(s: Shape, hint: string, parent: string, fixed?: string): string {
    const parts: string[] = [];
    if (s.objects) parts.push(objectType(s, hint, parent, fixed));
    if (s.arrays) {
      const items = s.items;
      const t = items ? typeOf(items, singular(hint), parent) : 'unknown';
      parts.push(t.includes(' | ') ? `(${t})[]` : `${t}[]`);
    }
    if (s.strs) parts.push('string');
    if (s.ints || s.nums) parts.push('number');
    if (s.bools) parts.push('boolean');
    if (s.nulls) parts.push('null');
    return parts.length ? parts.join(' | ') : 'unknown';
  }

  // The root is an interface when it is only ever an object; anything else is a type alias.
  const onlyObject = shape.objects > 0 && shape.objects === shape.seen && shape.props.size > 0;
  if (onlyObject) objectType(shape, rootName, '', rootName);
  else {
    used.add(rootName);
    decls.push(null);
    const t = typeOf(shape, rootName, rootName);
    decls[0] = { name: rootName, body: `= ${t};` };
  }
  const code = decls.filter((d): d is { name: string; body: string } => d !== null).map((d) => {
    if (d.body.startsWith('= ')) return `${exp}type ${d.name} ${d.body}`;
    return o.kind === 'interface' ? `${exp}interface ${d.name} {\n${d.body}\n}` : `${exp}type ${d.name} = {\n${d.body}\n};`;
  }).join('\n\n');
  return { code: `${code}\n`, count: decls.filter(Boolean).length };
}
