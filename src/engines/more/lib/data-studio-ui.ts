// Batch data-studio: interface pieces shared by the hands-on CSV tools. Opening a CSV (drop, choose, paste or an
// example), the header-row switch, a progress line and notes. Written with createElement because batch helpers
// live in .ts files; the tools themselves are .tsx files in src/components/custom/more/.
import { createElement as h, useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { downloadBlob } from '@/lib/download';
import { recordUse } from '@/lib/history';
import { useHandoff } from '@/lib/handoff';
import { CsvError, detectHeader, inferKinds, outName, plural, readCsv, toCsv, toTable, type ColumnKind, type CsvRaw, type Table } from './data-studio';

export const CSV_ACCEPT = 'CSV · TSV · TXT';
export const CSV_TYPES = '.csv,.tsv,.txt,.tab,text/csv,text/tab-separated-values,text/plain';

export interface CsvSource {
  /** What is open: a chosen file, or pasted text as a file called pasted.csv. */
  file: File | null;
  raw: CsvRaw | null;
  /** True when the first row holds the column names. */
  header: boolean;
  table: Table | null;
  kinds: ColumnKind[];
  /** 0 to 1 while the file is read; null otherwise. */
  progress: number | null;
  error: string | null;
  open: (file: File | null) => void;
  openText: (text: string, name?: string) => void;
  setHeader: (on: boolean) => void;
}

/**
 * Opens a CSV and keeps the parsed table. A file handed over from another page opens by itself. One use is
 * counted the first time a file opens.
 */
export function useCsvSource(slug: string): CsvSource {
  const [file, setFile] = useState<File | null>(null);
  const [raw, setRaw] = useState<CsvRaw | null>(null);
  const [header, setHeaderState] = useState(true);
  const [table, setTable] = useState<Table | null>(null);
  const [kinds, setKinds] = useState<ColumnKind[]>([]);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);
  const recorded = useRef(false);

  const open = useCallback((f: File | null) => {
    const id = ++seq.current;
    setFile(f); setRaw(null); setTable(null); setKinds([]); setError(null);
    if (!f) { setProgress(null); return; }
    setProgress(0);
    let last = 0;
    readCsv(f, (p) => { if (id === seq.current && p - last >= 0.02) { last = p; setProgress(p); } })
      .then((r) => {
        if (id !== seq.current) return;
        const head = detectHeader(r.rows);
        const t = toTable(r, head);
        setRaw(r); setHeaderState(head); setTable(t); setKinds(inferKinds(t)); setProgress(null);
        if (!recorded.current) { recorded.current = true; recordUse(slug, 1); }
      })
      .catch((e: unknown) => {
        if (id !== seq.current) return;
        setFile(null); setProgress(null);
        setError(e instanceof CsvError ? e.message : `This file could not be read as CSV. ${e instanceof Error ? e.message : ''}`.trim());
      });
  }, [slug]);

  const openText = useCallback((text: string, name = 'pasted.csv') => {
    if (!text.trim()) { setError('There is nothing to read. Paste some CSV first.'); return; }
    open(new File([text], name, { type: 'text/csv' }));
  }, [open]);

  const setHeader = useCallback((on: boolean) => {
    if (!raw) return;
    const t = toTable(raw, on);
    setHeaderState(on); setTable(t); setKinds(inferKinds(t));
  }, [raw]);

  useHandoff((files) => { if (files[0]) open(files[0]); });

  return { file, raw, header, table, kinds, progress, error, open, openText, setHeader };
}

/** "1,204 rows, 9 columns". */
export const tableSize = (t: Table) => `${plural(t.rows.length, 'row')}, ${plural(t.columns.length, 'column')}`;

/**
 * Under the drop area: why the last file could not be opened, a box to paste CSV text into, and an example.
 */
export function CsvStart(p: { source: CsvSource; sample: () => string; sampleName: string }): ReactNode {
  const id = useId();
  const [text, setText] = useState('');
  const box = useRef<HTMLTextAreaElement>(null);
  // Text pasted before the page's script started is already in the box: take it.
  useEffect(() => { const v = box.current?.value; if (v) setText(v); }, []);
  return h('div', { className: 'ds-start' },
    p.source.error ? h(Alert, { tone: 'danger', title: 'Could not open this file' }, p.source.error) : null,
    h('div', { className: 'ds-paste' },
      h('label', { className: 'field__label', htmlFor: id }, 'Or paste CSV text'),
      h('textarea', {
        id, ref: box, className: 'textfield textfield--area textfield--mono ds-paste__box', rows: 4, spellCheck: false, value: text,
        placeholder: 'name,city,score\nAda,London,92',
        onChange: (e: { target: { value: string } }) => setText(e.target.value),
      }),
      h('div', { className: 'ds-paste__actions' },
        h(Button, { variant: 'secondary', size: 'sm', disabled: !text.trim(), onClick: () => p.source.openText(text) }, 'Open pasted text'),
        h(Button, { variant: 'ghost', size: 'sm', onClick: () => p.source.openText(p.sample(), p.sampleName) }, 'Try an example'),
      ),
    ),
  );
}

/** While a file is being read: how far it got. */
export function CsvProgress(p: { source: CsvSource }): ReactNode {
  const done = Math.round((p.source.progress ?? 0) * 100);
  return h('div', { className: 'ds-progress', role: 'status' },
    h('p', { className: 'ds-progress__text' }, `Reading ${p.source.file?.name ?? 'the file'}… ${done}%`),
    h('div', { className: 'ds-progress__bar', 'aria-hidden': true }, h('span', { style: { width: `${done}%` } })),
  );
}

/** A labelled on/off switch. */
export function Switch(p: { label: string; on: boolean; onChange: (on: boolean) => void; hint?: string }): ReactNode {
  const id = useId();
  return h('div', { className: 'ds-switch' },
    h('button', { type: 'button', role: 'switch', className: 'switch', 'aria-checked': p.on, 'aria-labelledby': id, onClick: () => p.onChange(!p.on) }),
    h('span', { id, className: 'ds-switch__label' }, p.label),
  );
}

/** The header-row switch, with the separator the file used. */
export function HeaderSwitch(p: { source: CsvSource }): ReactNode {
  return h(Switch, { label: 'First row is the header', on: p.source.header, onChange: p.source.setHeader });
}

/** Notes from reading the file (encoding, padded rows, an unclosed quote). */
export function CsvNotes(p: { source: CsvSource; extra?: string[] }): ReactNode {
  const notes = [...(p.source.raw?.notes ?? []), ...(p.extra ?? [])];
  if (!notes.length) return null;
  return h('div', { className: 'ds-notes' }, notes.map((n) => h('p', { key: n, className: 'ds-note' }, n)));
}

/** A labelled select of the table's columns (or other choices). */
export function Select(p: { label: string; value: string; onChange: (v: string) => void; options: [string, string][]; className?: string; hideLabel?: boolean }): ReactNode {
  const id = useId();
  return h('div', { className: ['field', p.className].filter(Boolean).join(' ') },
    h('label', { className: p.hideLabel ? 'lc-sr' : 'field__label', htmlFor: id }, p.label),
    h('select', { id, className: 'select', value: p.value, onChange: (e: { target: { value: string } }) => p.onChange(e.target.value) },
      p.options.map(([v, label]) => h('option', { key: v, value: v }, label))),
  );
}

/** A labelled text box. */
export function TextBox(p: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; className?: string; mono?: boolean; hideLabel?: boolean; type?: string; invalid?: boolean }): ReactNode {
  const id = useId();
  return h('div', { className: ['field', p.className].filter(Boolean).join(' ') },
    h('label', { className: p.hideLabel ? 'lc-sr' : 'field__label', htmlFor: id }, p.label),
    h('input', {
      id, className: p.mono ? 'textfield textfield--mono' : 'textfield', type: p.type ?? 'text', value: p.value, placeholder: p.placeholder,
      spellCheck: false, autoComplete: 'off', 'aria-invalid': p.invalid || undefined,
      onChange: (e: { target: { value: string } }) => p.onChange(e.target.value),
    }),
  );
}

/** A segmented choice that works like a radio group: arrow keys move the choice. */
export function Seg<T extends string>(p: { label: string; value: T; onChange: (v: T) => void; options: [T, string][]; className?: string }): ReactNode {
  const id = useId();
  return h('div', { className: ['field', p.className].filter(Boolean).join(' ') },
    h('span', { className: 'field__label', id }, p.label),
    h('div', {
      className: 'seg', role: 'radiogroup', 'aria-labelledby': id,
      onKeyDown: (e: { key: string; preventDefault: () => void; currentTarget: HTMLElement }) => {
        const dir = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
        if (!dir) return;
        e.preventDefault();
        const i = Math.max(0, p.options.findIndex(([v]) => v === p.value));
        const next = (i + dir + p.options.length) % p.options.length;
        p.onChange(p.options[next][0]);
        (e.currentTarget.children[next] as HTMLElement | undefined)?.focus();
      },
    }, p.options.map(([v, label]) => h('button', {
      key: v, type: 'button', role: 'radio', 'aria-checked': p.value === v, tabIndex: p.value === v ? 0 : -1,
      className: p.value === v ? 'on' : undefined, onClick: () => p.onChange(v),
    }, label))),
  );
}

/**
 * Saves rows as a file in the same shape as the one opened: the same separator (a tab-separated file stays .tsv),
 * named after it with a suffix, such as sales-cleaned.csv.
 */
export function saveTable(source: CsvSource, columns: string[], rows: ArrayLike<string[]>, suffix: string) {
  const d = source.raw?.delimiter ?? ',';
  const delimiter = [',', ';', '\t', '|'].includes(d) ? d : ',';
  const text = toCsv(columns, rows, delimiter);
  const name = outName(source.file?.name ?? 'data.csv', suffix, delimiter === '\t' ? 'tsv' : 'csv');
  downloadBlob(new Blob([text], { type: delimiter === '\t' ? 'text/tab-separated-values' : 'text/csv' }), name);
}

/** Copies text, reporting whether the browser allowed it. */
export async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

/** The inner width of an element, kept up to date. Pass the first item as the element's ref. */
export function useWidth<T extends HTMLElement>(): [(el: T | null) => void, number] {
  const [el, setEl] = useState<T | null>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!el) return;
    setWidth(Math.round(el.clientWidth));
    const ro = new ResizeObserver(([e]) => setWidth(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return [setEl, width];
}

/**
 * False in the HTML sent from the server, true once the page's script runs. The tools put it on their root as
 * data-ready, so the browser tests can wait for it before they type or click.
 */
export function useReady(): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  return ready;
}

/** A value that follows another after it has stopped changing for `ms`. */
export function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}
