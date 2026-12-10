// Batch data-studio: CSV Cleaner. Steps that run in order on a table: trim spaces, remove empty or repeated rows,
// change case, find and replace, rename, delete, reorder, fill empty cells and split a column. Steps name their
// columns, so undoing an earlier step cannot quietly point a later one at a different column. Pure functions.
import type { Table } from './data-studio';
import { plural } from './data-studio';

/** "" means every column, where a step allows it. */
type Col = string;

export type Step =
  | { kind: 'trim'; column: Col; collapse: boolean }
  | { kind: 'dropEmpty' }
  | { kind: 'dedupe'; column: Col }
  | { kind: 'case'; column: Col; to: 'upper' | 'lower' | 'title' | 'sentence' }
  | { kind: 'replace'; column: Col; find: string; replace: string; matchCase: boolean; wholeCell: boolean; regex: boolean }
  | { kind: 'rename'; column: Col; name: string }
  | { kind: 'delete'; columns: Col[] }
  | { kind: 'reorder'; order: Col[] }
  | { kind: 'fill'; column: Col; mode: 'value' | 'above' | 'common'; value: string }
  | { kind: 'split'; column: Col; separator: string; parts: number; keep: boolean };

export type StepKind = Step['kind'];

export const STEP_NAMES: Record<StepKind, string> = {
  trim: 'Trim spaces', dropEmpty: 'Remove empty rows', dedupe: 'Remove duplicate rows', case: 'Change case',
  replace: 'Find and replace', rename: 'Rename a column', delete: 'Delete columns', reorder: 'Reorder columns',
  fill: 'Fill empty cells', split: 'Split a column',
};

export interface StepResult {
  table: Table;
  /** What the step did: "Trimmed 12 cells". */
  effect: string;
  /** Why the step did nothing: a column that no longer exists, a bad pattern. */
  problem?: string;
}

const CASE_NAMES = { upper: 'UPPER CASE', lower: 'lower case', title: 'Title Case', sentence: 'Sentence case' };
const where = (c: Col) => (c ? `in ${c}` : 'in every column');

/** A one-line description of a step, for the list. */
export function describeStep(s: Step): string {
  switch (s.kind) {
    case 'trim': return `Trim spaces ${where(s.column)}${s.collapse ? ', and runs of spaces inside' : ''}`;
    case 'dropEmpty': return 'Remove empty rows';
    case 'dedupe': return s.column ? `Remove rows that repeat a value in ${s.column}` : 'Remove duplicate rows';
    case 'case': return `Change ${s.column} to ${CASE_NAMES[s.to]}`;
    case 'replace': return `Replace “${s.find}” with “${s.replace}” ${where(s.column)}${s.regex ? ' (pattern)' : ''}`;
    case 'rename': return `Rename ${s.column} to ${s.name}`;
    case 'delete': return `Delete ${s.columns.length === 1 ? s.columns[0] : plural(s.columns.length, 'column')}`;
    case 'reorder': return 'Reorder columns';
    case 'fill': return `Fill empty cells ${where(s.column)} with ${s.mode === 'value' ? `“${s.value}”` : s.mode === 'above' ? 'the value above' : 'the most common value'}`;
    case 'split': return `Split ${s.column} at “${s.separator}”`;
  }
}

const cells = (n: number) => plural(n, 'cell');
const rowsN = (n: number) => plural(n, 'row');

/** Indexes of the columns a step works on, or a problem when a named column is gone. */
function targets(t: Table, column: Col): number[] | string {
  if (!column) return t.columns.map((_, i) => i);
  const i = t.columns.indexOf(column);
  return i < 0 ? `There is no column called ${column} at this point.` : [i];
}

/** Applies a function to cells, copying only the rows that change. */
function mapCells(t: Table, cols: number[], f: (v: string) => string): { table: Table; changed: number } {
  let changed = 0;
  const rows = t.rows.map((r) => {
    let copy: string[] | null = null;
    for (const c of cols) {
      const v = r[c] ?? '';
      const nv = f(v);
      if (nv !== v) { copy ??= r.slice(); copy[c] = nv; changed++; }
    }
    return copy ?? r;
  });
  return { table: { columns: t.columns, rows }, changed };
}

export function titleCase(s: string): string {
  // An apostrophe is not a word start: "don't" stays "Don't".
  return s.toLowerCase().replace(/(^|[\s\-/(“"])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase());
}
export function sentenceCase(s: string): string {
  return s.toLowerCase().replace(/(^\s*|[.!?]\s+)(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase());
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Builds the matcher for find and replace, or says what is wrong with the pattern. */
export function replacer(s: Extract<Step, { kind: 'replace' }>): ((v: string) => string) | string {
  if (!s.find) return 'Enter the text to find.';
  let re: RegExp;
  try {
    const source = s.regex ? s.find : escapeRe(s.find);
    re = new RegExp(s.wholeCell ? `^(?:${source})$` : source, s.matchCase ? 'g' : 'gi');
  } catch (e) {
    return `This pattern is not valid: ${(e as Error).message.replace(/^Invalid regular expression: /, '')}`;
  }
  // Plain text replaces literally ($ has no special meaning); a pattern can use $1 for its groups.
  const by = s.regex ? s.replace : s.replace.replace(/\$/g, '$$$$');
  return (v: string) => { re.lastIndex = 0; return re.test(v) ? (re.lastIndex = 0, v.replace(re, by)) : v; };
}

/** Runs one step on a table. Steps never change the table they are given. */
export function applyStep(t: Table, s: Step): StepResult {
  const fail = (problem: string): StepResult => ({ table: t, effect: 'Nothing changed', problem });
  switch (s.kind) {
    case 'trim': {
      const cols = targets(t, s.column);
      if (typeof cols === 'string') return fail(cols);
      const { table, changed } = mapCells(t, cols, (v) => (s.collapse ? v.replace(/\s+/g, ' ').trim() : v.trim()));
      return { table, effect: changed ? `Trimmed ${cells(changed)}` : 'No cell had extra spaces' };
    }
    case 'dropEmpty': {
      const rows = t.rows.filter((r) => r.some((v) => v && v.trim()));
      const n = t.rows.length - rows.length;
      return { table: { columns: t.columns, rows }, effect: n ? `Removed ${rowsN(n)}` : 'No row was empty' };
    }
    case 'dedupe': {
      const cols = targets(t, s.column);
      if (typeof cols === 'string') return fail(cols);
      const seen = new Set<string>();
      const rows = t.rows.filter((r) => {
        const key = s.column ? (r[cols[0]] ?? '') : r.join('\u001f');
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      const n = t.rows.length - rows.length;
      return { table: { columns: t.columns, rows }, effect: n ? `Removed ${rowsN(n)}, keeping the first of each` : 'No row was repeated' };
    }
    case 'case': {
      const cols = targets(t, s.column);
      if (typeof cols === 'string') return fail(cols);
      const f = s.to === 'upper' ? (v: string) => v.toUpperCase() : s.to === 'lower' ? (v: string) => v.toLowerCase() : s.to === 'title' ? titleCase : sentenceCase;
      const { table, changed } = mapCells(t, cols, f);
      return { table, effect: changed ? `Changed ${cells(changed)}` : 'Every cell was already in that case' };
    }
    case 'replace': {
      const cols = targets(t, s.column);
      if (typeof cols === 'string') return fail(cols);
      const f = replacer(s);
      if (typeof f === 'string') return fail(f);
      const { table, changed } = mapCells(t, cols, f);
      return { table, effect: changed ? `Changed ${cells(changed)}` : 'No cell matched' };
    }
    case 'rename': {
      const i = t.columns.indexOf(s.column);
      const name = s.name.replace(/\s+/g, ' ').trim();
      if (i < 0) return fail(`There is no column called ${s.column} at this point.`);
      if (!name) return fail('Enter the new name.');
      if (t.columns.some((c, j) => j !== i && c.toLowerCase() === name.toLowerCase())) return fail(`There is already a column called ${name}.`);
      const columns = t.columns.slice();
      columns[i] = name;
      return { table: { columns, rows: t.rows }, effect: `Renamed ${s.column}` };
    }
    case 'delete': {
      const drop = new Set(s.columns.map((c) => t.columns.indexOf(c)).filter((i) => i >= 0));
      if (!drop.size) return fail('None of those columns exist at this point.');
      if (drop.size >= t.columns.length) return fail('Keep at least one column.');
      const keep = t.columns.map((_, i) => i).filter((i) => !drop.has(i));
      const missing = s.columns.length - drop.size;
      return {
        table: { columns: keep.map((i) => t.columns[i]), rows: t.rows.map((r) => keep.map((i) => r[i] ?? '')) },
        effect: `Deleted ${plural(drop.size, 'column')}${missing ? `; ${missing} no longer existed` : ''}`,
      };
    }
    case 'reorder': {
      const order: number[] = [];
      for (const name of s.order) { const i = t.columns.indexOf(name); if (i >= 0 && !order.includes(i)) order.push(i); }
      t.columns.forEach((_, i) => { if (!order.includes(i)) order.push(i); });
      if (order.every((v, i) => v === i)) return { table: t, effect: 'The order is the same' };
      return { table: { columns: order.map((i) => t.columns[i]), rows: t.rows.map((r) => order.map((i) => r[i] ?? '')) }, effect: 'Moved the columns' };
    }
    case 'fill': {
      const cols = targets(t, s.column);
      if (typeof cols === 'string') return fail(cols);
      let changed = 0;
      const rows = t.rows.slice();
      for (const c of cols) {
        let fillWith = s.value;
        if (s.mode === 'common') {
          const counts = new Map<string, number>();
          let best = '', most = 0;
          for (const r of t.rows) {
            const v = r[c] ?? '';
            if (!v.trim()) continue;
            const n = (counts.get(v) ?? 0) + 1;
            counts.set(v, n);
            if (n > most) { most = n; best = v; }
          }
          if (!most) continue;
          fillWith = best;
        }
        let above = '';
        for (let i = 0; i < rows.length; i++) {
          const v = rows[i][c] ?? '';
          if (v.trim()) { above = v; continue; }
          const nv = s.mode === 'above' ? above : fillWith;
          if (!nv) continue;
          if (rows[i] === t.rows[i]) rows[i] = rows[i].slice();
          rows[i][c] = nv;
          changed++;
        }
      }
      return { table: { columns: t.columns, rows }, effect: changed ? `Filled ${cells(changed)}` : 'No empty cell could be filled' };
    }
    case 'split': {
      const i = t.columns.indexOf(s.column);
      if (i < 0) return fail(`There is no column called ${s.column} at this point.`);
      if (!s.separator) return fail('Enter the separator to split at.');
      const max = Math.max(2, Math.min(10, Math.floor(s.parts) || 2));
      const pieces = (v: string) => {
        const all = v.split(s.separator);
        return (all.length > max ? [...all.slice(0, max - 1), all.slice(max - 1).join(s.separator)] : all).map((p) => p.trim());
      };
      let parts = 1;
      for (const r of t.rows) { const n = Math.min(max, (r[i] ?? '').split(s.separator).length); if (n > parts) parts = n; if (parts === max) break; }
      if (parts < 2) return fail(`No cell in ${s.column} contains “${s.separator}”.`);
      const taken = new Set(t.columns.filter((_, j) => s.keep || j !== i).map((c) => c.toLowerCase()));
      const names: string[] = [];
      for (let k = 1; k <= parts; k++) {
        let name = `${s.column} ${k}`, n = 2;
        while (taken.has(name.toLowerCase())) name = `${s.column} ${k} (${n++})`;
        taken.add(name.toLowerCase());
        names.push(name);
      }
      const columns = [...t.columns.slice(0, s.keep ? i + 1 : i), ...names, ...t.columns.slice(i + 1)];
      let split = 0;
      const rows = t.rows.map((r) => {
        const p = pieces(r[i] ?? '');
        if (p.length > 1) split++;
        const filled = Array.from({ length: parts }, (_, k) => p[k] ?? '');
        return [...r.slice(0, s.keep ? i + 1 : i), ...filled, ...r.slice(i + 1)];
      });
      return { table: { columns, rows }, effect: `Split ${cells(split)} into ${parts} columns` };
    }
  }
}

export interface Run { step: Step; result: StepResult }

/**
 * Runs the steps in order. Earlier results whose steps are unchanged (the same objects, in the same places) are
 * reused, so adding a step at the end or undoing the last one does not redo the work before it. Pass no previous
 * runs when the input table itself changed.
 */
export function runSteps(input: Table, steps: Step[], previous: Run[] = []): Run[] {
  const out: Run[] = [];
  let t = input;
  for (let i = 0; i < steps.length; i++) {
    const prev = previous[i];
    const reuse = prev && prev.step === steps[i] && (i === 0 || previous[i - 1] === out[i - 1]);
    const result = reuse ? prev.result : applyStep(t, steps[i]);
    out.push(reuse ? prev : { step: steps[i], result });
    t = result.table;
  }
  return out;
}

/** The table after all steps. */
export const finalTable = (input: Table, runs: Run[]) => (runs.length ? runs[runs.length - 1].result.table : input);
