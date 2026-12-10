// Batch data-csv: CSV reading and writing (RFC 4180 quoting, round trips), the validator's scanner, SQL types
// and escaping, the SQL tokenizer and minifier, the mock data generator, and every engine end to end.
import { describe, expect, it } from 'vitest';
import { defaultOptions, type Options } from '@/engines/kit';
import type { TextResult } from '@/engines/text';
import { TEXT_ENGINES } from '@/engines/more/data-csv';
import {
  ALIGN_CAP, alignRows, alignView, countEol, detectDelimiter, displayWidth, dominantEol, eolName, findDuplicates, joinCells, mergeRow, missingValues, NO_CELL,
  percent, pickColumns, quoteCell, rangesText, readCsv, splitCell, writeCsv,
} from '@/engines/more/lib/data-csv';
import { positionOf, validateCsv } from '@/engines/more/lib/data-csv-validate';
import {
  buildIn, buildSql, compareNumbers, inferType, minifySql, quoteIdent, quoteTable, readValues, sqlString, sqlType, sqlValue, tidyName,
  tokenizeSql, uniqueNames, unquote, SqlError, type ColumnType,
} from '@/engines/more/lib/data-csv-sql';
import { MAX_FIELDS, mockRows, parseSchema, seedFrom, sfc32, asciiName } from '@/engines/more/lib/data-csv-mock';

async function run(slug: string, input = '', opts: Options = {}): Promise<TextResult> {
  const engine = TEXT_ENGINES[slug]();
  return engine.run(input, { ...defaultOptions(engine), ...opts });
}
const stat = (r: TextResult, label: string) => r.stats?.find(([k]) => k === label)?.[1];
const row = (r: TextResult, label: string) => r.rows?.find(([k]) => k === label)?.[1];
const sample = (slug: string) => TEXT_ENGINES[slug]().sample ?? '';
const table = (out = '') => out.split('\n').map((l) => l.split('\t'));
const tokens = (sql: string, mysql = false) => [...tokenizeSql(sql, { mysql })];

describe('delimiters and line endings', () => {
  it('detects commas, semicolons, tabs and pipes, ignoring delimiters inside quotes', () => {
    expect(detectDelimiter('a,b\n1,2\n')).toEqual({ delimiter: ',', sure: true });
    expect(detectDelimiter('name;price\nTea;1,50\nCake;2,75')).toEqual({ delimiter: ';', sure: true });
    expect(detectDelimiter('a\tb\tc\n1\t2\t3')).toEqual({ delimiter: '\t', sure: true });
    expect(detectDelimiter('a|b\n1|2')).toEqual({ delimiter: '|', sure: true });
    expect(detectDelimiter('"x,y";z\n"1,2";3').delimiter).toBe(';');
    expect(detectDelimiter('"line\nbreak",b\n1,2').delimiter).toBe(',');
  });
  it('says when nothing splits the text', () => {
    expect(detectDelimiter('apple\npear\nplum')).toEqual({ delimiter: ',', sure: false });
    expect(detectDelimiter('')).toEqual({ delimiter: ',', sure: false });
  });
  it('counts line endings, including mixed ones', () => {
    expect(countEol('a\r\nb\nc\rd\r\n')).toEqual({ crlf: 2, lf: 1, cr: 1 });
    expect(eolName(countEol('a\nb\n'))).toBe('LF');
    expect(eolName(countEol('a\r\nb'))).toBe('CRLF');
    expect(eolName(countEol('a\r\nb\nc'))).toBe('Mixed');
    expect(eolName(countEol('one line'))).toBe('None');
    expect(dominantEol({ crlf: 5, lf: 1, cr: 0 })).toBe('\r\n');
    expect(dominantEol({ crlf: 0, lf: 0, cr: 0 })).toBe('\n');
  });
});

describe('reading CSV', () => {
  it('reads quoted cells with commas, doubled quotes and line breaks (RFC 4180)', async () => {
    const s = await readCsv('a,b,c\r\n"x, y","say ""hi""","two\r\nlines"\r\n');
    expect(s.rows).toEqual([['a', 'b', 'c'], ['x, y', 'say "hi"', 'two\nlines']]);
    expect(s.delimiter).toBe(',');
    expect(eolName(s.eol)).toBe('CRLF');
  });
  it('never leaves a stray \\r in a cell when line endings are mixed', async () => {
    const s = await readCsv('a,b\n1,2\r\n3,4\r5,6');
    expect(s.rows).toEqual([['a', 'b'], ['1', '2'], ['3', '4'], ['5', '6']]);
  });
  it('drops a byte order mark and blank lines at the end, but keeps blank lines in between', async () => {
    const s = await readCsv('\ufeffa,b\n\n1,2\n\n\n');
    expect(s.bom).toBe(true);
    expect(s.rows).toEqual([['a', 'b'], [''], ['1', '2']]);
  });
  it('reports an unclosed quote with its row', async () => {
    const s = await readCsv('a,b\n1,"open\n3,4');
    expect(s.quoteError).toEqual({ row: 2, text: 'A quote is never closed' });
  });
  it('splits on the delimiter alone when quotes are off', async () => {
    expect((await readCsv('a\t"b\n"c"\td', '\t', false)).rows).toEqual([['a', '"b'], ['"c"', 'd']]);
  });
  it('reads unicode and emoji untouched', async () => {
    expect((await readCsv('名前,emoji\n東京,🎉👩\u200d💻\nZoë,"ü, ß"')).rows).toEqual([['名前', 'emoji'], ['東京', '🎉👩\u200d💻'], ['Zoë', 'ü, ß']]);
  });
  it('reads empty input as no rows', async () => {
    expect((await readCsv('')).rows).toEqual([]);
  });
});

describe('writing CSV', () => {
  it('quotes only cells that need it, doubling quotes inside', () => {
    expect(quoteCell('plain')).toBe('plain');
    expect(quoteCell('a,b')).toBe('"a,b"');
    expect(quoteCell('say "hi"')).toBe('"say ""hi"""');
    expect(quoteCell('two\nlines')).toBe('"two\nlines"');
    expect(quoteCell('a;b')).toBe('a;b');
    expect(quoteCell('a;b', ';')).toBe('"a;b"');
    expect(quoteCell('', ',', 'all')).toBe('""');
    expect(quoteCell('12.5', ',', 'text')).toBe('12.5');
    expect(quoteCell('abc', ',', 'text')).toBe('"abc"');
    expect(quoteCell('', ',', 'text')).toBe('');
  });
  it('writes rows with the line ending asked for', () => {
    expect(writeCsv([['a', 'b'], ['1', 'x,y']], ',', 'minimal', '\r\n')).toBe('a,b\r\n1,"x,y"');
  });
  it('round-trips awkward content through write and read for every delimiter', async () => {
    const rows = [['id', 'text', 'note'], ['1', 'comma, quote " and\nnewline', ''], ['2', '  spaces  ', 'tab\there'], ['3', '🎉 émoji', 'semi;colon|pipe']];
    for (const d of [',', ';', '\t', '|']) {
      expect((await readCsv(writeCsv(rows, d), d)).rows, JSON.stringify(d)).toEqual(rows);
      expect((await readCsv(writeCsv(rows, d, 'all'), d)).rows).toEqual(rows);
    }
  });
});

describe('columns and reports', () => {
  const header = ['id', 'First Name', 'Last, first', 'email'];
  it('picks columns by name (any case), number, range and quoted name', () => {
    expect(pickColumns('email, 1', header, 4)).toEqual({ cols: [3, 0] });
    expect(pickColumns('first name', header, 4)).toEqual({ cols: [1] });
    expect(pickColumns('2-4', header, 4)).toEqual({ cols: [1, 2, 3] });
    expect(pickColumns('3-1', header, 4)).toEqual({ cols: [2, 1, 0] });
    expect(pickColumns('"Last, first"', header, 4)).toEqual({ cols: [2] });
  });
  it('explains columns it cannot find', () => {
    expect(pickColumns('phone', header, 4).error).toBe('No column is named “phone”. The columns are “id”, “First Name”, “Last, first”, “email”.');
    expect(pickColumns('7', header, 4).error).toBe('There is no column 7. The columns are numbered 1 to 4.');
    expect(pickColumns('', header, 4).error).toMatch(/at least one column/);
    expect(pickColumns('name', null, 2).error).toMatch(/Without a header row/);
  });
  it('measures text the way a monospaced font shows it', () => {
    expect(displayWidth('abc')).toBe(3);
    expect(displayWidth('東京')).toBe(4);
    expect(displayWidth('🎉')).toBe(2);
    expect(displayWidth('e\u0301')).toBe(1);
  });
  it('aligns columns and keeps each row on one line', () => {
    expect(alignRows([['name', 'city'], ['Ana', 'Lisbon'], ['東京', 'x\ny']], ',')).toBe('name, city\nAna,  Lisbon\n東京, x↵y');
    expect(alignRows([['id', 'name'], ['1000', 'Ana']], '\t')).toBe('id    name\n1000  Ana');
  });
  it('writes row numbers as ranges', () => {
    expect(rangesText([2, 3, 4, 7, 9, 10])).toBe('2-4, 7, 9-10');
    expect(rangesText([1, 3, 5, 7], 2)).toBe('1, 3 and 2 more');
    expect(rangesText([])).toBe('');
  });
  it('writes shares of a whole without misleading rounding', () => {
    expect(percent(7, 25)).toBe('28%');
    expect(percent(1, 3)).toBe('33.3%');
    expect(percent(0, 9)).toBe('0%');
    expect(percent(9999, 10000)).toBe('99.9%');
    expect(percent(1, 100000)).toBe('<0.1%');
  });
  it('counts missing values per column, with the forms they take', () => {
    const rep = missingValues([['1', ''], ['NA', ' '], ['3']], 2, new Set(['na']), true);
    expect(rep.missing).toBe(4);
    expect(rep.cells).toBe(6);
    expect(rep.gaps).toEqual([0, 1, 2]);
    expect(rep.columns[0].missing).toBe(1);
    expect([...rep.columns[1].found]).toEqual([['', 2], [NO_CELL, 1]]);
    expect(missingValues([[' ']], 1, new Set(), false).missing).toBe(0);
  });
  it('finds duplicates by whole row or key, ignoring case and spaces when asked', () => {
    const rows = [['Ana', 'a@x'], ['Ben', 'b@x'], ['ana ', 'A@X'], ['Ben', 'b@x'], ['', ''], ['Cy', 'b@x']];
    const exact = findDuplicates(rows, null, 2, false, false);
    expect(exact.dupOf).toEqual([-1, -1, -1, 1, -2, -1]);
    const loose = findDuplicates(rows, null, 2, true, true);
    expect(loose.dupOf).toEqual([-1, -1, 0, 1, -2, -1]);
    expect(loose.duplicates).toBe(2);
    expect(loose.groups).toBe(2);
    expect(loose.last).toEqual([false, false, true, true, false, true]);
    expect(findDuplicates(rows, [1], 2, false, false).dupOf).toEqual([-1, -1, -1, 1, -2, 1]);
  });
  it('joins and merges columns', () => {
    expect(joinCells(['Ana', '', 'Ruiz'], [0, 1, 2], ' ', true)).toBe('Ana Ruiz');
    expect(joinCells(['Ana', '', 'Ruiz'], [0, 1, 2], '-', false)).toBe('Ana--Ruiz');
    expect(mergeRow(['a', 'b', 'c'], 3, [0, 1], 'a b', true, 'end')).toEqual(['a', 'b', 'c', 'a b']);
    expect(mergeRow(['a', 'b', 'c'], 3, [2, 1], 'c b', false, 'first')).toEqual(['a', 'c b']);
    expect(mergeRow(['a'], 3, [1, 2], '', false, 'end')).toEqual(['a', '']);
  });
  it('splits cells with a limit from either end', () => {
    expect(splitCell('Mary Ann  Smith', ' ', 0, false, true, true)).toEqual(['Mary', 'Ann', 'Smith']);
    expect(splitCell('Mary Ann Smith', ' ', 2, false, true, true)).toEqual(['Mary', 'Ann Smith']);
    expect(splitCell('Mary Ann Smith', ' ', 2, true, true, true)).toEqual(['Mary Ann', 'Smith']);
    expect(splitCell('a,,b', ',', 0, false, false, true)).toEqual(['a', '', 'b']);
    expect(splitCell('a.b', '.', 0, false, false, false)).toEqual(['a', 'b']);
    expect(splitCell('', ',', 0, false, false, true)).toEqual(['']);
    expect(splitCell('x', ',', 0, false, false, true)).toEqual(['x']);
    expect(splitCell(Array(150).fill('a').join(','), ',', 0, false, false, true)).toHaveLength(100);
  });
});

describe('CSV Validator scanner', () => {
  it('passes a clean file', () => {
    const rep = validateCsv('id,name\n1,"Ruiz, Ana"\n2,Ben\n', 'auto', true);
    expect(rep.counts).toEqual({ Error: 0, Warning: 0, Note: 0 });
    expect([rep.rows, rep.columns, rep.delimiter]).toEqual([2, 2, ',']);
  });
  it('finds ragged rows, another delimiter, a stray quote and an unclosed quote, with positions', () => {
    const rep = validateCsv(sample('csv-validator'), 'auto', true);
    expect(rep.problems.map((p) => [p.severity, p.row, p.line, p.col, p.text, p.fix])).toEqual([
      ['Error', 3, 3, undefined, '3 cells, expected 4', 'Add the missing cells; they can be empty'],
      ['Error', 4, 4, undefined, '1 cell, expected 4; uses semicolons', 'Separate this row with commas'],
      ['Warning', 5, 5, 10, 'Quote inside an unquoted cell', 'Put the cell in quotes and write the quote twice, like "5"" screen"'],
      ['Error', 6, 6, 15, 'Quote never closed', 'Add the closing quote. Until then, the rest of the file reads as one cell'],
    ]);
    expect(rep.problemRows).toEqual([3, 4, 5, 6]);
    expect(rep.multiline).toBe(false);
  });
  it('flags text after a closing quote and a space before an opening quote', () => {
    const rep = validateCsv('a,b\n"x"y,1\n2, "z"\n', ',', true);
    expect(rep.problems.map((p) => [p.line, p.col, p.text])).toEqual([
      [2, 4, 'Text after a closing quote'],
      [3, 3, 'Space before an opening quote'],
    ]);
  });
  it('checks header names', () => {
    const rep = validateCsv('id,,Email,email , name\n1,2,3,4,5', ',', true);
    expect(rep.problems.map((p) => p.text)).toEqual([
      'Column 2 has no name',
      'Columns 3 and 4 are both “email”',
      'Spaces around the name “email”',
      'Spaces around the name “name”',
    ]);
  });
  it('trusts the rows when the header has a different count from almost all of them', () => {
    const rep = validateCsv('a,b\n1,2,3\n4,5,6\n7,8,9', ',', true);
    expect(rep.columns).toBe(3);
    expect(rep.problems.map((p) => [p.row, p.text])).toEqual([[1, 'Header has 2 columns, rows have 3']]);
  });
  it('notes empty rows between rows but not at the end', () => {
    const rep = validateCsv('a,b\n\n1,2\n\n\n', ',', true);
    expect(rep.problems.map((p) => [p.severity, p.row, p.text])).toEqual([['Note', 2, 'Empty row']]);
    expect(rep.counts.Error + rep.counts.Warning).toBe(0);
  });
  it('counts rows and lines apart when a cell holds a line break', () => {
    const rep = validateCsv('a,b\n"one\ntwo",x\n3\n', ',', true);
    expect(rep.multiline).toBe(true);
    expect(rep.problems.map((p) => [p.row, p.line])).toEqual([[3, 4]]);
  });
  it('gives encoding and line ending hints', () => {
    const mixed = validateCsv('a,b\r\n1,2\n3,4\r\n', ',', true);
    expect(mixed.problems[0].text).toBe('Mixed line endings (2 CRLF, 1 LF)');
    expect(validateCsv('\ufeffa,b\n1,2', ',', true).encoding).toBe('UTF-8 with BOM');
    const latin = validateCsv('name\nJos\ufffd\nRen\ufffd', ',', true);
    expect(latin.encoding).toBe('Not UTF-8');
    expect([latin.problems[0].line, latin.problems[0].col]).toEqual([2, 4]);
    expect(validateCsv('name\nCafÃ© RenÃ©', ',', true).problems[0].text).toBe('Garbled text in 2 places, such as Ã© for é');
    const utf16 = validateCsv('a\u0000,\u0000b\u0000', 'auto', true);
    expect(utf16.encoding).toBe('Probably UTF-16');
    expect(utf16.counts.Error).toBeGreaterThan(0);
  });
  it('works out positions with CRLF line breaks', () => {
    expect(positionOf('ab\r\ncd\nef', 5)).toEqual({ line: 2, col: 2 });
    expect(positionOf('ab\r\ncd\nef', 8)).toEqual({ line: 3, col: 2 });
  });
  it('lists at most the limit and counts the rest', () => {
    const text = `a,b\n${Array(60).fill('1,2').join('\n')}\n${Array(50).fill('1').join('\n')}`;
    const rep = validateCsv(text, ',', true, 10);
    expect(rep.problems).toHaveLength(10);
    expect(rep.counts.Error).toBe(50);
  });
  it('checks 5 MB in well under a few seconds', () => {
    const line = '12345,"Ruiz, Ana",ana@example.com,Lisbon,2024-03-14,120.50\n';
    const big = `id,name,email,city,date,amount\n${line.repeat(Math.ceil(5_000_000 / line.length))}`;
    const t = performance.now();
    const rep = validateCsv(big, 'auto', true);
    expect(performance.now() - t).toBeLessThan(3000);
    expect(rep.counts.Error).toBe(0);
    expect(rep.rows).toBeGreaterThan(80_000);
  });
});

describe('CSV to SQL types and escaping', () => {
  const kind = (vals: string[]) => inferType(vals).kind;
  it('infers the narrowest column type', () => {
    expect(kind(['1', '-20', '', '300'])).toBe('integer');
    expect(kind(['1', '3000000000'])).toBe('bigint');
    expect(inferType(['1.5', '20', '-0.125'])).toMatchObject({ kind: 'decimal', precision: 5, scale: 3 });
    expect(kind(['1e5', '2'])).toBe('float');
    expect(kind(['true', 'FALSE', 'yes'])).toBe('boolean');
    expect(kind(['2024-02-29', '2025-12-31'])).toBe('date');
    expect(kind(['2024-02-30'])).toBe('text');
    expect(kind(['2024-01-01', '2024-01-01T10:30:00'])).toBe('timestamp');
    expect(kind(['2024-01-01 10:30:00+02:00'])).toBe('timestamptz');
    expect(kind(['007', '12'])).toBe('text');
    expect(kind(['1', 'true'])).toBe('text');
    expect(kind(['', ' '])).toBe('text');
    expect(kind(['123456789012345678901234567890'])).toBe('decimal');
  });
  it('names types for each database', () => {
    const t = (kind: ColumnType['kind'], maxLength = 10): ColumnType => ({ kind, precision: 5, scale: 2, maxLength });
    expect(['postgres', 'mysql', 'sqlite', 'sqlserver'].map((d) => sqlType(t('integer'), d as never))).toEqual(['INTEGER', 'INT', 'INTEGER', 'INT']);
    expect(['postgres', 'mysql', 'sqlite', 'sqlserver'].map((d) => sqlType(t('decimal'), d as never))).toEqual(['NUMERIC(5, 2)', 'DECIMAL(5, 2)', 'NUMERIC', 'DECIMAL(5, 2)']);
    expect(['postgres', 'mysql', 'sqlite', 'sqlserver'].map((d) => sqlType(t('boolean'), d as never))).toEqual(['BOOLEAN', 'BOOLEAN', 'INTEGER', 'BIT']);
    expect(['postgres', 'mysql', 'sqlite', 'sqlserver'].map((d) => sqlType(t('text', 300), d as never))).toEqual(['TEXT', 'TEXT', 'TEXT', 'NVARCHAR(4000)']);
    expect(sqlType(t('text', 20), 'mysql')).toBe('VARCHAR(255)');
  });
  it('quotes names and strings safely for each database', () => {
    expect(quoteIdent('we"ird', 'postgres')).toBe('"we""ird"');
    expect(quoteIdent('we`ird', 'mysql')).toBe('`we``ird`');
    expect(quoteIdent('we]ird', 'sqlserver')).toBe('[we]]ird]');
    expect(quoteTable('sales.orders', 'postgres')).toBe('"sales"."orders"');
    expect(sqlString("O'Brien", 'postgres')).toBe("'O''Brien'");
    expect(sqlString('C:\\temp\\new', 'postgres')).toBe("'C:\\temp\\new'");
    expect(sqlString("C:\\it's\nnew", 'mysql')).toBe("'C:\\\\it''s\\nnew'");
    expect(sqlString('Zoë', 'sqlserver')).toBe("N'Zoë'");
    expect(sqlString('a\u0000b', 'sqlite')).toBe("'ab'");
  });
  it('writes values for their column types', () => {
    const t = (kind: ColumnType['kind']): ColumnType => ({ kind, precision: 5, scale: 2, maxLength: 5 });
    expect(sqlValue('+42', t('integer'), 'postgres', true)).toBe('42');
    expect(sqlValue('.5', t('decimal'), 'postgres', true)).toBe('0.5');
    expect(sqlValue('-.5', t('decimal'), 'postgres', true)).toBe('-0.5');
    expect(sqlValue('Yes', t('boolean'), 'postgres', true)).toBe('TRUE');
    expect(sqlValue('no', t('boolean'), 'sqlserver', true)).toBe('0');
    expect(sqlValue('2024-01-02', t('date'), 'mysql', true)).toBe("'2024-01-02'");
    expect(sqlValue('', t('text'), 'postgres', true)).toBe('NULL');
    expect(sqlValue('', t('text'), 'postgres', false)).toBe("''");
    expect(sqlValue('', t('integer'), 'postgres', false)).toBe('NULL');
    expect(sqlValue(undefined, t('text'), 'postgres', false)).toBe('NULL');
  });
  it('tidies and de-duplicates column names', () => {
    expect(tidyName('First Name', 'c')).toBe('first_name');
    expect(tidyName('2024 Sales (€)', 'c')).toBe('col_2024_sales');
    expect(tidyName('createdAt', 'c')).toBe('created_at');
    expect(tidyName('Ünïcödé', 'c')).toBe('unicode');
    expect(tidyName('!!!', 'column_3')).toBe('column_3');
    expect(uniqueNames(['id', 'ID', 'id', 'name'])).toEqual(['id', 'ID_2', 'id_3', 'name']);
  });
  it('builds CREATE TABLE and batched INSERT statements', () => {
    const res = buildSql(['id', 'name'], [['1', "O'Neill"], ['2', ''], ['3', 'Kim']], { dialect: 'postgres', table: 'people', batch: 2, create: true, drop: true, emptyAsNull: true });
    expect(res.sql).toBe([
      'DROP TABLE IF EXISTS "people";',
      'CREATE TABLE "people" (\n  "id" INTEGER,\n  "name" TEXT\n);',
      `INSERT INTO "people" ("id", "name") VALUES\n  (1, 'O''Neill'),\n  (2, NULL);`,
      `INSERT INTO "people" ("id", "name") VALUES\n  (3, 'Kim');`,
    ].join('\n\n'));
    expect(res.statements).toBe(2);
    const one = buildSql(['a'], [['x'], ['y', 'extra'], []], { dialect: 'sqlite', table: 't', batch: 1, create: false, drop: false, emptyAsNull: true });
    expect(one.sql).toBe(`INSERT INTO "t" ("a") VALUES ('x');\n\nINSERT INTO "t" ("a") VALUES ('y');\n\nINSERT INTO "t" ("a") VALUES (NULL);`);
    expect([one.short, one.long]).toEqual([1, 1]);
  });
});

describe('SQL IN lists', () => {
  it('reads values one per line, comma-separated, or as a pasted list', () => {
    expect(readValues('1\n2\n\n3', 'auto')).toEqual(['1', '2', '3']);
    expect(readValues("'a',\n'b',\n'c'", 'auto')).toEqual(["'a'", "'b'", "'c'"]);
    expect(readValues('1, 2, 3\n4, 5', 'auto').map((v) => v.trim())).toEqual(['1', '2', '3', '4', '5']);
    expect(readValues("'Smith, J', 'Lee'", 'auto').map((v) => v.trim())).toEqual(["'Smith, J'", "'Lee'"]);
    expect(readValues('1 2 3', 'auto')).toEqual(['1', '2', '3']);
    expect(readValues('New York', 'auto')).toEqual(['New York']);
    expect(readValues('Smith, John\nLee, Ann', 'lines')).toEqual(['Smith, John', 'Lee, Ann']);
    expect(readValues('a\tb', 'auto')).toEqual(['a', 'b']);
  });
  it('removes quotes that are already there', () => {
    expect(unquote("'O''Brien'")).toBe("O'Brien");
    expect(unquote('"x"')).toBe('x');
    expect(unquote("'open")).toBe("'open");
  });
  it('leaves numbers bare only when every value is a number', () => {
    expect(buildIn(['1', '-2.5', '30'], { quote: 'auto', column: '', chunk: 0, perLine: false, backslash: false }).sql).toBe('IN (1, -2.5, 30)');
    expect(buildIn(['007', '12'], { quote: 'auto', column: '', chunk: 0, perLine: false, backslash: false }).sql).toBe("IN ('007', '12')");
    expect(buildIn(["O'Brien", 'C:\\x'], { quote: 'auto', column: 'name', chunk: 0, perLine: false, backslash: true }).sql).toBe("name IN ('O''Brien', 'C:\\\\x')");
    expect(buildIn(['1'], { quote: 'always', column: '', chunk: 0, perLine: false, backslash: false }).sql).toBe("IN ('1')");
  });
  it('splits long lists into chunks joined with OR', () => {
    const o = { quote: 'auto' as const, column: 'id', chunk: 2, perLine: false, backslash: false };
    expect(buildIn(['1', '2', '3'], o)).toEqual({ sql: '(id IN (1, 2)\n OR id IN (3))', numeric: true, lists: 2 });
    expect(buildIn(['1', '2', '3'], { ...o, column: '' }).sql).toBe('IN (1, 2)\n\nIN (3)');
    expect(buildIn(['1', '2'], { ...o, chunk: 0, perLine: true }).sql).toBe('id IN (\n  1,\n  2\n)');
  });
});

describe('SQL tokenizer', () => {
  const tricky = `SELECT 'it''s -- not a comment', "we""ird", \`tick\`, [br]]acket], E'\\n', $fn$ BEGIN; -- x\n END $fn$ /* a /* nested */ comment */ FROM t -- end\nWHERE a<>1;`;
  it('gives back the input exactly when its tokens are joined', () => {
    expect(tokens(tricky).map((t) => t.text).join('')).toBe(tricky);
    expect(tokens(tricky, true).map((t) => t.text).join('')).toBe(tricky);
  });
  it('keeps strings, quoted names and comments whole', () => {
    const types = tokens(tricky).filter((t) => t.type !== 'space').map((t) => `${t.type}:${t.text}`);
    expect(types).toEqual([
      'word:SELECT', "string:'it''s -- not a comment'", 'punct:,', 'quoted:"we""ird"', 'punct:,', 'quoted:`tick`', 'punct:,',
      'quoted:[br]]acket]', 'punct:,', 'word:E', "string:'\\n'", 'punct:,', 'string:$fn$ BEGIN; -- x\n END $fn$',
      'comment:/* a /* nested */ comment */', 'word:FROM', 'word:t', 'comment:-- end', 'word:WHERE', 'word:a', 'punct:<', 'punct:>',
      'number:1', 'punct:;',
    ]);
  });
  it('reads backslash escapes only where the database does', () => {
    expect(tokens("SELECT 'a\\'b'", true)[2]).toMatchObject({ type: 'string', text: "'a\\'b'" });
    expect(tokens("SELECT E'a\\'b'")[3]).toMatchObject({ type: 'string', text: "'a\\'b'" });
    expect(tokens("SELECT 'C:\\', 1")[2]).toMatchObject({ type: 'string', text: "'C:\\'" });
  });
  it('knows MySQL comments: # and "-- " with a space', () => {
    expect(tokens('SELECT 1 # note', true).at(-1)).toMatchObject({ type: 'comment', text: '# note' });
    expect(tokens('SELECT 5--3', true).map((t) => t.text)).toEqual(['SELECT', ' ', '5', '-', '-', '3']);
    expect(tokens('SELECT 5--3').at(-1)).toMatchObject({ type: 'comment', text: '--3' });
    expect(tokens('SELECT #temp.id FROM #temp').filter((t) => t.type === 'word').map((t) => t.text)).toEqual(['SELECT', '#temp', 'id', 'FROM', '#temp']);
  });
  it('records where each token starts', () => {
    const t = tokens('SELECT\n  a,\r\n  b');
    expect(t.find((x) => x.text === 'b')).toMatchObject({ line: 3, col: 3 });
  });
  it('reports an unclosed string or comment with its line and column', () => {
    expect(() => tokens("SELECT 1,\n  'oops")).toThrow(new SqlError('A string that starts on line 2, column 3 is never closed', 2, 3));
    expect(() => tokens('SELECT /* open')).toThrow('A /* comment that starts on line 1, column 8 is never closed');
    expect(() => tokens('SELECT $x$ body')).toThrow('A $x$ string that starts on line 1, column 8 is never closed');
    // A stray /* inside a comment does not break databases that do not nest comments.
    expect(tokens('/* a /* b */ SELECT 1').map((t) => t.type)).toContain('word');
  });
});

describe('SQL Minifier', () => {
  const min = (sql: string, o: Partial<Parameters<typeof minifySql>[1]> = {}) => minifySql(sql, { keepHints: true, statementLines: false, ...o }).sql;
  it('removes comments and spaces but never touches strings', () => {
    expect(min(sample('sql-minifier'))).toBe("SELECT o.id,c.name AS customer,o.total FROM orders o JOIN customers c ON c.id=o.customer_id WHERE o.created_at>=CURRENT_DATE-30 AND c.note<>'Do not -- remove' ORDER BY o.total DESC;");
    expect(min("SELECT 'a   b',\"x  y\"  FROM t")).toBe("SELECT 'a   b',\"x  y\" FROM t");
  });
  it('keeps the spaces that matter', () => {
    expect(min('SELECT a - -1, b / *c')).toBe('SELECT a- -1,b/ *c');
    expect(min('SELECT a/* x */b')).toBe('SELECT a b');
    expect(min('SELECT a -/* x */- b')).toBe('SELECT a- -b');
    expect(min("SELECT 'a' 'b'")).toBe("SELECT 'a' 'b'");
    expect(min("SELECT N'x', 1 AS n")).toBe("SELECT N'x',1 AS n");
    expect(min('WHERE a < > b AND c :: int')).toBe('WHERE a< >b AND c::int');
    expect(min('SELECT  * FROM  t  WHERE  x  IN ( 1 , 2 )')).toBe('SELECT*FROM t WHERE x IN(1,2)');
  });
  it('keeps hints when asked, and batch separators on their own lines', () => {
    expect(min('SELECT /*+ INDEX(t i) */ a FROM t')).toBe('SELECT /*+ INDEX(t i) */ a FROM t');
    expect(min('SELECT /*+ INDEX(t i) */ a FROM t', { keepHints: false })).toBe('SELECT a FROM t');
    expect(min('CREATE TABLE a (id INT)\nGO\nINSERT INTO a VALUES (1)\ngo\n')).toBe('CREATE TABLE a(id INT)\nGO\nINSERT INTO a VALUES(1)\ngo');
    expect(min('DELIMITER //\nCREATE PROCEDURE p() BEGIN SELECT 1; END//\nDELIMITER ;', { mysql: true })).toBe('DELIMITER //\nCREATE PROCEDURE p()BEGIN SELECT 1;END//\nDELIMITER ;');
  });
  it('can put each statement on its own line', () => {
    expect(min('SELECT 1;\n\nSELECT 2; -- two\n', { statementLines: true })).toBe('SELECT 1;\nSELECT 2;');
  });
  it('says when a string keeps a line break', () => {
    expect(minifySql("SELECT 'a\nb'", { keepHints: true, statementLines: false })).toEqual({ sql: "SELECT 'a\nb'", comments: 0, multiline: true });
  });
  it('minifies 5 MB quickly', () => {
    const big = 'SELECT a, b -- note\nFROM t WHERE c = \'x\';\n'.repeat(120_000);
    const t = performance.now();
    const out = min(big);
    expect(performance.now() - t).toBeLessThan(4000);
    expect(out.startsWith("SELECT a,b FROM t WHERE c='x';SELECT")).toBe(true);
  });
});

describe('Mock CSV Generator', () => {
  it('reads the field list and explains mistakes by line', () => {
    const s = parseSchema('id: row 100\nemail\nseats int 1..5\nplan: oneOf a | b\n# a comment\nwhen: date 2024-01-01..2024-01-31');
    expect(s.fields?.map((f) => [f.name, f.type, f.a, f.b, f.options.join('/')])).toEqual([
      ['id', 'row', 100, 0, ''], ['email', 'email', 0, 0, ''], ['seats', 'int', 1, 5, ''], ['plan', 'oneOf', 0, 0, 'a/b'],
      ['when', 'date', Date.UTC(2024, 0, 1), Date.UTC(2024, 0, 31), ''],
    ]);
    expect(parseSchema('a: name\nb: phone').error).toMatch(/^Line 2: “phone” is not a field type/);
    expect(parseSchema('n: int ten').error).toBe('Line 1: write the range as two numbers, such as int 1..100.');
    expect(parseSchema('d: date 2024-02-30..2024-03-01').error).toMatch(/real dates/);
    expect(parseSchema('c: oneOf').error).toMatch(/list the choices/);
    expect(parseSchema('\n\n').error).toMatch(/at least one field/);
  });
  it('makes the same rows from the same seed, and different rows from another', () => {
    const { fields } = parseSchema('name\nemail\ncity\ncountry\nuuid');
    const a = mockRows(fields!, 20, sfc32(...seedFrom('demo')));
    expect(mockRows(fields!, 20, sfc32(...seedFrom('demo')))).toEqual(a);
    expect(mockRows(fields!, 20, sfc32(...seedFrom('other')))).not.toEqual(a);
  });
  it('keeps values in range and in shape', () => {
    const { fields } = parseSchema('id: row\nn: int -5..5\np: price 1.5..2.5\nd: date 2024-02-27..2024-03-02\nu: uuid\nb: bool\nname\nemail\ncity\ncountry');
    const rows = mockRows(fields!, 2000, sfc32(...seedFrom('range')));
    expect(rows[0][0]).toBe('1');
    expect(rows[1999][0]).toBe('2000');
    const ns = rows.map((r) => Number(r[1]));
    expect(Math.min(...ns)).toBe(-5);
    expect(Math.max(...ns)).toBe(5);
    for (const r of rows) {
      expect(r[2]).toMatch(/^(1\.[5-9]\d|2\.[0-4]\d|2\.50)$/);
      expect(['2024-02-27', '2024-02-28', '2024-02-29', '2024-03-01', '2024-03-02']).toContain(r[3]);
      expect(r[4]).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
      expect(['true', 'false']).toContain(r[5]);
      // Every email starts with the first name or its initial, and uses a reserved domain.
      expect(r[7]).toMatch(/^[a-z][a-z0-9._]*@example\.(com|org|net)$/);
      expect(r[7][0]).toBe(asciiName(r[6].split(' ')[0])[0]);
    }
  });
  it('folds names to plain letters for emails', () => {
    expect(asciiName('José')).toBe('jose');
    expect(asciiName("O'Neill")).toBe('oneill');
    expect(asciiName('Van Dijk')).toBe('vandijk');
    expect(asciiName('Jovanović')).toBe('jovanovic');
  });
});

describe('engines', () => {
  it('give nothing for empty input', async () => {
    for (const slug of Object.keys(TEXT_ENGINES)) {
      if (TEXT_ENGINES[slug]().input === 'none') continue;
      expect(await run(slug, ''), slug).toEqual({});
      expect(await run(slug, '   \n '), slug).toEqual({});
    }
  });

  it('CSV Delimiter Converter re-quotes for the new delimiter', async () => {
    const r = await run('csv-delimiter-converter', sample('csv-delimiter-converter'));
    expect(r.output).toBe('name;city;amount\nRuiz, Ana;Lisbon;1,250.00\nBen Okafor;Accra;980.50\nChloe Martin;Lyon;2,100.00');
    expect([stat(r, 'Rows'), stat(r, 'Columns'), row(r, 'From'), row(r, 'To')]).toEqual(['4', '3', 'Comma (detected)', 'Semicolon']);
    const back = await run('csv-delimiter-converter', r.output, { to: ',' });
    expect(back.output).toBe('name,city,amount\n"Ruiz, Ana",Lisbon,"1,250.00"\nBen Okafor,Accra,980.50\nChloe Martin,Lyon,"2,100.00"');
    expect(back.message?.title).toBe('3 cells contain commas');
    const tab = await run('csv-delimiter-converter', 'a,b\r\n1,2\r\n', { to: '\t' });
    expect([tab.output, tab.outputName]).toEqual(['a\tb\r\n1\t2\r\n', 'data.tsv']);
    expect((await run('csv-delimiter-converter', 'one\ntwo')).message?.title).toBe('Only one column found');
  });

  it('CSV Formatter trims, removes empty rows, fixes line endings and aligns', async () => {
    const r = await run('csv-formatter', sample('csv-formatter'));
    expect(r.output).toBe('name,email,plan,seats\nAna Ruiz,ana@example.com,Pro,12\nBen Okafor,ben@example.org,Free,1\nChloe Martin,chloe@example.net,Team\n');
    expect([stat(r, 'Rows'), stat(r, 'Columns'), stat(r, 'Cells trimmed'), stat(r, 'Rows removed')]).toEqual(['4', '4', '4', '2']);
    expect(r.message?.title).toBe('1 row has fewer cells than the widest row');
    const crlf = await run('csv-formatter', 'a,b\n1,2\r\n3,4', { eol: 'crlf', pad: true, quote: 'text' });
    expect(crlf.output).toBe('"a","b"\r\n1,2\r\n3,4\r\n');
    expect(row(crlf, 'Line endings')).toBe('Mixed → CRLF');
    const aligned = await run('csv-formatter', 'name,city\nAna,Lisbon\nBartholomew,"Rio, BR"', { align: true });
    expect(aligned.output).toBe('name,        city\nAna,         Lisbon\nBartholomew, "Rio, BR"');
    expect(aligned.outputName).toBe('aligned.txt');
  });

  it('CSV Validator reports a summary and a table of problems', async () => {
    const r = await run('csv-validator', sample('csv-validator'));
    expect([stat(r, 'Rows'), stat(r, 'Columns'), stat(r, 'Errors'), stat(r, 'Warnings')]).toEqual(['5', '4', '3', '1']);
    expect(r.message).toMatchObject({ tone: 'danger', title: '3 errors and 1 warning' });
    expect(row(r, 'Rows with problems')).toBe('3-6');
    expect(row(r, 'Delimiter')).toBe('Comma (detected)');
    expect(r.outputName).toBe('csv-problems.tsv');
    const t = table(r.output);
    expect(t[0]).toEqual(['Row', 'Col', 'Problem', 'Severity', 'How to fix']);
    expect(t[2]).toEqual(['4', '', '1 cell, expected 4; uses semicolons', 'Error', 'Separate this row with commas']);
    const ok = await run('csv-validator', 'a,b\n1,2');
    expect(ok.message).toMatchObject({ tone: 'success', title: 'No problems found' });
    expect(ok.output).toBeUndefined();
  });

  it('CSV to SQL makes typed PostgreSQL, MySQL and SQL Server statements', async () => {
    const r = await run('csv-to-sql', sample('csv-to-sql'));
    expect(r.output).toBe([
      'CREATE TABLE "my_table" (\n  "id" INTEGER,\n  "full_name" TEXT,\n  "email" TEXT,\n  "signed_up" DATE,\n  "active" BOOLEAN,\n  "balance" NUMERIC(5, 2)\n);',
      'INSERT INTO "my_table" ("id", "full_name", "email", "signed_up", "active", "balance") VALUES\n'
        + "  (1, 'Ana Ruiz', 'ana@example.com', '2024-03-14', TRUE, 120.50),\n"
        + "  (2, 'Ben O''Neill', 'ben@example.org', '2024-05-02', FALSE, 0),\n"
        + "  (3, 'Chloe Martin', NULL, '2025-01-20', TRUE, 87.25);",
    ].join('\n\n'));
    expect([stat(r, 'Rows'), stat(r, 'Columns'), stat(r, 'Statements')]).toEqual(['3', '6', '2']);
    expect(row(r, 'Column types')).toBe('id INTEGER, full_name TEXT, email TEXT, signed_up DATE, active BOOLEAN, balance NUMERIC(5, 2)');
    expect(r.outputName).toBe('my_table.sql');
    const my = await run('csv-to-sql', sample('csv-to-sql'), { dialect: 'mysql', table: 'shop.customers', tidy: false, nulls: false });
    expect(my.output).toContain('CREATE TABLE `shop`.`customers` (\n  `id` INT,\n  `Full Name` VARCHAR(255),');
    expect(my.output).toContain("(3, 'Chloe Martin', '', '2025-01-20', TRUE, 87.25);");
    const ms = await run('csv-to-sql', sample('csv-to-sql'), { dialect: 'sqlserver', batch: 1, create: false });
    expect(ms.output?.split('\n\n')[0]).toBe("INSERT INTO [my_table] ([id], [full_name], [email], [signed_up], [active], [balance]) VALUES (1, N'Ana Ruiz', N'ana@example.com', '2024-03-14', 1, 120.50);");
    expect(stat(ms, 'Statements')).toBe('3');
  });

  it('CSV to TSV replaces or escapes tabs and line breaks in cells', async () => {
    const r = await run('csv-to-tsv', sample('csv-to-tsv'));
    expect(r.output).toBe('product\tnotes\tprice\nDesk lamp\tWarm light, 3 levels\t34.90\nNotebook\tLine one line two\t4.50\nMug\tHolds 350 ml\t9.00');
    expect([stat(r, 'Cells changed'), r.outputName]).toEqual(['1', 'data.tsv']);
    const esc = await run('csv-to-tsv', 'a,b\n"x\ty","p\\q\nr"', { cells: 'escape' });
    expect(esc.output).toBe('a\tb\nx\\ty\tp\\\\q\\nr');
  });

  it('TSV to CSV quotes where needed and can unescape', async () => {
    const r = await run('tsv-to-csv', sample('tsv-to-csv'));
    expect(r.output).toBe('name,city,amount\n"Ruiz, Ana",Lisbon,1250.00\n"Ben ""Benny"" Okafor",Accra,980.50\nChloe Martin,Lyon,2100.00');
    const semi = await run('tsv-to-csv', 'a\tb\n1,5\tx;y', { to: ';', quote: 'all' });
    expect(semi.output).toBe('"a";"b"\n"1,5";"x;y"');
    const un = await run('tsv-to-csv', 'a\tb\nline\\none\tback\\\\slash', { unescape: true });
    expect(un.output).toBe('a,b\n"line\none",back\\slash');
    expect((await run('tsv-to-csv', 'a,b\n1,2')).message?.title).toBe('No tabs found');
    // A tab inside a quoted cell stays in the cell; a comma CSV does not need quotes for it.
    expect((await run('tsv-to-csv', '"quoted\ttab"\tx\n1\t2')).output).toBe('quoted\ttab,x\n1,2');
    expect((await run('tsv-to-csv', '"quoted\ttab"\tx\n1\t2', { quotes: false })).output).toBe('"""quoted","tab""",x\n1,2');
  });

  it('CSV Column Merger joins columns by number or name', async () => {
    const r = await run('csv-column-merger', sample('csv-column-merger'));
    expect(r.output).toBe('first_name,last_name,email,city,merged\nAna,Ruiz,ana@example.com,Lisbon,Ana Ruiz\nBen,Okafor,ben@example.org,Accra,Ben Okafor\nChloe,,chloe@example.net,Lyon,Chloe');
    expect(row(r, 'Joined')).toBe('first_name + last_name');
    const named = await run('csv-column-merger', sample('csv-column-merger'), { columns: 'city, last_name', sep: 'comma', keep: 'remove', place: 'first', name: 'where', skip: false });
    expect(named.output).toBe('first_name,"where",email\nAna,"Lisbon, Ruiz",ana@example.com\nBen,"Accra, Okafor",ben@example.org\nChloe,"Lyon, ",chloe@example.net'.replace('"where"', 'where'));
    expect((await run('csv-column-merger', sample('csv-column-merger'), { columns: 'phone' })).message?.tone).toBe('danger');
  });

  it('CSV Column Splitter splits one column into named parts', async () => {
    const r = await run('csv-column-splitter', sample('csv-column-splitter'));
    expect(r.output).toBe('full_name,full_name_1,full_name_2,full_name_3,email\nAna Ruiz,Ana,Ruiz,,ana@example.com\nMary Ann Smith,Mary,Ann,Smith,mary@example.org\nBen Okafor,Ben,Okafor,,ben@example.net');
    expect(stat(r, 'New columns')).toBe('3');
    const last = await run('csv-column-splitter', sample('csv-column-splitter'), { max: 2, from: 'end', names: 'first_name, last_name', keep: 'remove' });
    expect(last.output).toBe('first_name,last_name,email\nAna,Ruiz,ana@example.com\nMary Ann,Smith,mary@example.org\nBen,Okafor,ben@example.net');
    const email = await run('csv-column-splitter', sample('csv-column-splitter'), { column: 'email', by: 'custom', custom: '@', keep: 'remove', names: 'user, domain' });
    expect(email.output?.split('\n')[0]).toBe('full_name,user,domain');
    expect((await run('csv-column-splitter', sample('csv-column-splitter'), { column: '1, 2' })).message?.title).toBe('Choose one column');
  });

  it('CSV Missing Values counts gaps per column and lists the rows', async () => {
    const r = await run('csv-missing-values', sample('csv-missing-values'));
    expect([stat(r, 'Rows'), stat(r, 'Rows with gaps'), stat(r, 'Missing cells'), stat(r, 'Share missing')]).toEqual(['5', '4', '7', '28%']);
    expect(row(r, 'Rows with gaps')).toBe('2-4, 6');
    expect(table(r.output)).toEqual([
      ['#', 'Column', 'Missing', '% missing', 'Found as'],
      ['1', 'id', '0', '0%', ''],
      ['2', 'name', '1', '20%', 'blank 1'],
      ['3', 'email', '2', '40%', 'NA 1, null 1'],
      ['4', 'phone', '3', '60%', 'blank 1, N/A 1, - 1'],
      ['5', 'city', '1', '20%', 'blank 1'],
    ]);
    const none = await run('csv-missing-values', 'a,b\n1,2');
    expect(none.message?.title).toBe('No missing values');
    const strict = await run('csv-missing-values', sample('csv-missing-values'), { markers: '' });
    expect(stat(strict, 'Missing cells')).toBe('3');
  });

  it('CSV Duplicate Row Finder lists duplicates or removes them', async () => {
    const r = await run('csv-duplicate-row-finder', sample('csv-duplicate-row-finder'));
    expect([stat(r, 'Rows'), stat(r, 'Unique rows'), stat(r, 'Duplicates')]).toEqual(['5', '4', '1']);
    expect(table(r.output)).toEqual([['Row', 'Same as row', 'name', 'email', 'city'], ['5', '3', 'Ben Okafor', 'ben@example.org', 'Accra ']]);
    const loose = await run('csv-duplicate-row-finder', sample('csv-duplicate-row-finder'), { case: true });
    expect(stat(loose, 'Duplicates')).toBe('2');
    const unique = await run('csv-duplicate-row-finder', sample('csv-duplicate-row-finder'), { case: true, show: 'unique', keep: 'last' });
    expect(unique.output).toBe('name,email,city\nana ruiz,ANA@example.com,Lisbon\nBen Okafor,ben@example.org,Accra \nChloe Martin,chloe@example.net,Lyon');
    const byKey = await run('csv-duplicate-row-finder', 'id,email\n1,a@x\n2,b@x\n3,A@X', { by: 'keys', keys: 'email', case: true });
    expect(table(byKey.output).slice(1)).toEqual([['4', '2', '3', 'A@X']]);
    expect((await run('csv-duplicate-row-finder', 'a\n1\n2')).message?.title).toBe('No duplicate rows');
  });

  it('Mock CSV Generator makes the asked number of rows, reproducibly with a seed', async () => {
    const a = await run('mock-csv-generator', '', { seed: 'demo', count: 25 });
    const lines = a.output!.split('\n');
    expect(lines[0]).toBe('id,name,email,company,city,country,plan,seats,price,signed_up,account_id');
    expect(lines).toHaveLength(26);
    expect((await run('mock-csv-generator', '', { seed: 'demo', count: 25 })).output).toBe(a.output);
    expect(row(a, 'Seed')).toBe('demo');
    expect(a.message?.text).toContain('Types: row; name, first or last; email;');
    const random = await run('mock-csv-generator', '', { count: 3 });
    expect(row(random, 'Seed')).toMatch(/^[0-9a-z]+$/);
    const big = await run('mock-csv-generator', '', { count: 10_000, delimiter: '\t', header: false });
    expect(big.output!.split('\n')).toHaveLength(10_000);
    expect(big.outputName).toBe('mock-data.tsv');
    expect((await run('mock-csv-generator', '', { fields: 'x: nope' })).message).toMatchObject({ tone: 'danger', text: 'Line 1: “nope” is not a field type. Use one of: row, name, first, last, email, int, price, date, oneOf, uuid, city, country, company, bool.' });
  });

  it('SQL IN Clause Generator dedupes, sorts, quotes and chunks', async () => {
    const r = await run('sql-in-clause-generator', sample('sql-in-clause-generator'));
    expect(r.output).toBe('IN (1042, 1043, 1050, 1077)');
    expect([stat(r, 'Values'), stat(r, 'Duplicates removed'), stat(r, 'Lists')]).toEqual(['4', '1', '1']);
    const names = await run('sql-in-clause-generator', "Smith\n'O''Brien'\nadams\nSmith", { sort: 'asc', column: 'last_name' });
    expect(names.output).toBe("last_name IN ('adams', 'O''Brien', 'Smith')");
    const chunks = await run('sql-in-clause-generator', '5,4,3,2,1', { chunk: 2, sort: 'asc', column: 'id' });
    expect(chunks.output).toBe('(id IN (1, 2)\n OR id IN (3, 4)\n OR id IN (5))');
    const zeros = await run('sql-in-clause-generator', '007\n42');
    expect([zeros.output, zeros.message?.title]).toEqual(["IN ('007', '42')", 'Every value is in quotes']);
    expect((await run('sql-in-clause-generator', 'null\n1')).message?.title).toBe("NULL is written as the text 'NULL'");
  });

  it('SQL Minifier reports sizes and explains unclosed strings', async () => {
    const r = await run('sql-minifier', sample('sql-minifier'));
    expect(r.output).toBe("SELECT o.id,c.name AS customer,o.total FROM orders o JOIN customers c ON c.id=o.customer_id WHERE o.created_at>=CURRENT_DATE-30 AND c.note<>'Do not -- remove' ORDER BY o.total DESC;");
    expect(stat(r, 'Comments removed')).toBe('2');
    expect(stat(r, 'Saved')).toMatch(/^\d+%$/);
    expect(r.message).toBeUndefined();
    expect((await run('sql-minifier', 'SELECT 1 # note\n')).message?.title).toBe('Is this MySQL?');
    expect((await run('sql-minifier', "SELECT 'it\\'s'")).message?.text).toBe("A string that starts on line 1, column 14 is never closed. It has \\' or # comments, which only MySQL reads. If so, choose MySQL or MariaDB.");
    expect((await run('sql-minifier', "SELECT 'it\\'s' # note\n", { dialect: 'mysql' })).output).toBe("SELECT 'it\\'s'");
    const broken = await run('sql-minifier', "SELECT *\nFROM t WHERE a = 'x");
    expect(broken.message).toEqual({ tone: 'danger', title: 'This SQL cannot be read', text: 'A string that starts on line 2, column 18 is never closed.' });
  });

  it('stay quick with 5 MB of CSV', async () => {
    const line = '12345,"Ruiz, Ana",ana@example.com,,2024-03-14,120.50\n';
    const big = `id,name,email,phone,date,amount\n${line.repeat(Math.ceil(5_000_000 / line.length))}`;
    for (const slug of ['csv-formatter', 'csv-missing-values', 'csv-duplicate-row-finder', 'csv-to-sql', 'csv-delimiter-converter']) {
      const t = performance.now();
      const r = await run(slug, big);
      expect(performance.now() - t, slug).toBeLessThan(6000);
      expect(r.message?.tone, slug).not.toBe('danger');
    }
    const dups = await run('csv-duplicate-row-finder', big);
    expect(table(dups.output).length).toBe(10_001);
    expect(dups.message?.text).toMatch(/The first 10,000 are listed/);
  });
});

describe('review fixes', () => {
  const ts = (kind: ColumnType['kind']): ColumnType => ({ kind, precision: 0, scale: 0, maxLength: 0 });

  it('validator: on a tie the header count wins, so the odd row is the one reported', () => {
    const rep = validateCsv('a,b\r\n1,2\r\n3,4,5\r\n', 'auto', true);
    expect(rep.columns).toBe(2);
    expect(rep.problems.map((p) => [p.row, p.text])).toEqual([[3, '3 cells, expected 2']]);
    const multi = validateCsv('a,b\n"x\ny",2\n3,4,5', 'auto', true);
    expect(multi.problems.map((p) => [p.row, p.line, p.text])).toEqual([[3, 4, '3 cells, expected 2']]);
    // Without a header, the first row is the one out of line when the others agree.
    const noHeader = validateCsv('a\n3,4\n5,6', 'auto', false);
    expect(noHeader.problems.map((p) => [p.row, p.text])).toEqual([[1, '1 cell, expected 2']]);
    // A real majority still overrides the header.
    expect(validateCsv('a,b\n1,2,3\n4,5,6\n7,8', ',', true).problems.map((p) => p.row)).toEqual([1, 4]);
  });

  it('validator: encoding hints get a row number, and count as rows with problems', () => {
    const rep = validateCsv('name,city\nJosÃ©,Lisbon\nAna,Lima', 'auto', true);
    expect(rep.problems.map((p) => [p.row, p.line, p.col])).toEqual([[2, 2, 4]]);
    expect(rep.problemRows).toEqual([2]);
  });

  it('validator: says when the chosen delimiter splits nothing but another one would', () => {
    const rep = validateCsv('a,b\n1,2\n3,4', ';', true);
    expect(rep.problems[0]).toMatchObject({ severity: 'Warning', text: 'No semicolon splits the rows', fix: 'The data looks separated by commas. Choose Comma, or Detect automatically' });
    expect(validateCsv('name\nAna\nBen', ';', true).counts.Warning).toBe(0);
  });

  it('validator: the problems listed are the first in the file, whatever check found them', () => {
    const text = `a,b\n${Array(30).fill('1').join('\n')}\n${Array(30).fill('"x"y,2').join('\n')}`;
    const rep = validateCsv(text, ',', true, 10);
    expect(rep.problems.map((p) => p.row)).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(rep.counts).toMatchObject({ Error: 30, Warning: 30 });
  });

  it('validator engine: explains row numbers when there is no header, and one column plainly', async () => {
    const r = await run('csv-validator', '1,2\n3', { header: false });
    expect(r.message?.text).toBe('Row numbers count the first line of the file as row 1.');
    const one = await run('csv-validator', 'apple\npear\nplum');
    expect(one.message?.text).toBe('2 rows in 1 column. This checks the structure only; it cannot tell whether the values are right. See the note below.');
  });

  it('CSV to SQL: makes repeated names unique quickly', () => {
    const t = performance.now();
    const names = uniqueNames(Array(20_000).fill('x'));
    expect(performance.now() - t).toBeLessThan(1000);
    expect([names[0], names[1], names[19_999], new Set(names).size]).toEqual(['x', 'x_2', 'x_20000', 20_000]);
    expect(uniqueNames(['id', 'id', 'id_2'])).toEqual(['id', 'id_2', 'id_2_2']);
  });

  it('CSV to SQL: writes time zone offsets every database reads', () => {
    expect(sqlValue('2024-01-01T10:00:00Z', ts('timestamptz'), 'mysql', true)).toBe("'2024-01-01T10:00:00+00:00'");
    expect(sqlValue('2024-01-01T10:00:00Z', ts('timestamptz'), 'postgres', true)).toBe("'2024-01-01T10:00:00Z'");
    expect(sqlValue('2024-01-01 10:00:00+0530', ts('timestamptz'), 'sqlserver', true)).toBe("'2024-01-01 10:00:00+05:30'");
    expect(sqlValue('2024-01-01 10:00:00-05:00', ts('timestamptz'), 'sqlserver', true)).toBe("'2024-01-01 10:00:00-05:00'");
    expect(sqlValue('2024-01-01', ts('timestamptz'), 'mysql', true)).toBe("'2024-01-01'");
  });

  it('CSV to SQL: sizes text columns in UTF-16 units, as NVARCHAR counts them', () => {
    const emoji = inferType(['🎉'.repeat(200)]);
    expect(emoji.maxLength).toBe(400);
    expect(sqlType(emoji, 'sqlserver')).toBe('NVARCHAR(4000)');
    expect(sqlType(inferType(['é'.repeat(255)]), 'mysql')).toBe('VARCHAR(255)');
  });

  it('CSV to SQL: warns past a database column limit and refuses absurd widths', async () => {
    const wide = `${Array.from({ length: 1100 }, (_, i) => `c${i}`).join(',')}\n${Array(1100).fill('1').join(',')}`;
    const ms = await run('csv-to-sql', wide, { dialect: 'sqlserver' });
    expect(ms.message).toMatchObject({ tone: 'warning', title: 'SQL Server allows at most 1,024 columns' });
    expect((await run('csv-to-sql', wide, { dialect: 'postgres' })).message?.tone).toBe('info');
    const absurd = await run('csv-to-sql', 'x,'.repeat(20_000));
    expect(absurd).toMatchObject({ message: { tone: 'danger', title: 'The data has 20,001 columns' } });
    expect(absurd.output).toBeUndefined();
  });

  it('IN lists: sorts long numbers by value and says when lines were split at commas', async () => {
    expect(['12345678901234567891', '12345678901234567890', '3', '-7', '0.5', '-0', '10.25', '10.3'].sort(compareNumbers))
      .toEqual(['-7', '-0', '0.5', '3', '10.25', '10.3', '12345678901234567890', '12345678901234567891']);
    expect(compareNumbers('-0', '0')).toBe(0);
    expect(compareNumbers('-1.5', '-1.25')).toBeLessThan(0);
    const big = await run('sql-in-clause-generator', '12345678901234567891\n12345678901234567890\n3', { sort: 'asc' });
    expect(big.output).toBe('IN (3, 12345678901234567890, 12345678901234567891)');
    const desc = await run('sql-in-clause-generator', '12345678901234567891\n12345678901234567890\n3', { sort: 'desc' });
    expect(desc.output).toBe('IN (12345678901234567891, 12345678901234567890, 3)');
    const names = await run('sql-in-clause-generator', 'Smith, John\nDoe, Jane');
    expect(names.message?.title).toBe('Lines were also split at commas');
    const kept = await run('sql-in-clause-generator', 'Smith, John\nDoe, Jane', { split: 'lines' });
    expect([kept.output, kept.message]).toEqual(["IN ('Smith, John', 'Doe, Jane')", undefined]);
    expect((await run('sql-in-clause-generator', '1,\n2,\n3')).message).toBeUndefined();
  });

  it('Mock CSV Generator: refuses an int range with no whole number in it', () => {
    expect(parseSchema('x: int 1.5..1.7')).toMatchObject({ error: 'Line 1: there is no whole number from 1.5 to 1.7. Use a wider range, or price for decimals.' });
    const ok = parseSchema('x: int 1.5..2.5');
    expect(ok.fields?.[0]).toMatchObject({ a: 1.5, b: 2.5 });
    expect(mockRows(ok.fields!, 20, sfc32(...seedFrom('z'))).every((r) => r[0] === '2')).toBe(true);
  });

  it('CSV Column Splitter: explains max parts of 1', async () => {
    const r = await run('csv-column-splitter', 'a\nx y z', { max: 1 });
    expect(r.message?.title).toBe('Max parts is 1');
  });

  it('TSV to CSV: reads quotes as plain characters when they do not follow Excel rules', async () => {
    const r = await run('tsv-to-csv', 'a\tb\n"Hello" she said\tx\n5" screen\ty\n');
    expect(r.output).toBe('a,b\n"""Hello"" she said",x\n"5"" screen",y\n');
    expect(r.message).toMatchObject({ tone: 'info', title: 'Quotes kept as plain characters' });
    expect(r.message?.text).toContain('A closing quote is followed by more text in row 2');
    // Excel-style quoting that is well formed is still read.
    expect((await run('tsv-to-csv', '"a\tb"\tc\n1\t2')).output).toBe('a\tb,c\n1,2');
  });

  it('keeps a final line break in the converters', async () => {
    expect((await run('csv-delimiter-converter', 'a,b\n1,2\n')).output).toBe('a;b\n1;2\n');
    expect((await run('csv-delimiter-converter', 'a,b\n1,2')).output).toBe('a;b\n1;2');
    expect((await run('csv-to-tsv', 'a,b\n1,2\n')).output).toBe('a\tb\n1\t2\n');
    expect((await run('tsv-to-csv', 'a\tb\n1\t2\n')).output).toBe('a,b\n1,2\n');
  });

  it('Duplicate Row Finder: never matches rows on empty keys, and ignores empty cells at the end', async () => {
    const byKey = await run('csv-duplicate-row-finder', 'id,email\n1,\n2,\n3,x\n4,X', { by: 'keys', keys: 'email', case: true });
    expect(stat(byKey, 'Duplicates')).toBe('1');
    expect(table(byKey.output).slice(1)).toEqual([['5', '4', '4', 'X']]);
    expect(byKey.message?.text).toContain('2 rows have empty key columns. They are not compared, so none of them counts as a duplicate.');
    const unique = await run('csv-duplicate-row-finder', 'id,email\n1,\n2,\n3,x\n4,x', { by: 'keys', keys: 'email', show: 'unique' });
    expect(unique.output).toBe('id,email\n1,\n2,\n3,x');
    expect(findDuplicates([['1'], ['1', ''], ['1', '', '']], null, 2, false, false).dupOf).toEqual([-1, 0, 0]);
    const noHeader = await run('csv-duplicate-row-finder', 'a\na', { header: false });
    expect(noHeader.message?.text).toBe('Row numbers count the first line of the file as row 1.');
  });

  it('Missing Values: notes a header with no rows, and counts with separators', async () => {
    expect((await run('csv-missing-values', 'a,b')).message).toMatchObject({ tone: 'info', title: 'No data rows' });
    const many = await run('csv-missing-values', `a,b\n${'1,\n'.repeat(1500)}`);
    expect(many.message?.title).toBe('1,500 rows of 1,500 have gaps');
    expect((await run('csv-missing-values', '1,\n2,3', { header: false })).message?.text).toBe('Row numbers count the first line of the file as row 1.');
  });

  it('SQL Minifier: keeps the space after a lone @, and line breaks in hints that hold comments', () => {
    const m = (sql: string, mysql = false) => minifySql(sql, { mysql, keepHints: true, statementLines: false });
    expect(m('SELECT a, @ -5, a <@ b').sql).toBe('SELECT a,@ -5,a<@b');
    expect(m('SELECT @@ROWCOUNT, @x FROM t').sql).toBe('SELECT @@ROWCOUNT,@x FROM t');
    const hint = m('/*!50001 CREATE VIEW v AS SELECT 1 -- note\n */ SELECT 2', true);
    expect(hint.sql).toBe('/*!50001 CREATE VIEW v AS SELECT 1 -- note\n */ SELECT 2');
    expect(hint.multiline).toBe(true);
    expect(m('SELECT /*+ INDEX(t i)\n  */ 1').sql).toBe('SELECT /*+ INDEX(t i) */ 1');
  });
});

describe('review fixes: bounded results and delimiter hints', () => {
  it('aligned view caps column padding and stops at its budget', () => {
    const long = 'x'.repeat(500);
    const view = alignView([['a', 'b'], [long, '1'], ['c', '2']], ',');
    expect(view.text.split('\n')[0]).toBe(`a,${' '.repeat(ALIGN_CAP - 1)} b`);
    expect(view.text.split('\n')[1]).toBe(`${long}, 1`);
    const cut = alignView(Array.from({ length: 100 }, () => ['abc', 'def']), ',', 200);
    expect(cut.shown).toBeLessThan(100);
    expect(cut.text.length).toBeLessThanOrEqual(200);
  });

  it('CSV Formatter: one long cell cannot pad a 5 MB view out of bounds', async () => {
    const big = `a,b\n${'z'.repeat(1_000_000)},1\n${'1,2\n'.repeat(1_000_000)}`;
    const t = performance.now();
    const r = await run('csv-formatter', big, { align: true });
    expect(performance.now() - t).toBeLessThan(8000);
    expect(r.output!.length).toBeLessThanOrEqual(10_000_000);
    expect(r.message?.title).toMatch(/^The aligned view shows the first [\d,]+ rows$/);
  });

  it('says when a chosen delimiter splits nothing but another would', async () => {
    const r = await run('csv-delimiter-converter', 'a,b\n1,2', { from: ';', to: '|' });
    expect(r.message).toMatchObject({ tone: 'warning', title: 'No semicolons found', text: 'The data looks separated by commas. Choose Comma, or Detect automatically.' });
    const merge = await run('csv-column-merger', 'a;b\n1;2', { delimiter: '\t', columns: '1' });
    expect(merge.message).toMatchObject({ tone: 'warning', title: 'No tabs found' });
    expect(merge.message?.text).toMatch(/^The data looks separated by semicolons\. Choose Semicolon, or Detect automatically\./);
    expect((await run('csv-formatter', 'name\nAna', { delimiter: ';' })).message).toBeUndefined();
  });

  it('shows tab-separated results as a table only when no cell holds a tab or line break', async () => {
    expect((await run('csv-delimiter-converter', 'a,b\n1,2', { to: '\t' })).outputName).toBe('data.tsv');
    expect((await run('csv-delimiter-converter', 'a,b\n"x\ty",2', { to: '\t' })).outputName).toBe('data.txt');
    expect((await run('mock-csv-generator', '', { delimiter: '\t', fields: 'a: oneOf x\ty, z', seed: 's', count: 5 })).outputName).toBe('mock-data.txt');
  });

  it('CSV Missing Values lists at most 10,000 columns, and CSV to SQL handles many repeated names', async () => {
    const wide = `${Array(12_000).fill('x').join(',')}\n${Array(12_000).fill('').join(',')}`;
    const r = await run('csv-missing-values', wide);
    expect(table(r.output)).toHaveLength(10_001);
    expect(stat(r, 'Missing cells')).toBe('12,000');
    expect(r.message?.title).toBe('The first 10,000 of 12,000 columns are listed');
    expect(row(r, 'Empty columns')).toMatch(/ and 11,980 more$/);
    const t = performance.now();
    const sql = await run('csv-to-sql', `${Array(9000).fill('x').join(',')}\n${Array(9000).fill('1').join(',')}`);
    expect(performance.now() - t).toBeLessThan(5000);
    expect(sql.output).toContain('"x_9000" INTEGER');
  });

  it('Mock CSV Generator: keeps numbers exact and the field list a sensible size', () => {
    expect(parseSchema('n: int 1..99999999999999999999').error).toBe('Line 1: keep the range between -9,007,199,254,740,991 and 9,007,199,254,740,991.');
    expect(parseSchema('p: price 1..100000000000000').error).toBe('Line 1: keep the range between -10,000,000,000,000 and 10,000,000,000,000.');
    expect(parseSchema(Array.from({ length: 101 }, (_, i) => `f${i}: int`).join('\n')).error).toBe(`Use at most ${MAX_FIELDS} fields.`);
    expect(parseSchema(Array.from({ length: 100 }, (_, i) => `f${i}: int`).join('\n')).fields).toHaveLength(100);
  });

  it('SQL Minifier: PostgreSQL E strings do not look like MySQL', async () => {
    const pg = await run('sql-minifier', "SELECT E'it\\'s -- x' -- note\nFROM t");
    expect(pg.output).toBe("SELECT E'it\\'s -- x' FROM t");
    expect(pg.message).toBeUndefined();
    expect((await run('sql-minifier', "SELECT 'it\\'s -- x' FROM t")).message?.title).toBe('Is this MySQL?');
    const t = performance.now();
    await run('sql-minifier', `SELECT E'${"''x".repeat(1_500_000)}`);
    expect(performance.now() - t).toBeLessThan(5000);
  });
});
