// Batch data-json: every helper against hand-checked or standard values (FNV-1a and mulberry32 test vectors,
// the JSONPath bookstore from Goessner's article and RFC 9535), round trips, edge cases and every engine end to end.
import { describe, expect, it } from 'vitest';
import * as yaml from 'js-yaml';
import { defaultOptions, type Options } from '@/engines/kit';
import type { TextResult } from '@/engines/text';
import { TEXT_ENGINES } from '@/engines/more/data-json';
import {
  canonical, entriesToJson, fingerprinter, flattenJson, jsonDiff, jsonEscape, jsonUnescape, keepsNumber, keyStep, lineCol, lossyNumbers, pathOf, preview,
  readJson, readJsonLines, splitPath, TooLong, unflattenJson,
} from '@/engines/more/lib/data-json';
import { formatOf, pascal, shapeOf, singular, toJsonSchema, toTypeScript, TooDeep } from '@/engines/more/lib/data-json-infer';
import { dateKind, fitName, jsonToSql, quoteIdent, quoteString, quoteTable, realDay, recordsIn, type SqlOptions } from '@/engines/more/lib/data-json-sql';
import { BUDGET, evaluate, parsePath, PathError, queryJson, TooMany } from '@/engines/more/lib/data-json-path';
import { cryptoRand, hashSeed, MAX_FIELDS, mockRecords, mulberry32, parseFields } from '@/engines/more/lib/data-json-mock';
import { minifyXml, tightTag, xmlParseError, XmlScanError } from '@/engines/more/lib/data-json-xml';
import { formatYaml, toYaml, yamlError, type FormatYamlOptions } from '@/engines/more/lib/data-json-yaml';

async function run(slug: string, input?: string, opts: Options = {}, second?: string): Promise<TextResult> {
  const engine = TEXT_ENGINES[slug]();
  return engine.run(input ?? engine.sample ?? '', { ...defaultOptions(engine), ...opts }, second ?? engine.sample2);
}
const stat = (r: TextResult, label: string) => r.stats?.find(([k]) => k === label)?.[1];

const STORE = {
  store: {
    book: [
      { category: 'reference', author: 'Nigel Rees', title: 'Sayings of the Century', price: 8.95 },
      { category: 'fiction', author: 'Evelyn Waugh', title: 'Sword of Honour', price: 12.99 },
      { category: 'fiction', author: 'Herman Melville', title: 'Moby Dick', isbn: '0-553-21311-3', price: 8.99 },
      { category: 'fiction', author: 'J. R. R. Tolkien', title: 'The Lord of the Rings', isbn: '0-395-19395-8', price: 22.99 },
    ],
    bicycle: { color: 'red', price: 19.95 },
  },
  expensive: 10,
};
const q = (expr: string, data: unknown = STORE) => queryJson(expr, data).matches;
const values = (expr: string, data: unknown = STORE) => q(expr, data).map((m) => m.value);

/** About 5 MB of JSON records. */
function bigRecords(n = 25_000) {
  return Array.from({ length: n }, (_, i) => ({
    id: i + 1, name: `Person ${i}`, email: `p${i}@example.com`, score: i % 7 === 0 ? null : (i * 37) % 1000 / 10,
    joined: `2024-0${(i % 9) + 1}-1${i % 10}T10:00:00Z`, tags: ['a', 'b', 'c'].slice(0, i % 4), address: { city: `City ${i % 50}`, zip: String(10000 + i) },
    notes: 'lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor',
  }));
}

describe('reading JSON', () => {
  it('parses JSON (a BOM is fine) and reports the line and column of mistakes', () => {
    expect(readJson('\ufeff{"a": [1, 2]}')).toMatchObject({ ok: true, value: { a: [1, 2] } });
    expect(readJson('{\n  "a": 1,\n}')).toEqual({ ok: false, error: 'Line 3, column 1: Trailing comma before "}"' });
    expect(readJson("{'a': 1}")).toEqual({ ok: false, error: 'Line 1, column 2: Keys must be in "double quotes"' });
    expect(readJson('')).toMatchObject({ ok: false });
    expect(lineCol('ab\ncd\nef', 7)).toEqual({ line: 3, col: 2 });
  });
  it('finds numbers JavaScript cannot keep exactly, and only those', () => {
    expect(keepsNumber('9007199254740992')).toBe(true);
    expect(keepsNumber('9007199254740993')).toBe(false);
    expect(keepsNumber('-123456789012345')).toBe(true);
    expect(keepsNumber('0.1')).toBe(true);
    expect(keepsNumber('1.50000000000000000000')).toBe(true);
    expect(keepsNumber('3.14159265358979323846')).toBe(false);
    expect(keepsNumber('1e400')).toBe(false);
    expect(keepsNumber('1e-400')).toBe(false);
    expect(keepsNumber('1.5e-10')).toBe(true);
    const l = lossyNumbers('{"id": 12345678901234567890, "ok": 123456789012345, "s": "12345678901234567890", "pi": 3.14159265358979323846, "e": 1e400, "x": "\\"1e400"}');
    expect(l.count).toBe(3);
    expect(l.examples[0]).toEqual(['12345678901234567890', '12345678901234567000']);
    expect(l.examples[2]).toEqual(['1e400', 'null']);
  });
  it('writes paths with dots for plain keys and brackets for the rest', () => {
    expect(pathOf(['store', 'book', 0, 'title'])).toBe('$.store.book[0].title');
    expect(pathOf(['first name', "it's", 'a\tb', '_ok$'])).toBe("$['first name']['it\\'s']['a\\tb']._ok$");
    expect(keyStep('')).toBe("['']");
    expect(pathOf([])).toBe('$');
    expect(preview('x'.repeat(300))).toHaveLength(200);
    expect(preview(undefined)).toBe('');
  });
});

describe('escape and unescape', () => {
  const plain = { quotes: true, ascii: false, slash: false };
  it('escapes quotes, backslashes and control characters as JSON requires', () => {
    expect(jsonEscape('He said "hi"\n\tC:\\x', plain)).toBe('"He said \\"hi\\"\\n\\tC:\\\\x"');
    expect(jsonEscape('\u0001\b\f\r', plain)).toBe('"\\u0001\\b\\f\\r"');
    expect(jsonEscape('a\u2028b\u2029', plain)).toBe('"a\\u2028b\\u2029"');
    expect(jsonEscape('', plain)).toBe('""');
    expect(jsonEscape('</script>', { ...plain, slash: true })).toBe('"<\\/script>"');
    expect(jsonEscape('say "hi"', { ...plain, quotes: false })).toBe('say \\"hi\\"');
  });
  it('can escape everything outside ASCII, emoji as surrogate pairs', () => {
    expect(jsonEscape('café ☕ 😀', { ...plain, ascii: true })).toBe('"caf\\u00e9 \\u2615 \\ud83d\\ude00"');
    expect(jsonEscape('café', plain)).toBe('"café"');
  });
  it('round-trips any text, lone surrogates included', () => {
    for (const s of ['', 'plain', 'quote " back \\ slash /', 'tab\tnew\nline\r', 'emoji 👍🏽 and 中文', '\u0000\u001f\u007f', '\ud800 lone', 'x'.repeat(10_000)]) {
      expect(JSON.parse(jsonEscape(s, plain))).toBe(s);
      expect(JSON.parse(jsonEscape(s, { ...plain, ascii: true, slash: true }))).toBe(s);
      const back = jsonUnescape(jsonEscape(s, plain));
      expect(back.ok && back.text).toBe(s.replace(/\ud800/, '\ufffd'));
    }
  });
  it('unescapes with or without the quotes', () => {
    expect(jsonUnescape('"a\\"b\\\\c\\/d\\b\\f\\n\\r\\t\\u00e9"')).toEqual({ ok: true, text: 'a"b\\c/d\b\f\n\r\té', quoted: true, lone: 0 });
    expect(jsonUnescape('line1\\nline2\n')).toEqual({ ok: true, text: 'line1\nline2', quoted: false, lone: 0 });
    expect(jsonUnescape('  "spaced"  ')).toMatchObject({ ok: true, text: 'spaced' });
    expect(jsonUnescape('""')).toMatchObject({ ok: true, text: '' });
    expect(jsonUnescape('\\ud83d\\ude00')).toMatchObject({ ok: true, text: '😀' });
    expect(jsonUnescape('say "hi" now')).toMatchObject({ ok: true, text: 'say "hi" now', quoted: false });
    // A closing quote that is itself escaped is not a closing quote.
    expect(jsonUnescape('"abc\\"')).toMatchObject({ ok: true, text: '"abc"', quoted: false });
  });
  it('replaces half a surrogate pair and counts it', () => {
    expect(jsonUnescape('a\\ud83db')).toEqual({ ok: true, text: 'a\ufffdb', quoted: false, lone: 1 });
    expect(jsonUnescape('\\ude00\\ud83d')).toMatchObject({ text: '\ufffd\ufffd', lone: 2 });
  });
  it('explains bad escapes with their line and column', () => {
    expect(jsonUnescape('"abc\\x"')).toMatchObject({ ok: false, line: 1, col: 5, error: expect.stringMatching(/^\\x is not a JSON escape/) });
    expect(jsonUnescape("it\\'s")).toMatchObject({ ok: false, col: 3, error: expect.stringMatching(/^\\' is not a JSON escape/) });
    expect(jsonUnescape('ok\n  \\q')).toMatchObject({ ok: false, line: 2, col: 3 });
    expect(jsonUnescape('\\u12')).toMatchObject({ ok: false, error: '\\u must be followed by 4 hex digits, like \\u00e9' });
    expect(jsonUnescape('\\u12zz')).toMatchObject({ ok: false, col: 1 });
    expect(jsonUnescape('abc\\')).toMatchObject({ ok: false, col: 4, error: expect.stringMatching(/lone backslash/) });
    expect(jsonUnescape('"a"b"')).toMatchObject({ ok: false, col: 3, error: 'A quote inside the string must be escaped as \\"' });
  });
});

describe('flatten and unflatten', () => {
  const nested = { user: { name: 'Ada', address: { city: 'London' }, roles: ['admin', 'editor'] }, active: true, empty: {}, none: [] };
  const dot = { sep: '.', brackets: false, arrays: true };
  it('flattens to dot paths in document order, keeping empty objects and arrays', () => {
    const f = flattenJson(nested, dot);
    expect(f.entries).toEqual([['user.name', 'Ada'], ['user.address.city', 'London'], ['user.roles.0', 'admin'], ['user.roles.1', 'editor'], ['active', true], ['empty', {}], ['none', []]]);
    expect(f.depth).toBe(3);
    expect(flattenJson(nested, { ...dot, brackets: true }).entries.slice(2, 4)).toEqual([['user.roles[0]', 'admin'], ['user.roles[1]', 'editor']]);
    expect(flattenJson(nested, { ...dot, sep: '/' }).entries[1][0]).toBe('user/address/city');
    expect(flattenJson(nested, { ...dot, arrays: false }).entries[2]).toEqual(['user.roles', ['admin', 'editor']]);
  });
  it('flattens a top-level array, and nothing for a single value', () => {
    expect(flattenJson([1, { x: 2 }], dot).entries).toEqual([['0', 1], ['1.x', 2]]);
    expect(flattenJson([1, { x: 2 }], { ...dot, brackets: true }).entries).toEqual([['[0]', 1], ['[1].x', 2]]);
    expect(flattenJson(42, dot).entries).toEqual([]);
    expect(flattenJson({}, dot).entries).toEqual([]);
  });
  it('reports clashing keys and keys that contain the separator', () => {
    const f = flattenJson({ 'a.b': 1, a: { b: 2 } }, dot);
    expect(f.entries).toEqual([['a.b', 1]]);
    expect(f.clashes).toEqual(['a.b']);
    expect(f.withSep).toEqual(['a.b']);
  });
  it('handles very deep nesting without running out of stack', () => {
    let deep: unknown = 'bottom';
    for (let i = 0; i < 20_000; i++) deep = { k: deep };
    const f = flattenJson(deep, dot);
    expect(f.entries).toHaveLength(1);
    expect(f.depth).toBe(20_000);
  });
  it('writes flat entries in their order, number-like keys included', () => {
    expect(entriesToJson([['2', 1], ['1', 'x']])).toBe('{\n  "2": 1,\n  "1": "x"\n}');
    expect(entriesToJson([])).toBe('{}');
  });
  it('splits paths on the separator and on [n] and [\'key\']', () => {
    const keys = (k: string, sep = '.') => splitPath(k, sep).map((s) => (s.index ? Number(s.key) : s.key));
    expect(keys('a.b.c')).toEqual(['a', 'b', 'c']);
    expect(keys('a[0].b')).toEqual(['a', 0, 'b']);
    expect(keys('[0].a')).toEqual([0, 'a']);
    expect(keys('a[0][1]')).toEqual(['a', 0, 1]);
    expect(keys("a['x.y'].b")).toEqual(['a', 'x.y', 'b']);
    expect(keys('a.[2]')).toEqual(['a', 2]);
    expect(keys('a..b')).toEqual(['a', '', 'b']);
    expect(keys('a__b__c', '__')).toEqual(['a', 'b', 'c']);
    expect(keys('')).toEqual(['']);
  });
  it('unflattens to nested objects and arrays', () => {
    const flat = Object.fromEntries(flattenJson(nested, dot).entries);
    expect(unflattenJson(flat, { sep: '.', arrays: true })).toEqual({ value: nested, conflicts: [], gaps: 0, keys: 7 });
    expect(unflattenJson({ 'a[0].b': 1, 'a[1].b': 2 }, { sep: '.', arrays: false }).value).toEqual({ a: [{ b: 1 }, { b: 2 }] });
    expect(unflattenJson({ 'a.0': 1 }, { sep: '.', arrays: false }).value).toEqual({ a: { 0: 1 } });
    expect(unflattenJson({ '0.a': 1, '1.a': 2 }, { sep: '.', arrays: true }).value).toEqual([{ a: 1 }, { a: 2 }]);
    expect(unflattenJson({ 'a/b': 1 }, { sep: '/', arrays: true }).value).toEqual({ a: { b: 1 } });
  });
  it('fills gaps in arrays with null, and keeps far-apart numbers as keys', () => {
    expect(unflattenJson({ 'a.0': 1, 'a.2': 3 }, { sep: '.', arrays: true })).toMatchObject({ value: { a: [1, null, 3] }, gaps: 1 });
    expect(unflattenJson({ 'a.0': 1, 'a.99999': 2 }, { sep: '.', arrays: true }).value).toEqual({ a: { 0: 1, 99999: 2 } });
  });
  it('merges nested values and reports keys that collide', () => {
    expect(unflattenJson({ a: { x: 1 }, 'a.y': 2 }, { sep: '.', arrays: true }).value).toEqual({ a: { x: 1, y: 2 } });
    expect(unflattenJson({ a: {}, 'a.y': 2 }, { sep: '.', arrays: true }).value).toEqual({ a: { y: 2 } });
    const c = unflattenJson({ a: 1, 'a.b': 2, 'c.d': 3, c: 4 }, { sep: '.', arrays: true });
    expect(c.value).toEqual({ a: 1, c: { d: 3 } });
    expect(c.conflicts).toEqual(['a.b', 'c']);
  });
  it('cannot be tricked into changing Object.prototype', () => {
    const u = unflattenJson(JSON.parse('{"__proto__.polluted": 1, "constructor.prototype.bad": 2}'), { sep: '.', arrays: true });
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(({} as Record<string, unknown>).bad).toBeUndefined();
    expect(JSON.stringify(u.value)).toBe('{"__proto__":{"polluted":1},"constructor":{"prototype":{"bad":2}}}');
  });
  it('round-trips nested JSON with every separator and index style', () => {
    const data = { list: [{ id: 1, tags: ['x', 'y'] }, { id: 2, tags: [] }], meta: { 'odd key': null, n: 1.5, deep: { a: { b: { c: 'd' } } } } };
    for (const sep of ['.', '/', '_', '__', ':']) for (const brackets of [false, true]) {
      const flat = Object.fromEntries(flattenJson(data, { sep, brackets, arrays: true }).entries);
      expect(unflattenJson(flat, { sep, arrays: true }).value, `${sep} ${brackets}`).toEqual(data);
    }
  });
});

describe('structural diff', () => {
  const rows = (a: unknown, b: unknown, ignoreOrder = false) => jsonDiff(a, b, { ignoreOrder }).rows.map((r) => [r.kind, r.path, r.before, r.after]);
  it('ignores key order and lists added, removed and changed paths', () => {
    const a = { name: 'Locraft', version: '1.2.0', tools: ['json', 'yaml', 'xml'], owner: { name: 'Ada', email: 'ada@example.com' }, private: true };
    const b = { version: '1.3.0', name: 'Locraft', tools: ['json', 'yaml', 'csv', 'xml'], owner: { name: 'Ada', team: 'Tools' }, license: 'MIT', private: true };
    expect(rows(a, b)).toEqual([
      ['Changed', '$.version', '1.2.0', '1.3.0'],
      ['Added', '$.tools[2]', undefined, 'csv'],
      ['Removed', '$.owner.email', 'ada@example.com', undefined],
      ['Added', '$.owner.team', undefined, 'Tools'],
      ['Added', '$.license', undefined, 'MIT'],
    ]);
    expect(jsonDiff(a, b, { ignoreOrder: false })).toMatchObject({ added: 3, removed: 1, changed: 1 });
    expect(rows({ b: 1, a: { y: 2, x: 1 } }, { a: { x: 1, y: 2 }, b: 1 })).toEqual([]);
  });
  it('lines up arrays, so one inserted item is one change', () => {
    expect(rows([1, 2, 3, 4], [0, 1, 2, 3, 4])).toEqual([['Added', '$[0]', undefined, 0]]);
    expect(rows(['a', 'b', 'c'], ['a', 'c'])).toEqual([['Removed', '$[1]', 'b', undefined]]);
    expect(rows([{ id: 1, n: 'a' }, { id: 2 }], [{ id: 1, n: 'b' }, { id: 2 }])).toEqual([['Changed', '$[0].n', 'a', 'b']]);
    expect(rows([1, 2, 3], [4, 5])).toEqual([['Changed', '$[0]', 1, 4], ['Changed', '$[1]', 2, 5], ['Removed', '$[2]', 3, undefined]]);
  });
  it('can ignore the order of array items, at every level', () => {
    expect(rows([1, 2, 3], [3, 2, 1]).length).toBeGreaterThan(0);
    expect(rows([1, 2, 3], [3, 2, 1], true)).toEqual([]);
    expect(rows([{ t: [1, 2] }, 5], [5, { t: [2, 1] }], true)).toEqual([]);
    expect(rows([1, 1, 2], [1, 2, 2], true)).toEqual([['Removed', '$[1]', 1, undefined], ['Added', '$[2]', undefined, 2]]);
  });
  it('treats type changes as changes, and works on single values', () => {
    expect(rows({ a: 1 }, { a: '1' })).toEqual([['Changed', '$.a', 1, '1']]);
    expect(rows({ a: [] }, { a: {} })).toEqual([['Changed', '$.a', [], {}]]);
    expect(rows(1, 2)).toEqual([['Changed', '$', 1, 2]]);
    expect(rows(null, null)).toEqual([]);
    expect(rows({ 'first name': 'a' }, { 'first name': 'b' })).toEqual([['Changed', "$['first name']", 'a', 'b']]);
  });
  it('counts every difference but keeps at most `limit` rows', () => {
    const a = Array.from({ length: 50 }, (_, i) => ({ v: i })), b = a.map((x) => ({ v: x.v + 1000 }));
    const d = jsonDiff(a, b, { ignoreOrder: false, limit: 5 });
    expect(d.changed).toBe(50);
    expect(d.rows).toHaveLength(5);
  });
  it('compares data, not text', () => {
    expect(canonical({ b: [2, 1], a: null })).toBe('{"a":null,"b":[2,1]}');
    expect(canonical({ b: [2, 1] }, true)).toBe('{"b":[1,2]}');
  });
});

describe('JSON Schema and TypeScript inference', () => {
  const people = [
    { id: '6f1c2b9e-4d3a-4f6b-9a1e-2c7d8e9f0a1b', name: 'Ada', email: 'ada@example.com', age: 36, score: 9.5, joined: '2024-03-01T09:30:00Z', site: 'https://example.com/ada', tags: ['maths'], address: { city: 'London' } },
    { id: '0b9e8d7c-6a5f-4e3d-8c2b-1a0f9e8d7c6b', name: 'Alan', email: 'alan@example.org', age: 41, score: 8, joined: '2025-01-15T14:05:00+01:00', site: null, tags: [], address: { city: 'Manchester' }, nick: 'Prof' },
  ];
  const opts = { title: 'People', formats: true, required: true, additional: true };
  it('recognises string formats', () => {
    expect(formatOf('2024-03-01T09:30:00Z')).toBe('date-time');
    expect(formatOf('2024-03-01T09:30:00.123+05:30')).toBe('date-time');
    expect(formatOf('2024-03-01 09:30:00')).toBe(null);
    expect(formatOf('2024-03-01T09:30:00')).toBe(null);
    expect(formatOf('2024-02-29')).toBe('date');
    expect(formatOf('2024-13-01')).toBe(null);
    expect(formatOf('ada@example.com')).toBe('email');
    expect(formatOf('not an@email')).toBe(null);
    expect(formatOf('https://example.com/a?b=c#d')).toBe('uri');
    expect(formatOf('mailto:ada@example.com')).toBe('uri');
    expect(formatOf('10:30')).toBe(null);
    expect(formatOf('6F1C2B9E-4D3A-4F6B-9A1E-2C7D8E9F0A1B')).toBe('uuid');
  });
  it('builds a draft 2020-12 schema: merged items, required keys, formats and nullable types', () => {
    const { schema, props, required } = toJsonSchema(shapeOf(people), opts);
    expect(schema.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    expect(schema.title).toBe('People');
    expect(schema.type).toBe('array');
    const items = schema.items as { properties: Record<string, Record<string, unknown>>; required: string[] };
    expect(items.required).toEqual(['id', 'name', 'email', 'age', 'score', 'joined', 'site', 'tags', 'address']);
    expect(items.properties.id).toEqual({ type: 'string', format: 'uuid' });
    expect(items.properties.age).toEqual({ type: 'integer' });
    expect(items.properties.score).toEqual({ type: 'number' });
    expect(items.properties.joined).toEqual({ type: 'string', format: 'date-time' });
    expect(items.properties.site).toEqual({ type: ['string', 'null'], format: 'uri' });
    expect(items.properties.tags).toEqual({ type: 'array', items: { type: 'string' } });
    expect(items.properties.address).toEqual({ type: 'object', properties: { city: { type: 'string' } }, required: ['city'] });
    expect(items.properties.nick).toEqual({ type: 'string' });
    expect([props, required]).toEqual([11, 10]);
  });
  it('follows the options', () => {
    const s = toJsonSchema(shapeOf({ when: '2024-01-01', list: [], any: null }), { title: '', formats: false, required: false, additional: false }).schema;
    expect(s).toEqual({ $schema: 'https://json-schema.org/draft/2020-12/schema', type: 'object', additionalProperties: false, properties: { when: { type: 'string' }, list: { type: 'array' }, any: { type: 'null' } } });
    // A format is only claimed when every string has it.
    const mixed = toJsonSchema(shapeOf(['a@example.com', 'nope']), opts).schema as { items: Record<string, unknown> };
    expect(mixed.items).toEqual({ type: 'string' });
    expect(toJsonSchema(shapeOf([1, 'a', null, true, [1], { a: 1 }]), opts).schema.items).toEqual({
      type: ['object', 'array', 'string', 'integer', 'boolean', 'null'], properties: { a: { type: 'integer' } }, required: ['a'], items: { type: 'integer' },
    });
  });
  it('keeps "__proto__" as a property name', () => {
    const s = toJsonSchema(shapeOf(JSON.parse('{"__proto__": 1}')), opts).schema as { properties: object };
    expect(Object.keys(s.properties)).toEqual(['__proto__']);
  });
  it('stops at very deep nesting with a clear error', () => {
    let deep: unknown = 1;
    for (let i = 0; i < 1000; i++) deep = [deep];
    expect(() => shapeOf(deep)).toThrow(TooDeep);
  });
  it('names types well', () => {
    expect(pascal('shipping_address')).toBe('ShippingAddress');
    expect(pascal('firstName')).toBe('FirstName');
    expect(pascal('user-id')).toBe('UserId');
    expect(pascal('2fa')).toBe('Type2fa');
    expect(pascal('名前')).toBe('名前');
    expect(pascal('---')).toBe('');
    expect(['categories', 'addresses', 'boxes', 'items', 'status', 'analytics', 'data', 'tags'].map(singular))
      .toEqual(['category', 'address', 'box', 'item', 'status item', 'analytics item', 'data item', 'tag']);
  });
  it('writes interfaces with optional keys, unions and nested types', () => {
    const { code, count } = toTypeScript(shapeOf(people), { root: 'Person list', kind: 'interface', exported: true });
    expect(code).toBe(`export type PersonList = PersonListItem[];

export interface PersonListItem {
  id: string;
  name: string;
  email: string;
  age: number;
  score: number;
  joined: string;
  site: string | null;
  tags: string[];
  address: Address;
  nick?: string;
}

export interface Address {
  city: string;
}
`);
    expect(count).toBe(3);
  });
  it('writes type aliases, quotes odd keys, reuses equal shapes and avoids built-in names', () => {
    const data = { 'first-name': 'a', billing: { city: 'x', zip: '1' }, shipping: { city: 'y', zip: '2' }, date: { d: 1 }, mixed: [1, 'a', null], empty: {}, nothing: [], matrix: [[1, 2]] };
    expect(toTypeScript(shapeOf(data), { root: '', kind: 'type', exported: false }).code).toBe(`type Root = {
  "first-name": string;
  billing: Billing;
  shipping: Billing;
  date: RootDate;
  mixed: (string | number | null)[];
  empty: Record<string, unknown>;
  nothing: unknown[];
  matrix: number[][];
};

type Billing = {
  city: string;
  zip: string;
};

type RootDate = {
  d: number;
};
`);
    expect(toTypeScript(shapeOf([1, 2]), { root: 'Scores', kind: 'interface', exported: true }).code).toBe('export type Scores = number[];\n');
    expect(toTypeScript(shapeOf('x'), { root: 'Root', kind: 'interface', exported: true }).code).toBe('export type Root = string;\n');
  });
  it('stays quick with thousands of different nested objects', () => {
    const data = Object.fromEntries(Array.from({ length: 20_000 }, (_, i) => [`k${i}`, { [`f${i}`]: i }]));
    const t = performance.now();
    expect(toTypeScript(shapeOf(data), { root: 'Root', kind: 'interface', exported: true }).count).toBe(20_001);
    expect(performance.now() - t).toBeLessThan(5000);
  });
  it('merges array items into one type with optional keys', () => {
    const code = toTypeScript(shapeOf({ items: [{ a: 1 }, { a: 2, b: 'x' }, { a: null }] }), { root: 'Root', kind: 'interface', exported: false }).code;
    expect(code).toContain('items: Item[];');
    expect(code).toContain('interface Item {\n  a: number | null;\n  b?: string;\n}');
  });
});

describe('JSON to SQL', () => {
  const base: SqlOptions = { dialect: 'postgresql', table: 'people', create: true, drop: false, batch: 100, nested: 'json' };
  const recs = [
    { id: 1, name: "Flann O'Brien", path: 'C:\\temp', joined: '2024-03-01', at: '2024-03-01T10:00:00Z', local: '2024-03-01 10:00:00', score: 9.5, ok: true, tags: ['a'], big: 3_000_000_000 },
    { id: 2, name: 'Ada', path: null, joined: '2024-07-19', at: '2024-07-19T08:30:00+02:00', local: '2024-07-19T08:30', score: 7, ok: false, tags: [], big: 1 },
  ];
  it('quotes names and strings the way each database expects', () => {
    expect(quoteIdent('a"b', 'postgresql')).toBe('"a""b"');
    expect(quoteIdent('a`b', 'mysql')).toBe('`a``b`');
    expect(quoteIdent('a]b', 'sqlserver')).toBe('[a]]b]');
    expect(quoteTable('sales.orders', 'mysql')).toBe('`sales`.`orders`');
    expect(quoteString("O'Brien \\ C:\\x", 'mysql')).toBe("'O''Brien \\\\ C:\\\\x'");
    expect(quoteString("O'Brien \\ C:\\x", 'postgresql')).toBe("'O''Brien \\ C:\\x'");
    expect(quoteString('naïve', 'sqlserver')).toBe("N'naïve'");
    expect(quoteString('a\0b', 'mysql')).toBe("'a\\0b'");
    const dropped = { nul: 0 };
    expect(quoteString('a\0b\0', 'sqlite', dropped)).toBe("'ab'");
    expect(dropped.nul).toBe(2);
  });
  it('infers column types and writes PostgreSQL', () => {
    const r = jsonToSql(recs, base);
    expect(r.sql).toBe(`CREATE TABLE "people" (
  "id" INTEGER NOT NULL PRIMARY KEY,
  "name" TEXT NOT NULL,
  "path" TEXT,
  "joined" DATE NOT NULL,
  "at" TIMESTAMPTZ NOT NULL,
  "local" TIMESTAMP NOT NULL,
  "score" DOUBLE PRECISION NOT NULL,
  "ok" BOOLEAN NOT NULL,
  "tags" JSONB NOT NULL,
  "big" BIGINT NOT NULL
);

INSERT INTO "people" ("id", "name", "path", "joined", "at", "local", "score", "ok", "tags", "big") VALUES
  (1, 'Flann O''Brien', 'C:\\temp', '2024-03-01', '2024-03-01T10:00:00Z', '2024-03-01 10:00:00', 9.5, TRUE, '["a"]', 3000000000),
  (2, 'Ada', NULL, '2024-07-19', '2024-07-19T08:30:00+02:00', '2024-07-19T08:30', 7, FALSE, '[]', 1);
`);
    expect([r.rows, r.columns, r.statements]).toEqual([2, 10, 2]);
  });
  it('writes MySQL, SQLite and SQL Server types and values', () => {
    const my = jsonToSql(recs, { ...base, dialect: 'mysql' }).sql;
    expect(my).toContain('`at` VARCHAR(255) NOT NULL');
    expect(my).toContain('`local` DATETIME NOT NULL');
    expect(my).toContain('`tags` JSON NOT NULL');
    expect(my).toContain("(1, 'Flann O''Brien', 'C:\\\\temp', '2024-03-01'");
    expect(my).toContain('9.5, TRUE,');
    const lite = jsonToSql(recs, { ...base, dialect: 'sqlite' }).sql;
    expect(lite).toContain('"ok" INTEGER NOT NULL');
    expect(lite).toContain('"joined" TEXT NOT NULL');
    expect(lite).toContain('9.5, 1,');
    const ms = jsonToSql(recs, { ...base, dialect: 'sqlserver' }).sql;
    expect(ms).toContain('[name] NVARCHAR(255) NOT NULL');
    expect(ms).toContain('[at] DATETIMEOFFSET NOT NULL');
    expect(ms).toContain('[ok] BIT NOT NULL');
    expect(ms).toContain("(1, N'Flann O''Brien', N'C:\\temp'");
  });
  it('batches rows, drops the table first when asked, and can skip CREATE TABLE', () => {
    const rows = Array.from({ length: 5 }, (_, i) => ({ n: i }));
    const r = jsonToSql(rows, { ...base, batch: 2, drop: true });
    expect(r.statements).toBe(5);
    expect(r.sql.startsWith('DROP TABLE IF EXISTS "people";\n\nCREATE TABLE')).toBe(true);
    expect(r.sql.match(/INSERT INTO/g)).toHaveLength(3);
    expect(jsonToSql(rows, { ...base, create: false }).sql).toBe('INSERT INTO "people" ("n") VALUES\n  (0),\n  (1),\n  (2),\n  (3),\n  (4);\n');
  });
  it('fills missing keys with NULL, splits nested objects into columns when asked, and keeps mixed columns as text', () => {
    const rows = [{ a: 1, o: { x: 1, y: { z: 'q' } } }, { b: 'x', o: { x: 2 } }, { a: 'two' }];
    const flat = jsonToSql(rows, { ...base, nested: 'flatten', create: true }).sql;
    expect(flat).toContain('"a" TEXT,\n  "o_x" INTEGER,\n  "o_y_z" TEXT,\n  "b" TEXT\n');
    expect(flat).toContain("('1', 1, 'q', NULL),\n  (NULL, 2, NULL, 'x'),\n  ('two', NULL, NULL, NULL);");
    expect(jsonToSql([1, 'a'], base).sql).toContain('"value" TEXT NOT NULL');
  });
  it('renames columns that differ only in case where the database ignores case', () => {
    expect(jsonToSql([{ Name: 'a', name: 'b' }], { ...base, dialect: 'mysql' }).sql).toContain('`Name` VARCHAR(255) NOT NULL,\n  `name_2`');
    expect(jsonToSql([{ Name: 'a', name: 'b' }], base).sql).toContain('"Name" TEXT NOT NULL,\n  "name" TEXT');
  });
  it('finds the records in an object', () => {
    expect(recordsIn({ meta: 1, users: [{ a: 1 }] })).toEqual({ records: [{ a: 1 }], key: 'users' });
    expect(recordsIn({ a: 1 })).toEqual({ records: [{ a: 1 }] });
    expect(recordsIn('x')).toBe(null);
  });
});

describe('JSONPath', () => {
  it('reads the bookstore examples', () => {
    expect(values('$.store.book[*].author')).toEqual(['Nigel Rees', 'Evelyn Waugh', 'Herman Melville', 'J. R. R. Tolkien']);
    expect(values('$..author')).toHaveLength(4);
    expect(values('$.store.*')).toHaveLength(2);
    expect(values('$.store..price')).toEqual([8.95, 12.99, 8.99, 22.99, 19.95]);
    expect(values('$..book[2].title')).toEqual(['Moby Dick']);
    expect(values('$..book[-1].title')).toEqual(['The Lord of the Rings']);
    expect(values('$..book[0,1].price')).toEqual([8.95, 12.99]);
    expect(values('$..book[:2].price')).toEqual([8.95, 12.99]);
    expect(values('$..book[?(@.isbn)].title')).toEqual(['Moby Dick', 'The Lord of the Rings']);
    expect(values('$..book[?(@.price<10)].price')).toEqual([8.95, 8.99]);
    expect(values('$..book[?(@.price < $.expensive)].price')).toEqual([8.95, 8.99]);
    expect(values('$..book[?(@.author =~ /tolkien/i)].title')).toEqual(['The Lord of the Rings']);
    expect(values("$..book[?(@.category == 'fiction' && @.price > 10)].title")).toEqual(['Sword of Honour', 'The Lord of the Rings']);
    expect(values('$..book[?(!@.isbn)].price')).toEqual([8.95, 12.99]);
    expect(values("$..book[?(@.category != 'fiction' || @.price >= 22.99)].price")).toEqual([8.95, 22.99]);
    expect(values('$..book[?(@.price <= 8.99 && (@.isbn))].title')).toEqual(['Moby Dick']);
    expect(values('$.store[?(@.color)].price')).toEqual([19.95]);
  });
  it('counts $..* like RFC 9535', () => {
    let n = 0;
    const count = (v: unknown) => { if (v && typeof v === 'object') for (const c of Object.values(v)) { n++; count(c); } };
    count(STORE);
    expect(q('$..*')).toHaveLength(n);
    expect(n).toBe(28);
  });
  it('gives each match its path', () => {
    expect(q('$..book[?(@.price > 20)].title')).toEqual([{ path: '$.store.book[3].title', value: 'The Lord of the Rings' }]);
    expect(q("$['store']['bicycle']['color']")).toEqual([{ path: '$.store.bicycle.color', value: 'red' }]);
    expect(q('$', 5)).toEqual([{ path: '$', value: 5 }]);
    expect(q("$['first name', 'x']", { 'first name': 'Ada', x: 1 }).map((m) => m.path)).toEqual(["$['first name']", '$.x']);
  });
  it('takes slices with steps, like Python', () => {
    const list = [0, 1, 2, 3, 4, 5];
    expect(values('$[1:4]', list)).toEqual([1, 2, 3]);
    expect(values('$[::2]', list)).toEqual([0, 2, 4]);
    expect(values('$[::-1]', list)).toEqual([5, 4, 3, 2, 1, 0]);
    expect(values('$[-2:]', list)).toEqual([4, 5]);
    expect(values('$[4:1:-2]', list)).toEqual([4, 2]);
    expect(values('$[::0]', list)).toEqual([]);
    expect(values('$[10]', list)).toEqual([]);
  });
  it('reads the forms people paste', () => {
    expect(values('store.bicycle.color')).toEqual(['red']);
    expect(values('$.store.book.length')).toEqual([4]);
    expect(values('$..book[?(@.title.length > 15)].title')).toEqual(['Sayings of the Century', 'The Lord of the Rings']);
    expect(values('$..book[?@.price > 20].price')).toEqual([22.99]);
    expect(values('$.a-b', { 'a-b': 1 })).toEqual([1]);
    expect(values('$[?(@ == 2)]', [1, 2, 3])).toEqual([2]);
    expect(values("$[?(@.t == 'it\\'s')].t", [{ t: "it's" }])).toEqual(["it's"]);
    expect(values('$[?(@.a == null)]', [{ a: null }, { b: 1 }])).toEqual([{ a: null }]);
    expect(values('$[?(@.a == @.b)]', [{ a: 1, b: 1 }, { a: 1, b: 2 }, {}])).toEqual([{ a: 1, b: 1 }, {}]);
    expect(values('$[?(@.n =~ /^a/)]', [{ n: 1 }, { n: 'ab' }])).toEqual([{ n: 'ab' }]);
    expect(values('$[?(@.v > 1)]', [{ v: '5' }, { v: 5 }])).toEqual([{ v: 5 }]);
  });
  it('explains mistakes with their position', () => {
    const err = (e: string) => { try { parsePath(e); return null; } catch (x) { return x instanceof PathError ? [x.pos, x.message] : String(x); } };
    expect(err('$.store[')).toEqual([8, 'The expression ends early: "]" is missing']);
    expect(err('$.store[%]')).toEqual([8, 'Expected a name in quotes, a number, *, a slice like 1:3, or a filter like ?(@.price < 10)']);
    expect(err("$['a")).toEqual([2, 'This string is never closed']);
    expect(err('$..book[?(@.price <)]')).toEqual([19, 'Expected a value here: @.name, a number, a string in quotes, true, false or null']);
    expect(err('$[(@.length-1)]')?.[1]).toMatch(/^Script expressions/);
    expect(err('$.a]')).toEqual([3, 'There is a "]" without a "["']);
    expect(err('$[?(@.a = 1)]')?.[1]).toBe('Use == to compare');
    expect(err('$[?(@.a =~ /[/)]')?.[1]).toMatch(/^This pattern is never closed|^Invalid pattern/);
    expect(err('$.')).toEqual([2, 'A name is missing at the end']);
    expect(err('  $.ok  ')).toBe(null);
  });
  it('stops a query that reaches too many values', () => {
    const wide = Array.from({ length: 200 }, (_, i) => ({ i, kids: Array.from({ length: 50 }, (_, j) => j) }));
    expect(() => evaluate(parsePath('$..*..*'), wide, 100_000)).toThrow(TooMany);
    expect(evaluate(parsePath('$..i'), wide)).toHaveLength(200);
  });
  it('keeps only the first matches but counts them all', () => {
    const r = queryJson('$[*]', Array.from({ length: 12_000 }, (_, i) => i), 10_000);
    expect([r.total, r.matches.length]).toEqual([12_000, 10_000]);
  });
});

describe('mock data', () => {
  it('uses standard generators: FNV-1a seeds and mulberry32', () => {
    expect(hashSeed('')).toBe(0x811c9dc5);
    expect(hashSeed('a')).toBe(0xe40c292c);
    expect(hashSeed('foobar')).toBe(0xbf9cf968);
    expect(mulberry32(1)()).toBe(0.6270739405881613);
    const r = cryptoRand();
    const xs = Array.from({ length: 3000 }, r);
    expect(xs.every((x) => x >= 0 && x < 1)).toBe(true);
    expect(new Set(xs).size).toBeGreaterThan(2990);
  });
  it('makes every type within its rules', () => {
    const f = parseFields(`# people
id: index 100
name: fullName
email: email
age: int 18-90
score: float 0-10 1
created: date 2020-01-01..2020-01-31
seen: datetime 2024-05-01..2024-05-01
active: bool 100%
tags: word[1-3]
status: oneOf new|paid|3|true
id2: uuid
ip: ipv4
colour: color
phone: phone
site: url
nick?: firstName
address.city: city
address.zip: zip
const: const "v1"
none: null`);
    expect(f.ok).toBe(true);
    if (!f.ok) return;
    const recs = mockRecords(f.fields, 300, mulberry32(7));
    recs.forEach((r, i) => {
      expect(r.id).toBe(100 + i);
      expect(String(r.name)).toMatch(/^\S+ .+$/);
      expect(String(r.email)).toMatch(/^[a-z]+\.[a-z]+\d*@example\.(com|org|net)$/);
      expect(Number(r.age)).toBeGreaterThanOrEqual(18);
      expect(Number(r.age)).toBeLessThanOrEqual(90);
      expect(Number.isInteger(r.age)).toBe(true);
      expect(String(r.score)).toMatch(/^\d+(\.\d)?$/);
      expect(String(r.created) >= '2020-01-01' && String(r.created) <= '2020-01-31').toBe(true);
      expect(String(r.seen)).toMatch(/^2024-05-01T\d{2}:\d{2}:\d{2}Z$/);
      expect(r.active).toBe(true);
      expect((r.tags as string[]).length).toBeGreaterThanOrEqual(1);
      expect((r.tags as string[]).length).toBeLessThanOrEqual(3);
      expect(['new', 'paid', 3, true]).toContain(r.status);
      expect(String(r.id2)).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
      expect(String(r.ip)).toMatch(/^(192\.0\.2|198\.51\.100|203\.0\.113)\.\d{1,3}$/);
      expect(String(r.colour)).toMatch(/^#[0-9a-f]{6}$/);
      expect(String(r.phone)).toMatch(/^\+1 \d{3}-555-01\d\d$/);
      expect(String(r.site)).toMatch(/^https:\/\/example\.(com|org|net)\//);
      expect(Object.keys(r.address as object)).toEqual(['city', 'zip']);
      expect(r.const).toBe('v1');
      expect(r.none).toBe(null);
    });
    const withNick = recs.filter((r) => 'nick' in r).length;
    expect(withNick).toBeGreaterThan(150);
    expect(withNick).toBeLessThan(250);
  });
  it('gives the same records for the same seed, and different ones otherwise', () => {
    const f = parseFields('a: int 1-1000000\nb: word[2]\nc?: uuid');
    if (!f.ok) throw new Error(f.error);
    const one = JSON.stringify(mockRecords(f.fields, 50, mulberry32(hashSeed('locraft'))));
    expect(JSON.stringify(mockRecords(f.fields, 50, mulberry32(hashSeed('locraft'))))).toBe(one);
    expect(JSON.stringify(mockRecords(f.fields, 50, mulberry32(hashSeed('locraft2'))))).not.toBe(one);
    expect(JSON.stringify(mockRecords(f.fields, 50, cryptoRand()))).not.toBe(one);
  });
  it('explains mistakes in the field list with the line number', () => {
    expect(parseFields('a: word\nb: wibble')).toMatchObject({ ok: false, line: 2, error: expect.stringMatching(/^"wibble" is not a type here\. Types: fullName/) });
    expect(parseFields('a: int x-y')).toMatchObject({ ok: false, line: 1, error: 'int needs whole numbers, like int 18-90' });
    expect(parseFields('just words')).toMatchObject({ ok: false, error: expect.stringMatching(/^Write each field as/) });
    expect(parseFields('a: int\na.b: int')).toMatchObject({ ok: false, line: 2, error: '"a" is used twice. Give each field its own name.' });
    expect(parseFields('a: word[1-500]')).toMatchObject({ ok: false, error: 'A list can hold 0 to 100 items, like word[1-3]' });
    expect(parseFields('d: date 2020-02-30..2020-03-01')).toMatchObject({ ok: false, error: expect.stringMatching(/^date needs two dates/) });
    const years = parseFields('d: date 2020..2021');
    if (!years.ok) throw new Error(years.error);
    const days = mockRecords(years.fields, 400, mulberry32(3)).map((r) => String(r.d));
    expect(days.every((d) => d >= '2020-01-01' && d <= '2021-12-31')).toBe(true);
    expect(days.some((d) => d.startsWith('2021-12'))).toBe(true);
    expect(parseFields('a:')).toMatchObject({ ok: false, error: 'Give "a" a type, for example "a: word"' });
    expect(parseFields('\n# nothing\n')).toMatchObject({ ok: false, error: expect.stringMatching(/^Add at least one field/) });
  });
  it('accepts lists written either way and cannot touch Object.prototype', () => {
    const f = parseFields('dice: int 1-6 [3]\n__proto__.x: word');
    if (!f.ok) throw new Error(f.error);
    const [r] = mockRecords(f.fields, 1, mulberry32(1));
    expect((r.dice as number[]).length).toBe(3);
    expect(({} as Record<string, unknown>).x).toBeUndefined();
    expect(JSON.stringify(r)).toMatch(/"__proto__":\{"x":"\w+"\}/);
  });
});

describe('XML minifier', () => {
  it('tightens tags without touching quoted values', () => {
    expect(tightTag('<a  x = "1"   y=\'2 >  3\' />')).toBe('<a x="1" y=\'2 >  3\'/>');
    expect(tightTag('<?xml  version="1.0"   ?>')).toBe('<?xml version="1.0"?>');
    expect(tightTag('</a  >')).toBe('</a>');
    expect(tightTag('<a\n\tb="1"\n>')).toBe('<a b="1">');
  });
  it('removes whitespace between tags and comments, and keeps CDATA, entities and the DOCTYPE', () => {
    const src = `<?xml version="1.0"?>
<!DOCTYPE note [
  <!ENTITY who "Ada">
]>
<!-- top -->
<note   a = "x > y" >
  <to>&who; &amp; friends</to>
  <!-- inner -->
  <body><![CDATA[  <b>keep</b>  ]]></body>
  <empty  />
</note>
`;
    expect(minifyXml(src, { comments: true })).toEqual({
      xml: '<?xml version="1.0"?><!DOCTYPE note [\n  <!ENTITY who "Ada">\n]><note a="x > y"><to>&who; &amp; friends</to><body><![CDATA[  <b>keep</b>  ]]></body><empty/></note>',
      comments: 2,
    });
    expect(minifyXml(src, { comments: false }).xml).toContain('<!-- top --><note a="x > y"><to>&who; &amp; friends</to><!-- inner --><body>');
  });
  it('keeps text as written unless asked to collapse it, and respects xml:space="preserve"', () => {
    const src = '<r>\n  <p>Hello   <b>world</b> !</p>\n  <pre xml:space="preserve">  a\n  b  <i> x </i>\n</pre>\n</r>';
    expect(minifyXml(src, { comments: true }).xml).toBe('<r><p>Hello   <b>world</b> !</p><pre xml:space="preserve">  a\n  b  <i> x </i>\n</pre></r>');
    expect(minifyXml(src, { comments: true, collapse: true }).xml).toBe('<r><p>Hello <b>world</b> !</p><pre xml:space="preserve">  a\n  b  <i> x </i>\n</pre></r>');
  });
  it('reports where markup is left open', () => {
    const at = (s: string) => { try { minifyXml(s, { comments: true }); return null; } catch (e) { return e instanceof XmlScanError ? [e.offset, e.message] : String(e); } };
    expect(at('<a><!-- open</a>')).toEqual([3, 'This comment is never closed']);
    expect(at('<a><b x="1"</a>')).toBe(null); // the > inside the next tag closes it; the browser's parser reports this one
    expect(at('<a>\n<b x="1>')).toEqual([4, 'This tag is never closed']);
    expect(at('<a/>tail')).toEqual([4, 'Text outside the root element']);
    expect(at('<a><![CDATA[x</a>')).toEqual([3, 'This CDATA section is never closed']);
  });
  it('handles a BOM, an empty input and a large file', () => {
    expect(minifyXml('\ufeff<a> </a>', { comments: true }).xml).toBe('<a></a>');
    expect(minifyXml('', { comments: true }).xml).toBe('');
    const big = `<list>\n${'  <item id="1">  value  </item>\n'.repeat(160_000)}</list>`;
    expect(big.length).toBeGreaterThan(5_000_000);
    expect(minifyXml(big, { comments: true }).xml.length).toBe(13 + 29 * 160_000);
    expect(xmlParseError('<a>')).toBe(null); // no DOMParser here: the browser test checks it
  });
});

describe('YAML', () => {
  const neat: FormatYamlOptions = { indent: 2, lineWidth: 80, sort: false, quote: 'single', flow: false };
  const src = `%YAML 1.2
---
# settings
name:    "api"
enabled: 'true'
answer: "yes"
port: 0x1F
when: 2024-01-01
env: {LOG: "info", REGION: 'eu west'}
list: [1, [2, 3]]
base: &base
    retries: 3
worker:
    <<: *base
    ref: !Ref MyBucket
note: |
    line one
    line two
---
z: 1
a: 2
`;
  it('writes YAML back neatly, keeping anchors, tags, merge keys and every document', async () => {
    const r = await formatYaml(src, neat);
    expect(r).toEqual({ ok: true, docs: 2, unsorted: false, comments: true, yaml: `%YAML 1.2
---
name: api
enabled: 'true'
answer: 'yes'
port: 0x1F
when: 2024-01-01
env:
  LOG: info
  REGION: eu west
list:
  - 1
  - - 2
    - 3
base: &base
  retries: 3
worker:
  <<: *base
  ref: !Ref MyBucket
note: |
  line one
  line two
---
z: 1
a: 2
` });
  });
  it('means the same data after formatting', async () => {
    const plain = src.replace(/!Ref /, '');
    const r = await formatYaml(plain, { ...neat, indent: 4, quote: 'double' });
    if (!r.ok) throw new Error(r.error);
    expect(yaml.loadAll(r.yaml)).toEqual(yaml.loadAll(plain));
    expect(r.yaml).toContain('answer: "yes"');
    expect(r.yaml).toContain('\n    retries: 3');
  });
  it('sorts keys, but not when an alias would move above its anchor', async () => {
    const sorted = await formatYaml('b: 1\na: {d: 1, c: 2}\n', { ...neat, sort: true });
    expect(sorted).toMatchObject({ ok: true, yaml: 'a:\n  c: 2\n  d: 1\nb: 1\n', unsorted: false, comments: false });
    const risky = await formatYaml('b: &x 1\na: *x\n', { ...neat, sort: true });
    expect(risky).toMatchObject({ ok: true, yaml: 'b: &x 1\na: *x\n', unsorted: true });
  });
  it('can keep inline lists, and wraps long text at the chosen width', async () => {
    expect(await formatYaml('a: [1, 2]\n', { ...neat, flow: true })).toMatchObject({ yaml: 'a: [1, 2]\n' });
    const long = `text: "${'word '.repeat(30).trim()}"\n`;
    const wrapped = await formatYaml(long, { ...neat, lineWidth: 40 });
    // The width counts the text after the indent.
    expect(wrapped.ok && wrapped.yaml.startsWith('text: >-\n') && wrapped.yaml.split('\n').every((l) => l.length <= 42)).toBe(true);
    const unwrapped = await formatYaml(long, { ...neat, lineWidth: -1 });
    expect(unwrapped.ok && unwrapped.yaml).toBe(`text: ${'word '.repeat(30).trim()}\n`);
  });
  it('reports syntax errors with line and column, duplicate keys and unknown aliases', async () => {
    expect(await formatYaml('a: b\n  c: d\n', neat)).toEqual({ ok: false, error: 'Line 2, column 4: Bad indentation of a mapping entry' });
    expect(await formatYaml('a: [1, 2\nb: 3', neat)).toMatchObject({ ok: false, error: expect.stringMatching(/^Line 2, column 1: /) });
    expect(await formatYaml('a: 1\nb: 2\na: 3\n', neat)).toEqual({ ok: false, error: 'The key "a" appears twice in the same mapping. YAML keys must be unique.' });
    expect(await formatYaml('a: *nope\n', neat)).toEqual({ ok: false, error: 'The alias *nope is used before any &nope anchor is set.' });
    expect(yamlError(new Error('plain\nmore'))).toBe('plain');
  });
  it('handles empty documents and a large file', async () => {
    expect(await formatYaml('', neat)).toMatchObject({ ok: true, yaml: '', docs: 0 });
    const big = Array.from({ length: 40_000 }, (_, i) => `- id: ${i}\n  name: "item ${i}"\n  tags: [a, b]\n`).join('');
    const r = await formatYaml(big, neat);
    expect(r.ok && r.yaml.split('\n').length).toBe(40_000 * 5 + 1);
  }, 30_000);
  it('converts JSON values to YAML with the chosen options', async () => {
    const v = { b: 'yes', a: [1, { c: null }], d: '', e: 'multi\nline' };
    expect((await toYaml(v, { indent: 2, lineWidth: 80, sort: false, quote: 'single', docs: false })).yaml).toBe("b: 'yes'\na:\n  - 1\n  - c: null\nd: ''\ne: |-\n  multi\n  line\n");
    expect((await toYaml(v, { indent: 4, lineWidth: 80, sort: true, quote: 'double', docs: false })).yaml).toBe('a:\n    - 1\n    -   c: null\nb: "yes"\nd: ""\ne: |-\n    multi\n    line\n');
    expect(await toYaml([{ a: 1 }, { b: 2 }], { indent: 2, lineWidth: 80, sort: false, quote: 'single', docs: true })).toEqual({ yaml: 'a: 1\n---\nb: 2\n', docs: 2 });
    for (const x of [v, [1, 'two', null], 'é 😀', 12.5, { k: { deep: [[1], [2]] } }]) {
      expect(yaml.load((await toYaml(x, { indent: 2, lineWidth: 80, sort: false, quote: 'single', docs: false })).yaml)).toEqual(x);
    }
  });
});

describe('engines', () => {
  it('leave an empty box empty', async () => {
    for (const slug of Object.keys(TEXT_ENGINES)) {
      if (slug === 'mock-json-generator') continue;
      expect(await run(slug, '', {}, ''), slug).toEqual({});
      expect(await run(slug, '   \n', {}, '  '), slug).toEqual(slug === 'json-escape' ? { output: '"   \\n"', outputName: 'escaped.json', stats: [['Characters in', '4'], ['Characters out', '7']] } : {});
    }
  });
  it('show JSON mistakes with the line and column', async () => {
    for (const slug of ['json-flatten', 'json-unflatten', 'json-schema-generator', 'json-to-typescript', 'json-to-sql', 'jsonpath-tester', 'json-to-yaml']) {
      const r = await run(slug, '{\n  "a": 1\n  "b": 2\n}');
      expect(r.message, slug).toEqual({ tone: 'danger', title: 'This is not valid JSON', text: 'Line 3, column 3: Expected "," or "}"' });
    }
    expect((await run('json-diff', '{"a":1}', {}, '{"a":')).message).toMatchObject({ title: 'The changed JSON is not valid', text: 'Line 1, column 6: The JSON ends too early' });
  });
  it('run their examples', async () => {
    expect((await run('json-escape')).output).toBe('"She said \\"hello\\" and left.\\nSaved to C:\\\\Users\\\\ada\\\\notes.txt\\tdone, café ☕"');
    expect((await run('json-unescape')).output).toBe('She said "hello" and left.\nSaved to C:\\Users\\ada\\notes.txt\tdone, café ☕');
    const flat = await run('json-flatten');
    expect(stat(flat, 'Keys')).toBe('7');
    expect(flat.output).toContain('"user.roles.1": "editor"');
    expect(JSON.parse((await run('json-unflatten')).output!)).toEqual({ user: { name: 'Ada Lovelace', address: { city: 'London', postcode: 'N1 9GU' }, roles: ['admin', 'editor'] }, active: true });
    expect(stat(await run('json-schema-generator'), 'Required')).toBe('11');
    expect((await run('json-to-typescript')).output).toContain('export interface RootItem {');
    const sql = await run('json-to-sql');
    expect(sql.outputName).toBe('items.sql');
    expect(sql.output).toContain("(2, 'Flann O''Brien', NULL, '2024-07-19', 7, FALSE, '[]')");
    expect((await run('jsonpath-tester')).output).toBe('Path\tValue\n$.store.book[0].title\t"Sayings of the Century"\n$.store.book[2].title\t"Moby Dick"');
    const diff = await run('json-diff');
    expect(diff.stats).toEqual([['Added', '3'], ['Removed', '1'], ['Changed', '1']]);
    expect(diff.output!.split('\n')[1]).toBe('Changed\t$.version\t"1.2.0"\t"1.3.0"');
    expect((await run('json-to-yaml')).output).toContain('env:\n  LOG_LEVEL: info\n');
    expect((await run('xml-minifier')).output).toMatch(/^<\?xml version="1.0" encoding="UTF-8"\?><catalog><book id="b1" lang="en">/);
    expect(stat(await run('yaml-formatter'), 'Documents')).toBe('2');
  });
  it('say so when JSON is nested too deeply to follow, and flatten it anyway', async () => {
    const deep = `${'['.repeat(2000)}1${']'.repeat(2000)}`;
    expect((await run('json-schema-generator', deep)).message).toEqual({ tone: 'danger', title: 'This JSON is nested too deeply', text: 'This tool follows up to 400 levels.' });
    expect((await run('json-to-typescript', deep)).message?.title).toBe('This JSON is nested too deeply');
    expect(stat(await run('json-flatten', deep), 'Deepest level')).toBe('2,000');
  });
  it('JSON Unescape formats JSON results when asked and warns about broken characters', async () => {
    const r = await run('json-unescape', '"{\\"a\\":[1,2]}"', { pretty: true });
    expect([r.output, r.outputName]).toEqual(['{\n  "a": [\n    1,\n    2\n  ]\n}', 'unescaped.json']);
    expect((await run('json-unescape', 'x\\ud800')).message?.title).toBe('1 broken character replaced with �');
    expect((await run('json-unescape', 'bad \\q')).message).toMatchObject({ tone: 'danger', text: expect.stringMatching(/^Line 1, column 5: \\q is not a JSON escape/) });
  });
  it('JSON Flatten and Unflatten explain what they could not do', async () => {
    expect((await run('json-flatten', '42')).message?.title).toBe('There is nothing to flatten');
    expect((await run('json-flatten', '[1]', { whole: true })).message?.text).toBe('The top level is an array, and arrays are kept whole.');
    expect((await run('json-flatten', '{"a.b": 1, "c": {"d": 12345678901234567890}}')).message).toMatchObject({ tone: 'warning', title: 'A key contains the separator', text: expect.stringContaining('A number lost precision. JavaScript keeps about 16 significant digits, so 12345678901234567890 became 12345678901234567000.') });
    expect((await run('json-unflatten', '[1, 2]')).message?.title).toBe('Paste a flat JSON object');
    const many = await run('json-unflatten', '[{"a.b": 1}, {"a.0": 2}]');
    expect(JSON.parse(many.output!)).toEqual([{ a: { b: 1 } }, { a: [2] }]);
    expect((await run('json-unflatten', '{"a": 1, "a.b": 2}')).message?.title).toBe('1 key left out');
  });
  it('JSON to SQL names the table after the array it found', async () => {
    const r = await run('json-to-sql', '{"users": [{"id": 1}]}', { dialect: 'sqlserver' });
    expect(r.outputName).toBe('users.sql');
    expect(r.output).toContain('CREATE TABLE [users]');
    expect((await run('json-to-sql', '[{"a": 1}]', { table: 'my table; drop' })).outputName).toBe('my_table_drop.sql');
    expect((await run('json-to-sql', '[]')).message?.title).toBe('There are no rows to insert');
    expect((await run('json-to-sql', '[{}]')).message?.title).toBe('There are no columns');
  });
  it('JSONPath Tester shows values, paths and mistakes', async () => {
    expect((await run('jsonpath-tester', undefined, { path: '$..price', show: 'values' })).output).toBe('[\n  8.95,\n  12.99,\n  8.99,\n  22.99,\n  19.95\n]');
    expect((await run('jsonpath-tester', undefined, { path: '$..bicycle.*', show: 'paths' })).output).toBe('$.store.bicycle.color\n$.store.bicycle.price');
    expect((await run('jsonpath-tester', undefined, { path: '$.nothing' })).message?.title).toBe('No matches');
    expect((await run('jsonpath-tester', undefined, { path: '$.store[' })).message).toMatchObject({ tone: 'danger', title: 'This JSONPath has a mistake', text: expect.stringMatching(/^Column 9: /) });
    expect((await run('jsonpath-tester', undefined, { path: ' ' })).message?.title).toBe('Type a JSONPath expression');
    expect((await run('jsonpath-tester', undefined, { path: '$' })).message?.title).toBe('Long values are shortened in the table');
  });
  it('JSON Diff says when there is no difference', async () => {
    expect((await run('json-diff', '{"a": 1, "b": [1, 2]}', {}, '{"b": [1, 2], "a": 1}')).message).toEqual({ tone: 'success', title: 'No differences', text: 'Both hold the same data. Only the order of keys is different.' });
    expect((await run('json-diff', '[1, 2]', { order: true }, '[2, 1]')).message?.text).toBe('Both hold the same data. Only the order of keys or array items is different.');
    expect((await run('json-diff', '{"a": 1}', {}, '{"a":1}')).message?.text).toBe('Both hold the same data.');
  });
  it('Mock JSON Generator makes JSON or JSON Lines, and repeats with a seed', async () => {
    const a = await run('mock-json-generator', '', { seed: 'demo', count: 3 });
    const b = await run('mock-json-generator', '', { seed: 'demo', count: 3 });
    expect(a.output).toBe(b.output);
    expect(JSON.parse(a.output!)).toHaveLength(3);
    expect(a.message?.title).toBe('Seeded');
    const l = await run('mock-json-generator', '', { format: 'lines', count: 4, fields: 'n: int 1-3' });
    expect(l.outputName).toBe('mock-data.jsonl');
    expect(l.output!.trim().split('\n').map((x) => JSON.parse(x).n).every((n: number) => n >= 1 && n <= 3)).toBe(true);
    expect((await run('mock-json-generator', '', { fields: 'a: word\nb: nope' })).message).toMatchObject({ tone: 'danger', title: 'Check the field list', text: expect.stringMatching(/^Line 2: "nope" is not a type here/) });
    expect(JSON.parse((await run('mock-json-generator', '', { count: 1000 })).output!)).toHaveLength(1000);
  });
  it('YAML tools show YAML errors and the comments note', async () => {
    expect((await run('yaml-formatter', 'a: b\n  c: d')).message).toEqual({ tone: 'danger', title: 'This is not valid YAML', text: 'Line 2, column 4: Bad indentation of a mapping entry' });
    expect((await run('yaml-formatter', 'a: 1')).message).toBeUndefined();
    expect((await run('yaml-formatter', 'b: &x 1\na: *x\n# note', { sort: true })).message).toEqual({ tone: 'info', title: 'Comments are not kept', text: 'Keep a copy of the original if you need them. The keys were not sorted. Sorting would put an alias above the anchor it points to, which YAML does not allow.' });
    expect((await run('json-to-yaml', '[{"a":1},{"a":2}]', { docs: true })).stats).toEqual([['Lines', '3'], ['Documents', '2']]);
  });
  it('XML Minifier reports open markup with its line and column', async () => {
    expect((await run('xml-minifier', '<a>\n  <b x="1>')).message).toEqual({ tone: 'danger', title: 'This is not well-formed XML', text: 'Line 2, column 3: This tag is never closed' });
    expect((await run('xml-minifier', '<a> <!-- c --> </a>', { comments: false })).stats?.length).toBe(3);
  });
  it('cope with about 5 MB of JSON', async () => {
    const text = JSON.stringify(bigRecords());
    expect(text.length).toBeGreaterThan(5_000_000);
    const flat = await run('json-flatten', text);
    expect(stat(flat, 'Deepest level')).toBe('3');
    expect(stat(await run('json-schema-generator', text), 'Properties')).toBe('10');
    expect((await run('json-to-typescript', text)).output).toContain('  score: number | null;');
    expect(stat(await run('json-to-sql', text), 'Statements')).toBe('251');
    expect(stat(await run('jsonpath-tester', text, { path: '$[?(@.score > 99)].id' }), 'Matches')).toBe(String(bigRecords().filter((r) => (r.score ?? 0) > 99).length));
    expect((await run('json-diff', text, {}, text)).message?.title).toBe('No differences');
    const tail = await run('json-diff', text, {}, text.replace('"Person 24999"', '"Someone"'));
    expect(tail.output?.split('\n')[1]).toBe('Changed\t$[24999].name\t"Person 24999"\t"Someone"');
    expect(Number(stat(await run('json-to-yaml', text), 'Lines')!.replace(/,/g, ''))).toBeGreaterThan(25_000 * 10);
    expect((await run('json-escape', text)).output!.length).toBeGreaterThan(text.length);
    expect(stat(await run('json-unflatten', flat.output!), 'Keys read')).toBe(stat(flat, 'Keys'));
  }, 60_000);
});

describe('review fixes', () => {
  it('reads JSON Lines as an array, and points at a bad line by its own number', () => {
    expect(readJsonLines('{"a":1}\n\n{"a":2}\r\n')).toEqual({ ok: true, value: [{ a: 1 }, { a: 2 }], lossy: { count: 0, examples: [] } });
    expect(readJsonLines('\ufeff1\n"two"\nnull')).toMatchObject({ ok: true, value: [1, 'two', null] });
    expect(readJsonLines('{"a":1}\n{"a":2}\n{"a":3,}')).toEqual({ ok: false, error: 'Line 3, column 8: Trailing comma before "}"' });
    // Ordinary JSON with a mistake is not JSON Lines, so its own error is shown.
    expect(readJsonLines('{\n  "a": 1,,\n}')).toBe(null);
    expect(readJsonLines('{"a":1}')).toBe(null);
    expect(readJsonLines('{"a":1}\n\n')).toBe(null);
    expect(readJsonLines('{"id": 12345678901234567890}\n{"id": 2}')).toMatchObject({ ok: true, lossy: { count: 1 } });
  });
  it('stops flattening when deep JSON would make far more key text than it holds', async () => {
    const text = '{"x":1,"a":'.repeat(10_000) + '1' + '}'.repeat(10_000);
    expect(() => flattenJson(JSON.parse(text), { sep: '.', brackets: false, arrays: true })).toThrow(TooLong);
    for (const slug of ['json-flatten', 'json-to-sql']) {
      expect((await run(slug, text, { nested: 'flatten' })).message?.title, slug).toBe('The result is too large');
    }
    // 2,000 levels still work, and the SQL column names are cut to fit quickly.
    const t = performance.now();
    const sql = await run('json-to-sql', '{"x":1,"a":'.repeat(2000) + '1' + '}'.repeat(2000), { nested: 'flatten' });
    expect(stat(sql, 'Columns')).toBe('2,001');
    expect(sql.message?.title).toBe('1,969 column names shortened');
    expect(performance.now() - t).toBeLessThan(3000);
  });
  it('JSON tools take JSON Lines and say so', async () => {
    const sql = await run('json-to-sql', '{"id":1,"n":"a"}\n{"id":2,"n":"b"}\n');
    expect(sql.message).toEqual({ tone: 'info', title: 'Read as JSON Lines: 2 values', text: 'Each line holds one value, so together they are treated as an array.' });
    expect(sql.output).toContain("  (1, 'a'),\n  (2, 'b');");
    expect((await run('jsonpath-tester', '{"a":1}\n{"a":2}', { path: '$[*].a' })).output).toBe('Path\tValue\n$[0].a\t1\n$[1].a\t2');
    expect((await run('json-to-sql', '{"id":1}\n{"id":2,}')).message).toEqual({ tone: 'danger', title: 'This is not valid JSON', text: 'Line 2, column 9: Trailing comma before "}"' });
    const diff = await run('json-diff', '{"a":1}\n{"a":2}', {}, '{"a":1}\n{"a":3}');
    expect(diff.output).toBe('Change\tPath\tBefore\tAfter\nChanged\t$[1].a\t2\t3');
    expect(diff.message?.title).toBe('Read as JSON Lines');
  });
  it('quotes TypeScript property names that are not identifiers, and keeps type names valid', () => {
    const code = toTypeScript(shapeOf({ 'x²': 1, 'a-b': 2, 名前: 3, 'x₁': 4, 'x²y': { k: 1 } }), { root: 'Root', kind: 'interface', exported: false }).code;
    expect(code).toBe('interface Root {\n  "x²": number;\n  "a-b": number;\n  名前: number;\n  "x₁": number;\n  "x²y": XY;\n}\n\ninterface XY {\n  k: number;\n}\n');
    expect(pascal('x²')).toBe('X');
    expect(pascal('٣d')).toBe('Type٣d');
  });
  it('types a SQL column as a date only when every value is a real date the databases read', () => {
    expect(realDay(2024, 2, 29)).toBe(true);
    expect(realDay(2023, 2, 29)).toBe(false);
    expect(realDay(1900, 2, 29)).toBe(false);
    expect(realDay(2000, 2, 29)).toBe(true);
    expect(realDay(0, 1, 1)).toBe(false);
    expect(dateKind('2024-04-31')).toBe(null);
    expect(dateKind('2024-03-01')).toEqual({ kind: 'date', frac: 0 });
    expect(dateKind('2024-03-01 10:00')).toEqual({ kind: 'datetime', frac: 0 });
    expect(dateKind('2024-03-01T10:00:00.25')).toEqual({ kind: 'datetime', frac: 2 });
    expect(dateKind('2024-03-01 24:00')).toBe(null);
    expect(dateKind('2024-03-01T23:59:60Z')).toBe(null);
    expect(dateKind('2024-03-01T10:00:00.1234567+05:30')).toEqual({ kind: 'datetimetz', frac: 7 });
    expect(dateKind('2024-03-01T10:00:00-14:00')).toEqual({ kind: 'datetimetz', frac: 0 });
    expect(dateKind('2024-03-01T10:00:00+15:00')).toBe(null);
    expect(dateKind('2024-03-01t10:00:00z')).toBe(null);
    const opts: SqlOptions = { dialect: 'postgresql', table: 't', create: true, drop: false, batch: 10, nested: 'json' };
    expect(jsonToSql([{ d: '2024-03-01' }, { d: '2023-02-30' }], opts).sql).toContain('"d" TEXT NOT NULL');
    // A plain MySQL DATETIME would drop the milliseconds.
    expect(jsonToSql([{ t: '2024-03-01 10:00:00.123' }, { t: '2024-03-01 10:00:00' }], { ...opts, dialect: 'mysql' }).sql).toContain('`t` DATETIME(3) NOT NULL');
    expect(jsonToSql([{ t: '2024-03-01 10:00:00' }], { ...opts, dialect: 'mysql' }).sql).toContain('`t` DATETIME NOT NULL');
    // SQL Server reads up to 7 digits after the seconds; Go writes 9.
    expect(jsonToSql([{ t: '2024-03-01T10:00:00.1234567Z' }], { ...opts, dialect: 'sqlserver' }).sql).toContain('[t] DATETIMEOFFSET NOT NULL');
    expect(jsonToSql([{ t: '2024-03-01T10:00:00.123456789Z' }], { ...opts, dialect: 'sqlserver' }).sql).toContain('[t] NVARCHAR(255) NOT NULL');
    expect(jsonToSql([{ t: '2024-03-01T10:00:00.123456789Z' }], opts).sql).toContain('"t" TIMESTAMPTZ NOT NULL');
  });
  it('cuts SQL column names to what each database keeps, and reports nested keys that clash', () => {
    expect(fitName('é'.repeat(40), 'postgresql')).toBe('é'.repeat(31));
    expect(fitName('a'.repeat(70), 'mysql')).toHaveLength(64);
    expect(fitName('😀'.repeat(70), 'mysql')).toBe('😀'.repeat(64));
    expect(fitName('a'.repeat(300), 'sqlite')).toHaveLength(300);
    const long = jsonToSql([{ ['é'.repeat(40)]: 1, [`${'é'.repeat(40)}x`]: 2 }], { dialect: 'postgresql', table: 't', create: true, drop: false, batch: 10, nested: 'json' });
    expect(long.shortened).toBe(2);
    expect(long.sql).toContain(`"${'é'.repeat(31)}" INTEGER NOT NULL,\n  "${'é'.repeat(30)}_2" INTEGER NOT NULL`);
    const clash = jsonToSql([{ a: { b: 1 }, a_b: 5 }], { dialect: 'sqlite', table: 't', create: true, drop: false, batch: 10, nested: 'flatten' });
    expect(clash.clashes).toEqual(['a_b']);
  });
  it('JSON to SQL warns about clashing and shortened names', async () => {
    expect((await run('json-to-sql', '[{"a":{"b":1},"a_b":5}]', { nested: 'flatten' })).message).toEqual({ tone: 'warning', title: 'Some nested keys clash with other columns', text: '"a_b" came out twice, so only the first value is kept. Choose Keep as JSON to keep both.' });
    expect((await run('json-to-sql', `[{"${'k'.repeat(70)}": 1}]`, { dialect: 'mysql' })).message?.title).toBe('1 column name shortened');
  });
  it('reads float ranges written either way, and keeps lists and output within limits', () => {
    const f = parseFields('a: float 1 to 50\nb: float 1-5 3\nc: float 2..4\nw: words 200');
    if (!f.ok) throw new Error(f.error);
    for (const r of mockRecords(f.fields, 200, mulberry32(9))) {
      expect(Number(r.a)).toBeGreaterThanOrEqual(1);
      expect(Number(r.a)).toBeLessThanOrEqual(50);
      expect(String(r.a)).toMatch(/^\d+(\.\d{1,2})?$/);
      expect(String(r.b)).toMatch(/^\d(\.\d{1,3})?$/);
      expect(String(r.w).split(' ')).toHaveLength(100);
    }
    expect(parseFields(Array.from({ length: MAX_FIELDS + 1 }, (_, i) => `f${i}: int`).join('\n'))).toEqual({ ok: false, line: MAX_FIELDS + 1, error: `Use at most ${MAX_FIELDS} fields` });
    const p = parseFields('p: paragraph[100]');
    if (!p.ok) throw new Error(p.error);
    const few = mockRecords(p.fields, 1000, mulberry32(1), 200_000);
    expect(few.length).toBeGreaterThan(1);
    expect(few.length).toBeLessThan(1000);
  });
  it('gives each mock record one person, so the name, email and username match', () => {
    const f = parseFields('name: fullName\nfirst: firstName\nemail: email\nuser: username\nfriends: fullName[3]');
    if (!f.ok) throw new Error(f.error);
    const plain = (s: string) => s.normalize('NFD').replace(/[^A-Za-z0-9]/g, '').toLowerCase();
    const recs = mockRecords(f.fields, 200, mulberry32(5));
    for (const r of recs) {
      const [first, ...rest] = String(r.name).split(' ');
      expect(r.first).toBe(first);
      expect(String(r.email).startsWith(`${plain(first)}.${plain(rest.join(' '))}`)).toBe(true);
      expect(String(r.user).startsWith(plain(first))).toBe(true);
    }
    // Items of a list are different people.
    expect(recs.filter((r) => new Set(r.friends as string[]).size > 1).length).toBeGreaterThan(150);
  });
  it('Mock JSON Generator stops at about 10 MB and says so', async () => {
    const r = await run('mock-json-generator', '', { count: 1000, fields: Array.from({ length: 50 }, (_, i) => `p${i}: paragraph[100]`).join('\n') });
    expect(r.message).toEqual({ tone: 'warning', title: expect.stringMatching(/^Stopped at \d+ of 1,000 records$/), text: 'The records reached about 10 MB. Use fewer or shorter fields for more records.' });
    expect(r.output!.length).toBeLessThan(20_000_000);
  });
  it('keeps spaces between elements on one line, and other processing instructions as written', () => {
    const src = '<?xml   version="1.0"?>\n<?php  echo  "a"  ?>\n<r>\n  <p><b>a</b> <i>b</i><br/>\t<i>c</i></p>\n  <q>\n    <x/>\n  </q>\n</r>';
    expect(minifyXml(src, { comments: true }).xml).toBe('<?xml version="1.0"?><?php  echo  "a"  ?><r><p><b>a</b> <i>b</i><br/>\t<i>c</i></p><q><x/></q></r>');
    expect(minifyXml('<p><b>a</b>   <i>b</i></p>', { comments: true, collapse: true }).xml).toBe('<p><b>a</b> <i>b</i></p>');
    // A space before an end tag, or after a start tag, is not between two elements.
    expect(minifyXml('<p> <b>a</b> </p>', { comments: true }).xml).toBe('<p><b>a</b></p>');
  });
  it('YAML Formatter keeps escapes like \\n in double quotes, and explains deep nesting', async () => {
    const neat: FormatYamlOptions = { indent: 2, lineWidth: 80, sort: false, quote: 'single', flow: false };
    const r = await formatYaml('a: "tab\\there"\nb: "\\u00e9"\nc: "line1\\nline2"\nd: \'it\'\'s\'\n', neat);
    expect(r).toMatchObject({ ok: true, yaml: 'a: "tab\\there"\nb: \'é\'\nc: "line1\\nline2"\nd: \'it\'\'s\'\n' });
    if (r.ok) expect(yaml.load(r.yaml)).toEqual({ a: 'tab\there', b: 'é', c: 'line1\nline2', d: "it's" });
    expect(await formatYaml('['.repeat(200) + ']'.repeat(200), neat)).toEqual({ ok: false, error: 'Line 1, column 100: Lists and mappings are nested more than 100 levels deep, which this tool does not follow' });
  });
  it('JSON Diff shares out the work of lining arrays up, then compares by position', () => {
    const lined = jsonDiff([1, 2, 3], [9, 1, 2, 3, 8], { ignoreOrder: false });
    expect([lined.added, lined.removed, lined.changed]).toEqual([2, 0, 0]);
    const byPosition = jsonDiff([1, 2, 3], [9, 1, 2, 3, 8], { ignoreOrder: false, lineUp: 0 });
    expect([byPosition.added, byPosition.removed, byPosition.changed]).toEqual([2, 0, 3]);
    // 1,000 long arrays that all changed: about 7 MB, done in well under the 11 seconds it once took.
    const a = Array.from({ length: 1000 }, (_, i) => ({ id: i, values: Array.from({ length: 1400 }, (_, j) => j * 3 + i) }));
    const b = a.map((x) => ({ ...x, values: x.values.map((v, j) => (j % 2 ? v : -j - 1)) }));
    const t = performance.now();
    expect(jsonDiff(a, b, { ignoreOrder: false }).changed).toBe(700_000);
    expect(performance.now() - t).toBeLessThan(5000);
  }, 20_000);
  it('writes table cells like JSON.stringify, but stops early for huge or very deep values', () => {
    for (const v of [{ b: 1, a: [1, 'x', null, true], 2: { z: {} } }, JSON.parse('{"__proto__": 1, "k": []}'), [[]], 'é😀', -0.5, null]) {
      expect(preview(v)).toBe(JSON.stringify(v));
    }
    expect(preview({ a: 'x'.repeat(500) })).toBe(`{"a":"${'x'.repeat(193)}…`);
    let deep: unknown = 1;
    for (let i = 0; i < 100_000; i++) deep = [deep];
    expect(preview(deep)).toBe(`${'['.repeat(199)}…`);
    const huge = { list: Array.from({ length: 500_000 }, (_, i) => ({ i })) };
    const t = performance.now();
    for (let i = 0; i < 1000; i++) preview(huge);
    expect(performance.now() - t).toBeLessThan(1000);
  });
  it('JSONPath stops writing paths for very deep JSON, and counts every match', async () => {
    const deep = '['.repeat(100_000) + ']'.repeat(100_000);
    const r = await run('jsonpath-tester', deep, { path: '$..*', show: 'paths' });
    expect(stat(r, 'Matches')).toBe('99,999');
    expect(r.message?.title).toMatch(/^Showing the first 2,\d{3} of 99,999 matches$/);
    expect(r.output!.length).toBeLessThan(11_000_000);
  });
  it('JSONPath Tester stops writing whole values at about 10 MB', async () => {
    const text = JSON.stringify({ a: { b: { c: { d: { e: { f: 'x'.repeat(2_000_000) } } } } } });
    const r = await run('jsonpath-tester', text, { path: '$..*', show: 'values' });
    expect(r.message).toEqual({ tone: 'warning', title: 'Showing the first 5 values', text: 'Whole values stop at about 10 MB. Choose Paths and values to see every match, shortened.' });
    expect(JSON.parse(r.output!)).toHaveLength(5);
    expect(stat(r, 'Matches')).toBe('6');
    expect((await run('jsonpath-tester', '{"a": [{"b": 1}, "two"]}', { path: '$.a[*]', show: 'values' })).output).toBe(JSON.stringify([{ b: 1 }, 'two'], null, 2));
  });
  it('fingerprints equal data equally, once per value, however deep', () => {
    const fp = fingerprinter();
    expect(fp({ b: [1, 2], a: 'x' })).toBe(fp({ a: 'x', b: [1, 2] }));
    expect(fp([1, 2])).not.toBe(fp([2, 1]));
    expect(fingerprinter(true)([1, [3, 2]])).toBe(fingerprinter(true)([[2, 3], 1]));
    expect(fp({ a: 'y'.repeat(100) })).not.toBe(fp({ a: `${'y'.repeat(99)}z` }));
    expect(fp(1)).not.toBe(fp('1'));
    expect(fp(null)).not.toBe(fp({}));
    // A chain of 300 arrays around a 2 MB text that differs: once took seconds, as every level was written out again.
    let x: unknown = { p: 'a'.repeat(2_000_000) }, y: unknown = { p: 'b'.repeat(2_000_000) };
    for (let i = 0; i < 300; i++) { x = [x]; y = [y]; }
    const t = performance.now();
    const d = jsonDiff(x, y, { ignoreOrder: false });
    expect([d.changed, d.rows[0].path]).toEqual([1, `$${'[0]'.repeat(300)}.p`]);
    expect(performance.now() - t).toBeLessThan(1000);
  });
  it('JSON to YAML writes an empty array as [] even with separate documents', async () => {
    expect(await toYaml([], { indent: 2, lineWidth: 80, sort: false, quote: 'single', docs: true })).toEqual({ yaml: '[]\n', docs: 1 });
  });
  it('JSON Schema Generator only says every key is required when it marks them so', async () => {
    expect((await run('json-schema-generator', '{"a":1}', { required: false })).message).toBeUndefined();
    expect((await run('json-schema-generator', '{"a":1}')).message?.title).toBe('Made from one object');
  });
  it('JSONPath can list every value of about 5 MB of JSON', () => {
    const data = Array.from({ length: 100_000 }, (_, i) => ({ i, name: `n${i}`, ok: true }));
    expect(evaluate(parsePath('$..*'), data)).toHaveLength(400_000);
    expect(BUDGET).toBeGreaterThanOrEqual(3 * 400_000);
  });
});
