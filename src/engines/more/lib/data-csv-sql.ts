// SQL helpers for the data-csv batch: column types and INSERT statements from CSV, IN lists, and a small
// SQL tokenizer for the minifier. Pure functions, unit tested in tests/unit/data-csv.test.ts.
import type { Grid } from './data-csv';

// ---------- CSV to SQL ----------

export type Dialect = 'postgres' | 'mysql' | 'sqlite' | 'sqlserver';
export type Kind = 'integer' | 'bigint' | 'decimal' | 'float' | 'boolean' | 'date' | 'timestamp' | 'timestamptz' | 'text';
/** maxLength counts UTF-16 units, as SQL Server's NVARCHAR does (an emoji is 2); never less than the characters. */
export interface ColumnType { kind: Kind; precision: number; scale: number; maxLength: number }

const INT = /^[+-]?(?:0|[1-9]\d*)$/;
const DEC = /^[+-]?(?:(0|[1-9]\d*)\.(\d*)|\.(\d+))$/;
const FLOAT = /^[+-]?(?:(?:0|[1-9]\d*)(?:\.\d*)?|\.\d+)[eE][+-]?\d+$/;
const BOOL = /^(?:true|false|yes|no)$/i;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const STAMP = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2})?$/;
const INT32 = 2147483647n, INT64 = 9223372036854775807n;

function validDate(y: string, m: string, d: string): boolean {
  const Y = Number(y), M = Number(m), D = Number(d);
  return M >= 1 && M <= 12 && D >= 1 && D <= new Date(Date.UTC(Y, M, 0)).getUTCDate();
}

type Seen = { int: boolean; big: boolean; huge: boolean; dec: boolean; float: boolean; bool: boolean; date: boolean; stamp: boolean; zone: boolean; text: boolean };

/**
 * The narrowest type that holds every value of a column: whole numbers (INTEGER, or BIGINT past 32 bits),
 * decimals with their precision, booleans (true/false/yes/no), ISO dates and date-times, else text.
 * Numbers with leading zeros (zip codes, phone numbers) stay text so the zeros are kept.
 */
export function inferType(values: Iterable<string>): ColumnType {
  const s: Seen = { int: false, big: false, huge: false, dec: false, float: false, bool: false, date: false, stamp: false, zone: false, text: false };
  let intDigits = 0, scale = 0, maxLength = 0, any = false;
  for (const raw of values) {
    if (raw.length > maxLength) maxLength = raw.length;
    const v = raw.trim();
    if (!v) continue;
    any = true;
    if (s.text) continue;
    if (INT.test(v)) {
      const n = BigInt(v);
      const a = n < 0n ? -n : n;
      if (a > INT64) s.huge = true; else if (a > INT32) s.big = true;
      s.int = true;
      intDigits = Math.max(intDigits, v.replace(/^[+-]/, '').length);
      continue;
    }
    const dm = DEC.exec(v);
    if (dm) {
      s.dec = true;
      intDigits = Math.max(intDigits, dm[1] ? dm[1].length : 1);
      scale = Math.max(scale, (dm[2] ?? dm[3] ?? '').length);
      continue;
    }
    if (FLOAT.test(v)) { s.float = true; continue; }
    if (BOOL.test(v)) { s.bool = true; continue; }
    const dd = DATE.exec(v);
    if (dd && validDate(dd[1], dd[2], dd[3])) { s.date = true; continue; }
    const st = STAMP.exec(v);
    if (st && validDate(st[1], st[2], st[3]) && Number(st[4]) <= 23 && Number(st[5]) <= 59 && Number(st[6] ?? 0) <= 59) {
      s.stamp = true;
      if (st[7]) s.zone = true;
      continue;
    }
    s.text = true;
  }
  const t = (kind: Kind, precision = 0, sc = 0): ColumnType => ({ kind, precision, scale: sc, maxLength });
  if (!any || s.text) return t('text');
  const numeric = s.int || s.dec || s.float;
  const others = s.bool || s.date || s.stamp;
  if (numeric && others) return t('text');
  if (s.bool) return s.date || s.stamp ? t('text') : t('boolean');
  if (s.date || s.stamp) return s.stamp ? t(s.zone ? 'timestamptz' : 'timestamp') : t('date');
  if (s.float) return t('float');
  if (s.dec || s.huge) {
    const precision = Math.max(1, intDigits + scale);
    return precision > 38 ? t('text') : t('decimal', precision, scale);
  }
  return t(s.big ? 'bigint' : 'integer');
}

/** The column type as each database names it. */
export function sqlType(t: ColumnType, d: Dialect): string {
  const dec = `${d === 'postgres' ? 'NUMERIC' : 'DECIMAL'}(${t.precision}, ${t.scale})`;
  switch (t.kind) {
    case 'integer': return d === 'mysql' || d === 'sqlserver' ? 'INT' : 'INTEGER';
    case 'bigint': return d === 'sqlite' ? 'INTEGER' : 'BIGINT';
    case 'decimal': return d === 'sqlite' ? 'NUMERIC' : dec;
    case 'float': return { postgres: 'DOUBLE PRECISION', mysql: 'DOUBLE', sqlite: 'REAL', sqlserver: 'FLOAT' }[d];
    case 'boolean': return { postgres: 'BOOLEAN', mysql: 'BOOLEAN', sqlite: 'INTEGER', sqlserver: 'BIT' }[d];
    case 'date': return d === 'sqlite' ? 'TEXT' : 'DATE';
    case 'timestamp': return { postgres: 'TIMESTAMP', mysql: 'DATETIME', sqlite: 'TEXT', sqlserver: 'DATETIME2' }[d];
    case 'timestamptz': return { postgres: 'TIMESTAMPTZ', mysql: 'DATETIME', sqlite: 'TEXT', sqlserver: 'DATETIMEOFFSET' }[d];
    default:
      if (d === 'mysql') return t.maxLength <= 255 ? 'VARCHAR(255)' : 'TEXT';
      if (d === 'sqlserver') return t.maxLength <= 255 ? 'NVARCHAR(255)' : t.maxLength <= 4000 ? 'NVARCHAR(4000)' : 'NVARCHAR(MAX)';
      return 'TEXT';
  }
}

/** A name in the dialect's quotes, with those quotes doubled inside: "a""b", `a``b`, [a]]b]. */
export function quoteIdent(name: string, d: Dialect): string {
  if (d === 'mysql') return `\`${name.replace(/`/g, '``')}\``;
  if (d === 'sqlserver') return `[${name.replace(/]/g, ']]')}]`;
  return `"${name.replace(/"/g, '""')}"`;
}
/** "sales.orders" → "sales"."orders" (each part quoted). */
export const quoteTable = (name: string, d: Dialect) => name.split('.').map((p) => p.trim()).filter(Boolean).map((p) => quoteIdent(p, d)).join('.');

/**
 * A text value as a string literal. Every dialect doubles single quotes. MySQL also reads backslashes as
 * escapes, so they are doubled there too, as mysqldump does. NUL characters cannot be stored and are dropped.
 */
export function sqlString(v: string, d: Dialect): string {
  const clean = v.replace(/\0/g, '');
  if (d === 'mysql') return `'${clean.replace(/\\/g, '\\\\').replace(/'/g, "''").replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\x1a/g, '\\Z')}'`;
  return `${d === 'sqlserver' ? 'N' : ''}'${clean.replace(/'/g, "''")}'`;
}

/** One cell as a SQL value for its column type. Empty cells are NULL (or '' in text columns when asked). */
export function sqlValue(raw: string | undefined, t: ColumnType, d: Dialect, emptyAsNull: boolean): string {
  const v = (raw ?? '').trim();
  if (raw === undefined) return 'NULL';
  if (!v) return t.kind === 'text' && !emptyAsNull ? sqlString(raw, d) : 'NULL';
  switch (t.kind) {
    case 'integer': case 'bigint': return v.replace(/^\+/, '');
    case 'decimal': {
      const n = v.replace(/^\+/, '').replace(/^(-?)\./, '$10.').replace(/\.$/, '');
      return n;
    }
    case 'float': return v.replace(/^\+/, '');
    case 'boolean': {
      const yes = /^(true|yes)$/i.test(v);
      return d === 'postgres' || d === 'mysql' ? (yes ? 'TRUE' : 'FALSE') : yes ? '1' : '0';
    }
    case 'date': case 'timestamp': return `'${v}'`;
    case 'timestamptz': {
      // Offsets as +05:30, the one form every database reads; MySQL also does not read Z.
      const s = v.replace(/([+-]\d{2})(\d{2})$/, '$1:$2');
      return `'${d === 'mysql' ? s.replace(/Z$/, '+00:00') : s}'`;
    }
    default: return sqlString(raw, d);
  }
}

/** A column name in snake_case: "First Name" → first_name, "2024 Sales (€)" → col_2024_sales. */
export function tidyName(s: string, fallback: string): string {
  const t = s.normalize('NFKD').replace(/\p{M}/gu, '').replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase()
    .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60);
  if (!t) return fallback;
  return /^\d/.test(t) ? `col_${t}` : t;
}

/** Makes repeated names unique, ignoring case: id, id_2, id_3. Each name remembers its next number, so thousands of repeats stay quick. */
export function uniqueNames(names: string[]): string[] {
  const used = new Set<string>();
  const next = new Map<string, number>();
  return names.map((n) => {
    const base = n.toLowerCase();
    let name = n;
    if (used.has(base)) {
      let k = next.get(base) ?? 2;
      while (used.has(`${base}_${k}`)) k++;
      name = `${n}_${k}`;
      next.set(base, k + 1);
    }
    used.add(name.toLowerCase());
    return name;
  });
}

/** The most columns a table can have in each database (MySQL's InnoDB limit, SQLite's default). */
export const MAX_COLUMNS: Record<Dialect, number> = { postgres: 1600, mysql: 1017, sqlite: 2000, sqlserver: 1024 };
export const DIALECT_NAME: Record<Dialect, string> = { postgres: 'PostgreSQL', mysql: 'MySQL', sqlite: 'SQLite', sqlserver: 'SQL Server' };

export interface SqlOptions { dialect: Dialect; table: string; batch: number; create: boolean; drop: boolean; emptyAsNull: boolean }
export interface SqlResult { sql: string; types: ColumnType[]; statements: number; short: number; long: number; nul: boolean }

/** CREATE TABLE and INSERT statements for rows under the given column names. */
export function buildSql(names: string[], rows: Grid, o: SqlOptions): SqlResult {
  const d = o.dialect;
  const width = names.length;
  const types = names.map((_, c) => inferType((function* () { for (const r of rows) if (c < r.length) yield r[c]; })()));
  const table = quoteTable(o.table, d) || quoteIdent('my_table', d);
  const cols = names.map((n) => quoteIdent(n, d));
  const out: string[] = [];
  if (o.drop) out.push(`DROP TABLE IF EXISTS ${table};`);
  if (o.create) out.push(`CREATE TABLE ${table} (\n${cols.map((c, i) => `  ${c} ${sqlType(types[i], d)}`).join(',\n')}\n);`);
  let short = 0, long = 0, statements = 0, nul = false;
  const head = `INSERT INTO ${table} (${cols.join(', ')}) VALUES`;
  const batch = Math.max(1, Math.min(d === 'sqlserver' ? 1000 : 100000, Math.floor(o.batch) || 1));
  for (let i = 0; i < rows.length; i += batch) {
    const group = rows.slice(i, i + batch).map((r) => {
      if (r.length < width) short++; else if (r.length > width) long++;
      if (!nul && r.some((c) => c.includes('\0'))) nul = true;
      return `(${types.map((t, c) => sqlValue(r[c], t, d, o.emptyAsNull)).join(', ')})`;
    });
    out.push(batch === 1 ? `${head} ${group[0]};` : `${head}\n  ${group.join(',\n  ')};`);
    statements++;
  }
  return { sql: out.join('\n\n'), types, statements, short, long, nul };
}

// ---------- IN lists ----------

/** Splits on a separator outside '…' and "…" (a doubled quote stays inside). */
function splitOutsideQuotes(s: string, sep: string): string[] {
  const out: string[] = [];
  let cur = '', q = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      cur += c;
      if (c === q) { if (s[i + 1] === q) { cur += q; i++; } else q = ''; }
    } else if (c === "'" || c === '"') { q = c; cur += c; } else if (c === sep) { out.push(cur); cur = ''; } else cur += c;
  }
  out.push(cur);
  return out;
}

export type SplitMode = 'auto' | 'lines' | 'commas';
/**
 * Reads a list of values. 'auto' takes one value per line, splitting lines on commas too when they hold commas
 * (a pasted "1, 2, 3"), and splits a single line on commas, tabs, or spaces between numbers.
 */
export function readValues(input: string, mode: SplitMode): string[] {
  const lines = input.split(/\r\n|\n|\r/).filter((l) => l.trim() !== '');
  if (mode === 'lines') return lines;
  if (mode === 'commas') return lines.flatMap((l) => splitOutsideQuotes(l, ','));
  if (lines.length > 1) {
    const cleaned = lines.map((l) => l.replace(/,\s*$/, ''));
    return cleaned.some((l) => splitOutsideQuotes(l, ',').length > 1) ? cleaned.flatMap((l) => splitOutsideQuotes(l, ',')) : cleaned;
  }
  const one = lines[0] ?? '';
  if (splitOutsideQuotes(one, ',').length > 1) return splitOutsideQuotes(one, ',');
  if (one.includes('\t')) return one.split('\t');
  const words = one.trim().split(/\s+/);
  if (words.length > 1 && words.every((w) => IN_NUMBER.test(w))) return words;
  return lines;
}

/** 'O''Brien' → O'Brien, "x" → x. */
export function unquote(v: string): string {
  const m = /^'([\s\S]*)'$/.exec(v) ?? /^"([\s\S]*)"$/.exec(v);
  if (!m) return v;
  const q = v[0];
  return m[1].replace(new RegExp(q + q, 'g'), q);
}

/** A number SQL can take bare. Leading zeros (007) are text, so they keep their zeros. */
export const IN_NUMBER = /^[+-]?(?:0|[1-9]\d*)(?:\.\d+)?$/;

/**
 * Compares two IN_NUMBER strings by value, digit by digit, so numbers past 2^53 (long IDs) still sort right.
 * -0 equals 0.
 */
export function compareNumbers(a: string, b: string): number {
  const neg = (s: string) => s[0] === '-' && /[1-9]/.test(s);
  const na = neg(a), nb = neg(b);
  if (na !== nb) return na ? -1 : 1;
  const [ai, af = ''] = a.replace(/^[+-]/, '').split('.');
  const [bi, bf = ''] = b.replace(/^[+-]/, '').split('.');
  let c = ai.length - bi.length || (ai < bi ? -1 : ai > bi ? 1 : 0);
  if (!c) {
    const len = Math.max(af.length, bf.length);
    const x = af.padEnd(len, '0'), y = bf.padEnd(len, '0');
    c = x < y ? -1 : x > y ? 1 : 0;
  }
  return na ? -c : c;
}

export interface InOptions { quote: 'auto' | 'always'; column: string; chunk: number; perLine: boolean; backslash: boolean }
export interface InResult { sql: string; numeric: boolean; lists: number }

/** IN (…) lists for values that are already cleaned, deduplicated and sorted. */
export function buildIn(values: string[], o: InOptions): InResult {
  const numeric = o.quote === 'auto' && values.length > 0 && values.every((v) => IN_NUMBER.test(v));
  const lit = (v: string) => (numeric ? v.replace(/^\+/, '') : `'${(o.backslash ? v.replace(/\\/g, '\\\\') : v).replace(/'/g, "''")}'`);
  const size = o.chunk > 0 ? o.chunk : values.length || 1;
  const chunks: string[][] = [];
  for (let i = 0; i < values.length; i += size) chunks.push(values.slice(i, i + size).map(lit));
  if (!chunks.length) chunks.push([]);
  const col = o.column.trim();
  const list = (c: string[]) => `${col ? `${col} ` : ''}IN (${o.perLine ? `\n  ${c.join(',\n  ')}\n` : c.join(', ')})`;
  let sql: string;
  if (chunks.length === 1) sql = list(chunks[0]);
  else if (col) sql = `(${chunks.map(list).join(o.perLine ? '\nOR ' : '\n OR ')})`;
  else sql = chunks.map(list).join('\n\n');
  return { sql, numeric, lists: chunks.length };
}

// ---------- tokenizer and minifier ----------

export type TokenType = 'space' | 'comment' | 'hint' | 'string' | 'quoted' | 'word' | 'number' | 'punct' | 'line';
export interface Token { type: TokenType; text: string; line: number; col: number }
export class SqlError extends Error {
  constructor(message: string, public line: number, public col: number) { super(message); }
}
export interface TokenizeOptions {
  /** MySQL: backslash escapes in strings, # comments, "--" comments need a space after them, and DELIMITER lines. */
  mysql?: boolean;
}

const WORD = /[\p{L}\p{N}_$@#]/u;
const NUM = /0[xX][0-9a-fA-F]+|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y;
const DOLLAR = /\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/y;

/**
 * Splits SQL into tokens without losing a character: joining every token's text gives the input back.
 * Strings ('…', E'…', $tag$…$tag$), quoted names ("…", `…`, […]) and comments (--, /* *\/ nested, # in
 * MySQL) are single tokens, so nothing inside them is ever changed. Throws SqlError for an unclosed one.
 */
export function* tokenizeSql(sql: string, o: TokenizeOptions = {}): Generator<Token> {
  const n = sql.length;
  let i = 0, line = 1, lineStart = 0;
  let lineHasToken = false;
  const advance = (from: number, to: number) => {
    for (let k = from; k < to; k++) {
      const c = sql.charCodeAt(k);
      if (c === 10 || (c === 13 && sql.charCodeAt(k + 1) !== 10)) { line++; lineStart = k + 1; lineHasToken = false; }
    }
  };
  const take = (type: TokenType, end: number): Token => {
    const t: Token = { type, text: sql.slice(i, end), line, col: i - lineStart + 1 };
    advance(i, end);
    i = end;
    if (type !== 'space' && type !== 'comment') lineHasToken = true;
    return t;
  };
  const fail = (what: string, at: number): never => {
    const before = sql.slice(0, at);
    const l = (before.match(/\r\n|\r|\n/g) ?? []).length + 1;
    const c = at - Math.max(before.lastIndexOf('\n'), before.lastIndexOf('\r'));
    throw new SqlError(`${what} that starts on line ${l}, column ${c} is never closed`, l, c);
  };
  /** The end of a quoted run that doubles its closing character to escape it (and backslash-escapes when asked). */
  const closeQuote = (start: number, close: string, backslash: boolean, what: string) => {
    let k = start + 1;
    for (;;) {
      if (k >= n) return fail(what, start);
      const c = sql[k];
      if (backslash && c === '\\') { k += 2; continue; }
      if (c === close) { if (sql[k + 1] === close) { k += 2; continue; } return k + 1; }
      k++;
    }
  };
  while (i < n) {
    const c = sql[i], next = sql[i + 1] ?? '';
    // A line that is only a batch separator or a MySQL DELIMITER command stays a line of its own.
    if (!lineHasToken) {
      const rest = sql.slice(i, sql.indexOf('\n', i) === -1 ? n : sql.indexOf('\n', i)).replace(/\r$/, '');
      if (!o.mysql && /^GO(?:\s+\d+)?\s*$/i.test(rest) && (i === 0 || /[\r\n]/.test(sql[i - 1] ?? '') || /^[ \t]*$/.test(sql.slice(lineStart, i)))) { yield take('line', i + rest.trimEnd().length); continue; }
      if (o.mysql && /^DELIMITER\s+\S+/i.test(rest)) { yield take('line', i + rest.trimEnd().length); continue; }
    }
    if (/\s/.test(c)) { let k = i + 1; while (k < n && /\s/.test(sql[k])) k++; yield take('space', k); continue; }
    if (c === '-' && next === '-' && (!o.mysql || i + 2 >= n || /[\s\x00-\x1f]/.test(sql[i + 2]))) {
      let k = i + 2; while (k < n && sql[k] !== '\n' && sql[k] !== '\r') k++;
      yield take('comment', k); continue;
    }
    if (c === '#' && o.mysql) { let k = i + 1; while (k < n && sql[k] !== '\n' && sql[k] !== '\r') k++; yield take('comment', k); continue; }
    if (c === '/' && next === '*') {
      const hint = sql[i + 2] === '+' || sql[i + 2] === '!';
      // PostgreSQL and SQL Server nest block comments; MySQL and SQLite do not. A nested reading that never
      // closes falls back to the first */, so a stray /* inside a comment is not an error.
      const flat = sql.indexOf('*/', i + 2);
      let k = i + 2, depth = 1;
      while (depth > 0 && k < n) {
        if (sql[k] === '*' && sql[k + 1] === '/') { depth--; k += 2; } else if (!o.mysql && sql[k] === '/' && sql[k + 1] === '*') { depth++; k += 2; } else k++;
      }
      if (depth > 0) { if (flat === -1) fail('A /* comment', i); k = flat + 2; }
      yield take(hint ? 'hint' : 'comment', k); continue;
    }
    if (c === "'") {
      // E'…' (PostgreSQL) reads backslash escapes; MySQL always does.
      const e = (sql[i - 1] === 'E' || sql[i - 1] === 'e') && !WORD.test(sql[i - 2] ?? ' ');
      yield take('string', closeQuote(i, "'", Boolean(o.mysql) || e, 'A string')); continue;
    }
    if (c === '"') { yield take(o.mysql ? 'string' : 'quoted', closeQuote(i, '"', Boolean(o.mysql), o.mysql ? 'A string' : 'A quoted name')); continue; }
    if (c === '`') { yield take('quoted', closeQuote(i, '`', false, 'A `quoted` name')); continue; }
    if (c === '[') {
      const end = sql.indexOf(']', i + 1);
      if (end !== -1) { let k = end; while (sql[k + 1] === ']' && sql[k + 2] !== undefined) { const again = sql.indexOf(']', k + 2); if (again === -1) break; k = again; } yield take('quoted', k + 1); continue; }
    }
    if (c === '$' && !o.mysql) {
      DOLLAR.lastIndex = i;
      const tag = DOLLAR.exec(sql);
      if (tag) {
        const end = sql.indexOf(tag[0], i + tag[0].length);
        if (end === -1) fail(`A ${tag[0]} string`, i);
        yield take('string', end + tag[0].length); continue;
      }
    }
    if (/\d/.test(c) || (c === '.' && /\d/.test(next))) {
      NUM.lastIndex = i;
      const m = NUM.exec(sql);
      let k = i + (m ? m[0].length : 1);
      while (k < n && WORD.test(sql[k])) k++;
      yield take('number', k); continue;
    }
    if (WORD.test(c) && !(c === '#' && !WORD.test(next) && next !== '#')) {
      let k = i + 1; while (k < n && WORD.test(sql[k])) k++;
      yield take('word', k); continue;
    }
    yield take('punct', i + 1);
  }
}

export interface MinifyOptions extends TokenizeOptions { keepHints: boolean; statementLines: boolean }
export interface MinifyResult { sql: string; comments: number; multiline: boolean }

type Side = 'w' | 'q' | 'p' | 'o' | 'h';
const sideOf = (t: Token): Side => {
  // A lone @ or # (PostgreSQL's absolute value and XOR) is an operator: "@ -5" must not become "@-5".
  if (t.type === 'word') return /^[@#]+$/.test(t.text) ? 'o' : 'w';
  if (t.type === 'number') return 'w';
  if (t.type === 'hint') return 'h';
  if (t.type === 'punct') return '(),;'.includes(t.text) ? 'p' : 'o';
  return 'q';
};
/**
 * Whether two tokens that had space or a comment between them still need one space. Brackets, commas and
 * semicolons never do. Two operator characters always do, so "- -1" never becomes the comment "--1" and
 * "< >" never becomes "<>". Words, quoted text and kept hints keep one space between them.
 */
function needsSpace(a: Side, b: Side): boolean {
  if (a === 'p' || b === 'p') return false;
  if (a === 'o' && b === 'o') return true;
  if (a === 'o' || b === 'o') return false;
  return true;
}

/** SQL on one line: comments removed, whitespace between tokens cut to the least that keeps the meaning. */
export function minifySql(sql: string, o: MinifyOptions): MinifyResult {
  // Pieces are collected in an array: reading the end of one huge growing string would make 5 MB slow.
  const parts: string[] = [];
  let atLineStart = true;
  let prev: Token | null = null;
  let gap = false, comments = 0, multiline = false;
  for (const t of tokenizeSql(sql, o)) {
    if (t.type === 'space') { gap = true; continue; }
    if (t.type === 'comment' || (t.type === 'hint' && !o.keepHints)) { comments++; gap = true; continue; }
    if (t.type === 'line') {
      if (!atLineStart) parts.push('\n');
      parts.push(t.text.trim(), '\n');
      atLineStart = true; prev = null; gap = false;
      continue;
    }
    // A kept hint goes on one line, unless it holds a -- or # comment, which would then swallow the */.
    const text = t.type === 'hint' && !/--|#/.test(t.text) ? t.text.replace(/\s*[\r\n]+\s*/g, ' ') : t.text;
    if (prev && o.statementLines && prev.type === 'punct' && prev.text === ';' && !atLineStart) { parts.push('\n'); atLineStart = true; }
    if (prev && gap && !atLineStart && needsSpace(sideOf(prev), sideOf(t))) parts.push(' ');
    parts.push(text);
    atLineStart = false;
    if ((t.type === 'string' || t.type === 'quoted' || t.type === 'hint') && /[\r\n]/.test(text)) multiline = true;
    prev = t; gap = false;
  }
  return { sql: parts.join('').replace(/\s+$/, ''), comments, multiline };
}
