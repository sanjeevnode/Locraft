// JSON records → CREATE TABLE and INSERT statements for MySQL, PostgreSQL, SQLite and SQL Server.
// Column types are read from the values; strings and names are quoted the way each database expects.
import { flattenJson, isObject } from './data-json';

export type Dialect = 'mysql' | 'postgresql' | 'sqlite' | 'sqlserver';
export interface SqlOptions { dialect: Dialect; table: string; create: boolean; drop: boolean; batch: number; nested: 'json' | 'flatten' }

/** The records in parsed JSON: an array, the first array inside an object (with its key), or one object. */
export function recordsIn(data: unknown): { records: unknown[]; key?: string } | null {
  if (Array.isArray(data)) return { records: data };
  if (isObject(data)) {
    for (const [k, v] of Object.entries(data)) if (Array.isArray(v) && v.length && v.every(isObject)) return { records: v, key: k };
    return { records: [data] };
  }
  return null;
}

export function quoteIdent(name: string, d: Dialect): string {
  if (d === 'mysql') return `\`${name.replace(/`/g, '``')}\``;
  if (d === 'sqlserver') return `[${name.replace(/]/g, ']]')}]`;
  return `"${name.replace(/"/g, '""')}"`;
}
/** "sales.orders" → "sales"."orders". */
export const quoteTable = (name: string, d: Dialect) => name.split('.').map((p) => quoteIdent(p.trim(), d)).join('.');

/**
 * A string literal. MySQL treats backslashes as escapes, so they are doubled; the others take them as written.
 * NUL characters cannot be stored as text outside MySQL, so they are dropped (and counted).
 */
export function quoteString(s: string, d: Dialect, dropped?: { nul: number }): string {
  if (d === 'mysql') return `'${s.replace(/\\/g, '\\\\').replace(/'/g, "''").replace(/\0/g, '\\0')}'`;
  if (s.includes('\0')) { if (dropped) dropped.nul += s.split('\0').length - 1; s = s.replace(/\0/g, ''); }
  return `${d === 'sqlserver' ? 'N' : ''}'${s.replace(/'/g, "''")}'`;
}

type Kind = 'bool' | 'int' | 'bigint' | 'float' | 'date' | 'datetime' | 'datetimetz' | 'text' | 'json';
interface Column { key: string; name: string; kind: Kind; notNull: boolean; maxLen: number; primary: boolean; frac: number }

const TYPES: Record<Dialect, Record<Exclude<Kind, 'text'>, string>> = {
  mysql: { bool: 'BOOLEAN', int: 'INT', bigint: 'BIGINT', float: 'DOUBLE', date: 'DATE', datetime: 'DATETIME', datetimetz: '', json: 'JSON' },
  postgresql: { bool: 'BOOLEAN', int: 'INTEGER', bigint: 'BIGINT', float: 'DOUBLE PRECISION', date: 'DATE', datetime: 'TIMESTAMP', datetimetz: 'TIMESTAMPTZ', json: 'JSONB' },
  sqlite: { bool: 'INTEGER', int: 'INTEGER', bigint: 'INTEGER', float: 'REAL', date: 'TEXT', datetime: 'TEXT', datetimetz: 'TEXT', json: 'TEXT' },
  sqlserver: { bool: 'BIT', int: 'INT', bigint: 'BIGINT', float: 'FLOAT', date: 'DATE', datetime: 'DATETIME2', datetimetz: 'DATETIMEOFFSET', json: 'NVARCHAR(MAX)' },
};
function textType(d: Dialect, len: number): string {
  if (d === 'postgresql' || d === 'sqlite') return 'TEXT';
  if (d === 'sqlserver') return len <= 255 ? 'NVARCHAR(255)' : len <= 4000 ? 'NVARCHAR(4000)' : 'NVARCHAR(MAX)';
  return len <= 255 ? 'VARCHAR(255)' : len <= 16_383 ? 'TEXT' : len <= 4_194_303 ? 'MEDIUMTEXT' : 'LONGTEXT';
}
export function sqlType(c: Pick<Column, 'kind' | 'maxLen'> & { frac?: number }, d: Dialect): string {
  // MySQL cannot read "Z" or "+05:30" in a DATETIME everywhere, so those stay text.
  if (c.kind === 'text' || (c.kind === 'datetimetz' && d === 'mysql')) return textType(d, c.maxLen);
  // A plain MySQL DATETIME drops fractions of a second: ask for as many digits as the data has (up to 6).
  if (c.kind === 'datetime' && d === 'mysql' && c.frac) return `DATETIME(${Math.min(c.frac, 6)})`;
  return TYPES[d][c.kind];
}

// ---------- dates and times ----------

const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const LOCAL_RE = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?$/;
const ZONED_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?(?:Z|[+-](\d{2}):(\d{2}))$/;
const leap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
/** A day that exists (2024-02-29 does, 2023-02-29 does not), in years 1 to 9999 as every database here allows. */
export function realDay(y: number, m: number, d: number): boolean {
  return y >= 1 && m >= 1 && m <= 12 && d >= 1 && d <= [31, leap(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
}
const realTime = (h: number, min: number, s: number) => h <= 23 && min <= 59 && s <= 59;

/**
 * What a string holds, when every database here reads it as a date: 'date' (2024-03-01), 'datetime' (2024-03-01 10:00,
 * no time zone) or 'datetimetz' (with Z or an offset up to 14 hours). `frac` is the number of digits after the seconds.
 * Days that do not exist, hour 24 and leap seconds are text.
 */
export function dateKind(s: string): { kind: 'date' | 'datetime' | 'datetimetz'; frac: number } | null {
  if (s.length > 40) return null;
  let m = DAY_RE.exec(s);
  if (m) return realDay(+m[1], +m[2], +m[3]) ? { kind: 'date', frac: 0 } : null;
  m = LOCAL_RE.exec(s);
  if (m) return realDay(+m[1], +m[2], +m[3]) && realTime(+m[4], +m[5], +(m[6] ?? 0)) ? { kind: 'datetime', frac: m[7]?.length ?? 0 } : null;
  m = ZONED_RE.exec(s);
  if (m && realDay(+m[1], +m[2], +m[3]) && realTime(+m[4], +m[5], +m[6]) && (m[8] === undefined || +m[8] * 60 + +m[9] <= 14 * 60) && +(m[9] ?? 0) <= 59) {
    return { kind: 'datetimetz', frac: m[7]?.length ?? 0 };
  }
  return null;
}

// ---------- names ----------

/** The longest name each database keeps: PostgreSQL 63 bytes, MySQL 64 characters, SQL Server 128. */
const NAME_LIMIT: Record<Dialect, number> = { postgresql: 63, mysql: 64, sqlserver: 128, sqlite: Infinity };
/** A column name cut to the database's limit, without splitting a character. */
/** Bytes of one character in UTF-8. */
const utf8 = (ch: string) => { const c = ch.codePointAt(0)!; return c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4; };
export function fitName(name: string, d: Dialect, room = NAME_LIMIT[d]): string {
  if (room === Infinity || name.length <= room / 4) return name;
  let out = '', used = 0;
  for (const ch of name) {
    const size = d === 'postgresql' ? utf8(ch) : 1;
    if (used + size > room) break;
    out += ch; used += size;
  }
  return out;
}
const nameSize = (s: string, d: Dialect) => { let n = 0; for (const ch of s) n += d === 'postgresql' ? utf8(ch) : 1; return n; };

/** Reads each column's type from its values. A column with mixed types is text. `shortened` counts names cut to fit. */
function inferColumns(rows: Record<string, unknown>[], d: Dialect): { cols: Column[]; shortened: number } {
  const keys: string[] = [];
  const seen = new Set<string>();
  for (const r of rows) for (const k of Object.keys(r)) if (!seen.has(k)) { seen.add(k); keys.push(k); }
  const names = new Set<string>();
  // The last number tried after each name, so a thousand clashing names do not start from _2 every time.
  const tried = new Map<string, number>();
  let shortened = 0;
  const cols = keys.map((key, i) => {
    let present = 0, bools = 0, ints = 0, floats = 0, strs = 0, json = 0, dates = 0, local = 0, zoned = 0, maxLen = 0, frac = 0, big = false, huge = false;
    const ids = new Set<unknown>();
    for (const r of rows) {
      const v = r[key];
      if (v === undefined || v === null) continue;
      present++;
      if (typeof v === 'boolean') bools++;
      else if (typeof v === 'number') {
        if (Number.isInteger(v)) { ints++; if (Math.abs(v) > 2_147_483_647) big = true; if (Math.abs(v) > 9_007_199_254_740_991) huge = true; } else floats++;
      } else if (typeof v === 'string') {
        strs++;
        maxLen = Math.max(maxLen, v.length);
        const k = dateKind(v);
        if (k) { frac = Math.max(frac, k.frac); if (k.kind === 'date') dates++; else if (k.kind === 'datetime') local++; else zoned++; }
      } else json++;
      if (ids.size < 1_000_000) ids.add(v);
    }
    let kind: Kind = 'text';
    if (!present) kind = 'text';
    else if (bools === present) kind = 'bool';
    else if (ints + floats === present) kind = floats || huge ? 'float' : big ? 'bigint' : 'int';
    else if (strs === present) kind = dates === present ? 'date' : local === present ? 'datetime' : zoned === present ? 'datetimetz' : 'text';
    else if (json === present) kind = 'json';
    // SQL Server reads at most 7 digits after the seconds; longer ones (Go writes 9) stay text there.
    if (d === 'sqlserver' && (kind === 'datetime' || kind === 'datetimetz') && frac > 7) kind = 'text';
    if (kind === 'text') for (const r of rows) { const v = r[key]; if (v !== null && v !== undefined && typeof v !== 'string') maxLen = Math.max(maxLen, textOf(v).length); }
    // SQL names ignore case in MySQL, SQLite and SQL Server, so "Name" and "name" would clash there.
    const base = key === '' ? `column_${i + 1}` : key;
    let name = fitName(base, d);
    if (name !== base) shortened++;
    const fold = (s: string) => (d === 'postgresql' ? s : s.toLowerCase());
    if (names.has(fold(name))) {
      let n = tried.get(fold(name)) ?? 1;
      const first = fold(name);
      do {
        n++;
        const tail = `_${n}`;
        name = fitName(base, d, NAME_LIMIT[d] - nameSize(tail, d)) + tail;
      } while (names.has(fold(name)));
      tried.set(first, n);
    }
    names.add(fold(name));
    const notNull = present === rows.length;
    const primary = /^id$/i.test(key) && notNull && ids.size === rows.length && (kind === 'int' || kind === 'bigint' || (kind === 'text' && maxLen <= 255));
    return { key, name, kind, notNull, maxLen, primary, frac };
  });
  return { cols, shortened };
}

const textOf = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v));

function literal(v: unknown, c: Column, d: Dialect, dropped: { nul: number }): string {
  if (v === undefined || v === null) return 'NULL';
  switch (c.kind) {
    case 'bool': return d === 'mysql' || d === 'postgresql' ? (v ? 'TRUE' : 'FALSE') : v ? '1' : '0';
    case 'int': case 'bigint': case 'float': return String(v);
    default: return quoteString(textOf(v), d, dropped);
  }
}

/** `clashes`: nested keys that came out with the name of another column (the first value is kept). */
export interface SqlResult { sql: string; rows: number; columns: number; statements: number; table: string; nul: number; kinds: string[]; clashes: string[]; shortened: number }

/** CREATE TABLE (optional) and INSERT statements, `batch` rows to a statement. */
export function jsonToSql(records: unknown[], o: SqlOptions): SqlResult {
  const d = o.dialect;
  const clashes: string[] = [];
  const rows: Record<string, unknown>[] = records.map((r) => {
    if (!isObject(r)) return { value: r };
    if (o.nested !== 'flatten') return r;
    const flat = flattenJson(r, { sep: '_', brackets: false, arrays: false });
    for (const c of flat.clashes) if (clashes.length < 5 && !clashes.includes(c)) clashes.push(c);
    return Object.fromEntries(flat.entries);
  });
  const { cols, shortened } = inferColumns(rows, d);
  const table = quoteTable(o.table, d);
  const out: string[] = [];
  let statements = 0;
  if (o.drop) { out.push(`DROP TABLE IF EXISTS ${table};`); statements++; }
  if (o.create && cols.length) {
    const defs = cols.map((c) => `  ${quoteIdent(c.name, d)} ${sqlType(c, d)}${c.notNull ? ' NOT NULL' : ''}${c.primary ? ' PRIMARY KEY' : ''}`);
    out.push(`CREATE TABLE ${table} (\n${defs.join(',\n')}\n);`);
    statements++;
  }
  const dropped = { nul: 0 };
  const head = `INSERT INTO ${table} (${cols.map((c) => quoteIdent(c.name, d)).join(', ')}) VALUES`;
  const size = Math.max(1, Math.min(1000, Math.floor(o.batch) || 1));
  if (cols.length) {
    for (let i = 0; i < rows.length; i += size) {
      const chunk = rows.slice(i, i + size).map((r) => `  (${cols.map((c) => literal(r[c.key], c, d, dropped)).join(', ')})`);
      out.push(`${head}\n${chunk.join(',\n')};`);
      statements++;
    }
  }
  return { sql: `${out.join('\n\n')}\n`, rows: rows.length, columns: cols.length, statements, table, nul: dropped.nul, kinds: cols.map((c) => c.kind), clashes, shortened };
}
