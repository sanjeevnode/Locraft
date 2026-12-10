// Engines for src/tools/more/data-json.ts. The work itself lives in ./lib/data-json*.ts (unit tested);
// this file reads the input, picks the options and turns the results into what the page shows.
// js-yaml loads only when a YAML tool runs.
import { area, num, seg, sel, tog, txt } from '../kit';
import type { TextEngine, TextResult } from '../text';
import { formatBytes } from '@/lib/format';
import {
  entriesToJson, flattenJson, isObject, jsonDiff, jsonEscape, jsonUnescape, lineCol, lossyNote, preview, readJson, readJsonLines, TooLong, unflattenJson,
  type LossyNumbers,
} from './lib/data-json';
import { shapeOf, toJsonSchema, toTypeScript, TooDeep, MAX_DEPTH } from './lib/data-json-infer';
import { jsonToSql, recordsIn, type Dialect } from './lib/data-json-sql';
import { BUDGET, PathError, queryJson, TooMany } from './lib/data-json-path';
import { cryptoRand, hashSeed, MAX_OUTPUT, mockRecords, mulberry32, parseFields } from './lib/data-json-mock';
import { minifyXml, xmlParseError, XmlScanError } from './lib/data-json-xml';
import { formatYaml, toYaml } from './lib/data-json-yaml';

type Message = NonNullable<TextResult['message']>;
const bad = (title: string, text?: string): TextResult => ({ message: { tone: 'danger', title, text } });
const fmtN = (n: number) => n.toLocaleString('en-US');
/** "1 key", "1,969 keys". */
const plural = (n: number, one: string, many = `${one}s`) => `${fmtN(n)} ${n === 1 ? one : many}`;
const bytes = (s: string) => new TextEncoder().encode(s).length;
const lines = (s: string) => (s ? s.split('\n').length - (s.endsWith('\n') ? 1 : 0) : 0);
/** Characters as people count them (an emoji is one, not two). */
const chars = (s: string) => s.length - (s.match(/[\ud800-\udbff][\udc00-\udfff]/g)?.length ?? 0);

/** Roughly the most text the JSONPath Tester writes when it shows whole values. */
const VALUES_LIMIT = 10 * 1024 * 1024;
const JSON_ACCEPT = '.json,.geojson,.jsonl,application/json,text/plain';
const TEXT_ACCEPT = '.txt,.json,.md,.csv,.log,.html,.js,.ts,text/*';
const SEPARATORS: [string, string][] = [['.', 'Dot (a.b)'], ['/', 'Slash (a/b)'], ['_', 'Underscore (a_b)'], ['__', 'Double underscore (a__b)'], [':', 'Colon (a:b)']];
const WIDTHS: [string, string][] = [['80', '80 characters'], ['120', '120 characters'], ['-1', 'Never wrap']];

type Read = { value: unknown; lossy: LossyNumbers; jsonLines: number };
/** Reads JSON input (or JSON Lines, as an array), or gives the error message to show (with its line and column). */
function readInput(s: string, label = 'This is not valid JSON'): Read | TextResult {
  const r = readJson(s);
  if (r.ok) return { value: r.value, lossy: r.lossy, jsonLines: 0 };
  const jl = readJsonLines(s);
  if (jl?.ok) return { value: jl.value, lossy: jl.lossy, jsonLines: jl.value.length };
  return bad(label, jl ? jl.error : r.error);
}
const failed = (r: object): r is TextResult => !('value' in r);
/** Says that JSON Lines were read as an array. */
const linesNote = (r: Read): Message | undefined => (r.jsonLines ? { tone: 'info', title: `Read as JSON Lines: ${plural(r.jsonLines, 'value')}`, text: 'Each line holds one value, so together they are treated as an array.' } : undefined);

/** Runs a tool on deeply nested or very large JSON without crashing the page. */
function guard(fn: () => TextResult | Promise<TextResult>): TextResult | Promise<TextResult> {
  const deep = (e: unknown) => {
    if (e instanceof TooDeep) return bad('This JSON is nested too deeply', `This tool follows up to ${MAX_DEPTH} levels.`);
    if (e instanceof TooLong) return bad('The result is too large', 'Every flat key repeats the keys above it, so this deeply nested JSON would make more than 50 million characters of keys. Try a smaller part of it.');
    // "Invalid string length": the result would be bigger than the browser can hold.
    if (e instanceof RangeError && /invalid (string|array) length/i.test(e.message)) return bad('The result is too large', 'It is bigger than the browser can hold. Try a smaller part of the input.');
    // Chrome and Safari throw a RangeError when the call stack runs out, Firefox an InternalError.
    if (e instanceof RangeError || (e as Error)?.name === 'InternalError') return bad('This JSON is nested too deeply', 'It has more levels than this tool can follow.');
    throw e;
  };
  try { const r = fn(); return r instanceof Promise ? r.catch(deep) : r; } catch (e) { return deep(e); }
}

/** Joins notes into one message, keeping the strongest tone. */
function notes(list: (Message | undefined)[]): Message | undefined {
  const real = list.filter((m): m is Message => Boolean(m));
  if (real.length <= 1) return real[0];
  const rank = { danger: 3, warning: 2, info: 1, success: 0 } as const;
  const top = real.reduce((a, b) => (rank[b.tone] > rank[a.tone] ? b : a));
  return { tone: top.tone, title: top.title, text: [top.text, ...real.filter((m) => m !== top).map((m) => `${m.title}. ${m.text ?? ''}`.trim())].filter(Boolean).join(' ') };
}

const keyList = (keys: string[]) => `${keys.slice(0, 3).map((k) => `"${k}"`).join(', ')}${keys.length > 3 ? ' and others' : ''}`;

// ---------- samples ----------

const ESCAPE_SAMPLE = 'She said "hello" and left.\nSaved to C:\\Users\\ada\\notes.txt\tdone, café ☕';
const UNESCAPE_SAMPLE = '"She said \\"hello\\" and left.\\nSaved to C:\\\\Users\\\\ada\\\\notes.txt\\tdone, caf\\u00e9 \\u2615"';
const NESTED_SAMPLE = '{"user":{"name":"Ada Lovelace","address":{"city":"London","postcode":"N1 9GU"},"roles":["admin","editor"]},"active":true,"tags":[]}';
const FLAT_SAMPLE = '{\n  "user.name": "Ada Lovelace",\n  "user.address.city": "London",\n  "user.address.postcode": "N1 9GU",\n  "user.roles.0": "admin",\n  "user.roles.1": "editor",\n  "active": true\n}';
const PEOPLE_SAMPLE = `[
  {"id": "6f1c2b9e-4d3a-4f6b-9a1e-2c7d8e9f0a1b", "name": "Ada Lovelace", "email": "ada@example.com", "age": 36, "score": 9.5,
   "joined": "2024-03-01T09:30:00Z", "website": "https://example.com/ada", "tags": ["maths", "poetry"],
   "address": {"city": "London", "postcode": "N1 9GU"}},
  {"id": "0b9e8d7c-6a5f-4e3d-8c2b-1a0f9e8d7c6b", "name": "Alan Turing", "email": "alan@example.org", "age": 41, "score": 8,
   "joined": "2025-01-15T14:05:00Z", "website": null, "tags": [],
   "address": {"city": "Manchester", "postcode": "M1 1AE"}, "nickname": "Prof"}
]`;
const SQL_SAMPLE = `[
  {"id": 1, "name": "Ada Lovelace", "email": "ada@example.com", "joined": "2024-03-01", "score": 9.5, "active": true, "tags": ["maths", "poetry"]},
  {"id": 2, "name": "Flann O'Brien", "email": null, "joined": "2024-07-19", "score": 7, "active": false, "tags": []},
  {"id": 3, "name": "Grace Hopper", "email": "grace@example.org", "joined": "2025-02-11", "score": 8.25, "active": true, "tags": ["cobol"]}
]`;
const STORE_SAMPLE = `{
  "store": {
    "book": [
      {"category": "reference", "author": "Nigel Rees", "title": "Sayings of the Century", "price": 8.95},
      {"category": "fiction", "author": "Evelyn Waugh", "title": "Sword of Honour", "price": 12.99},
      {"category": "fiction", "author": "Herman Melville", "title": "Moby Dick", "isbn": "0-553-21311-3", "price": 8.99},
      {"category": "fiction", "author": "J. R. R. Tolkien", "title": "The Lord of the Rings", "isbn": "0-395-19395-8", "price": 22.99}
    ],
    "bicycle": {"color": "red", "price": 19.95}
  },
  "expensive": 10
}`;
const DIFF_A = '{\n  "name": "Locraft",\n  "version": "1.2.0",\n  "tools": ["json", "yaml", "xml"],\n  "owner": {"name": "Ada", "email": "ada@example.com"},\n  "private": true\n}';
const DIFF_B = '{\n  "version": "1.3.0",\n  "name": "Locraft",\n  "tools": ["json", "yaml", "csv", "xml"],\n  "owner": {"name": "Ada", "team": "Tools"},\n  "license": "MIT",\n  "private": true\n}';
const CONFIG_SAMPLE = '{"service":"api","replicas":3,"enabled":true,"env":{"LOG_LEVEL":"info","REGION":"eu-west-1"},"ports":[80,443],"description":"Handles requests from the web app and the mobile apps, with retries and a short cache."}';
const MOCK_FIELDS = `id: index
name: fullName
email: email
age: int 18-90
city: city
joined: date 2020..2025
active: bool
tags: word[1-3]
plan: oneOf free|pro|team`;
const XML_SAMPLE = `<?xml version="1.0" encoding="UTF-8"?>
<!-- Book list, updated weekly -->
<catalog>
  <book id="b1"   lang="en">
    <title>XML for beginners</title>
    <price currency="GBP">19.99</price>
    <note><![CDATA[Covers <tags> & entities]]></note>
  </book>
  <book id="b2" lang="fr">
    <title>Le XML</title>
    <price currency="EUR">24.50</price>
  </book>
</catalog>`;
const YAML_SAMPLE = `# Service settings
service:   api
replicas: 3
env: {LOG_LEVEL: "info", REGION: 'eu-west-1'}
ports: [80, 443]
defaults: &defaults
    retries: 3
    timeout: 30
worker:
    <<: *defaults
    timeout: 60
---
service: "worker"
replicas: 1`;

const sepOpt = (label = 'Separator') => sel('sep', label, '.', SEPARATORS);
const widthOf = (o: Record<string, unknown>) => Number(o.width);

export const TEXT_ENGINES: Record<string, () => TextEngine> = {
  'json-escape': () => ({
    input: 'text', placeholder: 'Type or paste the text to escape…', sample: ESCAPE_SAMPLE, accept: TEXT_ACCEPT,
    options: [tog('quotes', 'Add the surrounding quotes', true), tog('ascii', 'Escape non-ASCII as \\uXXXX', false), tog('slash', 'Escape / as \\/', false)],
    run: (s, o) => {
      if (!s) return {};
      const out = jsonEscape(s, { quotes: Boolean(o.quotes), ascii: Boolean(o.ascii), slash: Boolean(o.slash) });
      return { output: out, outputName: o.quotes ? 'escaped.json' : 'escaped.txt', stats: [['Characters in', fmtN(chars(s))], ['Characters out', fmtN(chars(out))]] };
    },
  }),

  'json-unescape': () => ({
    input: 'text', placeholder: 'Paste a JSON string, with or without its quotes…', sample: UNESCAPE_SAMPLE, accept: TEXT_ACCEPT,
    options: [tog('pretty', 'Format the result when it is JSON', false)],
    run: (s, o) => {
      if (!s.trim()) return {};
      const r = jsonUnescape(s);
      if (!r.ok) return bad('This is not a valid JSON string', `Line ${r.line}, column ${r.col}: ${r.error}`);
      let output = r.text, outputName = 'unescaped.txt';
      if (o.pretty && /^\s*[[{]/.test(r.text)) {
        const j = readJson(r.text);
        if (j.ok) { output = JSON.stringify(j.value, null, 2); outputName = 'unescaped.json'; }
      }
      const message: Message | undefined = r.lone ? { tone: 'warning', title: `${plural(r.lone, 'broken character')} replaced with �`, text: 'A \\uD800 to \\uDFFF escape is half of an emoji or other character and means nothing on its own.' } : undefined;
      return { output, outputName, message, stats: [['Characters', fmtN(chars(r.text))], ['Lines', fmtN(lines(r.text) || 1)]] };
    },
  }),

  'json-flatten': () => ({
    input: 'text', placeholder: 'Paste nested JSON…', sample: NESTED_SAMPLE, accept: JSON_ACCEPT,
    options: [
      sepOpt(),
      tog('whole', 'Keep arrays whole', false),
      seg('index', 'Array index', 'sep', [['sep', 'As a key: a.0'], ['brackets', 'In brackets: a[0]']], (o) => !o.whole),
    ],
    run: (s, o) => guard(() => {
      if (!s.trim()) return {};
      const r = readInput(s);
      if (failed(r)) return r;
      const sep = String(o.sep);
      if (!isObject(r.value) && !(Array.isArray(r.value) && !o.whole)) {
        return { message: { tone: 'info', title: 'There is nothing to flatten', text: Array.isArray(r.value) ? 'The top level is an array, and arrays are kept whole.' : 'The JSON is a single value. Paste an object or an array.' } };
      }
      const flat = flattenJson(r.value, { sep, brackets: o.index === 'brackets', arrays: !o.whole });
      const message = notes([
        flat.clashes.length ? { tone: 'warning', title: 'Some keys clash', text: `${keyList(flat.clashes)} came out twice, so only the first is kept.` } : undefined,
        flat.withSep.length ? { tone: 'warning', title: flat.withSep.length === 1 ? 'A key contains the separator' : 'Some keys contain the separator', text: `${keyList(flat.withSep)} ${flat.withSep.length === 1 ? 'contains' : 'contain'} "${sep}", so unflattening will not give the same JSON. Choose another separator to avoid this.` } : undefined,
        lossyNote(r.lossy),
        linesNote(r),
      ]);
      return { output: entriesToJson(flat.entries), outputName: 'flattened.json', message, stats: [['Keys', fmtN(flat.entries.length)], ['Deepest level', fmtN(flat.depth)]] };
    }),
  }),

  'json-unflatten': () => ({
    input: 'text', placeholder: 'Paste flat JSON, like {"user.name": "Ada"}…', sample: FLAT_SAMPLE, accept: JSON_ACCEPT,
    options: [sepOpt(), tog('arrays', 'Turn number keys into arrays', true)],
    run: (s, o) => guard(() => {
      if (!s.trim()) return {};
      const r = readInput(s);
      if (failed(r)) return r;
      const opts = { sep: String(o.sep), arrays: Boolean(o.arrays) };
      let value: unknown, conflicts: string[] = [], gaps = 0, keys = 0;
      if (isObject(r.value)) ({ value, conflicts, gaps, keys } = unflattenJson(r.value, opts));
      else if (Array.isArray(r.value) && r.value.every(isObject)) {
        value = r.value.map((x) => { const u = unflattenJson(x as Record<string, unknown>, opts); conflicts.push(...u.conflicts); gaps += u.gaps; keys += u.keys; return u.value; });
      } else return bad('Paste a flat JSON object', 'For example {"user.name": "Ada", "user.roles.0": "admin"}, or an array of such objects.');
      const message = notes([
        conflicts.length ? { tone: 'warning', title: `${plural(conflicts.length, 'key')} left out`, text: `${keyList(conflicts)} would put a value where another key already has one.` } : undefined,
        gaps ? { tone: 'info', title: `${plural(gaps, 'gap')} filled with null`, text: 'Some arrays skip index numbers, so the missing items are null.' } : undefined,
        lossyNote(r.lossy),
        linesNote(r),
      ]);
      const top = Array.isArray(value) ? value.length : isObject(value) ? Object.keys(value).length : 0;
      return { output: JSON.stringify(value, null, 2), outputName: 'nested.json', message, stats: [['Keys read', fmtN(keys)], [Array.isArray(value) ? 'Items' : 'Top-level keys', fmtN(top)]] };
    }),
  }),

  'json-schema-generator': () => ({
    input: 'text', placeholder: 'Paste sample JSON: one object, or an array of them…', sample: PEOPLE_SAMPLE, accept: JSON_ACCEPT,
    options: [
      txt('title', 'Title', '', 'For example: Person'),
      tog('required', 'Mark keys in every object as required', true),
      tog('formats', 'Detect formats (date-time, email, URI, UUID)', true),
      tog('additional', 'Allow keys the sample does not have', true),
    ],
    run: (s, o) => guard(() => {
      if (!s.trim()) return {};
      const r = readInput(s);
      if (failed(r)) return r;
      const res = toJsonSchema(shapeOf(r.value), { title: String(o.title), formats: Boolean(o.formats), required: Boolean(o.required), additional: Boolean(o.additional) });
      const message = notes([
        isObject(r.value) && o.required ? { tone: 'info', title: 'Made from one object', text: 'Every key is marked as required. Paste an array of several objects to learn which keys are optional.' } : undefined,
        linesNote(r),
      ]);
      return { output: JSON.stringify(res.schema, null, 2), outputName: 'schema.json', message, stats: [['Properties', fmtN(res.props)], ['Required', fmtN(res.required)]] };
    }),
  }),

  'json-to-typescript': () => ({
    input: 'text', placeholder: 'Paste sample JSON: one object, or an array of them…', sample: PEOPLE_SAMPLE, accept: JSON_ACCEPT,
    options: [
      txt('root', 'Root name', 'Root', 'Root', undefined, true),
      seg('kind', 'Write as', 'interface', [['interface', 'Interfaces'], ['type', 'Type aliases']]),
      tog('export', 'Export the types', true),
    ],
    run: (s, o) => guard(() => {
      if (!s.trim()) return {};
      const r = readInput(s);
      if (failed(r)) return r;
      const res = toTypeScript(shapeOf(r.value), { root: String(o.root), kind: o.kind === 'type' ? 'type' : 'interface', exported: Boolean(o.export) });
      const message = notes([
        isObject(r.value) ? { tone: 'info', title: 'Made from one object', text: 'No key is optional. Paste an array of several objects to find the keys that are sometimes missing.' } : undefined,
        linesNote(r),
      ]);
      return { output: res.code, outputName: 'types.ts', message, stats: [['Types', fmtN(res.count)]] };
    }),
  }),

  'json-to-sql': () => ({
    input: 'text', placeholder: 'Paste a JSON array of objects…', sample: SQL_SAMPLE, accept: JSON_ACCEPT,
    options: [
      sel('dialect', 'Database', 'postgresql', [['mysql', 'MySQL or MariaDB'], ['postgresql', 'PostgreSQL'], ['sqlite', 'SQLite'], ['sqlserver', 'SQL Server']]),
      txt('table', 'Table name', '', 'items', undefined, true),
      num('batch', 'Rows per INSERT', 1, 1000, 100),
      seg('nested', 'Nested objects', 'json', [['json', 'Keep as JSON'], ['flatten', 'Split into columns']]),
      tog('create', 'Include CREATE TABLE', true),
      tog('drop', 'Add DROP TABLE IF EXISTS', false),
    ],
    run: (s, o) => guard(() => {
      if (!s.trim()) return {};
      const r = readInput(s);
      if (failed(r)) return r;
      const found = recordsIn(r.value);
      if (!found || !found.records.length) return bad('There are no rows to insert', 'Paste an array of objects, like [{"id": 1, "name": "Ada"}].');
      const table = String(o.table).trim() || found.key || 'items';
      const dialect = o.dialect as Dialect;
      const res = jsonToSql(found.records, { dialect, table, create: Boolean(o.create), drop: Boolean(o.drop), batch: Number(o.batch), nested: o.nested === 'flatten' ? 'flatten' : 'json' });
      if (!res.columns) return bad('There are no columns', 'The objects have no keys, so there is nothing to put in a table.');
      const message = notes([
        res.clashes.length ? { tone: 'warning', title: 'Some nested keys clash with other columns', text: `${keyList(res.clashes)} came out twice, so only the first value is kept. Choose Keep as JSON to keep both.` } : undefined,
        res.nul ? { tone: 'warning', title: `${plural(res.nul, 'NUL character')} removed`, text: 'This database cannot store the NUL character in text.' } : undefined,
        res.shortened ? { tone: 'info', title: `${plural(res.shortened, 'column name')} shortened`, text: 'This database allows shorter names, so long ones are cut to fit.' } : undefined,
        dialect === 'sqlite' && res.kinds.some((k) => k === 'bool' || k.startsWith('date')) ? { tone: 'info', title: 'SQLite has no date or true/false types', text: 'Dates are stored as text, and true and false as 1 and 0.' } : undefined,
        lossyNote(r.lossy),
        linesNote(r),
      ]);
      const file = `${table.replace(/[^\w.-]+/g, '_').replace(/^\.+/, '') || 'items'}.sql`;
      return { output: res.sql, outputName: file, message, stats: [['Rows', fmtN(res.rows)], ['Columns', fmtN(res.columns)], ['Statements', fmtN(res.statements)]] };
    }),
  }),

  'jsonpath-tester': () => ({
    input: 'text', placeholder: 'Paste JSON to search…', sample: STORE_SAMPLE, accept: JSON_ACCEPT,
    options: [
      txt('path', 'JSONPath, for example $..price or $.items[0]', '$.store.book[?(@.price < 10)].title', '$.store.book[*].author', undefined, true),
      seg('show', 'Show', 'table', [['table', 'Paths and values'], ['values', 'Values as JSON'], ['paths', 'Paths only']]),
    ],
    run: (s, o) => guard(() => {
      if (!s.trim()) return {};
      const expr = String(o.path);
      if (!expr.trim()) return { message: { tone: 'info', title: 'Type a JSONPath expression', text: 'For example $.store.book[*].author, or $..price to find every price.' } };
      const r = readInput(s);
      if (failed(r)) return r;
      let res;
      try { res = queryJson(expr, r.value); } catch (e) {
        if (e instanceof PathError) return bad('This JSONPath has a mistake', `Column ${e.pos + 1}: ${e.message}`);
        if (e instanceof TooMany) return bad('This query reaches too many values', `It went past ${fmtN(BUDGET)} values on the way. Make the path more specific.`);
        throw e;
      }
      const stats: [string, string][] = [['Matches', fmtN(res.total)]];
      if (!res.total) return { stats, message: { tone: 'info', title: 'No matches', text: 'Nothing in the JSON fits this path.' } };
      const message = notes([
        res.total > res.matches.length ? { tone: 'warning', title: `Showing the first ${fmtN(res.matches.length)} of ${fmtN(res.total)} matches`, text: 'Make the path more specific to see the rest.' } : undefined,
        o.show === 'table' && res.matches.some((m) => preview(m.value).endsWith('…')) ? { tone: 'info', title: 'Long values are shortened in the table', text: 'Choose Values as JSON to see them in full.' } : undefined,
        lossyNote(r.lossy),
        linesNote(r),
      ]);
      if (o.show === 'values') {
        // A match can hold most of the file ($..* lists every parent too), so stop at about 10 MB of values.
        const parts: string[] = [];
        let size = 0;
        for (const m of res.matches) {
          const part = `  ${JSON.stringify(m.value, null, 2).replace(/\n/g, '\n  ')}`;
          if (parts.length && size + part.length > VALUES_LIMIT) break;
          parts.push(part);
          size += part.length;
        }
        const cut = parts.length < res.matches.length
          ? { tone: 'warning' as const, title: `Showing the first ${parts.length === 1 ? 'value' : `${fmtN(parts.length)} values`}`, text: `Whole values stop at about ${Math.round(VALUES_LIMIT / 1_048_576)} MB. Choose Paths and values to see every match, shortened.` }
          : undefined;
        return { stats, message: notes([cut, message]), output: parts.length ? `[\n${parts.join(',\n')}\n]` : '[]', outputName: 'matches.json' };
      }
      if (o.show === 'paths') return { stats, message, output: res.matches.map((m) => m.path).join('\n'), outputName: 'paths.txt' };
      return { stats, message, output: `Path\tValue\n${res.matches.map((m) => `${m.path}\t${preview(m.value)}`).join('\n')}`, outputName: 'matches.tsv' };
    }),
  }),

  'json-diff': () => ({
    input: 'pair', labels: ['Original JSON', 'Changed JSON'], placeholder: 'Paste JSON…', sample: DIFF_A, sample2: DIFF_B, accept: JSON_ACCEPT,
    options: [tog('order', 'Ignore array order', false)],
    run: (s, o, second = '') => guard(() => {
      if (!s.trim() || !second.trim()) return {};
      const a = readInput(s, 'The original JSON is not valid');
      if (failed(a)) return a;
      const b = readInput(second, 'The changed JSON is not valid');
      if (failed(b)) return b;
      const d = jsonDiff(a.value, b.value, { ignoreOrder: Boolean(o.order) });
      const stats: [string, string][] = [['Added', fmtN(d.added)], ['Removed', fmtN(d.removed)], ['Changed', fmtN(d.changed)]];
      const total = d.added + d.removed + d.changed;
      const lossy = notes([
        lossyNote({ count: a.lossy.count + b.lossy.count, examples: [...a.lossy.examples, ...b.lossy.examples] }),
        a.jsonLines || b.jsonLines ? { tone: 'info', title: 'Read as JSON Lines', text: 'Each line holds one value, so the lines are compared as an array.' } : undefined,
      ]);
      if (!total) {
        const sameText = JSON.stringify(a.value) === JSON.stringify(b.value);
        return { stats, message: notes([{ tone: 'success', title: 'No differences', text: sameText ? 'Both hold the same data.' : `Both hold the same data. Only the ${o.order ? 'order of keys or array items' : 'order of keys'} is different.` }, lossy]) };
      }
      const message = notes([
        d.rows.length < total ? { tone: 'warning', title: `Showing the first ${fmtN(d.rows.length)} of ${fmtN(total)} differences`, text: 'The counts above include them all.' } : undefined,
        d.rows.some((x) => preview(x.before).endsWith('…') || preview(x.after).endsWith('…')) ? { tone: 'info', title: 'Long values are shortened in the table', text: 'The paths show where to find them.' } : undefined,
        lossy,
      ]);
      const body = d.rows.map((x) => `${x.kind}\t${x.path}\t${preview(x.before)}\t${preview(x.after)}`).join('\n');
      return { stats, message, output: `Change\tPath\tBefore\tAfter\n${body}`, outputName: 'json-diff.tsv' };
    }),
  }),

  'json-to-yaml': () => ({
    input: 'text', placeholder: 'Paste JSON…', sample: CONFIG_SAMPLE, accept: JSON_ACCEPT,
    options: [
      seg('indent', 'Indent', '2', [['2', '2 spaces'], ['4', '4 spaces']]),
      sel('width', 'Wrap long text at', '80', WIDTHS),
      seg('quote', 'Quotes when needed', 'single', [['single', "Single '"], ['double', 'Double "']]),
      tog('sort', 'Sort keys A to Z', false),
      tog('docs', 'Write a top-level array as separate documents', false),
    ],
    run: (s, o) => guard(async () => {
      if (!s.trim()) return {};
      const r = readInput(s);
      if (failed(r)) return r;
      const res = await toYaml(r.value, { indent: Number(o.indent), lineWidth: widthOf(o), sort: Boolean(o.sort), quote: o.quote === 'double' ? 'double' : 'single', docs: Boolean(o.docs) });
      const stats: [string, string][] = [['Lines', fmtN(lines(res.yaml))]];
      if (res.docs > 1) stats.push(['Documents', fmtN(res.docs)]);
      return { output: res.yaml, outputName: 'converted.yaml', stats, message: notes([lossyNote(r.lossy), linesNote(r)]) };
    }),
  }),

  'mock-json-generator': () => ({
    input: 'none', action: 'Generate',
    options: [
      area('fields', 'Fields: one per line, written as name: type', MOCK_FIELDS, 'name: fullName', 10, true),
      num('count', 'How many records', 1, 1000, 10),
      txt('seed', 'Seed (optional)', '', 'Same seed, same data', undefined, true),
      seg('format', 'Format', 'array', [['array', 'JSON array'], ['lines', 'JSON Lines']]),
    ],
    run: (_s, o) => {
      const parsed = parseFields(String(o.fields));
      if (!parsed.ok) return bad('Check the field list', `Line ${parsed.line}: ${parsed.error}.`.replace(/\.\.$/, '.'));
      const seed = String(o.seed).trim();
      const rand = seed ? mulberry32(hashSeed(seed)) : cryptoRand();
      const count = Math.max(1, Math.min(1000, Math.floor(Number(o.count)) || 1));
      const records = mockRecords(parsed.fields, count, rand, MAX_OUTPUT);
      const jsonl = o.format === 'lines';
      const message = notes([
        records.length < count ? { tone: 'warning', title: `Stopped at ${fmtN(records.length)} of ${fmtN(count)} records`, text: `The records reached about ${Math.round(MAX_OUTPUT / 1_048_576)} MB. Use fewer or shorter fields for more records.` } : undefined,
        seed ? { tone: 'info', title: 'Seeded', text: `The seed "${seed.length > 40 ? `${seed.slice(0, 39)}…` : seed}" gives the same records every time.` } : undefined,
      ]);
      return {
        output: jsonl ? `${records.map((x) => JSON.stringify(x)).join('\n')}\n` : JSON.stringify(records, null, 2),
        outputName: jsonl ? 'mock-data.jsonl' : 'mock-data.json',
        stats: [['Records', fmtN(records.length)], ['Fields', fmtN(parsed.fields.length)]],
        message,
      };
    },
  }),

  'xml-minifier': () => ({
    input: 'text', placeholder: 'Paste XML…', sample: XML_SAMPLE, accept: '.xml,.svg,.xsd,.xsl,.rss,.atom,.plist,text/xml,application/xml,text/plain',
    options: [tog('comments', 'Remove comments', true), tog('collapse', 'Also collapse spaces inside text', false)],
    run: (s, o) => {
      if (!s.trim()) return {};
      const invalid = xmlParseError(s);
      if (invalid) return bad('This is not well-formed XML', invalid);
      let res;
      try { res = minifyXml(s, { comments: Boolean(o.comments), collapse: Boolean(o.collapse) }); } catch (e) {
        if (e instanceof XmlScanError) { const p = lineCol(s, e.offset); return bad('This is not well-formed XML', `Line ${p.line}, column ${p.col}: ${e.message}`); }
        throw e;
      }
      const a = bytes(s), b = bytes(res.xml);
      const stats: [string, string][] = [['Before', formatBytes(a)], ['After', formatBytes(b)], ['Saved', a ? `${Math.max(0, Math.round((1 - b / a) * 100))}%` : '0%']];
      if (o.comments) stats.push(['Comments removed', fmtN(res.comments)]);
      return { output: res.xml, outputName: 'minified.xml', stats };
    },
  }),

  'yaml-formatter': () => ({
    input: 'text', placeholder: 'Paste YAML…', sample: YAML_SAMPLE, accept: '.yaml,.yml,text/yaml,application/yaml,text/plain',
    options: [
      seg('indent', 'Indent', '2', [['2', '2 spaces'], ['4', '4 spaces']]),
      sel('width', 'Wrap long text at', '80', WIDTHS),
      seg('quote', 'Quotes when needed', 'single', [['single', "Single '"], ['double', 'Double "']]),
      tog('sort', 'Sort keys A to Z', false),
      tog('flow', 'Keep inline [lists] and {maps}', false),
    ],
    run: async (s, o) => {
      if (!s.trim()) return {};
      const r = await formatYaml(s, { indent: Number(o.indent), lineWidth: widthOf(o), sort: Boolean(o.sort), quote: o.quote === 'double' ? 'double' : 'single', flow: Boolean(o.flow) });
      if (!r.ok) return bad('This is not valid YAML', r.error);
      const message = notes([
        r.comments ? { tone: 'info', title: 'Comments are not kept', text: 'Keep a copy of the original if you need them.' } : undefined,
        r.unsorted ? { tone: 'info', title: 'The keys were not sorted', text: 'Sorting would put an alias above the anchor it points to, which YAML does not allow.' } : undefined,
      ]);
      return { output: r.yaml, outputName: 'formatted.yaml', message, stats: [['Documents', fmtN(r.docs)], ['Lines', fmtN(lines(r.yaml))]] };
    },
  }),
};
