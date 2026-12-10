// Engines for src/tools/more/data-csv.ts: CSV tools (text in, text out), a mock data generator, and two SQL helpers.
// The CSV work lives in ./lib/data-csv*.ts (unit tested); papaparse loads only when a CSV is read.
import { area, num, seg, sel, tog, txt, type Options } from '../kit';
import type { TextEngine, TextResult } from '../text';
import { formatBytes } from '@/lib/format';
import {
  NO_CELL, alignView, columnLabel, delimName, delimPlural, dominantEol, eolLabel, eolName, findDuplicates, fmtN, isBlank, isEmptyRow,
  clip, joinCells, mergeRow, missingValues, pickColumns, percent, plural, quoteCell, rangesText, readCsv, shortList, splitCell, widthOf, writeCsv,
  writeTsvTable, type Grid, type Quoting, type Sheet,
} from './lib/data-csv';
import { validateCsv, type Problem } from './lib/data-csv-validate';
import {
  DIALECT_NAME, IN_NUMBER, MAX_COLUMNS, SqlError, buildIn, buildSql, compareNumbers, minifySql, readValues, sqlType, tidyName, uniqueNames, unquote,
  type Dialect, type SplitMode,
} from './lib/data-csv-sql';
import { mockRows, parseSchema, seedFrom, sfc32 } from './lib/data-csv-mock';

type Message = NonNullable<TextResult['message']>;
type Row = [string, string];
const ACCEPT = '.csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain';
const bad = (title: string, text?: string): TextResult => ({ message: { tone: 'danger', title, text } });
const DELIMS: [string, string][] = [[',', 'Comma ,'], [';', 'Semicolon ;'], ['\t', 'Tab'], ['|', 'Pipe |']];
const delimOpt = (id = 'delimiter', label = 'Delimiter') => sel(id, label, 'auto', [['auto', 'Detect automatically'], ...DELIMS]);
const headerOpt = tog('header', 'First row has column names', true);
const quoteOpt = seg('quote', 'Quotes', 'minimal', [['minimal', 'Only where needed'], ['all', 'Every cell']]);

const SEPARATORS: Record<string, string> = { space: ' ', comma: ', ', dash: ' - ', none: '', semicolon: ';', slash: '/', pipe: '|', hyphen: '-', commaOnly: ',' };
const separator = (o: Options, key: string) => (o[key] === 'custom' ? String(o.custom ?? '') : SEPARATORS[String(o[key])] ?? ' ');

/** The most serious note leads; the others follow in its text. */
function combine(notes: (Message | undefined | false)[]): Message | undefined {
  const rank = { danger: 0, warning: 1, info: 2, success: 3 };
  const list = notes.filter(Boolean).sort((a, b) => rank[(a as Message).tone] - rank[(b as Message).tone]) as Message[];
  if (!list.length) return undefined;
  const [first, ...rest] = list;
  const text = [first.text, ...rest.map((n) => `${n.title}.${n.text ? ` ${n.text}` : ''}`)].filter(Boolean).join(' ');
  return { tone: first.tone, title: first.title, text: text || undefined };
}

/** A note about a quote the parser could not match. */
const quoteNote = (s: Sheet): Message | undefined => (s.quoteError
  ? { tone: 'warning', title: `${s.quoteError.text} (row ${fmtN(s.quoteError.row)})`, text: 'Cells after it may be wrong. The CSV Validator shows the exact place.' }
  : undefined);
const oneColumnNote = (s: Sheet): Message | undefined => (!s.sure
  ? { tone: 'warning', title: 'Only one column found', text: 'No comma, semicolon, tab or pipe separates the values. If the data has more columns, choose its delimiter.' }
  : delimNote(s));
/** The delimiter chosen splits nothing, while another one would. */
const delimNote = (s: Sheet): Message | undefined => (s.better
  ? { tone: 'warning', title: `No ${delimPlural(s.delimiter)} found`, text: `The data looks separated by ${delimPlural(s.better)}. Choose ${delimName(s.better)}, or Detect automatically.` }
  : undefined);

/** How row numbers are counted, for the notes under tables of rows. */
const rowNumbers = (header: boolean) => (header ? 'Row numbers count the header as row 1, as a spreadsheet does.' : 'Row numbers count the first line of the file as row 1.');
/** The input ended with a line break: so does the result. */
const endsWithBreak = (s: string) => /[\r\n]$/.test(s);

/** "Comma (detected)". */
const delimRow = (s: Sheet): Row => ['Delimiter', `${delimName(s.delimiter)}${s.detected ? (s.sure ? ' (detected)' : ' (assumed)') : ''}`];

interface Table { sheet: Sheet; header: string[] | null; width: number; data: { cells: string[]; row: number }[] }
/** Reads the input and splits off the header row. Blank lines are left out; row numbers count from 1 in the file. */
async function table(s: string, o: Options): Promise<Table> {
  const sheet = await readCsv(s, String(o.delimiter ?? 'auto'));
  const hasHeader = o.header !== false;
  let first = 0;
  while (first < sheet.rows.length && isBlank(sheet.rows[first])) first++;
  const header = hasHeader && sheet.rows.length > first ? sheet.rows[first] : null;
  const data: Table['data'] = [];
  for (let i = header ? first + 1 : first; i < sheet.rows.length; i++) if (!isBlank(sheet.rows[i])) data.push({ cells: sheet.rows[i], row: i + 1 });
  const width = header ? Math.max(header.length, 1) : widthOf(data.map((d) => d.cells));
  return { sheet, header, width, data };
}

/**
 * A file name that shows as a table on the page only when the result really is one cell per tab: a cell with a
 * tab or line break is written in quotes, which the page's table would split.
 */
const tabName = (base: string, rows: Grid) => (rows.some((r) => r.some((c) => /[\t\r\n]/.test(c))) ? `${base}.txt` : `${base}.tsv`);

const DEFAULT_FIELDS = `id: row
name: name
email: email
company: company
city: city
country: country
plan: oneOf Free, Pro, Team
seats: int 1..50
price: price 5..500
signed_up: date 2024-01-01..2026-06-30
account_id: uuid`;

const MYSQL_HINT = 'It has \\\' or # comments, which only MySQL reads. If so, choose MySQL or MariaDB.';
const TYPE_HELP = 'row; name, first or last; email; int 1..100; price 5..500; date 2024-01-01..2024-12-31; oneOf a, b, c; uuid; city; country; company; bool';

const SQL_SAMPLE = `-- Orders from the last 30 days, with the customer's name
SELECT o.id,
       c.name AS customer,   /* shown on the invoice */
       o.total
FROM orders o
JOIN customers c ON c.id = o.customer_id
WHERE o.created_at >= CURRENT_DATE - 30
  AND c.note <> 'Do not -- remove'
ORDER BY o.total DESC;`;

export const TEXT_ENGINES: Record<string, () => TextEngine> = {
  'csv-delimiter-converter': () => ({
    input: 'text', accept: ACCEPT,
    placeholder: 'Paste CSV, or open a .csv or .tsv file',
    sample: 'name,city,amount\n"Ruiz, Ana",Lisbon,"1,250.00"\nBen Okafor,Accra,980.50\nChloe Martin,Lyon,"2,100.00"',
    options: [delimOpt('from', 'From'), sel('to', 'To', ';', DELIMS), quoteOpt],
    run: async (s, o) => {
      if (!s.trim()) return {};
      const sheet = await readCsv(s, String(o.from));
      const to = String(o.to);
      const rows = sheet.rows;
      let quoted = 0;
      for (const r of rows) for (const c of r) if (c.includes(to) && !c.includes('"') && !/[\r\n]/.test(c)) quoted++;
      const eol = dominantEol(sheet.eol);
      const output = writeCsv(rows, to, o.quote === 'all' ? 'all' : 'minimal', eol) + (rows.length && endsWithBreak(s) ? eol : '');
      const same = sheet.delimiter === to;
      return {
        output,
        outputName: to === '\t' ? tabName('data', rows) : to === '|' ? 'data.txt' : 'data.csv',
        stats: [['Rows', fmtN(rows.filter((r) => !isBlank(r)).length)], ['Columns', fmtN(widthOf(rows))]],
        rows: [['From', delimRow(sheet)[1]], ['To', delimName(to)]],
        message: combine([
          quoteNote(sheet),
          oneColumnNote(sheet),
          same && sheet.sure && { tone: 'info', title: `The data is already separated by ${delimPlural(to)}`, text: 'Quotes are tidied, but nothing else changes.' },
          !same && quoted > 0 && { tone: 'info', title: `${plural(quoted, 'cell')} ${quoted === 1 ? 'contains' : 'contain'} ${delimPlural(to)}`, text: `${quoted === 1 ? 'It is' : 'They are'} now in quotes, so the columns stay the same.` },
        ]),
      };
    },
  }),

  'csv-formatter': () => ({
    input: 'text', accept: ACCEPT,
    placeholder: 'Paste CSV, or open a .csv file',
    sample: 'name , email,  plan ,seats\n"Ana Ruiz",ana@example.com,"Pro",12\n\n  Ben Okafor ,ben@example.org,Free,1\n,,,\nChloe Martin,chloe@example.net,Team',
    options: [
      delimOpt(),
      sel('quote', 'Quotes', 'minimal', [['minimal', 'Only where needed'], ['all', 'Every cell'], ['text', 'Text cells only, numbers bare']]),
      sel('eol', 'Line endings', 'keep', [['keep', 'Most common in the input'], ['lf', 'LF (Mac and Linux)'], ['crlf', 'CRLF (Windows)']]),
      tog('trim', 'Trim spaces in cells', true),
      tog('empty', 'Remove empty rows', true),
      tog('pad', 'Give every row the same number of cells', false),
      tog('align', 'Align columns for reading', false),
    ],
    run: async (s, o) => {
      if (!s.trim()) return {};
      const sheet = await readCsv(s, String(o.delimiter));
      const d = sheet.delimiter;
      let trimmed = 0, removed = 0;
      let rows: Grid = sheet.rows.map((r) => (o.trim ? r.map((c) => { const t = c.trim(); if (t !== c) trimmed++; return t; }) : r));
      if (o.empty) rows = rows.filter((r) => { const e = isEmptyRow(r); if (e) removed++; return !e; });
      const width = widthOf(rows);
      const uneven = rows.filter((r) => r.length !== width && !isBlank(r)).length;
      if (o.pad) rows = rows.map((r) => (r.length < width ? [...r, ...Array<string>(width - r.length).fill('')] : r));
      const q = String(o.quote) as Quoting;
      const eol = o.eol === 'crlf' ? '\r\n' : o.eol === 'lf' ? '\n' : dominantEol(sheet.eol);
      const before = eolName(sheet.eol);
      const after = eolLabel(eol);
      // The aligned view is for reading: it stops at about 10 MB, so long cells cannot blow it up.
      const view = o.align ? alignView(rows.map((r) => r.map((c) => quoteCell(c, d, q))), d, 10_000_000) : null;
      const output = view ? view.text : rows.length ? writeCsv(rows, d, q, eol) + eol : '';
      return {
        output,
        outputName: o.align ? 'aligned.txt' : d === '\t' ? tabName('formatted', rows) : d === '|' ? 'formatted.txt' : 'formatted.csv',
        stats: [['Rows', fmtN(rows.length)], ['Columns', fmtN(width)], ['Cells trimmed', fmtN(trimmed)], ['Rows removed', fmtN(removed)]],
        rows: o.align ? [delimRow(sheet)] : [delimRow(sheet), ['Line endings', before === after || before === 'None' ? after : `${before} → ${after}`]],
        message: combine([
          quoteNote(sheet),
          delimNote(sheet),
          view !== null && view.shown < rows.length && { tone: 'info', title: `The aligned view shows the first ${plural(view.shown, 'row')}`, text: 'Turn alignment off to get every row.' },
          Boolean(o.align) && { tone: 'info', title: 'A view for reading', text: 'The padding is not part of the data. Turn alignment off to get a CSV file.' },
          !o.pad && uneven > 0 && { tone: 'info', title: `${plural(uneven, 'row')} ${uneven === 1 ? 'has' : 'have'} fewer cells than the widest row`, text: 'Turn on “Give every row the same number of cells” to fill them with empty cells.' },
        ]),
      };
    },
  }),

  'csv-validator': () => ({
    input: 'text', accept: ACCEPT,
    placeholder: 'Paste CSV to check, or open a .csv file',
    sample: 'id,name,email,plan\n1,Ana Ruiz,ana@example.com,Pro\n2,Ben Okafor,ben@example.org\n3;Chloe Martin;chloe@example.net;Team\n4,Dmitri "Dima" Petrov,dmitri@example.org,Free\n5,Elena Rossi,"elena@example.com,Pro',
    options: [delimOpt(), headerOpt],
    run: (s, o) => {
      if (!s.trim()) return {};
      const rep = validateCsv(s, String(o.delimiter), o.header !== false);
      const { Error: errors, Warning: warnings, Note: notes } = rep.counts;
      const listed = rep.problems.length, total = errors + warnings + notes;
      const lines = rep.multiline;
      // Short columns and the problem first: table cells do not wrap, so the advice goes last.
      const head = ['Row', ...(lines ? ['Line'] : []), 'Col', 'Problem', 'Severity', 'How to fix'];
      const cell = (p: Problem) => [p.row ? String(p.row) : '', ...(lines ? [p.line ? String(p.line) : ''] : []), p.col ? String(p.col) : '', p.text, p.severity, p.fix];
      const eol = eolName(rep.eol);
      const rows: Row[] = [
        ['Delimiter', `${delimName(rep.delimiter)}${o.delimiter === 'auto' ? (rep.sure ? ' (detected)' : ' (assumed)') : ''}`],
        ['Line endings', eol === 'None' ? 'None (one line)' : eol],
        ['Encoding', rep.encoding],
      ];
      if (rep.problemRows.length) rows.push(['Rows with problems', rangesText(rep.problemRows)]);
      const more = total > listed ? ` The first ${fmtN(listed)} are listed.` : '';
      const shape = rep.columns > 1 ? `${plural(rep.rows, 'row')} and ${plural(rep.columns, 'column')}, separated by ${delimPlural(rep.delimiter)}.` : `${plural(rep.rows, 'row')} in 1 column.`;
      const message: Message = errors + warnings === 0
        ? { tone: 'success', title: 'No problems found', text: `${shape} This checks the structure only; it cannot tell whether the values are right.${notes ? ` See ${notes === 1 ? 'the note' : 'the notes'} below.` : ''}` }
        : { tone: errors ? 'danger' : 'warning', title: [errors && plural(errors, 'error'), warnings && plural(warnings, 'warning')].filter(Boolean).join(' and '), text: `${rowNumbers(o.header !== false)}${more}` };
      return {
        stats: [['Rows', fmtN(rep.rows)], ['Columns', fmtN(rep.columns)], ['Errors', fmtN(errors)], ['Warnings', fmtN(warnings)]],
        rows,
        message,
        ...(listed ? { output: writeTsvTable([head, ...rep.problems.map(cell)]), outputName: 'csv-problems.tsv' } : {}),
      };
    },
  }),

  'csv-to-sql': () => ({
    input: 'text', accept: ACCEPT,
    placeholder: 'Paste CSV with a header row, or open a .csv file',
    sample: 'id,Full Name,email,signed up,active,balance\n1,Ana Ruiz,ana@example.com,2024-03-14,true,120.50\n2,Ben O\'Neill,ben@example.org,2024-05-02,false,0\n3,Chloe Martin,,2025-01-20,true,87.25',
    options: [
      sel('dialect', 'Database', 'postgres', [['postgres', 'PostgreSQL'], ['mysql', 'MySQL or MariaDB'], ['sqlite', 'SQLite'], ['sqlserver', 'SQL Server']]),
      txt('table', 'Table name', 'my_table', 'my_table', undefined, true),
      num('batch', 'Rows per INSERT', 1, 1000, 100),
      delimOpt(),
      headerOpt,
      tog('tidy', 'Turn column names into snake_case', true, (o) => o.header !== false),
      tog('nulls', 'Empty cells become NULL', true),
      tog('create', 'Include CREATE TABLE', true),
      tog('drop', 'Start with DROP TABLE IF EXISTS', false, (o) => Boolean(o.create)),
    ],
    run: async (s, o) => {
      if (!s.trim()) return {};
      const t = await table(s, o);
      if (!t.width) return {};
      const d = String(o.dialect) as Dialect;
      if (t.width > 10_000) return bad(`The data has ${fmtN(t.width)} columns`, `Databases allow at most a few thousand, so no SQL was made. If that is not right, check the delimiter.`);
      const raw = t.header ? Array.from({ length: t.width }, (_, i) => (t.header![i] ?? '').trim()) : Array.from({ length: t.width }, (_, i) => `column_${i + 1}`);
      const names = uniqueNames(raw.map((n, i) => (o.tidy && t.header ? tidyName(n, `column_${i + 1}`) : n || `column_${i + 1}`)));
      const res = buildSql(names, t.data.map((r) => r.cells), {
        dialect: d, table: String(o.table).trim() || 'my_table', batch: Number(o.batch), create: Boolean(o.create), drop: Boolean(o.drop && o.create), emptyAsNull: Boolean(o.nulls),
      });
      const types: Row = ['Column types', shortList(names.slice(0, 51).map((n, i) => `${clip(n)} ${sqlType(res.types[i], d)}`).concat(Array<string>(Math.max(0, names.length - 51)).fill('')), 50)];
      return {
        output: res.sql, outputName: `${tidyName(String(o.table), 'my_table')}.sql`,
        stats: [['Rows', fmtN(t.data.length)], ['Columns', fmtN(names.length)], ['Statements', fmtN(res.statements + (o.create ? 1 : 0) + (o.drop && o.create ? 1 : 0))]],
        rows: [types],
        message: combine([
          quoteNote(t.sheet),
          delimNote(t.sheet),
          names.length > MAX_COLUMNS[d] && { tone: 'warning', title: `${DIALECT_NAME[d]} allows at most ${fmtN(MAX_COLUMNS[d])} columns`, text: `This table has ${fmtN(names.length)}, so CREATE TABLE will fail. Split the columns over more than one table.` },
          !t.data.length && { tone: 'info', title: 'No data rows', text: t.header ? 'Only the header row was found, so there is nothing to insert.' : undefined },
          res.short > 0 && { tone: 'warning', title: `${plural(res.short, 'row')} had too few cells`, text: 'The missing cells are NULL.' },
          res.long > 0 && { tone: 'warning', title: `${plural(res.long, 'row')} had more cells than there are columns`, text: 'The extra cells are left out.' },
          res.nul && { tone: 'info', title: 'NUL characters removed', text: 'Databases cannot store them in text.' },
          t.data.length > 0 && { tone: 'info', title: 'Types come from the values', text: 'Dates are recognised only as YYYY-MM-DD, and numbers with leading zeros stay text. Check the types before you run it.' },
        ]),
      };
    },
  }),

  'csv-to-tsv': () => ({
    input: 'text', accept: ACCEPT,
    placeholder: 'Paste CSV, or open a .csv file',
    sample: 'product,notes,price\nDesk lamp,"Warm light, 3 levels",34.90\nNotebook,"Line one\nline two",4.50\nMug,Holds 350 ml,9.00',
    options: [delimOpt(), sel('cells', 'Tabs and line breaks in cells', 'space', [['space', 'Replace with a space'], ['escape', 'Write as \\t and \\n']])],
    run: async (s, o) => {
      if (!s.trim()) return {};
      const sheet = await readCsv(s, String(o.delimiter));
      let changed = 0;
      const esc = o.cells === 'escape';
      const rows = sheet.rows.map((r) => r.map((c) => {
        if (esc) {
          if (!/[\t\r\n\\]/.test(c)) return c;
          if (/[\t\r\n]/.test(c)) changed++;
          return c.replace(/\\/g, '\\\\').replace(/\t/g, '\\t').replace(/\r\n|\n/g, '\\n').replace(/\r/g, '\\r');
        }
        if (!/[\t\r\n]/.test(c)) return c;
        changed++;
        return c.replace(/\r\n|[\t\r\n]/g, ' ');
      }));
      return {
        output: rows.map((r) => r.join('\t')).join('\n') + (rows.length && endsWithBreak(s) ? '\n' : ''), outputName: 'data.tsv',
        stats: [['Rows', fmtN(rows.filter((r) => !isBlank(r)).length)], ['Columns', fmtN(widthOf(rows))], ['Cells changed', fmtN(changed)]],
        rows: [delimRow(sheet)],
        message: combine([
          quoteNote(sheet),
          oneColumnNote(sheet),
          sheet.delimiter === '\t' && sheet.sure && { tone: 'info', title: 'The data is already tab-separated' },
          changed > 0 && (esc
            ? { tone: 'info', title: `${plural(changed, 'cell')} had tabs or line breaks`, text: 'They are written as \\t and \\n, and backslashes as \\\\, as PostgreSQL COPY and MySQL LOAD DATA read them.' }
            : { tone: 'info', title: `${plural(changed, 'cell')} had tabs or line breaks`, text: 'Tab-separated text cannot hold them inside a cell, so each became a space.' }),
        ]),
      };
    },
  }),

  'tsv-to-csv': () => ({
    input: 'text', accept: ACCEPT,
    placeholder: 'Paste tab-separated text, or open a .tsv file',
    sample: 'name\tcity\tamount\nRuiz, Ana\tLisbon\t1250.00\nBen "Benny" Okafor\tAccra\t980.50\nChloe Martin\tLyon\t2100.00',
    options: [
      seg('to', 'Separate with', ',', [[',', 'Commas'], [';', 'Semicolons']]),
      quoteOpt,
      tog('quotes', 'Read "quoted" cells, as Excel writes them', true),
      tog('unescape', 'Turn \\t, \\n and \\\\ back into characters', false),
    ],
    run: async (s, o) => {
      if (!s.trim()) return {};
      let sheet = await readCsv(s, '\t', Boolean(o.quotes));
      // Raw tab-separated data often has quotes that are just characters ("5" screen", a cell that starts
      // with a quotation). Read as Excel quoting, one of them would swallow the rest of the file into one cell.
      const plainQuotes = sheet.quoteError;
      if (plainQuotes) sheet = await readCsv(s, '\t', false);
      let rows = sheet.rows;
      if (o.unescape) rows = rows.map((r) => r.map((c) => (c.includes('\\') ? c.replace(/\\([tnr\\])/g, (_m, k: string) => ({ t: '\t', n: '\n', r: '\r', '\\': '\\' })[k] ?? k) : c)));
      const to = String(o.to);
      const width = widthOf(rows);
      return {
        output: writeCsv(rows, to, o.quote === 'all' ? 'all' : 'minimal') + (rows.length && endsWithBreak(s) ? '\n' : ''), outputName: 'data.csv',
        stats: [['Rows', fmtN(rows.filter((r) => !isBlank(r)).length)], ['Columns', fmtN(width)]],
        message: combine([
          plainQuotes && { tone: 'info', title: 'Quotes kept as plain characters', text: `${plainQuotes.text} in row ${fmtN(plainQuotes.row)}, so the quotes do not follow Excel's rules. Every quote is kept as it is, and only tabs separate the cells.` },
          width === 1 && { tone: 'warning', title: 'No tabs found', text: 'Each line became one cell. For comma or semicolon separated data, use the CSV Delimiter Converter.' },
        ]),
      };
    },
  }),

  'csv-column-merger': () => ({
    input: 'text', accept: ACCEPT,
    placeholder: 'Paste CSV, or open a .csv file',
    sample: 'first_name,last_name,email,city\nAna,Ruiz,ana@example.com,Lisbon\nBen,Okafor,ben@example.org,Accra\nChloe,,chloe@example.net,Lyon',
    options: [
      txt('columns', 'Columns to join', '1, 2', 'first_name, last_name or 1, 2'),
      sel('sep', 'Join with', 'space', [['space', 'A space'], ['comma', 'A comma and a space'], ['dash', 'A dash with spaces'], ['none', 'Nothing'], ['custom', 'Something else']]),
      txt('custom', 'Separator', '/', '', (o) => o.sep === 'custom', true),
      txt('name', 'New column name', 'merged', 'full_name', (o) => o.header !== false),
      seg('keep', 'Original columns', 'keep', [['keep', 'Keep'], ['remove', 'Remove']]),
      seg('place', 'Put the new column', 'end', [['end', 'At the end'], ['first', 'Where the first was']]),
      tog('skip', 'Skip empty cells', true),
      headerOpt,
      delimOpt(),
    ],
    run: async (s, o) => {
      if (!s.trim()) return {};
      const t = await table(s, o);
      const picked = pickColumns(String(o.columns), t.header, t.width);
      if (picked.error) return bad('Choose the columns to join', picked.error);
      const cols = picked.cols!;
      const sep = separator(o, 'sep');
      const keep = o.keep !== 'remove', place = o.place === 'first' ? 'first' : 'end';
      const out: Grid = [];
      if (t.header) out.push(mergeRow(t.header, t.width, cols, String(o.name).trim() || 'merged', keep, place));
      for (const r of t.data) out.push(mergeRow(r.cells, t.width, cols, joinCells(r.cells, cols, sep, Boolean(o.skip)), keep, place));
      return {
        output: writeCsv(out, t.sheet.delimiter), outputName: 'merged.csv',
        stats: [['Rows', fmtN(t.data.length)], ['Columns', fmtN(widthOf(out))]],
        rows: [['Joined', shortList(cols.map((c) => columnLabel(t.header, c)), 20, ' + ')], delimRow(t.sheet)],
        message: combine([quoteNote(t.sheet), delimNote(t.sheet), cols.length === 1 && { tone: 'info', title: 'Only one column chosen', text: 'Name two or more columns, separated by commas, to join them.' }]),
      };
    },
  }),

  'csv-column-splitter': () => ({
    input: 'text', accept: ACCEPT,
    placeholder: 'Paste CSV, or open a .csv file',
    sample: 'full_name,email\nAna Ruiz,ana@example.com\nMary Ann Smith,mary@example.org\nBen Okafor,ben@example.net',
    options: [
      txt('column', 'Column to split', '1', 'full_name or 1'),
      sel('by', 'Split at', 'space', [['space', 'Spaces'], ['commaOnly', 'Commas'], ['semicolon', 'Semicolons'], ['hyphen', 'Hyphens'], ['slash', 'Slashes'], ['pipe', 'Pipes'], ['custom', 'Something else']]),
      txt('custom', 'Separator', '@', '', (o) => o.by === 'custom', true),
      num('max', 'Max parts (0 = no limit)', 0, 100, 0),
      seg('from', 'Count parts from', 'start', [['start', 'The start'], ['end', 'The end']], (o) => Number(o.max) > 0),
      txt('names', 'New column names', '', 'first_name, last_name', (o) => o.header !== false),
      seg('keep', 'Original column', 'keep', [['keep', 'Keep'], ['remove', 'Remove']]),
      tog('trim', 'Trim spaces around parts', true),
      headerOpt,
      delimOpt(),
    ],
    run: async (s, o) => {
      if (!s.trim()) return {};
      const t = await table(s, o);
      const picked = pickColumns(String(o.column), t.header, t.width);
      if (picked.error) return bad('Choose the column to split', picked.error);
      if (picked.cols!.length !== 1) return bad('Choose one column', 'The splitter works on one column at a time.');
      const col = picked.cols![0];
      const sep = o.by === 'custom' ? String(o.custom ?? '') : SEPARATORS[String(o.by)] ?? ' ';
      if (!sep) return bad('Type a separator', 'Choose what to split at, or type it under Separator.');
      const max = Number(o.max) || 0;
      const parts = t.data.map((r) => splitCell(r.cells[col] ?? '', sep, max, o.from === 'end', o.by === 'space', Boolean(o.trim)));
      // A loop, not Math.max(...parts): spreading 100,000 rows into one call overflows the stack.
      let count = 1;
      for (const p of parts) if (p.length > count) count = p.length;
      const base = t.header ? columnLabel(t.header, col) : `column_${col + 1}`;
      const given = String(o.names ?? '').split(',').map((n) => n.trim());
      const newNames = Array.from({ length: count }, (_, k) => given[k] || `${base}_${k + 1}`);
      const keep = o.keep !== 'remove';
      const place = (cells: string[], extra: string[]) => {
        const row = cells.length < t.width ? [...cells, ...Array<string>(t.width - cells.length).fill('')] : [...cells];
        return [...row.slice(0, col), ...(keep ? [row[col]] : []), ...extra, ...row.slice(col + 1)];
      };
      const out: Grid = [];
      if (t.header) out.push(place(t.header, newNames));
      t.data.forEach((r, i) => out.push(place(r.cells, [...parts[i], ...Array<string>(count - parts[i].length).fill('')])));
      const capped = max === 0 && parts.some((p) => p.length >= 100);
      return {
        output: writeCsv(out, t.sheet.delimiter), outputName: 'split.csv',
        stats: [['Rows', fmtN(t.data.length)], ['New columns', fmtN(count)]],
        rows: [['Split', `${clip(columnLabel(t.header, col))} into ${shortList(newNames, 6)}`], delimRow(t.sheet)],
        message: combine([
          quoteNote(t.sheet),
          delimNote(t.sheet),
          count === 1 && t.data.length > 0 && (max === 1
            ? { tone: 'info', title: 'Max parts is 1', text: 'Each cell stays whole. Set 2 or more, or 0 for no limit.' }
            : { tone: 'info', title: 'Nothing to split', text: 'No cell in that column has the separator.' }),
          capped && { tone: 'info', title: 'Split into at most 100 parts', text: 'The rest of each cell stays in the last part.' },
        ]),
      };
    },
  }),

  'csv-missing-values': () => ({
    input: 'text', accept: ACCEPT,
    placeholder: 'Paste CSV, or open a .csv file',
    sample: 'id,name,email,phone,city\n1,Ana Ruiz,ana@example.com,,Lisbon\n2,Ben Okafor,NA,555-0101,Accra\n3,Chloe Martin,chloe@example.net,N/A,\n4,Dmitri Petrov,dmitri@example.org,555-0144,Brno\n5,,null,-,Lima',
    options: [
      txt('markers', 'Also count as missing', 'NA, N/A, null, -', 'NA, N/A, null, -'),
      tog('trim', 'Count cells of only spaces as empty', true),
      headerOpt,
      delimOpt(),
    ],
    run: async (s, o) => {
      if (!s.trim()) return {};
      const t = await table(s, o);
      if (!t.width) return {};
      const markers = new Set(String(o.markers).split(',').map((m) => m.trim().toLowerCase()).filter(Boolean));
      const rep = missingValues(t.data.map((r) => r.cells), t.width, markers, Boolean(o.trim));
      const label = (k: string) => (k === '' ? 'blank' : k === NO_CELL ? 'no cell' : k);
      const table2: Grid = [['#', 'Column', 'Missing', '% missing', 'Found as']];
      const LIMIT = 10_000;
      rep.columns.forEach((c, i) => {
        if (i >= LIMIT) return;
        const found = [...c.found.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${label(k)} ${fmtN(n)}`).join(', ');
        table2.push([String(i + 1), columnLabel(t.header, i), fmtN(c.missing), percent(c.missing, t.data.length), found]);
      });
      const empty = rep.columns.map((c, i) => (t.data.length && c.missing === t.data.length ? columnLabel(t.header, i) : '')).filter(Boolean);
      const gapRows = rep.gaps.map((i) => t.data[i].row);
      const rows: Row[] = [];
      if (gapRows.length) rows.push(['Rows with gaps', rangesText(gapRows)]);
      if (empty.length) rows.push(['Empty columns', shortList(empty)]);
      return {
        output: writeTsvTable(table2), outputName: 'missing-values.tsv',
        stats: [['Rows', fmtN(t.data.length)], ['Rows with gaps', fmtN(gapRows.length)], ['Missing cells', fmtN(rep.missing)], ['Share missing', percent(rep.missing, rep.cells)]],
        rows: rows.length ? rows : undefined,
        message: combine([
          quoteNote(t.sheet),
          delimNote(t.sheet),
          t.width > LIMIT && { tone: 'info', title: `The first ${fmtN(LIMIT)} of ${fmtN(t.width)} columns are listed`, text: 'The counts above cover every column.' },
          !t.data.length && { tone: 'info', title: 'No data rows', text: 'Only the header row was found. Turn off “First row has column names” if it is data.' },
          t.data.length > 0 && rep.missing === 0 && { tone: 'success', title: 'No missing values', text: `Every cell in ${plural(t.data.length, 'row')} has a value.` },
          gapRows.length > 0 && { tone: 'info', title: `${plural(gapRows.length, 'row')} of ${fmtN(t.data.length)} ${gapRows.length === 1 ? 'has' : 'have'} gaps`, text: rowNumbers(Boolean(t.header)) },
        ]),
      };
    },
  }),

  'csv-duplicate-row-finder': () => ({
    input: 'text', accept: ACCEPT,
    placeholder: 'Paste CSV, or open a .csv file',
    sample: 'name,email,city\nAna Ruiz,ana@example.com,Lisbon\nBen Okafor,ben@example.org,Accra\nana ruiz,ANA@example.com,Lisbon\nBen Okafor,ben@example.org,Accra \nChloe Martin,chloe@example.net,Lyon',
    options: [
      seg('by', 'Compare', 'all', [['all', 'Whole rows'], ['keys', 'Key columns']]),
      txt('keys', 'Key columns', '1', 'email or 1, 3', (o) => o.by === 'keys'),
      tog('case', 'Ignore upper and lower case', false),
      tog('space', 'Ignore extra spaces', true),
      seg('show', 'Show', 'dupes', [['dupes', 'Duplicates'], ['unique', 'Unique rows']]),
      seg('keep', 'Keep the', 'first', [['first', 'First copy'], ['last', 'Last copy']], (o) => o.show === 'unique'),
      headerOpt,
      delimOpt(),
    ],
    run: async (s, o) => {
      if (!s.trim()) return {};
      const t = await table(s, o);
      let cols: number[] | null = null;
      if (o.by === 'keys') {
        const picked = pickColumns(String(o.keys), t.header, t.width);
        if (picked.error) return bad('Choose the key columns', picked.error);
        cols = [...new Set(picked.cols)];
      }
      const cells = t.data.map((r) => r.cells);
      const dup = findDuplicates(cells, cols, t.width, Boolean(o.case), Boolean(o.space));
      const blank = dup.dupOf.filter((x) => x === -2).length;
      const unique = cells.length - dup.duplicates - blank;
      const stats: Row[] = [['Rows', fmtN(cells.length)], ['Unique rows', fmtN(unique)], ['Duplicates', fmtN(dup.duplicates)]];
      const keyText: Row = ['Compared', cols ? shortList(cols.map((c) => columnLabel(t.header, c))) : 'Every column'];
      const note = combine([quoteNote(t.sheet), delimNote(t.sheet)]);
      const noKey: Message | undefined = dup.noKey
        ? { tone: 'info', title: `${plural(dup.noKey, 'row has', 'rows have')} empty key columns`, text: `${dup.noKey === 1 ? 'It is' : 'They are'} not compared, so ${dup.noKey === 1 ? 'it never counts' : 'none of them counts'} as a duplicate${o.show === 'unique' ? ` and ${dup.noKey === 1 ? 'it is' : 'all are'} kept` : ''}.` }
        : undefined;
      if (o.show === 'unique') {
        const keepLast = o.keep === 'last';
        const kept = cells.filter((_, i) => dup.dupOf[i] !== -2 && (keepLast ? dup.last[i] : dup.dupOf[i] === -1));
        return {
          output: writeCsv(t.header ? [t.header, ...kept] : kept, t.sheet.delimiter), outputName: 'deduplicated.csv',
          stats, rows: [keyText],
          message: combine([
            note,
            { tone: dup.duplicates ? 'info' : 'success', title: dup.duplicates ? `Removed ${plural(dup.duplicates, 'duplicate row')}` : 'No duplicate rows', text: dup.duplicates ? `The ${keepLast ? 'last' : 'first'} copy of each row is kept, in the original order.` : undefined },
            blank > 0 && { tone: 'info', title: `Left out ${plural(blank, 'empty row')}` },
            noKey,
          ]),
        };
      }
      if (!dup.duplicates) {
        return { stats, rows: [keyText], message: combine([note, { tone: 'success', title: 'No duplicate rows', text: o.case ? undefined : 'Turn on “Ignore upper and lower case” to also match rows that differ only in case.' }, noKey]) };
      }
      const LIMIT = 10_000;
      const width = Math.max(t.width, 1);
      const head = ['Row', 'Same as row', ...Array.from({ length: width }, (_, i) => columnLabel(t.header, i))];
      const list: Grid = [head];
      for (let i = 0; i < cells.length && list.length <= LIMIT; i++) {
        if (dup.dupOf[i] >= 0) list.push([String(t.data[i].row), String(t.data[dup.dupOf[i]].row), ...Array.from({ length: width }, (_, c) => cells[i][c] ?? '')]);
      }
      return {
        output: writeTsvTable(list), outputName: 'duplicates.tsv',
        stats, rows: [keyText, ['Duplicate groups', fmtN(dup.groups)]],
        message: combine([
          note,
          { tone: 'info', title: `${plural(dup.duplicates, 'row repeats', 'rows repeat')} an earlier row`, text: `${rowNumbers(Boolean(t.header))}${dup.duplicates > LIMIT ? ` The first ${fmtN(LIMIT)} are listed.` : ''}` },
          noKey,
        ]),
      };
    },
  }),

  'mock-csv-generator': () => ({
    input: 'none', action: 'Generate',
    options: [
      area('fields', 'Fields (one per line)', DEFAULT_FIELDS, 'email: email', 11, true),
      num('count', 'Rows', 1, 10_000, 100),
      txt('seed', 'Seed', '', 'Any word, such as demo'),
      sel('delimiter', 'Delimiter', ',', DELIMS),
      tog('header', 'Include a header row', true),
    ],
    run: (_s, o) => {
      const schema = parseSchema(String(o.fields));
      if (schema.error) return bad('Check the fields', schema.error);
      const fields = schema.fields!;
      let seed = String(o.seed ?? '').trim();
      if (!seed) seed = Array.from(crypto.getRandomValues(new Uint32Array(2)), (n) => n.toString(36)).join('').slice(0, 10);
      const rows = mockRows(fields, Math.max(1, Math.min(10_000, Math.floor(Number(o.count)) || 1)), sfc32(...seedFrom(seed)));
      const d = String(o.delimiter);
      const all = o.header ? [fields.map((f) => f.name), ...rows] : rows;
      return {
        output: writeCsv(all, d), outputName: d === '\t' ? tabName('mock-data', all) : 'mock-data.csv',
        stats: [['Rows', fmtN(rows.length)], ['Columns', fmtN(fields.length)]],
        rows: [['Seed', seed]],
        message: { tone: 'info', title: 'Made-up data for testing', text: `Write each field as “column: type”. Types: ${TYPE_HELP}. The same seed gives the same rows. Emails use example.com, example.org and example.net, which are reserved for examples.` },
      };
    },
  }),

  'sql-in-clause-generator': () => ({
    input: 'text', accept: '.txt,.csv,text/plain,text/csv',
    placeholder: 'Paste values, one per line or separated by commas',
    sample: '1042\n1043\n1050\n1043\n1077',
    options: [
      txt('column', 'Column name (optional)', '', 'customer_id', undefined, true),
      sel('split', 'Values are separated by', 'auto', [['auto', 'Detect automatically'], ['lines', 'New lines'], ['commas', 'Commas']]),
      seg('quote', 'Quotes', 'auto', [['auto', 'Only for text'], ['always', 'Always']]),
      tog('dedupe', 'Remove duplicates', true),
      sel('sort', 'Order', 'keep', [['keep', 'As entered'], ['asc', 'Smallest or A first'], ['desc', 'Largest or Z first']]),
      num('chunk', 'Values per list (0 = no limit)', 0, 100_000, 1000),
      tog('perLine', 'One value per line', false),
      tog('trim', 'Remove spaces and quotes around values', true),
      tog('backslash', 'Also escape backslashes (MySQL)', false),
    ],
    run: (s, o) => {
      if (!s.trim()) return {};
      let values = readValues(s, String(o.split) as SplitMode);
      const lineCount = s.split(/\r\n|\n|\r/).filter((l) => l.trim() !== '').length;
      const splitAtCommas = o.split === 'auto' && lineCount > 1 && values.length > lineCount;
      if (o.trim) values = values.map((v) => unquote(v.trim()));
      values = values.filter((v) => v.trim() !== '');
      const total = values.length;
      if (o.dedupe) values = [...new Set(values)];
      const removed = total - values.length;
      const allNumbers = values.every((v) => IN_NUMBER.test(v));
      if (o.sort !== 'keep') {
        const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
        values = [...values].sort(allNumbers ? compareNumbers : collator.compare);
        if (o.sort === 'desc') values.reverse();
      }
      if (!values.length) return bad('No values found', 'Put one value on each line, or separate them with commas.');
      const res = buildIn(values, { quote: o.quote === 'always' ? 'always' : 'auto', column: String(o.column), chunk: Number(o.chunk), perLine: Boolean(o.perLine), backslash: Boolean(o.backslash) });
      const someNumbers = values.some((v) => IN_NUMBER.test(v));
      const zeros = values.some((v) => /^[+-]?0\d/.test(v));
      return {
        output: res.sql, outputName: 'in-clause.sql',
        stats: [['Values', fmtN(values.length)], ['Duplicates removed', fmtN(removed)], ['Lists', fmtN(res.lists)]],
        message: combine([
          splitAtCommas && { tone: 'info', title: 'Lines were also split at commas', text: 'To keep each line as one value, such as “Smith, John”, choose New lines under “Values are separated by”.' },
          values.some((v) => v.toLowerCase() === 'null') && { tone: 'warning', title: 'NULL is written as the text \'NULL\'', text: 'An IN list never matches empty values. Add OR column IS NULL to find them.' },
          o.quote === 'auto' && !res.numeric && someNumbers && { tone: 'info', title: 'Every value is in quotes', text: zeros ? 'Some values have leading zeros or are not numbers, so they are treated as text.' : 'Some values are not numbers, so all are treated as text.' },
          res.lists > 1 && { tone: 'info', title: `Split into ${fmtN(res.lists)} lists`, text: `Each has at most ${fmtN(Number(o.chunk))} values, for databases with a limit (Oracle allows 1,000).${String(o.column).trim() ? '' : ' Add a column name to join them with OR.'}` },
        ]),
      };
    },
  }),

  'sql-minifier': () => ({
    input: 'text', accept: '.sql,.txt,text/plain,application/sql',
    placeholder: 'Paste SQL, or open a .sql file',
    sample: SQL_SAMPLE,
    options: [
      seg('dialect', 'Dialect', 'standard', [['standard', 'Most databases'], ['mysql', 'MySQL or MariaDB']]),
      tog('hints', 'Keep optimizer hints (/*+ */ and /*! */)', true),
      tog('lines', 'Put each statement on its own line', false),
    ],
    run: (s, o) => {
      if (!s.trim()) return {};
      // Backslash-escaped quotes and # comments mean MySQL: say so when the other mode is chosen. PostgreSQL's
      // E'...' strings also take \', so they are left out of the check.
      const looksMysql = o.dialect !== 'mysql' && /\\'|(^|\s)#(\s|$)/m.test(s.replace(/(?<![\w$])[eE]'(?:[^'\\]|\\[\s\S]|'')*'/g, "''"));
      try {
        const res = minifySql(s, { mysql: o.dialect === 'mysql', keepHints: Boolean(o.hints), statementLines: Boolean(o.lines) });
        const a = new TextEncoder().encode(s).length, b = new TextEncoder().encode(res.sql).length;
        return {
          output: res.sql, outputName: 'minified.sql',
          stats: [['Before', formatBytes(a)], ['After', formatBytes(b)], ['Saved', a ? `${Math.max(0, Math.round((1 - b / a) * 100))}%` : '0%'], ['Comments removed', fmtN(res.comments)]],
          message: combine([
            res.multiline && { tone: 'info', title: 'Some line breaks stay', text: 'They are inside strings, quoted names or kept hints, where removing them would change the SQL.' },
            looksMysql && { tone: 'info', title: 'Is this MySQL?', text: MYSQL_HINT },
          ]),
        };
      } catch (e) {
        if (e instanceof SqlError) return bad('This SQL cannot be read', `${e.message}.${looksMysql ? ` ${MYSQL_HINT}` : ''}`);
        throw e;
      }
    },
  }),
};

