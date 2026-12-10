import { describe, expect, it } from 'vitest';
import {
  TEXT_ENGINES, textEngineFor, cleanText, findJsonError, convertCase, countCharacters, countWords, dedupeLines, encodeEntities, fromBase64, jsonErrorPosition,
  lorem, parseHexOrRgb, parseTimestamp, relativeTime, rgbToHsl, rgbToOklch, sortLines, toBase64, uuid, wrapText,
} from '@/engines/text';
import { BATCH_OF, RUNNER } from '@/tools/registry';
import { defaultOptions } from '@/engines';

const run = async (slug: string, input: string, opts: Record<string, unknown> = {}) => {
  const e = TEXT_ENGINES[slug]();
  return e.run(input, { ...defaultOptions(e), ...opts } as never);
};

describe('text helpers', () => {
  it('converts case', () => {
    expect(convertCase('hello big world', 'title')).toBe('Hello Big World');
    expect(convertCase('HELLO. how are you? fine', 'sentence')).toBe('Hello. How are you? Fine');
    expect(convertCase('Hello big World', 'camel')).toBe('helloBigWorld');
    expect(convertCase('helloBigWorld', 'snake')).toBe('hello_big_world');
    expect(convertCase('Hello Big World', 'kebab')).toBe('hello-big-world');
    expect(convertCase('hello big world', 'constant')).toBe('HELLO_BIG_WORLD');
    expect(convertCase('XMLHttpRequest', 'snake')).toBe('xml_http_request');
  });
  it('cleans, dedupes, sorts and wraps', () => {
    expect(cleanText('  a   b  \n\n  c ', { trim: true, spaces: true, blank: true })).toBe('a b\nc');
    expect(cleanText('<b>x</b> y', { tags: true })).toBe('x y');
    expect(dedupeLines('a\nA\nb\na', true, true)).toEqual({ text: 'a\nb', removed: 2, total: 4 });
    expect(sortLines('b\na\nC', 'az', true, false)).toBe('a\nb\nC');
    expect(sortLines('item10\nitem2\nitem1', 'natural', true, false)).toBe('item1\nitem2\nitem10');
    expect(sortLines('aaa\nb\ncc', 'short', true, false)).toBe('b\ncc\naaa');
    expect(wrapText('one two three four', 9)).toBe('one two\nthree\nfour');
  });
  it('counts words and characters', () => {
    const c = countWords('Hello world. This is Locraft!\n\nSecond paragraph.');
    expect(c.words).toBe(7);
    expect(c.sentences).toBe(3);
    expect(c.paragraphs).toBe(2);
    const ch = countCharacters('Héllo 👍🏽 12');
    expect(ch.characters).toBe(10);
    expect(ch.digits).toBe(2);
    expect(ch.bytes).toBe(new TextEncoder().encode('Héllo 👍🏽 12').length);
  });
  it('encodes Base64 and entities safely for any language', () => {
    expect(toBase64('héllo ✓', false)).toBe('aMOpbGxvIOKckw==');
    expect(fromBase64('aMOpbGxvIOKckw==')).toBe('héllo ✓');
    expect(fromBase64(toBase64('ünïcødé?/+', true))).toBe('ünïcødé?/+');
    expect(encodeEntities('<a href="x">Tom & "Jerry"</a>', false)).toBe('&lt;a href=&quot;x&quot;&gt;Tom &amp; &quot;Jerry&quot;&lt;/a&gt;');
    expect(encodeEntities('é', true)).toBe('&#233;');
  });
  it('makes valid UUIDs', () => {
    expect(uuid('v4')).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(uuid('v7')).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
  it('generates lorem ipsum', () => {
    let i = 0;
    const rand = () => (i++ % 10) / 10;
    expect(lorem('words', 5, false, rand).split(' ')).toHaveLength(5);
    expect(lorem('paragraphs', 2, true, rand).startsWith('Lorem ipsum dolor sit amet')).toBe(true);
    expect(lorem('paragraphs', 3, false, rand).split('\n\n')).toHaveLength(3);
  });
  it('reads timestamps', () => {
    expect(parseTimestamp('1767225600')).toBe(1767225600000);
    expect(parseTimestamp('1767225600000')).toBe(1767225600000);
    expect(parseTimestamp('2026-01-01T00:00:00Z')).toBe(Date.UTC(2026, 0, 1));
    expect(parseTimestamp('not a date')).toBeNull();
    expect(relativeTime(Date.now() - 3 * 864e5)).toBe('3 days ago');
  });
  it('converts colours', () => {
    expect(parseHexOrRgb('#6b5b8c')).toEqual([107, 91, 140, 1]);
    expect(parseHexOrRgb('#fff')).toEqual([255, 255, 255, 1]);
    expect(parseHexOrRgb('rgb(10 20 30 / 50%)')).toEqual([10, 20, 30, 0.5]);
    expect(rgbToHsl(255, 0, 0)).toEqual([0, 100, 50]);
    const [L, C] = rgbToOklch(255, 255, 255);
    expect(L).toBeCloseTo(1, 3);
    expect(C).toBeLessThan(0.001);
  });
  it('locates JSON errors', () => {
    let err: unknown;
    try { JSON.parse('{\n  "a": 1,\n  "b": }'); } catch (e) { err = e; }
    expect(jsonErrorPosition('{\n  "a": 1,\n  "b": }', err)).toBe('Line 3, column 8: A value is missing here');
    expect(jsonErrorPosition('[1, 2,]')).toBe('Line 1, column 7: Trailing comma before "]"');
    expect(jsonErrorPosition("{'a': 1}")).toBe('Line 1, column 2: Keys must be in "double quotes"');
    expect(findJsonError('{"a": [1, {"b": null}], "c": -1.5e3}')).toBeNull();
  });
});

describe('text engines', () => {
  it('every text tool in the registry has an engine', () => {
    for (const [slug, kind] of Object.entries(RUNNER)) if (kind === 'text' && !(slug in BATCH_OF)) expect(textEngineFor(slug), slug).toBeTruthy(); // batch tools: batches.test.ts
  });
  it('formats and validates JSON', async () => {
    expect((await run('json-formatter', '{"b":1,"a":[1,2]}', { sort: true })).output).toBe('{\n  "a": [\n    1,\n    2\n  ],\n  "b": 1\n}');
    expect((await run('json-formatter', '{bad')).message?.tone).toBe('danger');
    expect((await run('json-validator', '[1,2,3]')).message?.title).toBe('Valid JSON');
    expect((await run('json-minifier', '{ "a" : 1 }')).output).toBe('{"a":1}');
  });
  it('converts YAML and Markdown', async () => {
    expect(JSON.parse((await run('yaml-to-json', 'a: 1\nb: [x, y]\n')).output!)).toEqual({ a: 1, b: ['x', 'y'] });
    expect((await run('markdown-to-html', '# Hi\n\n**bold**')).output).toContain('<h1>Hi</h1>');
  });
  it('hashes with known test vectors', async () => {
    const rows = Object.fromEntries((await run('hash-generator', 'abc')).rows!);
    expect(rows['MD5']).toBe('900150983cd24fb0d6963f7d28e17f72');
    expect(rows['SHA-256']).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
  it('parses URLs, decodes JWTs and tests regexes', async () => {
    const url = Object.fromEntries((await run('url-parser', 'https://a.b:8080/p?q=1#h')).rows!);
    expect(url['Port']).toBe('8080');
    expect(url['Parameter: q']).toBe('1');
    const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMiLCJleHAiOjEwMDAwMDAwMDB9.sig';
    const j = await run('jwt-decoder', jwt);
    expect(j.message?.title).toBe('This token has expired');
    expect(Object.fromEntries(j.rows!)['Subject']).toBe('123');
    const r = await run('regex-tester', 'a1 b22 c333', { pattern: '\\d+', flags: 'g' });
    expect(r.rows).toHaveLength(3);
    expect((await run('regex-tester', 'x', { pattern: '(' })).message?.title).toBe('Invalid pattern');
  });
});
