// Helpers for the data-json batch: reading JSON with exact error positions, escaping and unescaping strings,
// flattening and unflattening, and a structural diff. Pure functions, unit tested in tests/unit/data-json.test.ts.
import { jsonErrorPosition } from '../../text';

export const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);

/** "Line 3, column 8" for an offset in a text (both counted from 1). */
export function lineCol(text: string, offset: number): { line: number; col: number } {
  let line = 1, start = 0;
  for (let i = text.indexOf('\n'); i !== -1 && i < offset; i = text.indexOf('\n', i + 1)) { line++; start = i + 1; }
  return { line, col: offset - start + 1 };
}

// ---------- reading JSON ----------

export interface LossyNumbers { count: number; examples: [written: string, becomes: string][] }
export type JsonRead = { ok: true; value: unknown; lossy: LossyNumbers } | { ok: false; error: string };

/** Significant digits of a number as written: "-0.00120e5" → "12". */
function digitsOf(token: string): string {
  const mant = token.replace(/^-/, '').replace(/[eE].*$/, '').replace('.', '');
  return mant.replace(/^0+/, '').replace(/0+$/, '');
}

/** True when JavaScript keeps the number exactly as written (up to trailing zeros). */
export function keepsNumber(token: string): boolean {
  const n = Number(token);
  if (!Number.isFinite(n)) return false;
  if (/^-?\d+$/.test(token)) return token.replace(/^-/, '').length <= 15 || BigInt(n) === BigInt(token);
  const d = digitsOf(token);
  if (d.length <= 15) return n !== 0 || d === '';
  return digitsOf(n.toPrecision(Math.min(d.length, 100))) === d;
}

/** Finds numbers in JSON text that JavaScript cannot hold exactly (long IDs, very precise decimals). */
export function lossyNumbers(text: string): LossyNumbers {
  const out: LossyNumbers = { count: 0, examples: [] };
  const n = text.length;
  for (let i = 0; i < n; i++) {
    const c = text.charCodeAt(i);
    if (c === 34) { // skip a string
      for (i++; i < n; i++) { const d = text.charCodeAt(i); if (d === 92) i++; else if (d === 34) break; }
      continue;
    }
    if (c === 45 || (c >= 48 && c <= 57)) {
      let j = i + 1, exp = false;
      while (j < n) {
        const d = text.charCodeAt(j);
        if ((d >= 48 && d <= 57) || d === 46 || d === 43 || d === 45) j++; else if (d === 101 || d === 69) { exp = true; j++; } else break;
      }
      // Most numbers are short and exact: only long ones, and exponents (1e400 overflows), are worth checking.
      if (j - i > 15 || exp) {
        const token = text.slice(i, j);
        if (!keepsNumber(token)) {
          out.count++;
          if (out.examples.length < 3) out.examples.push([token, JSON.stringify(Number(token))]);
        }
      }
      i = j - 1;
    }
  }
  return out;
}

/** Parses JSON (a leading BOM is fine). Errors say where: "Line 3, column 8: A value is missing here". */
export function readJson(text: string): JsonRead {
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  try {
    const value = JSON.parse(src);
    return { ok: true, value, lossy: lossyNumbers(src) };
  } catch (e) {
    return { ok: false, error: jsonErrorPosition(src, e) };
  }
}

/**
 * JSON Lines (one JSON value per line, as logs and exports often are) read as an array, or null when the text
 * is not JSON Lines. A bad line is reported with its own line number.
 */
export function readJsonLines(text: string): { ok: true; value: unknown[]; lossy: LossyNumbers } | { ok: false; error: string } | null {
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const lines = src.split('\n');
  const first = lines.findIndex((l) => l.trim() !== '');
  if (first === -1 || lines.length - first < 2) return null;
  const value: unknown[] = [];
  for (let n = first; n < lines.length; n++) {
    const line = lines[n].replace(/\r$/, '');
    if (!line.trim()) continue;
    try { value.push(JSON.parse(line)); } catch (e) {
      // The first line must be a whole value on its own, or this is ordinary JSON with a mistake in it.
      if (n === first) return null;
      return { ok: false, error: jsonErrorPosition(line, e).replace(/^Line 1,/, `Line ${n + 1},`) };
    }
  }
  return value.length > 1 ? { ok: true, value, lossy: lossyNumbers(src) } : null;
}

/** A warning for numbers that change when read, or undefined when every number is kept. */
export function lossyNote(l: LossyNumbers): { tone: 'warning'; title: string; text: string } | undefined {
  if (!l.count) return undefined;
  const [w, b] = l.examples[0];
  const more = l.count > 1 ? ` (${l.count.toLocaleString('en-US')} numbers in all)` : '';
  return {
    tone: 'warning', title: l.count === 1 ? 'A number lost precision' : 'Some numbers lost precision',
    text: `JavaScript keeps about 16 significant digits, so ${w} became ${b}${more}. Put long IDs in quotes to keep them exact.`,
  };
}

/**
 * Compact JSON for a table cell, shortened to `max` characters. It stops writing once it has enough, so a cell
 * for a huge (or very deeply nested) value costs no more than a cell for a small one.
 */
export function preview(v: unknown, max = 200): string {
  if (v === undefined) return '';
  let out = '';
  const write = (x: unknown): boolean => {
    if (out.length > max) return false;
    if (Array.isArray(x)) {
      out += '[';
      for (let i = 0; i < x.length; i++) { if (i) out += ','; if (!write(x[i])) return false; }
      out += ']';
    } else if (isObject(x)) {
      out += '{';
      let first = true;
      for (const k in x) {
        if (!Object.prototype.hasOwnProperty.call(x, k)) continue;
        out += `${first ? '' : ','}${JSON.stringify(k.length > max ? k.slice(0, max) : k)}:`;
        first = false;
        if (out.length > max || !write(x[k])) return false;
      }
      out += '}';
    } else out += typeof x === 'string' && x.length > max ? JSON.stringify(x.slice(0, max)) : JSON.stringify(x) ?? 'null';
    return out.length <= max;
  };
  write(v);
  return out.length > max ? `${out.slice(0, max - 1)}…` : out;
}

// ---------- paths ----------

const IDENT = /^[A-Za-z_$][\w$]*$/;
/** A key as a path step: .name, or ['odd key'] with quotes and control characters escaped. */
export function keyStep(key: string): string {
  if (IDENT.test(key)) return `.${key}`;
  const inner = JSON.stringify(key).slice(1, -1).replace(/\\"/g, '"').replace(/'/g, "\\'");
  return `['${inner}']`;
}
export const pathOf = (steps: (string | number)[]) => `$${steps.map((s) => (typeof s === 'number' ? `[${s}]` : keyStep(s))).join('')}`;

// ---------- escape and unescape ----------

export interface EscapeOptions { quotes: boolean; ascii: boolean; slash: boolean }

/** Text → a JSON string literal. U+2028 and U+2029 are always escaped, so the result is safe in JavaScript too. */
export function jsonEscape(s: string, o: EscapeOptions): string {
  let out = JSON.stringify(s).replace(/[\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16)}`);
  if (o.ascii) out = out.replace(/[^\x00-\x7f]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
  if (o.slash) out = out.replace(/\//g, '\\/');
  return o.quotes ? out : out.slice(1, -1);
}

export type Unescaped =
  | { ok: true; text: string; quoted: boolean; lone: number }
  | { ok: false; error: string; line: number; col: number };

const SIMPLE: Record<string, string> = { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' };

/** A JSON string literal (with or without its quotes) → text. Bad escapes are reported with their line and column. */
export function jsonUnescape(input: string): Unescaped {
  const trimmed = input.trim();
  const quoted = trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"') && !/(^|[^\\])(\\\\)*\\"$/.test(trimmed.slice(1));
  let start: number, end: number;
  if (quoted) { start = input.indexOf('"') + 1; end = input.lastIndexOf('"'); } else {
    // Line breaks around a pasted value are not part of it.
    start = input.length - input.replace(/^[\r\n]+/, '').length;
    end = input.replace(/[\r\n]+$/, '').length;
  }
  const fail = (offset: number, error: string): Unescaped => ({ ok: false, error, ...lineCol(input, offset) });
  const parts: string[] = [];
  let from = start;
  for (let i = start; i < end; i++) {
    const c = input[i];
    if (c === '"' && quoted) return fail(i, 'A quote inside the string must be escaped as \\"');
    if (c !== '\\') continue;
    parts.push(input.slice(from, i));
    const e = input[i + 1];
    if (i + 1 >= end) return fail(i, 'The text ends with a lone backslash. Use \\\\ for a backslash.');
    if (e in SIMPLE) { parts.push(SIMPLE[e]); i++; } else if (e === 'u') {
      const hex = input.slice(i + 2, i + 6);
      if (i + 6 > end || !/^[0-9a-fA-F]{4}$/.test(hex)) return fail(i, '\\u must be followed by 4 hex digits, like \\u00e9');
      parts.push(String.fromCharCode(parseInt(hex, 16)));
      i += 5;
    } else {
      const shown = e === '\n' ? 'a line break' : e === "'" ? "\\'" : `\\${e}`;
      return fail(i, `${shown} is not a JSON escape. JSON allows \\" \\\\ \\/ \\b \\f \\n \\r \\t and \\uXXXX.`);
    }
    from = i + 1;
  }
  parts.push(input.slice(from, end));
  let text = parts.join('');
  // Half of a surrogate pair on its own is not a character: show it as U+FFFD.
  let lone = 0;
  text = text.replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, () => { lone++; return '\ufffd'; });
  return { ok: true, text, quoted, lone };
}

// ---------- flatten and unflatten ----------

export interface FlattenOptions { sep: string; brackets: boolean; arrays: boolean; maxChars?: number }
/** Thrown when flat keys would add up to more text than a page can hold (only very deep JSON does this). */
export class TooLong extends Error {}
export interface Flattened { entries: [string, unknown][]; depth: number; clashes: string[]; withSep: string[] }

/**
 * Nested JSON → one level of path keys, in document order. Empty objects and arrays are kept as values.
 * A top level that is not an object (or an array, when arrays are flattened) gives no entries.
 */
export function flattenJson(value: unknown, o: FlattenOptions): Flattened {
  const entries: [string, unknown][] = [];
  const seen = new Set<string>();
  const clashes: string[] = [], withSep: string[] = [];
  let depth = 0, chars = 0;
  const maxChars = o.maxChars ?? 50_000_000;
  const step = (path: string | null, key: string | number) => {
    if (typeof key === 'number') return o.brackets ? `${path ?? ''}[${key}]` : path === null ? String(key) : `${path}${o.sep}${key}`;
    if (o.sep && key.includes(o.sep) && withSep.length < 5 && !withSep.includes(key)) withSep.push(key);
    return path === null ? key : `${path}${o.sep}${key}`;
  };
  // An explicit stack, so very deep JSON cannot overflow the call stack. Children go on in reverse to come off in order.
  const stack: [unknown, string | null, number][] = [[value, null, 0]];
  while (stack.length) {
    const [v, path, d] = stack.pop()!;
    const expand = v !== null && typeof v === 'object' && (o.arrays || !Array.isArray(v));
    const kids: [string | number, unknown][] = !expand ? [] : Array.isArray(v) ? v.map((x, i) => [i, x]) : Object.entries(v as object);
    if (path === null && !expand) continue;
    if (path !== null && !kids.length) {
      if (seen.has(path)) { if (clashes.length < 5) clashes.push(path); continue; }
      seen.add(path); entries.push([path, v]); depth = Math.max(depth, d);
      // Each key repeats its parents' path, so deep JSON can make far more key text than it has itself.
      chars += path.length;
      if (chars > maxChars) throw new TooLong(`The keys pass ${maxChars} characters`);
      continue;
    }
    for (let k = kids.length - 1; k >= 0; k--) stack.push([kids[k][1], step(path, kids[k][0]), d + 1]);
  }
  return { entries, depth, clashes, withSep };
}

/** Writes flat entries as a JSON object, keeping their order exactly (JavaScript objects move number-like keys first). */
export function entriesToJson(entries: [string, unknown][], indent = 2): string {
  if (!entries.length) return '{}';
  const pad = ' '.repeat(indent);
  return `{\n${entries.map(([k, v]) => `${pad}${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n')}\n}`;
}

type Seg = { key: string; index: boolean };
const INDEX = /^(0|[1-9]\d{0,8})$/;

/** Splits "a.b[0].c" into steps; [n] and ['key'] work with any separator. */
export function splitPath(key: string, sep: string): Seg[] {
  const segs: Seg[] = [];
  let cur = '', afterBracket = false;
  const push = () => { segs.push({ key: cur, index: false }); cur = ''; };
  for (let i = 0; i < key.length;) {
    if (sep && key.startsWith(sep, i)) {
      if (!afterBracket) push();
      afterBracket = false; i += sep.length; continue;
    }
    if (key[i] === '[') {
      const m = /^\[(?:(\d+)|'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)")\]/.exec(key.slice(i, i + 4096));
      if (m) {
        if (cur !== '') push();
        if (m[1] !== undefined) segs.push({ key: String(Number(m[1])), index: true });
        else segs.push({ key: (m[2] ?? m[3]).replace(/\\(.)/g, '$1'), index: false });
        afterBracket = true; i += m[0].length; continue;
      }
    }
    afterBracket = false; cur += key[i]; i++;
  }
  if (!afterBracket || cur !== '') push();
  return segs;
}

type Tree = { kind: 'tree'; map: Map<string, Tree | Leaf>; index: boolean } | Leaf;
type Leaf = { kind: 'leaf'; value: unknown };
const tree = (): Extract<Tree, { kind: 'tree' }> => ({ kind: 'tree', map: new Map(), index: false });

/** Sets a key on a plain object safely, even "__proto__". */
export function setKey(obj: Record<string, unknown>, key: string, value: unknown) {
  Object.defineProperty(obj, key, { value, enumerable: true, writable: true, configurable: true });
}

export interface Unflattened { value: unknown; conflicts: string[]; gaps: number; keys: number }

/** Flat path keys → nested JSON. Number steps become arrays when every key at that level is an index. */
export function unflattenJson(flat: Record<string, unknown>, o: { sep: string; arrays: boolean }): Unflattened {
  const root = tree();
  const conflicts: string[] = [];
  let keys = 0, gaps = 0;
  const insert = (node: Extract<Tree, { kind: 'tree' }>, segs: Seg[], value: unknown, label: string) => {
    let cur = node;
    for (let s = 0; s < segs.length; s++) {
      const { key, index } = segs[s];
      if (index) cur.index = true;
      const last = s === segs.length - 1;
      const existing = cur.map.get(key);
      if (last) {
        const nested = value !== null && typeof value === 'object' && Object.keys(value as object).length > 0;
        if (nested) {
          let t = existing;
          if (!t) { t = tree(); cur.map.set(key, t); } else if (t.kind === 'leaf') { conflicts.push(label); return; }
          for (const [k, v] of Object.entries(value as object)) insert(t, [{ key: k, index: Array.isArray(value) }], v, `${label}${o.sep}${k}`);
          return;
        }
        if (existing) {
          // An empty {} or [] adds nothing to a branch that already has keys.
          const empty = value !== null && typeof value === 'object';
          if (!(existing.kind === 'tree' && empty)) conflicts.push(label);
          return;
        }
        cur.map.set(key, { kind: 'leaf', value });
        return;
      }
      if (!existing) { const t = tree(); cur.map.set(key, t); cur = t; } else if (existing.kind === 'leaf') {
        // {"a": {}} then "a.b": the empty object grows; anything else already has a value.
        const v = existing.value;
        if (v !== null && typeof v === 'object' && !Object.keys(v).length) { const t = tree(); cur.map.set(key, t); cur = t; } else { conflicts.push(label); return; }
      } else cur = existing;
    }
  };
  for (const [k, v] of Object.entries(flat)) { keys++; insert(root, splitPath(k, o.sep), v, k); }
  const build = (n: Tree): unknown => {
    if (n.kind === 'leaf') return n.value;
    const ks = [...n.map.keys()];
    const asArray = n.map.size > 0 && (o.arrays || n.index) && ks.every((k) => INDEX.test(k));
    if (asArray) {
      let max = 0;
      for (const k of ks) max = Math.max(max, Number(k));
      if (max < n.map.size + 10_000) {
        const arr: unknown[] = new Array(max + 1).fill(null);
        gaps += max + 1 - n.map.size;
        for (const [k, v] of n.map) arr[Number(k)] = build(v);
        return arr;
      }
    }
    const obj: Record<string, unknown> = {};
    for (const [k, v] of n.map) setKey(obj, k, build(v));
    return obj;
  };
  return { value: build(root), conflicts, gaps, keys };
}

// ---------- diff ----------

export type DiffKind = 'Added' | 'Removed' | 'Changed';
export interface DiffRow { kind: DiffKind; path: string; before?: unknown; after?: unknown }
export interface DiffResult { rows: DiffRow[]; added: number; removed: number; changed: number }

/** JSON with object keys sorted (and array items too, when order does not matter): equal data gives equal text. */
export function canonical(v: unknown, sortArrays = false): string {
  if (Array.isArray(v)) {
    const items = v.map((x) => canonical(x, sortArrays));
    if (sortArrays) items.sort();
    return `[${items.join(',')}]`;
  }
  if (isObject(v)) return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k], sortArrays)}`).join(',')}}`;
  return JSON.stringify(v) ?? 'null';
}

/** Two independent 32-bit hashes of a text (FNV-1a and a multiply-xorshift), with its length: 64 bits and more. */
function hash64(s: string): string {
  let a = 0x811c9dc5, b = 0x9747b28c;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x5bd1e995); b ^= b >>> 15;
  }
  return `${s.length.toString(36)}.${(a >>> 0).toString(36)}.${(b >>> 0).toString(36)}`;
}

/**
 * A fingerprinter: short text that is equal for equal data (key order ignored, and array order too when
 * `sortArrays`). Each object and array is fingerprinted once, from its children's fingerprints, so comparing
 * nested data costs its size once, however deep it goes; canonical() would rebuild every level's text again.
 */
export function fingerprinter(sortArrays = false): (v: unknown) => string {
  const memo = new WeakMap<object, string>();
  const fp = (v: unknown): string => {
    if (v === null || typeof v !== 'object') {
      const s = JSON.stringify(v) ?? 'null';
      return s.length <= 48 ? s : `#${hash64(s)}`;
    }
    const known = memo.get(v);
    if (known !== undefined) return known;
    let body: string;
    if (Array.isArray(v)) {
      const items = v.map(fp);
      if (sortArrays) items.sort();
      body = `[${items.join(',')}]`;
    } else body = `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${fp((v as Record<string, unknown>)[k])}`).join(',')}}`;
    if (body.length <= 48) return body; // small: as quick to build again as to look up
    const out = `${body[0]}${hash64(body)}`;
    memo.set(v, out);
    return out;
  };
  return fp;
}

/** Longest common subsequence of two key lists, as pairs of matching positions. Null when too large to do quickly. */
function lcsPairs(a: string[], b: string[], limit = 2_000_000): [number, number][] | null {
  const n = a.length, m = b.length;
  if (n * m > limit) return null;
  const w = m + 1;
  const t = new Uint32Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) t[i * w + j] = a[i] === b[j] ? t[(i + 1) * w + j + 1] + 1 : Math.max(t[(i + 1) * w + j], t[i * w + j + 1]);
  const pairs: [number, number][] = [];
  for (let i = 0, j = 0; i < n && j < m;) {
    if (a[i] === b[j]) { pairs.push([i, j]); i++; j++; } else if (t[(i + 1) * w + j] >= t[i * w + j + 1]) i++; else j++;
  }
  return pairs;
}

/**
 * A structural comparison: object key order never matters, array order matters unless `ignoreOrder`.
 * Rows stop at `limit`, but the counts include every difference.
 */
export function jsonDiff(a: unknown, b: unknown, o: { ignoreOrder: boolean; limit?: number; lineUp?: number }): DiffResult {
  const res: DiffResult = { rows: [], added: 0, removed: 0, changed: 0 };
  const limit = o.limit ?? 10_000;
  // Lining arrays up costs their lengths multiplied: share out 20 million steps over the whole diff, so many long
  // arrays that all changed cannot freeze the page. Past that, items are compared position by position.
  let lineUp = o.lineUp ?? 20_000_000;
  const fp = fingerprinter(o.ignoreOrder);
  // Paths stop at 10 million characters in all, which only differences deep inside very nested JSON reach.
  let pathChars = 0;
  const add = (kind: DiffKind, steps: (string | number)[], before?: unknown, after?: unknown) => {
    if (kind === 'Added') res.added++; else if (kind === 'Removed') res.removed++; else res.changed++;
    if (res.rows.length < limit && pathChars < 10_000_000) {
      const path = pathOf(steps);
      pathChars += path.length;
      res.rows.push({ kind, path, before, after });
    }
  };
  const walk = (x: unknown, y: unknown, steps: (string | number)[]) => {
    if (isObject(x) && isObject(y)) {
      for (const k of Object.keys(x)) {
        if (Object.prototype.hasOwnProperty.call(y, k)) walk(x[k], y[k], [...steps, k]);
        else add('Removed', [...steps, k], x[k]);
      }
      for (const k of Object.keys(y)) if (!Object.prototype.hasOwnProperty.call(x, k)) add('Added', [...steps, k], undefined, y[k]);
      return;
    }
    if (Array.isArray(x) && Array.isArray(y)) { walkArrays(x, y, steps); return; }
    if (x !== y) add('Changed', steps, x, y);
  };
  const walkArrays = (x: unknown[], y: unknown[], steps: (string | number)[]) => {
    const kx = x.map(fp), ky = y.map(fp);
    if (o.ignoreOrder) {
      // Match equal items wherever they are; what is left over was removed or added.
      const pool = new Map<string, number[]>();
      ky.forEach((k, j) => { const l = pool.get(k); if (l) l.push(j); else pool.set(k, [j]); });
      const used = new Set<number>();
      x.forEach((v, i) => { const l = pool.get(kx[i]); if (l?.length) used.add(l.shift()!); else add('Removed', [...steps, i], v); });
      y.forEach((v, j) => { if (!used.has(j)) add('Added', [...steps, j], undefined, v); });
      return;
    }
    // Skip the common start and end, then line up the middle by its longest common run.
    let s = 0;
    while (s < x.length && s < y.length && kx[s] === ky[s]) s++;
    let ex = x.length, ey = y.length;
    while (ex > s && ey > s && kx[ex - 1] === ky[ey - 1]) { ex--; ey--; }
    const mx = kx.slice(s, ex), my = ky.slice(s, ey);
    let pairs: [number, number][] = [];
    const cost = mx.length * my.length;
    if (cost && cost <= lineUp) {
      // With nothing in common there is nothing to line up.
      const inX = new Set(mx);
      if (my.some((k) => inX.has(k))) { lineUp -= cost; pairs = lcsPairs(mx, my) ?? []; }
    }
    let i = s, j = s;
    const flush = (toI: number, toJ: number) => {
      // Removed and added items side by side are one item that changed: compare them in depth.
      const dels = toI - i, ins = toJ - j, both = Math.min(dels, ins);
      for (let k = 0; k < both; k++) walk(x[i + k], y[j + k], [...steps, j + k]);
      for (let k = both; k < dels; k++) add('Removed', [...steps, i + k], x[i + k]);
      for (let k = both; k < ins; k++) add('Added', [...steps, j + k], undefined, y[j + k]);
      i = toI; j = toJ;
    };
    for (const [pi, pj] of pairs) { flush(s + pi, s + pj); i++; j++; }
    flush(ex, ey);
  };
  walk(a, b, []);
  return res;
}
