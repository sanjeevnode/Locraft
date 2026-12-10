// CSV Validator: a scanner of its own (not papaparse), because the point is to say exactly where a file goes
// wrong: the row, the line and the character. It reads the raw text, so it also sees mixed line endings.
import { countEol, delimName, delimPlural, detectDelimiter, eolName, type Eol } from './data-csv';

export type Severity = 'Error' | 'Warning' | 'Note';
/** A problem: a short description (`text`) and what to do about it (`fix`). */
export interface Problem { severity: Severity; row?: number; line?: number; col?: number; text: string; fix: string }
export interface Report {
  /** Records with content (the header included), blank lines left out. */
  records: number;
  /** Data rows: records without the header. */
  rows: number;
  columns: number;
  delimiter: string;
  /** False when no delimiter split the text (one column). */
  sure: boolean;
  eol: Eol;
  encoding: string;
  /** The first problems, in file order, at most `limit`. */
  problems: Problem[];
  counts: Record<Severity, number>;
  /** Rows (numbered from 1) with an error or warning. */
  problemRows: number[];
  /** True when some record spans more than one line (a line break inside quotes). */
  multiline: boolean;
}

const QUOTE = 34, LF = 10, CR = 13;

/** One record: its number, first and last line, where it starts and ends in the text, and its cell count. */
interface Rec { no: number; line: number; endLine: number; start: number; end: number; fields: number; blank: boolean; broken: boolean }

/** Line and column (both from 1) of a position, counting CRLF as one line break. */
export function positionOf(text: string, index: number): { line: number; col: number } {
  let line = 1, start = 0;
  for (let i = 0; i < index; i++) {
    const c = text.charCodeAt(i);
    if (c === LF || c === CR) {
      if (c === CR && text.charCodeAt(i + 1) === LF) i++;
      line++; start = i + 1;
    }
  }
  return { line, col: index - start + 1 };
}

/**
 * Walks the records of the text, calling `onRecord` for each and `onIssue` for quote problems.
 * The first record's cells are returned as the header.
 */
function scan(text: string, d: string, onRecord: (r: Rec) => void, onIssue?: (p: Problem) => void): string[] {
  const n = text.length, D = d.charCodeAt(0);
  let i = 0, line = 1, lineStart = 0, no = 0;
  const header: string[] = [];
  const at = (k: number) => ({ line, col: k - lineStart + 1 });
  // Moves line counting across a stretch of quoted text.
  const lines = (from: number, to: number) => {
    for (let k = from; k < to; k++) {
      const c = text.charCodeAt(k);
      if (c === LF || c === CR) {
        if (c === CR && text.charCodeAt(k + 1) === LF && k + 1 < to) k++;
        line++; lineStart = k + 1;
      }
    }
  };
  while (i < n) {
    no++;
    const rec: Rec = { no, line, endLine: line, start: i, end: n, fields: 0, blank: false, broken: false };
    for (;;) {
      rec.fields++;
      const fStart = i;
      let value: string | null = null;
      if (text.charCodeAt(i) === QUOTE) {
        const open = at(i);
        i++;
        let closed = -1;
        while (i <= n) {
          const q = text.indexOf('"', i);
          if (q === -1) { lines(i, n); i = n; break; }
          lines(i, q);
          if (text.charCodeAt(q + 1) === QUOTE) { i = q + 2; continue; }
          closed = q; i = q + 1; break;
        }
        if (closed === -1) {
          onIssue?.({ severity: 'Error', row: no, ...open, text: 'Quote never closed', fix: 'Add the closing quote. Until then, the rest of the file reads as one cell' });
          rec.broken = true;
          i = n;
          break;
        }
        if (no === 1) value = text.slice(fStart + 1, closed).replace(/""/g, '"');
        const c = text.charCodeAt(i);
        if (i < n && c !== D && c !== LF && c !== CR) {
          onIssue?.({ severity: 'Warning', row: no, ...at(i), text: 'Text after a closing quote', fix: 'Put the whole cell in quotes, and write any quote inside it twice' });
          const restStart = i;
          while (i < n) { const k = text.charCodeAt(i); if (k === D || k === LF || k === CR) break; i++; }
          if (no === 1) value += text.slice(restStart, i);
        }
      } else {
        let quoteAt = -1;
        while (i < n) {
          const c = text.charCodeAt(i);
          if (c === D || c === LF || c === CR) break;
          if (c === QUOTE && quoteAt === -1) quoteAt = i;
          i++;
        }
        if (quoteAt !== -1) {
          const before = text.slice(fStart, quoteAt);
          onIssue?.(before.trim() === '' && before.length > 0
            ? { severity: 'Warning', row: no, ...at(fStart), text: 'Space before an opening quote', fix: 'Remove the space after the delimiter, or the quotes stay part of the cell' }
            : { severity: 'Warning', row: no, ...at(quoteAt), text: 'Quote inside an unquoted cell', fix: 'Put the cell in quotes and write the quote twice, like "5"" screen"' });
        }
        if (no === 1) value = text.slice(fStart, i);
        if (rec.fields === 1 && i === fStart && (i >= n || text.charCodeAt(i) !== D)) rec.blank = true;
      }
      if (value !== null) header.push(value);
      rec.endLine = line;
      if (i >= n) break;
      const c = text.charCodeAt(i);
      if (c === D) { i++; if (i >= n) { rec.fields++; if (no === 1) header.push(''); break; } continue; }
      rec.end = i;
      i += c === CR && text.charCodeAt(i + 1) === LF ? 2 : 1;
      line++; lineStart = i;
      break;
    }
    onRecord(rec);
    if (rec.broken) break;
  }
  return header;
}

/** Counts a delimiter in a record, outside quotes. */
function countOutside(text: string, start: number, end: number, d: string): number {
  let n = 0, inQ = false;
  for (let i = start; i < end; i++) {
    const c = text[i];
    if (c === '"') inQ = !inQ; else if (!inQ && c === d) n++;
  }
  return n;
}

const MOJIBAKE = /Ã[\u0080-\u00bf]|â€[\u0080-\u00bf\u2018-\u203a\u2122\u0153\u0161\u017e]|Â[\u00a0-\u00bf]/g;

/** Finds the first match of a pattern and how many there are. */
function firstAndCount(text: string, re: RegExp): { index: number; count: number } | null {
  re.lastIndex = 0;
  let index = -1, count = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) { if (index === -1) index = m.index; count++; }
  return index === -1 ? null : { index, count };
}

const A_DELIM: Record<string, string> = { ',': 'a comma', ';': 'a semicolon', '\t': 'a tab', '|': 'a pipe' };
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

/** Checks the structure of delimited text. `delimiter` is 'auto' or the character itself. */
export function validateCsv(input: string, delimiter: string, hasHeader: boolean, limit = 10_000): Report {
  const bom = input.charCodeAt(0) === 0xfeff;
  const text = bom ? input.slice(1) : input;
  const found = delimiter === 'auto' ? detectDelimiter(text) : { delimiter, sure: true };
  const d = found.delimiter;
  // Each check fills its own list in file order, so the first `limit` problems overall can be picked at the end.
  const fileLevel: Problem[] = [];
  const encodingHints: Problem[] = [];
  const quoteIssues: Problem[] = [];
  const headerIssues: Problem[] = [];
  const shapeIssues: Problem[] = [];
  const counts: Record<Severity, number> = { Error: 0, Warning: 0, Note: 0 };
  const problemRows = new Set<number>();
  const add = (p: Problem, list: Problem[]) => {
    counts[p.severity]++;
    if (p.row && p.severity !== 'Note') problemRows.add(p.row);
    if (list.length < limit) list.push(p);
  };

  // Encoding hints.
  let encoding = bom ? 'UTF-8 with BOM' : 'UTF-8';
  if (bom) add({ severity: 'Note', text: 'Byte order mark (BOM) at the start', fix: 'Most programs ignore it; a few show ï»¿ before the first name' }, fileLevel);
  const nul = firstAndCount(text, /\u0000/g);
  if (nul) {
    encoding = 'Probably UTF-16';
    add({ severity: 'Error', ...positionOf(text, nul.index), text: plural(nul.count, 'NUL character'), fix: 'The file is probably UTF-16. Save it as UTF-8 and open it again' }, encodingHints);
  }
  const bad = firstAndCount(text, /\ufffd/g);
  if (bad) {
    if (!nul) encoding = 'Not UTF-8';
    add({ severity: 'Warning', ...positionOf(text, bad.index), text: `${plural(bad.count, 'unreadable character')} (\ufffd)`, fix: 'The file is probably not UTF-8 (perhaps Windows-1252). Save it as UTF-8' }, encodingHints);
  }
  const moji = firstAndCount(text, MOJIBAKE);
  if (moji) add({ severity: 'Warning', ...positionOf(text, moji.index), text: `Garbled text in ${plural(moji.count, 'place')}, such as Ã© for é`, fix: 'UTF-8 text was read as Windows-1252 at some point. Export it again as UTF-8' }, encodingHints);
  const ctrl = firstAndCount(text, /[\u0001-\u0008\u000b\u000c\u000e-\u001f\u007f]/g);
  if (ctrl) add({ severity: 'Warning', ...positionOf(text, ctrl.index), text: plural(ctrl.count, 'control character'), fix: 'Remove them; most programs do not expect them' }, encodingHints);

  // Line endings.
  const eol = countEol(text);
  if (eolName(eol) === 'Mixed') {
    const parts = [eol.crlf && `${eol.crlf.toLocaleString('en-US')} CRLF`, eol.lf && `${eol.lf.toLocaleString('en-US')} LF`, eol.cr && `${eol.cr.toLocaleString('en-US')} CR`].filter(Boolean).join(', ');
    add({ severity: 'Warning', text: `Mixed line endings (${parts})`, fix: 'Some programs count rows differently. The CSV Formatter makes them the same' }, fileLevel);
  } else if (eolName(eol) === 'CR') add({ severity: 'Note', text: 'CR line endings (old Mac style)', fix: 'Many programs read this as one long line. The CSV Formatter can change them' }, fileLevel);
  if (!found.sure) add({ severity: 'Note', text: 'Only one column found', fix: 'No comma, semicolon, tab or pipe separates the values. If the data has more columns, choose its delimiter' }, fileLevel);

  // Pass 1: the shape of every record, quote problems, and whether any record spans several lines.
  const freq = new Map<number, number>();
  let records = 0, firstCount = 0, multiline = false;
  const header = scan(text, d, (r) => {
    if (r.endLine !== r.line) multiline = true;
    if (r.blank) return;
    records++;
    if (records === 1) firstCount = r.fields;
    else freq.set(r.fields, (freq.get(r.fields) ?? 0) + 1);
  }, (p) => add(p, quoteIssues));

  // The number of cells every row should have: the header's (or the first row's), unless more than half of the
  // other rows agree on another number. On a tie the first row wins, so one odd row is the one reported.
  const most = (m: Map<number, number>) => {
    let best: [number, number] = [0, 0];
    for (const [k, v] of m) if (v > best[1] || (v === best[1] && k === firstCount)) best = [k, v];
    return best;
  };
  const dataTotal = [...freq.values()].reduce((a, b) => a + b, 0);
  let expected = firstCount;
  let headerOff = false;
  if (dataTotal) {
    const [count, times] = most(freq);
    if (count !== firstCount && times * 2 > dataTotal && times > (freq.get(firstCount) ?? 0)) { expected = count; headerOff = hasHeader; }
  }

  // Header names.
  if (hasHeader && records) {
    const seen = new Map<string, number>();
    header.forEach((h, i) => {
      const name = h.trim();
      if (!name) { add({ severity: 'Warning', row: 1, line: 1, text: `Column ${i + 1} has no name`, fix: 'Give it a name' }, headerIssues); return; }
      const key = name.toLowerCase();
      const before = seen.get(key);
      if (before !== undefined) add({ severity: 'Warning', row: 1, line: 1, text: `Columns ${before + 1} and ${i + 1} are both “${name}”`, fix: 'Rename one of them; many programs need names to be unique' }, headerIssues);
      else seen.set(key, i);
      if (h !== name) add({ severity: 'Note', row: 1, line: 1, text: `Spaces around the name “${name}”`, fix: 'Remove them, or the name may not match when it is looked up' }, headerIssues);
    });
  }

  // Pass 2: rows with the wrong number of cells (and whether they use another delimiter), and empty rows
  // between other rows. Empty lines at the very end are left alone.
  let pendingBlank: Problem[] = [];
  scan(text, d, (r) => {
    if (r.blank) { pendingBlank.push({ severity: 'Note', row: r.no, line: r.line, text: 'Empty row', fix: 'Remove it; some programs read it as a row of empty cells' }); return; }
    for (const p of pendingBlank) add(p, shapeIssues);
    pendingBlank = [];
    if (r.broken || r.fields === expected) return;
    let other = '';
    for (const o of [',', ';', '\t', '|']) {
      if (o !== d && countOutside(text, r.start, r.end, o) + 1 === expected) { other = o; break; }
    }
    const uses = other ? `; uses ${delimPlural(other)}` : '';
    const fewer = r.fields < expected;
    if (hasHeader && r.no === 1) {
      if (headerOff) {
        add({
          severity: 'Error', row: 1, line: r.line, text: `Header has ${plural(r.fields, 'column')}, rows have ${expected}${uses}`,
          fix: other ? `Separate the header with ${delimPlural(d)}` : fewer ? 'Add the missing column names' : 'Remove the extra names, or add cells to the rows',
        }, shapeIssues);
      }
    } else {
      add({
        severity: 'Error', row: r.no, line: r.line, text: `${plural(r.fields, 'cell')}, expected ${expected}${uses}`,
        fix: other ? `Separate this row with ${delimPlural(d)}` : fewer ? 'Add the missing cells; they can be empty' : `Put any cell that contains ${A_DELIM[d] ?? 'the delimiter'} in quotes`,
      }, shapeIssues);
    }
  });

  // A chosen delimiter that splits nothing, while another one would: say so, or a wrong choice reads as "no problems".
  if (delimiter !== 'auto' && expected === 1 && records) {
    const guess = detectDelimiter(text);
    if (guess.sure && guess.delimiter !== d) {
      add({ severity: 'Warning', text: `No ${delimName(d).toLowerCase()} splits the rows`, fix: `The data looks separated by ${delimPlural(guess.delimiter)}. Choose ${delimName(guess.delimiter)}, or Detect automatically` }, fileLevel);
    }
  }

  // Without line breaks inside cells, a line is a row: give the encoding hints their row too.
  if (!multiline) {
    for (const p of encodingHints) {
      if (p.line && !p.row) { p.row = p.line; if (p.severity !== 'Note') problemRows.add(p.row); }
    }
  }
  const byPlace = (a: Problem, b: Problem) => (a.line ?? 0) - (b.line ?? 0) || (a.col ?? 0) - (b.col ?? 0);
  // Each list is already in file order (the sort is stable), so the first `limit` after sorting are the first in the file.
  const located = [...encodingHints, ...headerIssues, ...quoteIssues, ...shapeIssues].sort(byPlace);
  return {
    records,
    rows: hasHeader ? Math.max(0, records - 1) : records,
    columns: expected,
    delimiter: d,
    sure: found.sure,
    eol,
    encoding,
    problems: [...fileLevel, ...located].slice(0, limit),
    counts,
    problemRows: [...problemRows].sort((a, b) => a - b),
    multiline,
  };
}

export { delimName };
