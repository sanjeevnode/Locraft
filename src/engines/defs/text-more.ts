// Text-style tools added in Milestone 3: QR codes, Base64 images, CSV ↔ JSON, comparison,
// JSON viewer and code formatters. Each library loads only when its tool runs.
import { col, num, rng, seg, sel, tog, type OptionSpec } from '../kit';
import { charsets, makePassword, passwordBits, strengthLabel, type CharClass } from '../passwords';
import type { TextEngine, TextResult } from '../text';
import { formatBytes } from '@/lib/format';

const ok = (title: string, text?: string): TextResult['message'] => ({ tone: 'success', title, text });
const bad = (title: string, text?: string): TextResult['message'] => ({ tone: 'danger', title, text });
const fmtN = (n: number) => n.toLocaleString('en');
const bytes = (s: string) => new TextEncoder().encode(s).length;
const indentOpt: OptionSpec = seg('indent', 'Indent', '2', [['2', '2 spaces'], ['4', '4 spaces'], ['tab', 'Tab']]);
const indentOf = (v: unknown) => (v === 'tab' ? '\t' : ' '.repeat(Number(v)));
const delimOpt = (label = 'Delimiter'): OptionSpec => sel('delimiter', label, 'auto', [['auto', 'Detect automatically'], [',', 'Comma ,'], [';', 'Semicolon ;'], ['\t', 'Tab'], ['|', 'Pipe |']]);

function saved(before: string, after: string): [string, string][] {
  const a = bytes(before), b = bytes(after);
  return [['Before', formatBytes(a)], ['After', formatBytes(b)], ['Saved', a ? `${Math.max(0, Math.round((1 - b / a) * 100))}%` : '0%']];
}

/** Turns nested objects into flat "a.b.c" columns for CSV and spreadsheets. */
export function flatten(value: unknown, prefix = '', out: Record<string, unknown> = {}): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const entries = Object.entries(value as Record<string, unknown>);
    if (!entries.length && prefix) out[prefix] = '';
    for (const [k, v] of entries) flatten(v, prefix ? `${prefix}.${k}` : k, out);
  } else if (Array.isArray(value)) {
    out[prefix || 'value'] = value.every((v) => v === null || typeof v !== 'object') ? value.join('; ') : JSON.stringify(value);
  } else {
    out[prefix || 'value'] = value;
  }
  return out;
}

/** Finds the list of records in parsed JSON: an array, or the first array inside an object. */
export function recordsOf(data: unknown): unknown[] | null {
  if (Array.isArray(data)) return data;
  if (data && typeof data === 'object') {
    for (const v of Object.values(data as Record<string, unknown>)) if (Array.isArray(v)) return v;
    return [data];
  }
  return null;
}

export function jsonToRows(data: unknown): { columns: string[]; rows: Record<string, unknown>[] } | null {
  const records = recordsOf(data);
  if (!records) return null;
  const rows = records.map((r) => flatten(r));
  const columns: string[] = [];
  const seen = new Set<string>();
  for (const r of rows) for (const k of Object.keys(r)) if (!seen.has(k)) { seen.add(k); columns.push(k); }
  return { columns, rows };
}

async function parseJson(input: string): Promise<{ data?: unknown; error?: string }> {
  try { return { data: JSON.parse(input) }; } catch (e) {
    const { jsonErrorPosition } = await import('../text');
    return { error: jsonErrorPosition(input, e) };
  }
}

function base64Bytes(input: string): Uint8Array | null {
  const raw = input.trim().replace(/^data:[^,]*,/i, '').replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
  if (!raw || !/^[A-Za-z0-9+/]*={0,2}$/.test(raw)) return null;
  try {
    const bin = atob(raw.padEnd(raw.length + ((4 - (raw.length % 4)) % 4), '='));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch { return null; }
}

export const MORE_TEXT_ENGINES: Record<string, () => TextEngine> = {
  'password-generator': () => ({
    input: 'none', action: 'Generate',
    options: [
      rng('length', 'Length', 8, 64, 20),
      tog('upper', 'Capital letters (A to Z)', true),
      tog('lower', 'Small letters (a to z)', true),
      tog('digits', 'Numbers (0 to 9)', true),
      tog('symbols', 'Symbols (! @ # and more)', true),
      tog('clear', 'Leave out look-alikes (0 O o 1 l I)', false),
      num('count', 'How many', 1, 50, 5),
    ],
    run: (_s, o) => {
      const classes = (['upper', 'lower', 'digits', 'symbols'] as CharClass[]).filter((c) => o[c]);
      if (!classes.length) return { message: bad('Choose at least one kind of character') };
      const sets = charsets(classes, Boolean(o.clear));
      const length = Math.round(Number(o.length));
      const list = Array.from({ length: Math.max(1, Math.min(50, Number(o.count) || 1)) }, () => makePassword(length, sets));
      const bits = Math.floor(passwordBits(length, sets.map((x) => x.length)));
      const { label, tone } = strengthLabel(bits);
      return {
        output: list.join('\n'),
        outputName: 'passwords.txt',
        message: { tone, title: label, text: `${bits} bits of randomness in each password. Made on this device and not saved.` },
      };
    },
  }),
  'qr-code-generator': () => ({
    input: 'text', placeholder: 'A link, text, phone number or Wi-Fi details…', sample: 'https://locraft.sanjeevnode.in',
    options: [
      seg('format', 'Format', 'png', [['png', 'PNG'], ['svg', 'SVG']]),
      rng('size', 'Size', 128, 2048, 512, 'px', 64),
      sel('level', 'Error correction', 'M', [['L', 'Low (7%): smallest code'], ['M', 'Medium (15%)'], ['Q', 'Quartile (25%)'], ['H', 'High (30%): survives damage']]),
      rng('margin', 'Quiet zone', 0, 8, 2, ' modules'),
      col('dark', 'Code colour', '#000000'),
      col('light', 'Background', '#ffffff'),
    ],
    run: async (input, o) => {
      const text = input.trim();
      if (!text) return {};
      const { makeQr } = await import('../imagetools');
      const QR = (await import('qrcode')).default;
      try {
        const info = QR.create(text, { errorCorrectionLevel: o.level as 'L' | 'M' | 'Q' | 'H' });
        const blob = await makeQr(text, { format: o.format as 'png' | 'svg', size: Number(o.size), level: String(o.level), margin: Number(o.margin), dark: String(o.dark), light: String(o.light) });
        return {
          file: { blob, name: `qr-code.${o.format}` },
          stats: [['Characters', fmtN(text.length)], ['QR version', String(info.version)], ['Grid', `${info.modules.size} × ${info.modules.size}`]],
        };
      } catch (e) {
        return { message: bad('Too much text for one QR code', String((e as Error).message || e)) };
      }
    },
  }),

  'base64-to-image': () => ({
    input: 'text', placeholder: 'Paste a data URL (data:image/png;base64,…) or plain Base64…',
    sample: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAPUlEQVR4nGNgGHHgPxImWTMpBvwnAtPOAEzNZBhCtgEUaabcAIq9QJEBuDRjiQ3SDCAhLZDuApKiEZ8GMgAAxOg/wf5Zg50AAAAASUVORK5CYII=',
    options: [],
    run: async (input) => {
      if (!input.trim()) return {};
      const data = base64Bytes(input);
      if (!data) return { message: bad('Not valid Base64', 'Only A–Z, a–z, 0–9, +, / and = are allowed (or - and _ in URL-safe Base64).') };
      const { detectType } = await import('../files');
      const type = detectType(data.subarray(0, 64));
      const declared = /^data:([^;,]+)/i.exec(input.trim())?.[1];
      const mime = type?.mime.startsWith('image/') ? type.mime : declared?.startsWith('image/') ? declared : null;
      if (!mime) return { message: bad('This is not an image', type ? `The data is a ${type.name}.` : 'The decoded data does not look like any image format.') };
      const ext = type?.ext ?? mime.split('/')[1].replace('svg+xml', 'svg').replace('jpeg', 'jpg');
      const blob = new Blob([data as BlobPart], { type: mime });
      const stats: [string, string][] = [['Format', (type?.name ?? ext.toUpperCase())], ['Size', formatBytes(blob.size)]];
      try { const bmp = await createImageBitmap(blob); stats.push(['Dimensions', `${bmp.width} × ${bmp.height}`]); bmp.close(); } catch { /* SVG or undecodable here */ }
      return { file: { blob, name: `image.${ext}` }, stats };
    },
  }),

  'csv-to-json': () => ({
    input: 'text', placeholder: 'Paste CSV, or open a .csv file…', accept: '.csv,.tsv,.txt,text/csv,text/plain',
    sample: 'name,format,ready\nJPG to PNG,image,true\nPDF Merger,pdf,true\nRAR Extractor,archive,false',
    options: [
      tog('header', 'First row has column names', true),
      tog('types', 'Detect numbers and true/false', true),
      delimOpt(),
      indentOpt,
    ],
    run: async (input, o) => {
      if (!input.trim()) return {};
      const Papa = (await import('papaparse')).default;
      const res = Papa.parse<unknown>(input.trim(), { header: Boolean(o.header), dynamicTyping: Boolean(o.types), skipEmptyLines: 'greedy', delimiter: o.delimiter === 'auto' ? '' : String(o.delimiter) });
      const output = JSON.stringify(res.data, null, indentOf(o.indent));
      const cols = o.header ? (res.meta.fields?.length ?? 0) : Math.max(0, ...(res.data as unknown[][]).map((r) => r.length));
      const delim = res.meta.delimiter === '\t' ? 'Tab' : res.meta.delimiter;
      return {
        output, outputName: 'data.json',
        stats: [['Rows', fmtN(res.data.length)], ['Columns', fmtN(cols)], ['Delimiter', delim]],
        message: res.errors.length ? { tone: 'warning', title: `${res.errors.length} row${res.errors.length === 1 ? '' : 's'} had problems`, text: `Row ${(res.errors[0].row ?? 0) + 1}: ${res.errors[0].message}` } : undefined,
      };
    },
  }),

  'json-to-csv': () => ({
    input: 'text', placeholder: 'Paste a JSON array of objects…', accept: '.json,application/json,text/plain',
    sample: '[{"name":"JPG to PNG","category":"image","meta":{"ready":true,"formats":["jpg","png"]}},{"name":"PDF Merger","category":"pdf","meta":{"ready":true,"formats":["pdf"]}}]',
    options: [
      sel('delimiter', 'Delimiter', ',', [[',', 'Comma ,'], [';', 'Semicolon ; (Excel in many countries)'], ['\t', 'Tab'], ['|', 'Pipe |']]),
      tog('header', 'Include a header row', true),
    ],
    run: async (input, o) => {
      if (!input.trim()) return {};
      const { data, error } = await parseJson(input);
      if (error) return { message: bad('Invalid JSON', error) };
      const table = jsonToRows(data);
      if (!table || !table.rows.length) return { message: bad('Nothing to convert', 'Paste an array of objects, like [{"a":1},{"a":2}].') };
      const Papa = (await import('papaparse')).default;
      const output = Papa.unparse({ fields: table.columns, data: table.rows.map((r) => table.columns.map((c) => r[c] ?? '')) }, { delimiter: String(o.delimiter), header: Boolean(o.header) });
      return { output, outputName: o.delimiter === '\t' ? 'data.tsv' : 'data.csv', stats: [['Rows', fmtN(table.rows.length)], ['Columns', fmtN(table.columns.length)]] };
    },
  }),

  'text-comparison-tool': () => ({
    input: 'pair', labels: ['Original text', 'Changed text'], placeholder: 'Paste text…',
    sample: 'Locraft converts files on your device.\nNo uploads.\nNo account needed.\nWorks offline.',
    sample2: 'Locraft converts and edits files on your device.\nNo uploads.\nNo sign-up needed.\nWorks offline.\nFree forever.',
    options: [
      seg('by', 'Compare by', 'words', [['lines', 'Lines'], ['words', 'Words'], ['chars', 'Characters']]),
      tog('case', 'Ignore upper and lower case', false),
      tog('space', 'Ignore extra spaces', false, (o) => o.by === 'lines'),
    ],
    run: async (a, o, b = '') => {
      if (!a && !b) return {};
      const d = await import('diff');
      const ignoreCase = Boolean(o.case);
      const lower = (t: string) => (ignoreCase ? t.toLowerCase() : t);
      const parts = o.by === 'lines' ? d.diffLines(lower(a), lower(b), { ignoreWhitespace: Boolean(o.space) })
        : o.by === 'chars' ? d.diffChars(a, b, { ignoreCase })
          : d.diffWordsWithSpace(a, b, { ignoreCase });
      const unit = o.by === 'lines' ? 'lines' : o.by === 'chars' ? 'characters' : 'words';
      const count = (s: string) => (o.by === 'lines' ? s.split('\n').filter((l, i, arr) => l || i < arr.length - 1).length : o.by === 'chars' ? s.length : s.split(/\s+/).filter(Boolean).length);
      let added = 0, removed = 0;
      for (const p of parts) { if (p.added) added += count(p.value); else if (p.removed) removed += count(p.value); }
      const same = !added && !removed;
      return {
        message: same ? ok('No differences', 'The two texts are the same.') : undefined,
        stats: [[`Added ${unit}`, fmtN(added)], [`Removed ${unit}`, fmtN(removed)], ['Changes', fmtN(parts.filter((p) => p.added || p.removed).length)]],
        diff: same ? undefined : { parts: parts.map((p) => ({ value: p.value, added: p.added, removed: p.removed })), lines: o.by === 'lines' },
      };
    },
  }),

  'json-viewer': () => ({
    input: 'text', placeholder: 'Paste JSON…', accept: '.json,application/json,text/plain',
    sample: '{"name":"Locraft","tools":158,"private":true,"categories":[{"id":"image","tools":51},{"id":"pdf","tools":33}],"owner":{"name":"sanjeevnode","links":["github","linkedin"]}}',
    options: [],
    run: async (input) => {
      if (!input.trim()) return {};
      const { data, error } = await parseJson(input);
      if (error) return { message: bad('Invalid JSON', error) };
      let keys = 0, depth = 0, values = 0;
      const walk = (v: unknown, dpt: number) => {
        depth = Math.max(depth, dpt);
        if (v && typeof v === 'object') {
          for (const [, c] of Object.entries(v as object)) { if (!Array.isArray(v)) keys++; walk(c, dpt + 1); }
        } else values++;
      };
      walk(data, 0);
      return { tree: data, stats: [['Keys', fmtN(keys)], ['Values', fmtN(values)], ['Depth', fmtN(depth)], ['Size', formatBytes(bytes(input))]] };
    },
  }),

  'html-formatter': () => ({
    input: 'text', placeholder: 'Paste HTML…', accept: '.html,.htm,text/html,text/plain',
    sample: '<!doctype html><html><head><title>Locraft</title></head><body><main><h1>Every file tool</h1><p>Runs <b>on your device</b>.</p><ul><li>No uploads</li><li>No account</li></ul></main></body></html>',
    options: [indentOpt, sel('wrap', 'Wrap long lines at', '120', [['0', 'Never'], ['80', '80 characters'], ['120', '120 characters']])],
    run: async (input, o) => {
      if (!input.trim()) return {};
      const m = await import('js-beautify');
      const lib = (m as unknown as { default?: typeof m }).default ?? m;
      const output = lib.html(input, { indent_size: o.indent === 'tab' ? 1 : Number(o.indent), indent_char: o.indent === 'tab' ? '\t' : ' ', wrap_line_length: Number(o.wrap), indent_inner_html: true, extra_liners: [], end_with_newline: true });
      return { output, outputName: 'formatted.html', stats: [['Lines', fmtN(output.split('\n').length)], ['Size', formatBytes(bytes(output))]] };
    },
  }),

  'css-minifier': () => ({
    input: 'text', placeholder: 'Paste CSS…', accept: '.css,text/css,text/plain',
    sample: '/* Card */\n.card {\n  padding: 16px 16px 16px 16px;\n  color: #ffffff;\n  margin: 0px;\n}\n\n.card .title { font-weight: bold; color: #ffffff; }\n',
    options: [tog('restructure', 'Merge and reorder rules (smaller)', true), tog('comments', 'Keep /*! important */ comments', true)],
    run: async (input, o) => {
      if (!input.trim()) return {};
      const { minify } = await import('csso');
      try {
        const output = minify(input, { restructure: Boolean(o.restructure), comments: o.comments ? 'exclamation' : false }).css;
        return { output, outputName: 'styles.min.css', stats: saved(input, output) };
      } catch (e) {
        return { message: bad('This CSS could not be read', String((e as Error).message || e)) };
      }
    },
  }),

  'javascript-minifier': () => ({
    input: 'text', placeholder: 'Paste JavaScript…', accept: '.js,.mjs,.cjs,text/javascript,application/javascript,text/plain',
    sample: '// Greets each tool\nfunction greetAll(tools) {\n  const greetings = [];\n  for (const tool of tools) {\n    greetings.push(`Hello, ${tool}!`);\n  }\n  return greetings;\n}\nconsole.log(greetAll(["JPG to PNG", "PDF Merger"]));\n',
    options: [tog('mangle', 'Shorten variable names', true), tog('compress', 'Simplify code', true), tog('module', 'Code is an ES module', false)],
    run: async (input, o) => {
      if (!input.trim()) return {};
      const { minify } = await import('terser');
      try {
        const r = await minify(input, { mangle: Boolean(o.mangle), compress: o.compress ? {} : false, module: Boolean(o.module), format: { comments: /^!|@license|@preserve/ } });
        const output = r.code ?? '';
        return { output, outputName: 'script.min.js', stats: saved(input, output) };
      } catch (e) {
        const err = e as { message?: string; line?: number; col?: number };
        return { message: bad('This JavaScript has an error', `${err.line ? `Line ${err.line}, column ${(err.col ?? 0) + 1}: ` : ''}${err.message ?? String(e)}`) };
      }
    },
  }),

  'sql-formatter': () => ({
    input: 'text', placeholder: 'Paste SQL…', accept: '.sql,text/plain',
    sample: "select t.name, count(*) as uses from tools t join usage u on u.tool_id = t.id where t.ready = true and u.day >= '2026-12-01' group by t.name order by uses desc limit 10;",
    options: [
      sel('language', 'Dialect', 'sql', [['sql', 'Standard SQL'], ['postgresql', 'PostgreSQL'], ['mysql', 'MySQL'], ['mariadb', 'MariaDB'], ['sqlite', 'SQLite'], ['tsql', 'SQL Server (T-SQL)'], ['plsql', 'Oracle PL/SQL'], ['bigquery', 'BigQuery'], ['snowflake', 'Snowflake'], ['redshift', 'Redshift'], ['spark', 'Spark']]),
      seg('keywordCase', 'Keywords', 'upper', [['upper', 'UPPER'], ['lower', 'lower'], ['preserve', 'As typed']]),
      seg('indent', 'Indent', '2', [['2', '2 spaces'], ['4', '4 spaces']]),
    ],
    run: async (input, o) => {
      if (!input.trim()) return {};
      const { format } = await import('sql-formatter');
      try {
        const output = format(input, { language: o.language as 'sql', keywordCase: o.keywordCase as 'upper', tabWidth: Number(o.indent) });
        return { output, outputName: 'query.sql', stats: [['Lines', fmtN(output.split('\n').length)]] };
      } catch (e) {
        return { message: bad('This SQL could not be formatted', String((e as Error).message || e).split('\n')[0]) };
      }
    },
  }),
};
