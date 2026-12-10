// Batch data-studio: CSV reading and typing, the column profile, charts, cleaning steps, sorting and filtering,
// and the mock data generator. Reference values are worked out by hand or are standard test vectors.
import { describe, expect, it } from 'vitest';
import Papa from 'papaparse';
import ts from 'typescript';
import {
  csvCell, dateShape, detectHeader, fileText, fmtNum, inferColumn, makeColumns, normalizeRows, notText, outName, parseDate, parseNumber,
  readCsv, sniffEncoding, toCsv, toTable, compactNum, CsvError,
} from '@/engines/more/lib/data-studio';
import { histogram, median, niceStep, profileColumn, profileTable, profileToCsv, tableFacts, topValues } from '@/engines/more/lib/data-studio-profile';
import { filterTest, searchIndex, sortRows, viewRows } from '@/engines/more/lib/data-studio-grid';
import { applyStep, describeStep, finalTable, runSteps, sentenceCase, titleCase, type Step } from '@/engines/more/lib/data-studio-clean';
import {
  dateTicks, layoutChart, lttb, MAX_POINTS, niceTicks, pct, prepareChart, sceneToSvg, stride, type Palette,
} from '@/engines/more/lib/data-studio-chart';
import {
  ascii, checkFields, dateRange, FIELD_TYPES, formatRows, generateRows, hash32, mulberry32, numberRange, PRESETS, slugify, sqlName, toCsvText,
  toJson, toSql, toTs, typeName, variableName, type MockField,
} from '@/engines/more/lib/data-studio-mock';
import { citiesSample, messySample, salesSample } from '@/engines/more/lib/data-studio-samples';
import type { ColumnKind, Table } from '@/engines/more/lib/data-studio';

const kindsOf = (t: Table): ColumnKind[] => t.columns.map((_, c) => inferColumn(t.rows, c));
const table = (csv: string): Table => {
  const rows = Papa.parse<string[]>(csv.trim(), { skipEmptyLines: true }).data;
  normalizeRows(rows);
  return toTable({ rows, width: rows[0].length }, true);
};

describe('reading cells', () => {
  it('reads numbers the way people write them', () => {
    expect(parseNumber('1234')).toBe(1234);
    expect(parseNumber(' -3.5 ')).toBe(-3.5);
    expect(parseNumber('1,234.50')).toBe(1234.5);
    expect(parseNumber('$12')).toBe(12);
    expect(parseNumber('−7')).toBe(-7);
    expect(parseNumber('45%')).toBe(45);
    expect(parseNumber('1e6')).toBe(1e6);
    expect(parseNumber('.5')).toBe(0.5);
    for (const s of ['', '12 kg', '1,23', '1.2.3', 'abc', '2024-01-05', '--1']) expect(parseNumber(s), s).toBeNull();
  });

  it('reads dates and refuses impossible ones', () => {
    const day = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d);
    expect(parseDate('2024-03-15')).toBe(day(2024, 3, 15));
    expect(parseDate('2024/03/15')).toBe(day(2024, 3, 15));
    expect(parseDate('2024-03')).toBe(day(2024, 3, 1));
    expect(parseDate('15 Mar 2024')).toBe(day(2024, 3, 15));
    expect(parseDate('March 15, 2024')).toBe(day(2024, 3, 15));
    expect(parseDate('Sept 1, 2024')).toBe(day(2024, 9, 1));
    expect(parseDate('03/04/2024')).toBe(day(2024, 3, 4));
    expect(parseDate('03/04/2024', 'dmy')).toBe(day(2024, 4, 3));
    expect(parseDate('25/12/2024')).toBe(day(2024, 12, 25));
    expect(parseDate('2024-02-29')).toBe(day(2024, 2, 29));
    expect(parseDate('2023-02-29')).toBeNull();
    expect(parseDate('2024-13-01')).toBeNull();
    expect(parseDate('Marc 1, 2024')).toBeNull();
    expect(parseDate('2024-03-15T10:30:00Z')).toBe(Date.UTC(2024, 2, 15, 10, 30));
    expect(parseDate('2024-03-15T10:30:00+02:00')).toBe(Date.UTC(2024, 2, 15, 8, 30));
    expect(dateShape('2024-03-15 10:30').time).toBe(true);
  });

  it('works out column types, keeping codes with leading zeros as text', () => {
    const col = (...v: string[]) => inferColumn(v.map((x) => [x]), 0);
    expect(col('1', '2', '30').type).toBe('integer');
    expect(col('1.5', '2', '').type).toBe('decimal');
    expect(col('00501', '02134', '10001').type).toBe('text');
    expect(col('yes', 'no', 'YES').type).toBe('boolean');
    expect(col('1', '2', 'N/A', 'null').type).toBe('integer');
    expect(col('', ' ').type).toBe('empty');
    expect(col('2024-01-01', '2024-02-01').type).toBe('date');
    expect(col('2024-01-01 10:00', '2024-02-01').type).toBe('datetime');
    const dmy = col('03/04/2024', '25/04/2024');
    expect([dmy.type, dmy.order, dmy.orderGuessed]).toEqual(['date', 'dmy', false]);
    expect(col('03/04/2024', '05/06/2024').orderGuessed).toBe(true);
    // Nine numbers and one word is still a number column (90%); half words is text.
    expect(col('1', '2', '3', '4', '5', '6', '7', '8', '9', 'x').type).toBe('integer');
    expect(col('1', 'a', '2', 'b').type).toBe('text');
  });

  it('finds the header row', () => {
    expect(detectHeader([['name', 'age'], ['Ada', '36'], ['Alan', '41']])).toBe(true);
    expect(detectHeader([['1', '2'], ['3', '4']])).toBe(false);
    expect(detectHeader([['Ada', '36'], ['Alan', '41']])).toBe(false);
    expect(detectHeader([['City', 'Country'], ['Paris', 'France'], ['Lyon', 'France']])).toBe(true);
    expect(detectHeader([['id', 'when'], ['7', '2024-01-01']])).toBe(true);
  });

  it('names columns: blanks get a number, repeats get a count', () => {
    expect(makeColumns(['Name', '', 'name', ' Name '], 5)).toEqual(['Name', 'Column 2', 'name (2)', 'Name (3)', 'Column 5']);
  });
});

describe('writing CSV', () => {
  it('quotes only what needs quoting and round-trips through a parser', () => {
    expect(csvCell('plain')).toBe('plain');
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell(' padded')).toBe('" padded"');
    expect(csvCell('two\nlines')).toBe('"two\nlines"');
    const rows = [['Zoë 😀', 'a,b', 'x"y'], ['', '  ', 'line\nbreak']];
    const text = toCsv(['h1', 'h2', 'h3'], rows);
    expect(text.endsWith('\r\n')).toBe(true);
    expect(Papa.parse<string[]>(text, { skipEmptyLines: true }).data).toEqual([['h1', 'h2', 'h3'], ...rows]);
    expect(toCsv(['a', 'b'], [['1;2', '3']], ';')).toBe('a;b\r\n"1;2";3\r\n');
  });

  it('names output files after the input', () => {
    expect(outName('sales.csv', 'cleaned')).toBe('sales-cleaned.csv');
    expect(outName('report.v2.tsv', 'chart', 'png')).toBe('report.v2-chart.png');
    expect(outName('', 'profile')).toBe('data-profile.csv');
  });
});

describe('opening files', () => {
  it('recognises files that are not CSV text', () => {
    expect(notText(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2]))).toMatch(/Excel workbook or a ZIP/);
    expect(notText(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]))).toMatch(/PDF/);
    expect(notText(new Uint8Array([65, 0, 66]))).toMatch(/not text/);
    expect(notText(new TextEncoder().encode('a,b\n1,2\n'))).toBeNull();
    expect(notText(new Uint8Array([0xff, 0xfe, 0x61, 0]))).toBeNull();
  });

  it('picks the text encoding', () => {
    expect(sniffEncoding(new TextEncoder().encode('naïve,café'))).toBe('utf-8');
    expect(sniffEncoding(new Uint8Array([0x63, 0x61, 0x66, 0xe9, 0x2c]))).toBe('windows-1252');
    expect(sniffEncoding(new Uint8Array([0xff, 0xfe, 0x61, 0]))).toBe('utf-16le');
    // A character cut at the end of the sample is not a reason to give up on UTF-8.
    expect(sniffEncoding(new TextEncoder().encode('abc é').subarray(0, 5))).toBe('utf-8');
  });

  it('keeps characters whole where a read slice cuts them', async () => {
    // 4 MB slices: put a two-byte "é" and a four-byte emoji across the first boundary.
    const before = 'a'.repeat((4 << 20) - 1);
    const blob = new Blob([`${before}é😀,end`]);
    const text = await fileText(blob, 'utf-8');
    expect(text.length).toBe(before.length + 1 + 2 + 4);
    expect(text.slice(-8)).toBe('aé😀,end');
  });

  it('parses pasted CSV with any separator, keeping unicode', async () => {
    const comma = await readCsv('name,city\nZoë,Kraków\n"Lee, Ann",Seoul 😀\n');
    expect(comma.rows).toEqual([['name', 'city'], ['Zoë', 'Kraków'], ['Lee, Ann', 'Seoul 😀']]);
    expect(comma.delimiter).toBe(',');
    expect((await readCsv('a;b\n1;2\n3;4')).delimiter).toBe(';');
    expect((await readCsv('a\tb\n1\t2')).rows).toEqual([['a', 'b'], ['1', '2']]);
    const bom = await readCsv('﻿id,x\n1,2');
    expect(bom.rows[0][0]).toBe('id');
  });

  it('pads short rows and explains an unclosed quote', async () => {
    const r = await readCsv('a,b,c\n1,2\n3,4,5\n');
    expect(r.rows[1]).toEqual(['1', '2', '']);
    expect(r.ragged).toBe(1);
    expect(r.notes.join(' ')).toMatch(/1 row had fewer cells/);
    const q = await readCsv('a,b\n"open,1\n2,3\n');
    expect(q.notes.join(' ')).toMatch(/quote mark near row 2 is never closed/);
  });

  it('reads a large paste in slices without losing or splitting rows', async () => {
    const lines = ['id,name,score'];
    for (let i = 0; i < 60_000; i++) lines.push(`${i},"Name ${i}, Jr",${(i * 7) % 101}`);
    const text = lines.join('\n');
    expect(text.length).toBeGreaterThan(2 * (512 << 10));
    let calls = 0;
    const r = await readCsv(text, () => { calls++; });
    expect(r.rows.length).toBe(60_001);
    expect(r.rows[30_001]).toEqual(['30000', 'Name 30000, Jr', String((30_000 * 7) % 101)]);
    expect(r.rows.every((row) => row.length === 3)).toBe(true);
    expect(calls).toBeGreaterThan(2);
  });

  it('gives plain errors for empty and unreadable input', async () => {
    await expect(readCsv('   \n ')).rejects.toBeInstanceOf(CsvError);
    await expect(readCsv(new Blob([]))).rejects.toThrow('This file is empty.');
    await expect(readCsv(new Blob([new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0, 0, 0])]))).rejects.toThrow(/Save As/);
    const latin = await readCsv(new Blob([new Uint8Array([0x63, 0x61, 0x66, 0xe9, 0x0a, 0x31])]));
    expect(latin.rows[0][0]).toBe('café');
    expect(latin.notes[0]).toMatch(/Windows-1252/);
  });

  it('reads every example file', async () => {
    for (const s of [salesSample(), messySample(), citiesSample()]) {
      const r = await readCsv(s);
      expect(detectHeader(r.rows)).toBe(true);
      expect(r.ragged).toBe(0);
    }
  });
});

describe('numbers for people', () => {
  it('groups and rounds', () => {
    expect(fmtNum(1234.5678)).toBe('1,234.57');
    expect(fmtNum(0.1234567)).toBe('0.123457');
    expect(fmtNum(-0.0000001)).toBe('-1e-7');
    expect(fmtNum(0)).toBe('0');
    expect(compactNum(950)).toBe('950');
    expect(compactNum(12_500)).toBe('12.5K');
    expect(compactNum(3_400_000)).toBe('3.4M');
  });
});

describe('CSV Analyzer profile', () => {
  it('matches hand-worked statistics', () => {
    const rows = ['2', '4', '4', '4', '5', '5', '7', '9', '', 'N/A'].map((v) => [v]);
    const p = profileColumn(rows, 0, 'x');
    expect(p.kind.type).toBe('integer');
    expect([p.count, p.empty, p.missing, p.distinct]).toEqual([9, 1, 1, 6]);
    expect([p.min, p.max, p.sum, p.mean, p.median]).toEqual([2, 9, 40, 5, 4.5]);
    // Sample standard deviation: sqrt(32 / 7).
    expect(p.std).toBeCloseTo(2.13809, 5);
    expect(p.top[0]).toEqual(['4', 3]);
    // One bar per whole number from 2 to 9.
    expect(p.histogram!.map((b) => b.count)).toEqual([1, 0, 3, 2, 0, 1, 0, 1]);
  });

  it('profiles text and dates', () => {
    const t = profileColumn([['apple'], ['fig'], ['banana'], ['fig']], 0, 'fruit');
    expect([t.kind.type, t.minLength, t.maxLength, t.distinct]).toEqual(['text', 3, 6, 3]);
    expect(t.top).toEqual([['fig', 2], ['apple', 1], ['banana', 1]]);
    const d = profileColumn([['2024-01-01'], ['2024-03-01'], ['2024-02-01']], 0, 'when');
    expect(d.min).toBe(Date.UTC(2024, 0, 1));
    expect(d.median).toBe(Date.UTC(2024, 1, 1));
  });

  it('finds the top values in one pass, ties in a fixed order', () => {
    const counts = new Map<string, number>([['b', 2], ['a', 2], ['c', 5], ['d', 1], ['e', 2]]);
    expect(topValues(counts, 3)).toEqual([['c', 5], ['a', 2], ['b', 2]]);
    expect(topValues(new Map(), 5)).toEqual([]);
  });

  it('bins values on round edges', () => {
    expect(niceStep(7)).toBe(10);
    expect(niceStep(0.23)).toBe(0.25);
    expect(niceStep(1.5)).toBe(2);
    const bins = histogram(Float64Array.from([0.5, 3, 12, 19.9, 20, 47]), false, 5);
    expect(bins[0].from).toBe(0);
    expect(bins.reduce((t, b) => t + b.count, 0)).toBe(6);
    expect(bins.every((b) => b.to - b.from === 10)).toBe(true);
    expect(median(Float64Array.from([1, 2, 3, 4]))).toBe(2.5);
  });

  it('counts empty cells and repeated rows, and exports one row per column', () => {
    const t = table('a,b\n1,x\n1,x\n,y\n');
    expect(tableFacts(t)).toEqual({ emptyCells: 1, duplicateRows: 1 });
    // Cells are kept apart: "ab|c" is not the same row as "a|bc".
    expect(tableFacts({ columns: ['p', 'q'], rows: [['ab', 'c'], ['a', 'bc'], ['ab', 'c'], ['', ' ']] })).toEqual({ emptyCells: 2, duplicateRows: 1 });
    const csv = profileToCsv(profileTable(t));
    const rows = Papa.parse<string[]>(csv, { skipEmptyLines: true }).data;
    expect(rows[0].slice(0, 4)).toEqual(['Column', 'Type', 'Filled', 'Empty']);
    expect(rows[1].slice(0, 4)).toEqual(['a', 'Whole number', '2', '1']);
    expect(rows[1][9]).toBe('1');
    expect(rows[2][15]).toBe('x (2); y (1)');
  });

  it('handles a column with one value and a huge column quickly', () => {
    const same = profileColumn([['5'], ['5']], 0, 'c');
    expect(same.std).toBe(0);
    expect(same.histogram).toHaveLength(1);
    const big = Array.from({ length: 200_000 }, (_, i) => [String(i), `id-${i}`]);
    const t0 = performance.now();
    const p = profileColumn(big, 1, 'id');
    expect(p.distinct).toBe(200_000);
    expect(p.top).toHaveLength(5);
    expect(performance.now() - t0).toBeLessThan(3000);
  });
});

describe('CSV Sort and Filter', () => {
  const t = table(`name,score,joined
Item 10,5,2024-03-01
item 2,,2024-01-15
Item 1,30,
Zed,4.5,2023-12-31
apple,100,2024-02-01`);
  const kinds = kindsOf(t);

  it('sorts numbers as numbers, text in natural order, blanks last', () => {
    const names = (rows: Uint32Array) => Array.from(rows, (i) => t.rows[i][0]);
    expect(names(sortRows(t, kinds[1], { column: 1, dir: 'asc' }))).toEqual(['Zed', 'Item 10', 'Item 1', 'apple', 'item 2']);
    expect(names(sortRows(t, kinds[1], { column: 1, dir: 'desc' }))).toEqual(['apple', 'Item 1', 'Item 10', 'Zed', 'item 2']);
    expect(names(sortRows(t, kinds[0], { column: 0, dir: 'asc' }))).toEqual(['apple', 'Item 1', 'item 2', 'Item 10', 'Zed']);
    expect(names(sortRows(t, kinds[2], { column: 2, dir: 'asc' }))).toEqual(['Zed', 'item 2', 'apple', 'Item 10', 'Item 1']);
  });

  it('filters by each test and explains a bad number', () => {
    const k = kinds[1];
    const pass = (op: Parameters<typeof filterTest>[0]['op'], value: string, cell: string) => {
      const f = filterTest({ column: 1, op, value }, k);
      if (typeof f === 'string') throw new Error(f);
      return f(cell);
    };
    expect(pass('gt', '10', '30')).toBe(true);
    expect(pass('gt', '10', '5')).toBe(false);
    expect(pass('lt', '10', '4.5')).toBe(true);
    expect(pass('lt', '10', '')).toBe(false);
    expect(pass('equals', '5.0', '5')).toBe(true);
    expect(pass('contains', '', 'anything')).toBe(true);
    expect(pass('equals', '', 'anything')).toBe(true);
    expect(pass('empty', '', '  ')).toBe(true);
    expect(pass('notEmpty', '', '')).toBe(false);
    expect(filterTest({ column: 1, op: 'gt', value: 'ten' }, k)).toBe('“ten” is not a number.');
    const dates = filterTest({ column: 2, op: 'gt', value: '2024-01-31' }, kinds[2]);
    expect(typeof dates === 'function' && dates('2024-02-01') && !dates('2024-01-15')).toBe(true);
  });

  it('combines search, filters and sort', () => {
    const v = viewRows(t, kinds, { search: 'ITEM', filters: [{ column: 1, op: 'notEmpty', value: '' }], sort: { column: 1, dir: 'desc' } });
    expect(Array.from(v.rows, (i) => t.rows[i][0])).toEqual(['Item 1', 'Item 10']);
    const bad = viewRows(t, kinds, { filters: [{ column: 1, op: 'lt', value: 'x' }] });
    expect(bad.problems).toEqual(['score: “x” is not a number.']);
    expect(bad.rows.length).toBe(5);
    expect(searchIndex(t)[0]).toBe('item 10\u00015\u00012024-03-01');
  });

  it('stays quick with 100,000 rows', () => {
    const big: Table = { columns: ['n', 'word'], rows: Array.from({ length: 100_000 }, (_, i) => [String((i * 7919) % 100_003), `w${i % 977}`]) };
    const k = kindsOf(big);
    const t0 = performance.now();
    const v = viewRows(big, k, { search: 'w9', filters: [{ column: 0, op: 'gt', value: '500' }], sort: { column: 0, dir: 'asc' } });
    expect(performance.now() - t0).toBeLessThan(3000);
    const vals = Array.from(v.rows, (i) => Number(big.rows[i][0]));
    expect(vals.every((x, i) => i === 0 || vals[i - 1] <= x)).toBe(true);
    expect(vals.every((x) => x > 500)).toBe(true);
  });
});

describe('CSV Cleaner steps', () => {
  const t = table(messySample());

  it('trims, removes empty and repeated rows', () => {
    const trimmed = applyStep(t, { kind: 'trim', column: '', collapse: true });
    expect(trimmed.table.rows[0][0]).toBe('ada lovelace');
    expect(trimmed.effect).toMatch(/^Trimmed \d+ cells$/);
    expect(t.rows[0][0]).toBe('  ada lovelace ');
    const empty = applyStep(trimmed.table, { kind: 'dropEmpty' });
    expect(empty.effect).toBe('Removed 1 row');
    const dedupe = applyStep(empty.table, { kind: 'dedupe', column: '' });
    expect(dedupe.effect).toBe('Removed 1 row, keeping the first of each');
    // 9 rows: one empty and one repeat of Grace Hopper leave 7.
    expect(t.rows).toHaveLength(9);
    expect(dedupe.table.rows).toHaveLength(7);
    const byEmail = applyStep(empty.table, { kind: 'dedupe', column: 'Email' });
    expect(byEmail.table.rows).toHaveLength(7);
  });

  it('changes case, including title case that leaves apostrophes alone', () => {
    expect(titleCase("o'neil don't stop-start")).toBe("O'neil Don't Stop-Start");
    expect(sentenceCase('HELLO THERE. how are you?')).toBe('Hello there. How are you?');
    const r = applyStep(t, { kind: 'case', column: 'City', to: 'title' });
    expect(r.table.rows.map((row) => row[2])).toContain('Boston');
  });

  it('finds and replaces as plain text or a pattern', () => {
    const plain = applyStep(t, { kind: 'replace', column: 'Email', find: '@EXAMPLE.COM', replace: '@example.org', matchCase: false, wholeCell: false, regex: false });
    expect(plain.table.rows[0][1]).toBe('ADA@example.org');
    expect(plain.effect).toBe('Changed 8 cells');
    const dollars = applyStep({ columns: ['p'], rows: [['5']] }, { kind: 'replace', column: '', find: '5', replace: '$1', matchCase: true, wholeCell: true, regex: false });
    expect(dollars.table.rows[0][0]).toBe('$1');
    const re = applyStep({ columns: ['d'], rows: [['2024-01-15']] }, { kind: 'replace', column: 'd', find: '(\\d+)-(\\d+)-(\\d+)', replace: '$3/$2/$1', matchCase: true, wholeCell: true, regex: true });
    expect(re.table.rows[0][0]).toBe('15/01/2024');
    const broken = applyStep(t, { kind: 'replace', column: '', find: '(', replace: '', matchCase: false, wholeCell: false, regex: true });
    expect(broken.problem).toMatch(/^This pattern is not valid/);
    expect(broken.table).toBe(t);
  });

  it('renames, deletes, reorders and fills', () => {
    expect(applyStep(t, { kind: 'rename', column: 'Plan', name: 'Tier' }).table.columns[3]).toBe('Tier');
    expect(applyStep(t, { kind: 'rename', column: 'Plan', name: 'email' }).problem).toBe('There is already a column called email.');
    expect(applyStep(t, { kind: 'rename', column: 'Nope', name: 'x' }).problem).toMatch(/no column called Nope/);
    const del = applyStep(t, { kind: 'delete', columns: ['Email', 'Joined'] });
    expect(del.table.columns).toEqual(['Full name', 'City', 'Plan']);
    expect(del.table.rows[0]).toEqual(['  ada lovelace ', 'london', 'Pro']);
    expect(applyStep(t, { kind: 'delete', columns: t.columns }).problem).toBe('Keep at least one column.');
    const re = applyStep(t, { kind: 'reorder', order: ['Plan', 'Full name'] });
    expect(re.table.columns).toEqual(['Plan', 'Full name', 'Email', 'City', 'Joined']);
    const fill = applyStep(t, { kind: 'fill', column: 'Plan', mode: 'value', value: 'Free' });
    expect(fill.table.rows[2][3]).toBe('Free');
    const above = applyStep({ columns: ['a'], rows: [['x'], [''], ['y'], ['  ']] }, { kind: 'fill', column: 'a', mode: 'above', value: '' });
    expect(above.table.rows.map((r) => r[0])).toEqual(['x', 'x', 'y', 'y']);
    const common = applyStep({ columns: ['a'], rows: [['b'], [''], ['b'], ['c']] }, { kind: 'fill', column: '', mode: 'common', value: '' });
    expect(common.table.rows[1][0]).toBe('b');
  });

  it('splits a column, keeping the rest together in the last part', () => {
    const r = applyStep({ columns: ['Name', 'Age'], rows: [['Ada King Lovelace', '36'], ['Alan', '41']] }, { kind: 'split', column: 'Name', separator: ' ', parts: 2, keep: false });
    expect(r.table.columns).toEqual(['Name 1', 'Name 2', 'Age']);
    expect(r.table.rows).toEqual([['Ada', 'King Lovelace', '36'], ['Alan', '', '41']]);
    expect(r.effect).toBe('Split 1 cell into 2 columns');
    const kept = applyStep({ columns: ['x', 'x 1'], rows: [['a-b']] }, { kind: 'split', column: 'x', separator: '-', parts: 3, keep: true });
    expect(kept.table.columns).toEqual(['x', 'x 1 (2)', 'x 2', 'x 1']);
    expect(applyStep(t, { kind: 'split', column: 'Plan', separator: '#', parts: 2, keep: false }).problem).toMatch(/No cell in Plan contains/);
  });

  it('runs steps in order, reuses earlier results, and lets any step be undone', () => {
    const steps: Step[] = [{ kind: 'trim', column: '', collapse: true }, { kind: 'dropEmpty' }, { kind: 'dedupe', column: '' }, { kind: 'case', column: 'Full name', to: 'title' }];
    const runs = runSteps(t, steps);
    const out = finalTable(t, runs);
    expect(out.rows).toHaveLength(7);
    expect(out.rows[0][0]).toBe('Ada Lovelace');
    // Adding a step reuses the work before it.
    const more = runSteps(t, [...steps, { kind: 'rename', column: 'Plan', name: 'Tier' }], runs);
    expect(more[2]).toBe(runs[2]);
    // Undoing the trim leaves the repeated rows different ("Grace Hopper" rows are still equal, so 1 goes).
    const undone = runSteps(t, steps.slice(1), runs);
    expect(finalTable(t, undone).rows[0][0]).toBe('  Ada Lovelace ');
    expect(describeStep(steps[3])).toBe('Change Full name to Title Case');
    expect(describeStep({ kind: 'replace', column: '', find: 'a', replace: 'b', matchCase: false, wholeCell: false, regex: true })).toBe('Replace “a” with “b” in every column (pattern)');
  });
});

describe('CSV Charts', () => {
  const t = table(`Region,Month,Revenue,Units
North,2024-01-01,100,1
South,2024-01-01,50,2
North,2024-02-01,25,3
East,2024-02-01,,4
South,2024-03-01,75.5,5`);
  const kinds = kindsOf(t);

  it('adds up, averages and counts by group', () => {
    const sum = prepareChart(t, kinds, { kind: 'bar', x: 0, ys: [2], agg: 'sum', order: 'data' });
    expect(sum.categories).toEqual(['North', 'South', 'East']);
    expect(sum.values).toEqual([[125, 125.5, null]]);
    expect(sum.title).toBe('Sum of Revenue by Region');
    // Largest first, by the first series: South averages 62.75, North 62.5, East has no revenue.
    const mean = prepareChart(t, kinds, { kind: 'bar', x: 0, ys: [2, 3], agg: 'mean', order: 'value' });
    expect(mean.categories).toEqual(['South', 'North', 'East']);
    expect(mean.values).toEqual([[62.75, 62.5, null], [3.5, 2, 4]]);
    const count = prepareChart(t, kinds, { kind: 'bar', x: 0, ys: [], agg: 'count', order: 'label' });
    expect(count.categories).toEqual(['East', 'North', 'South']);
    expect(count.values).toEqual([[1, 2, 2]]);
    expect(count.yLabel).toBe('Rows');
  });

  it('draws lines over dates in date order and explains what it left out', () => {
    const line = prepareChart(t, kinds, { kind: 'line', x: 1, ys: [2, 0], agg: 'sum', order: 'data' });
    expect(line.xKind).toBe('date');
    expect(line.points![0].map((p) => p.y)).toEqual([150, 25, 75.5]);
    expect(line.notes).toContain('Left out Region: it is not a column of numbers.');
  });

  it('groups the smallest pie slices as Other and refuses negative totals', () => {
    const rows = Array.from({ length: 9 }, (_, i) => [`G${i}`, String(9 - i)]);
    const pie = prepareChart({ columns: ['g', 'v'], rows }, [{ type: 'text', order: 'mdy', orderGuessed: false }, { type: 'integer', order: 'mdy', orderGuessed: false }], { kind: 'pie', x: 0, ys: [1], agg: 'sum', order: 'data' });
    expect(pie.categories).toEqual(['G0', 'G1', 'G2', 'G3', 'G4', 'G5', 'Other']);
    expect(pie.values![0]).toEqual([9, 8, 7, 6, 5, 4, 6]);
    expect(pie.notes[0]).toBe('The 3 smallest of 9 groups are added up as Other.');
    const neg = prepareChart({ columns: ['g', 'v'], rows: [['a', '-1'], ['b', '2']] }, [{ type: 'text', order: 'mdy', orderGuessed: false }, { type: 'integer', order: 'mdy', orderGuessed: false }], { kind: 'pie', x: 0, ys: [1], agg: 'sum', order: 'data' });
    expect(neg.error).toMatch(/below zero/);
  });

  it('needs numbers across the bottom for a scatter chart, and caps its series at three', () => {
    expect(prepareChart(t, kinds, { kind: 'scatter', x: 0, ys: [2], agg: 'sum', order: 'data' }).error).toMatch(/Region is text/);
    const many: Table = { columns: ['x', 'a', 'b', 'c', 'd'], rows: [['1', '2', '3', '4', '5'], ['2', '3', '4', '5', '6']] };
    const mk = kindsOf(many);
    const sc = prepareChart(many, mk, { kind: 'scatter', x: 0, ys: [1, 2, 3, 4], agg: 'sum', order: 'data' });
    expect(sc.series).toEqual(['a', 'b', 'c']);
    expect(sc.notes[0]).toMatch(/Only the first 3 columns/);
    expect(prepareChart(many, mk, { kind: 'bar', x: 0, ys: [1, 2, 3, 4], agg: 'sum', order: 'data' }).series).toHaveLength(4);
  });

  it('keeps each column in its colour when another column is taken away', () => {
    const many: Table = { columns: ['g', 'a', 'b', 'c', 'd'], rows: [['x', '1', '2', '3', '4']] };
    const mk = kindsOf(many);
    const all = prepareChart(many, mk, { kind: 'bar', x: 0, ys: [1, 2, 3, 4], slots: [0, 1, 2, 3], agg: 'sum', order: 'data' });
    expect(all.paints).toEqual(['s0', 's1', 's2', 's3']);
    // Without b, c and d keep their colours (and d its stripes).
    const fewer = prepareChart(many, mk, { kind: 'bar', x: 0, ys: [1, 3, 4], slots: [0, 2, 3], agg: 'sum', order: 'data' });
    expect(fewer.series).toEqual(['a', 'c', 'd']);
    expect(fewer.paints).toEqual(['s0', 's2', 's3']);
    // Scatter dots have no stripes, so they take the three plain colours in order.
    expect(prepareChart(many, mk, { kind: 'scatter', x: 1, ys: [3, 4], slots: [2, 3], agg: 'sum', order: 'data' }).paints).toEqual(['s0', 's1']);
  });

  it('thins long series to 10,000 points and says so', () => {
    const rows = Array.from({ length: 25_000 }, (_, i) => [String(i), String(Math.sin(i / 100))]);
    const big: Table = { columns: ['x', 'y'], rows };
    const p = prepareChart(big, kindsOf(big), { kind: 'line', x: 0, ys: [1], agg: 'sum', order: 'data' });
    expect(p.points![0].length).toBe(MAX_POINTS);
    expect(p.notes.join(' ')).toMatch(/Showing 10,000 of 25,000 points/);
    const s = prepareChart(big, kindsOf(big), { kind: 'scatter', x: 0, ys: [1], agg: 'sum', order: 'data' });
    expect(s.points![0].length).toBe(MAX_POINTS);
  });

  it('keeps the first, last and peak points when thinning', () => {
    const pts = Array.from({ length: 1000 }, (_, i) => ({ x: i, y: i === 500 ? 100 : 0 }));
    const out = lttb(pts, 50);
    expect(out).toHaveLength(50);
    expect(out[0]).toBe(pts[0]);
    expect(out[49]).toBe(pts[999]);
    expect(out).toContain(pts[500]);
    expect(stride([1, 2, 3, 4, 5, 6], 3)).toEqual([1, 3, 5]);
  });

  it('picks round ticks', () => {
    expect(niceTicks(0, 97).ticks).toEqual([0, 20, 40, 60, 80, 100]);
    expect(niceTicks(-3, 3, 5).ticks).toEqual([-4, -2, 0, 2, 4]);
    expect(niceTicks(0, 0.7).ticks).toEqual([0, 0.2, 0.4, 0.6, 0.8]);
    expect(niceTicks(0, 3, 5, true).ticks).toEqual([0, 1, 2, 3]);
    expect(niceTicks(5, 5).ticks.length).toBeGreaterThan(1);
    const dt = dateTicks(Date.UTC(2024, 0, 15), Date.UTC(2024, 11, 20), 6);
    expect(dt.ticks.map((ms) => dt.label(ms))).toEqual(['Mar 2024', 'May 2024', 'Jul 2024', 'Sep 2024', 'Nov 2024']);
    // Whole percents from 10% up, one decimal below.
    expect(pct(1, 3)).toBe('33%');
    expect(pct(1, 30)).toBe('3.3%');
    expect(pct(1, 1000)).toBe('0.1%');
    expect(pct(1, 5000)).toBe('under 0.1%');
  });

  it('lays out a chart and writes it as a standalone SVG, with stripes for the fourth series', () => {
    const many: Table = { columns: ['g', 'a', 'b', 'c', 'd'], rows: [['x <&>', '2', '3', '4', '5'], ['y', '3', '4', '5', '6']] };
    const p = prepareChart(many, kindsOf(many), { kind: 'bar', x: 0, ys: [1, 2, 3, 4], agg: 'sum', order: 'data' });
    const scene = layoutChart(p, 640, 400, 'Totals & more');
    expect(scene.shapes.some((s) => s.k === 'text' && s.text === 'Totals & more')).toBe(true);
    const colors: Palette = { ink: '#111', muted: '#666', grid: '#ddd', axis: '#999', surface: '#fff', s0: '#6d4fc2', s1: '#b07a00', s2: '#00897b', other: '#888' };
    const svg = sceneToSvg(scene, colors);
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
    expect(svg).toContain('<pattern id="stripe-s3"');
    expect(svg).toContain('fill="url(#stripe-s3)"');
    expect(svg).toContain('Totals &amp; more');
    expect(svg).toContain('x &lt;&amp;&gt;');
    expect(svg).not.toMatch(/NaN|undefined/);
    const line = layoutChart(prepareChart(many, kindsOf(many), { kind: 'line', x: 0, ys: [1, 2, 3, 4], agg: 'sum', order: 'data' }), 640, 400, '');
    expect(sceneToSvg(line, colors)).toContain('stroke-dasharray="6 4"');
    const pie = layoutChart(prepareChart(many, kindsOf(many), { kind: 'pie', x: 0, ys: [1], agg: 'sum', order: 'data' }), 360, 360, 'Pie');
    expect(pie.hit?.k).toBe('slices');
    expect(sceneToSvg(pie, colors)).not.toMatch(/NaN/);
  });
});

describe('Mock Data Generator', () => {
  it('hashes and draws numbers like the reference algorithms', () => {
    // FNV-1a 32-bit test vectors.
    expect(hash32('')).toBe(0x811c9dc5);
    expect(hash32('a')).toBe(0xe40c292c);
    expect(hash32('foobar')).toBe(0xbf9cf968);
    const a = mulberry32(42), b = mulberry32(42);
    const xs = Array.from({ length: 1000 }, () => a());
    expect(xs).toEqual(Array.from({ length: 1000 }, () => b()));
    expect(xs.every((x) => x >= 0 && x < 1)).toBe(true);
    expect(new Set(xs).size).toBeGreaterThan(990);
  });

  it('gives the same data for the same seed, and keeps earlier rows and fields when more are added', () => {
    const fields = PRESETS.users.fields;
    const one = generateRows(fields, 50, 'seed-1');
    expect(generateRows(fields, 50, 'seed-1')).toEqual(one);
    expect(generateRows(fields, 50, 'seed-2')).not.toEqual(one);
    expect(generateRows(fields, 80, 'seed-1').slice(0, 50)).toEqual(one);
    const plus = generateRows([...fields, { name: 'extra', type: 'word', param: '' }], 50, 'seed-1');
    expect(plus.map((r) => r.slice(0, fields.length))).toEqual(one);
  });

  it('keeps people consistent within a row and uses example domains and numbers', () => {
    const fields: MockField[] = [
      { name: 'first', type: 'firstName', param: '' }, { name: 'last', type: 'lastName', param: '' }, { name: 'full', type: 'fullName', param: '' },
      { name: 'email', type: 'email', param: '' }, { name: 'phone', type: 'phone', param: '' }, { name: 'ip', type: 'ipv4', param: '' },
      { name: 'uuid', type: 'uuid', param: '' }, { name: 'url', type: 'url', param: '' },
    ];
    const rows = generateRows(fields, 10_000, 'people');
    const emails = new Set<string>();
    for (const [first, last, full, email, phone, ip, uuid, url] of rows as string[][]) {
      expect(full).toBe(`${first} ${last}`);
      expect(email).toMatch(new RegExp(`^[a-z0-9.]*${ascii(last).slice(1)}[a-z0-9.]*@(example\\.(com|org|net)|mail\\.example|inbox\\.test)$`));
      expect(phone).toMatch(/^\+1 \d{3}-555-01\d{2}$/);
      expect(ip).toMatch(/^(192\.0\.2|198\.51\.100|203\.0\.113)\.\d{1,3}$/);
      expect(uuid).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
      expect(url).toMatch(/^https:\/\/example\.(com|org|net)\/[a-z-]+$/);
      emails.add(email);
    }
    // Repeats get a number, so every address is different.
    expect(emails.size).toBe(10_000);
  });

  it('respects ranges, shares and lists', () => {
    const fields: MockField[] = [
      { name: 'n', type: 'integer', param: '3 to 7' }, { name: 'price', type: 'price', param: '5 to 20' }, { name: 'd', type: 'date', param: '2024-02-01 to 2024-02-29' },
      { name: 'flag', type: 'boolean', param: '25%' }, { name: 'size', type: 'oneOf', param: 'S, M ,L' }, { name: 'id', type: 'id', param: '100' },
      { name: 'order', type: 'orderId', param: '500' }, { name: 'tags', type: 'tags', param: '2 to 2' }, { name: 'r', type: 'rating', param: '1 to 5' },
    ];
    const rows = generateRows(fields, 4000, 'ranges');
    let trues = 0;
    rows.forEach((r, i) => {
      expect(r[0]).toBeGreaterThanOrEqual(3); expect(r[0]).toBeLessThanOrEqual(7);
      expect(r[1]).toBeGreaterThanOrEqual(5); expect(r[1]).toBeLessThanOrEqual(20);
      expect(Number.isInteger(Math.round((r[1] as number) * 100))).toBe(true);
      expect(r[2] >= '2024-02-01' && r[2] <= '2024-02-29').toBe(true);
      if (r[3] === true) trues++;
      expect(['S', 'M', 'L']).toContain(r[4]);
      expect(r[5]).toBe(100 + i);
      expect(r[6]).toBe(`ORD-${500 + i}`);
      expect(String(r[7]).split(';')).toHaveLength(2);
      expect(r[8]).toBeGreaterThanOrEqual(1); expect(r[8]).toBeLessThanOrEqual(5);
    });
    expect(trues / 4000).toBeGreaterThan(0.2);
    expect(trues / 4000).toBeLessThan(0.3);
    expect(numberRange('500 to 5')).toEqual([5, 500]);
    expect(numberRange('5-500')).toBeNull();
    expect(dateRange('2024-01-01 .. 2023-01-01')).toEqual([Date.UTC(2023, 0, 1), Date.UTC(2024, 0, 1)]);
  });

  it('explains problems with the field list', () => {
    expect(checkFields([])).toEqual(['Add at least one field.']);
    expect(checkFields([{ name: 'a', type: 'word', param: '' }, { name: 'A', type: 'word', param: '' }])).toEqual(['Two fields are called A. Give each field its own name.']);
    expect(checkFields([{ name: ' ', type: 'word', param: '' }])).toEqual(['Field 1 needs a name.']);
    expect(checkFields([{ name: 'n', type: 'integer', param: 'ten' }])).toEqual(['n: Write the range as two numbers, for example 1 to 100.']);
    expect(checkFields([{ name: 'd', type: 'date', param: '2024' }])[0]).toMatch(/two dates/);
    expect(checkFields([{ name: 'b', type: 'boolean', param: '120%' }])[0]).toMatch(/0% to 100%/);
    expect(checkFields([{ name: 'l', type: 'oneOf', param: ' , ' }])[0]).toMatch(/at least one value/);
    for (const p of Object.values(PRESETS)) expect(checkFields(p.fields)).toEqual([]);
  });

  it('writes JSON, CSV, SQL and TypeScript that read back', () => {
    const fields: MockField[] = [{ name: 'id', type: 'id', param: '1' }, { name: 'name', type: 'oneOf', param: "O'Neil, Zoë \"Z\"" }, { name: 'ok', type: 'boolean', param: '50%' }, { name: 'first name', type: 'firstName', param: '' }];
    const rows = generateRows(fields, 1200, 'out');
    const json = JSON.parse(toJson(fields, rows));
    expect(json).toHaveLength(1200);
    expect(Object.keys(json[0])).toEqual(['id', 'name', 'ok', 'first name']);
    expect(typeof json[0].id).toBe('number');
    expect(typeof json[0].ok).toBe('boolean');
    const csv = Papa.parse<string[]>(toCsvText(fields, rows), { skipEmptyLines: true }).data;
    expect(csv[0]).toEqual(['id', 'name', 'ok', 'first name']);
    expect(csv[1]).toEqual(rows[0].map(String));
    const sql = toSql(fields, rows, 'people');
    expect(sql).toContain('CREATE TABLE people (\n  id INTEGER PRIMARY KEY,');
    expect(sql).toContain('"first name" VARCHAR(50)');
    expect(sql.match(/INSERT INTO people \(id, name, ok, "first name"\) VALUES/g)).toHaveLength(3);
    expect(sql).toMatch(/'O''Neil'/);
    expect(sql).toMatch(/, (TRUE|FALSE), /);
    expect(toSql(fields, rows.slice(0, 2), 'x', false).startsWith('INSERT INTO x')).toBe(true);
    const tsCode = toTs(fields, rows.slice(0, 20), 'blog_posts');
    expect(tsCode).toContain('export interface BlogPost {\n  id: number;\n  name: string;\n  ok: boolean;\n  "first name": string;\n}');
    expect(tsCode).toContain('export const blogPosts: BlogPost[] = [');
    const check = ts.transpileModule(tsCode, { reportDiagnostics: true, compilerOptions: { target: ts.ScriptTarget.ES2022 } });
    expect(check.diagnostics ?? []).toEqual([]);
    expect(formatRows('csv', fields, [], 't')).toBe('id,name,ok,first name\r\n');
  });

  it('names types and variables from the table name', () => {
    expect(typeName('blog_posts')).toBe('BlogPost');
    expect(typeName('addresses')).toBe('Address');
    expect(typeName('categories')).toBe('Category');
    expect(typeName('users')).toBe('User');
    expect(typeName('')).toBe('MockData');
    expect(typeName('2024 sales')).toBe('T2024Sale');
    expect(variableName('Blog Posts')).toBe('blogPosts');
    expect(variableName('2024')).toBe('rows2024');
    expect(sqlName('order')).toBe('order');
    expect(sqlName('first name')).toBe('"first name"');
    expect(slugify('Ça va, Zoë?')).toBe('ca-va-zoe');
  });

  it('makes 10,000 rows of every field type quickly', () => {
    const all: MockField[] = (Object.keys(FIELD_TYPES) as (keyof typeof FIELD_TYPES)[]).map((type) => ({ name: type, type, param: FIELD_TYPES[type].param?.value ?? '' }));
    const t0 = performance.now();
    const rows = generateRows(all, 10_000, 'all');
    expect(performance.now() - t0).toBeLessThan(4000);
    expect(rows).toHaveLength(10_000);
    expect(rows.every((r) => r.every((v) => v !== undefined && v !== ''))).toBe(true);
    expect(generateRows(all, 20_000, 'all')).toHaveLength(10_000);
  });
});

describe('review fixes', () => {
  it('puts decimal values that sit on a bin edge in the bin that starts there', () => {
    // (0.3 - 0.1) / 0.1 is 1.9999999999999998 in floating point; on paper it is 2.
    const bins = histogram(Float64Array.from([0.1, 0.2, 0.3, 0.4, 1]), false);
    expect(bins[0]).toEqual({ from: 0.1, to: 0.2, count: 1 });
    expect(bins[1]).toEqual({ from: 0.2, to: 0.3, count: 1 });
    expect(bins[2]).toEqual({ from: 0.3, to: 0.4, count: 1 });
    expect(bins[3]).toEqual({ from: 0.4, to: 0.5, count: 1 });
    expect(bins.at(-1)).toEqual({ from: 0.9, to: 1, count: 1 });
    expect(bins.reduce((t, b) => t + b.count, 0)).toBe(5);
  });

  it('keeps axis ticks apart on large numbers with a small range', () => {
    const t = niceTicks(1e15, 1e15 + 3);
    expect(new Set(t.ticks).size).toBe(t.ticks.length);
    expect(t.ticks[0]).toBe(1e15);
    expect(t.ticks).toEqual([1e15, 1e15 + 1, 1e15 + 2, 1e15 + 3]);
    expect(niceTicks(0, 1e-12).ticks).toEqual([0, 2e-13, 4e-13, 6e-13, 8e-13, 1e-12]);
    expect(niceTicks(0.001, 0.0047).ticks).toEqual([0.001, 0.002, 0.003, 0.004, 0.005]);
  });

  it('never names the TypeScript array after a reserved word', () => {
    expect(variableName('default')).toBe('defaultRows');
    expect(variableName('class')).toBe('classRows');
    const out = toTs([{ name: 'id', type: 'id', param: '1' }], [[1]], 'default');
    const res = ts.transpileModule(out, { reportDiagnostics: true, compilerOptions: { target: ts.ScriptTarget.ES2022 } });
    expect(res.diagnostics ?? []).toHaveLength(0);
    expect(typeName('statuses')).toBe('Status');
    expect(typeName('boxes')).toBe('Box');
  });

  it('says when a whole-number range holds no whole number', () => {
    expect(checkFields([{ name: 'n', type: 'integer', param: '1.2 to 1.8' }])).toEqual(['n: There is no whole number from 1.2 to 1.8.']);
    expect(checkFields([{ name: 'n', type: 'integer', param: '1.2 to 2.8' }])).toEqual([]);
    const rows = generateRows([{ name: 'n', type: 'integer', param: '1.2 to 2.8' }], 50, 's');
    expect(rows.every(([v]) => v === 2)).toBe(true);
  });
});
