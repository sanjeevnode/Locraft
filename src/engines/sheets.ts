// Spreadsheets: Excel workbooks with ExcelJS (MIT), CSV with Papa Parse (MIT). Runs in this tab.
import type { Workbook, Worksheet, CellValue } from 'exceljs';
import { ToolError } from './errors';
import type { Output } from './kit';
import { baseName } from '@/lib/format';

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

async function excel() {
  const m = await import('exceljs');
  return ((m as unknown as { default?: typeof m }).default ?? m) as typeof import('exceljs');
}

export async function readWorkbook(file: File): Promise<Workbook> {
  const buf = await file.arrayBuffer();
  const head = new Uint8Array(buf.slice(0, 4));
  if (head[0] === 0xd0 && head[1] === 0xcf) throw new ToolError('unsupported_format', `“${file.name}” is an old Excel .xls file. Open it in Excel, Google Sheets or LibreOffice and save it as .xlsx first.`);
  if (head[0] !== 0x50 || head[1] !== 0x4b) throw new ToolError('damaged_file', `“${file.name}” is not an Excel .xlsx workbook.`);
  const wb = new (await excel()).Workbook();
  try { await wb.xlsx.load(buf); } catch { throw new ToolError('damaged_file', `“${file.name}” could not be read. It may be damaged or password-protected.`); }
  return wb;
}

export async function writeWorkbook(wb: Workbook): Promise<Blob> {
  wb.creator = 'Locraft';
  return new Blob([(await wb.xlsx.writeBuffer()) as ArrayBuffer], { type: XLSX_TYPE });
}

export async function newWorkbook(): Promise<Workbook> {
  const wb = new (await excel()).Workbook();
  wb.created = new Date();
  return wb;
}

function isoDate(d: Date) {
  const iso = d.toISOString();
  return iso.endsWith('T00:00:00.000Z') ? iso.slice(0, 10) : iso.replace('.000Z', 'Z');
}

/** A cell as plain data: formulas give their result, rich text its words, dates an ISO date. */
export function plainValue(v: CellValue): string | number | boolean | null {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return isoDate(v);
  if (typeof v === 'object') {
    if ('result' in v) return plainValue((v as { result: CellValue }).result as CellValue);
    if ('richText' in v) return (v as { richText: { text: string }[] }).richText.map((r) => r.text).join('');
    if ('text' in v) return String((v as { text: unknown }).text);
    if ('error' in v) return String((v as { error: unknown }).error);
    if ('sharedFormula' in v || 'formula' in v) return null;
    return String(v);
  }
  return v as string | number | boolean;
}

export function sheetRows(ws: Worksheet): (string | number | boolean | null)[][] {
  const rows: (string | number | boolean | null)[][] = [];
  const cols = ws.actualColumnCount || ws.columnCount;
  ws.eachRow({ includeEmpty: true }, (row, n) => {
    const out: (string | number | boolean | null)[] = [];
    for (let c = 1; c <= cols; c++) out.push(plainValue(row.getCell(c).value));
    rows[n - 1] = out;
  });
  for (let i = 0; i < rows.length; i++) rows[i] ??= [];
  // Drop trailing empty rows.
  while (rows.length && rows[rows.length - 1].every((v) => v === null || v === '')) rows.pop();
  return rows;
}

const safeName = (s: string) => s.replace(/[\\/:*?"<>|]+/g, '-').trim() || 'sheet';

export async function excelToCsv(file: File, o: { which: 'all' | 'first'; delimiter: string }): Promise<Output[]> {
  const wb = await readWorkbook(file);
  const Papa = (await import('papaparse')).default;
  const sheets = o.which === 'first' ? wb.worksheets.slice(0, 1) : wb.worksheets;
  if (!sheets.length) throw new ToolError('invalid_input', 'This workbook has no sheets.');
  return sheets.map((ws) => ({
    blob: new Blob(['﻿' + Papa.unparse(sheetRows(ws).map((r) => r.map((v) => (v === null ? '' : v))), { delimiter: o.delimiter })], { type: 'text/csv;charset=utf-8' }),
    name: sheets.length === 1 ? `${baseName(file.name)}.csv` : `${baseName(file.name)}-${safeName(ws.name)}.csv`,
  }));
}

export async function excelToJson(file: File, o: { which: 'all' | 'first'; header: boolean; indent: string }): Promise<Output> {
  const wb = await readWorkbook(file);
  const sheets = o.which === 'first' ? wb.worksheets.slice(0, 1) : wb.worksheets;
  const toData = (ws: Worksheet) => {
    const rows = sheetRows(ws);
    if (!o.header) return rows;
    const [head = [], ...body] = rows;
    const keys = head.map((h, i) => (h === null || h === '' ? `column${i + 1}` : String(h)));
    return body.filter((r) => r.some((v) => v !== null && v !== '')).map((r) => Object.fromEntries(keys.map((k, i) => [k, r[i] ?? null])));
  };
  const data = sheets.length === 1 ? toData(sheets[0]) : Object.fromEntries(sheets.map((ws) => [ws.name, toData(ws)]));
  return { blob: new Blob([JSON.stringify(data, null, o.indent === 'tab' ? '\t' : Number(o.indent))], { type: 'application/json' }), name: `${baseName(file.name)}.json` };
}

/** Adds rows to a sheet with a bold, frozen header and sensible column widths. */
function fillSheet(ws: Worksheet, rows: unknown[][], header: boolean) {
  for (const r of rows) ws.addRow(r);
  if (header && rows.length) {
    ws.getRow(1).font = { bold: true };
    ws.views = [{ state: 'frozen', ySplit: 1 }];
  }
  const cols = Math.max(0, ...rows.map((r) => r.length));
  for (let c = 1; c <= cols; c++) {
    const longest = Math.max(4, ...rows.slice(0, 500).map((r) => String(r[c - 1] ?? '').length));
    ws.getColumn(c).width = Math.min(60, longest + 2);
  }
}

export async function parseCsv(file: File | string, o: { delimiter: string; types: boolean }) {
  const Papa = (await import('papaparse')).default;
  const text = typeof file === 'string' ? file : (await file.text()).replace(/^﻿/, '');
  const res = Papa.parse<unknown[]>(text, { delimiter: o.delimiter === 'auto' ? '' : o.delimiter, dynamicTyping: o.types, skipEmptyLines: 'greedy' });
  return { rows: res.data, delimiter: res.meta.delimiter, errors: res.errors };
}

export async function csvToExcel(file: File, o: { delimiter: string; types: boolean; header: boolean }): Promise<Output> {
  const { rows } = await parseCsv(file, o);
  if (!rows.length) throw new ToolError('invalid_input', 'This CSV file is empty.');
  const wb = await newWorkbook();
  fillSheet(wb.addWorksheet(safeName(baseName(file.name)).slice(0, 31)), rows, o.header);
  return { blob: await writeWorkbook(wb), name: `${baseName(file.name)}.xlsx` };
}

export async function jsonToExcel(file: File): Promise<Output> {
  let data: unknown;
  try { data = JSON.parse((await file.text()).replace(/^﻿/, '')); } catch { throw new ToolError('invalid_input', `“${file.name}” is not valid JSON. Check it with the JSON Validator.`); }
  const { jsonToRows } = await import('./defs/text-more');
  const wb = await newWorkbook();
  // An object whose values are all lists becomes one sheet per list.
  const groups: [string, unknown][] = data && typeof data === 'object' && !Array.isArray(data) && Object.values(data).length && Object.values(data).every(Array.isArray)
    ? Object.entries(data as Record<string, unknown>) : [[baseName(file.name), data]];
  for (const [name, value] of groups) {
    const table = jsonToRows(value);
    if (!table || !table.rows.length) continue;
    fillSheet(wb.addWorksheet(safeName(name).slice(0, 31)), [table.columns, ...table.rows.map((r) => table.columns.map((c) => r[c] ?? null))], true);
  }
  if (!wb.worksheets.length) throw new ToolError('invalid_input', 'Nothing to put in a sheet. Use a JSON array of objects, like [{"a":1},{"a":2}].');
  return { blob: await writeWorkbook(wb), name: `${baseName(file.name)}.xlsx` };
}

/** Copies a sheet's values, styles, column widths and merged cells into another workbook. */
function copySheet(src: Worksheet, dst: Worksheet) {
  src.columns?.forEach((col, i) => { if (col.width) dst.getColumn(i + 1).width = col.width; });
  src.eachRow({ includeEmpty: false }, (row, r) => {
    const target = dst.getRow(r);
    if (row.height) target.height = row.height;
    row.eachCell({ includeEmpty: false }, (cell, c) => {
      const t = target.getCell(c);
      t.value = cell.value;
      t.style = JSON.parse(JSON.stringify(cell.style ?? {}));
    });
  });
  const merges = (src.model as { merges?: string[] }).merges ?? [];
  for (const m of merges) { try { dst.mergeCells(m); } catch { /* overlapping merge */ } }
  if (src.views?.length) dst.views = JSON.parse(JSON.stringify(src.views));
}

export async function mergeWorkbooks(files: File[], o: { mode: 'sheets' | 'stack' }, progress: (f: number) => void): Promise<Output> {
  const out = await newWorkbook();
  const used = new Set<string>();
  const unique = (name: string) => {
    let n = safeName(name).slice(0, 31), i = 2;
    while (used.has(n.toLowerCase())) n = `${safeName(name).slice(0, 27)} (${i++})`;
    used.add(n.toLowerCase());
    return n;
  };
  if (o.mode === 'sheets') {
    for (let i = 0; i < files.length; i++) {
      const wb = await readWorkbook(files[i]);
      for (const ws of wb.worksheets) copySheet(ws, out.addWorksheet(unique(wb.worksheets.length === 1 ? baseName(files[i].name) : ws.name)));
      progress((i + 1) / files.length);
    }
  } else {
    const all: unknown[][] = [];
    let header: string | null = null;
    for (let i = 0; i < files.length; i++) {
      const wb = await readWorkbook(files[i]);
      for (const ws of wb.worksheets) {
        const rows = sheetRows(ws);
        if (!rows.length) continue;
        const h = JSON.stringify(rows[0]);
        if (header === null) { header = h; all.push(...rows); }
        else all.push(...(h === header ? rows.slice(1) : rows));
      }
      progress((i + 1) / files.length);
    }
    fillSheet(out.addWorksheet('Combined'), all, true);
  }
  return { blob: await writeWorkbook(out), name: 'merged.xlsx' };
}

export async function sheetNames(file: File): Promise<string[]> {
  return (await readWorkbook(file)).worksheets.map((w) => w.name);
}

/** "2, Costs" → the matching sheets (by number or name). */
export function pickSheets(names: string[], spec: string): number[] {
  const wanted = spec.split(/[,\n]/).map((s) => s.trim()).filter(Boolean);
  if (!wanted.length) throw new ToolError('invalid_input', 'Type the sheets to keep, by name or number.');
  return wanted.map((w) => {
    const byName = names.findIndex((n) => n.toLowerCase() === w.toLowerCase());
    if (byName >= 0) return byName;
    const n = Number(w);
    if (Number.isInteger(n) && n >= 1 && n <= names.length) return n - 1;
    throw new ToolError('invalid_input', `There is no sheet called “${w}”. This workbook has: ${names.join(', ')}.`);
  });
}

export async function extractSheets(file: File, o: { sheets: string; each: boolean }): Promise<Output[]> {
  const names = await sheetNames(file);
  const keep = [...new Set(pickSheets(names, o.sheets))];
  const build = async (indexes: number[]) => {
    const wb = await readWorkbook(file);
    const keepIds = new Set(indexes.map((i) => wb.worksheets[i].id));
    for (const ws of [...wb.worksheets]) if (!keepIds.has(ws.id)) wb.removeWorksheet(ws.id);
    return writeWorkbook(wb);
  };
  if (o.each) {
    const out: Output[] = [];
    for (const i of keep) out.push({ blob: await build([i]), name: `${baseName(file.name)}-${safeName(names[i])}.xlsx` });
    return out;
  }
  return [{ blob: await build(keep), name: `${baseName(file.name)}-extract.xlsx` }];
}

export async function mergeCsv(files: File[], o: { header: boolean; addSource: boolean }): Promise<Output> {
  const Papa = (await import('papaparse')).default;
  const parsed = [];
  for (const f of files) parsed.push({ file: f, ...(await parseCsv(f, { delimiter: 'auto', types: false })) });
  const delimiter = parsed[0].delimiter || ',';
  let rows: unknown[][] = [];
  if (o.header) {
    // Match columns by name, so files with columns in a different order still line up.
    const columns: string[] = [];
    for (const p of parsed) for (const h of (p.rows[0] ?? []) as string[]) if (!columns.includes(String(h))) columns.push(String(h));
    const head = o.addSource ? [...columns, 'source_file'] : columns;
    rows.push(head);
    for (const p of parsed) {
      const h = ((p.rows[0] ?? []) as unknown[]).map(String);
      for (const r of p.rows.slice(1)) {
        const line = columns.map((c) => { const i = h.indexOf(c); return i >= 0 ? r[i] ?? '' : ''; });
        rows.push(o.addSource ? [...line, p.file.name] : line);
      }
    }
  } else {
    rows = parsed.flatMap((p) => p.rows.map((r) => (o.addSource ? [...r, p.file.name] : r)));
  }
  return { blob: new Blob([Papa.unparse(rows, { delimiter })], { type: 'text/csv;charset=utf-8' }), name: 'merged.csv' };
}

export async function splitCsv(file: File, o: { by: 'rows' | 'parts'; rows: number; parts: number; header: boolean }): Promise<Output[]> {
  const Papa = (await import('papaparse')).default;
  const { rows, delimiter } = await parseCsv(file, { delimiter: 'auto', types: false });
  const [head, ...body] = o.header ? rows : [null, ...rows];
  if (!body.length) throw new ToolError('invalid_input', 'This CSV has no rows to split.');
  const size = o.by === 'rows' ? Math.max(1, o.rows) : Math.ceil(body.length / Math.max(1, o.parts));
  const out: Output[] = [];
  const total = Math.ceil(body.length / size);
  const pad = String(total).length;
  for (let i = 0; i < total; i++) {
    const chunk = body.slice(i * size, (i + 1) * size);
    out.push({ blob: new Blob([Papa.unparse(head ? [head, ...chunk] : chunk, { delimiter })], { type: 'text/csv;charset=utf-8' }), name: `${baseName(file.name)}-part-${String(i + 1).padStart(pad, '0')}.csv` });
  }
  return out;
}
