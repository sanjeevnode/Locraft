import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { Workbench } from '@/components/custom/shared';
import { formatBytes } from '@/lib/format';
import { fmtNum, plural, type Table } from '@/engines/more/lib/data-studio';
import { describeStep, finalTable, runSteps, STEP_NAMES, type Run, type Step, type StepKind } from '@/engines/more/lib/data-studio-clean';
import { CSV_ACCEPT, CSV_TYPES, CsvNotes, CsvProgress, CsvStart, HeaderSwitch, saveTable, Seg, Select, Switch, TextBox, tableSize, useCsvSource, useReady } from '@/engines/more/lib/data-studio-ui';
import { messySample } from '@/engines/more/lib/data-studio-samples';
// Inlined, so these styles load only on the data studio pages.
import css from './data-studio.css?inline';

const PREVIEW = 100;
const KIND_ORDER: StepKind[] = ['trim', 'dropEmpty', 'dedupe', 'case', 'replace', 'fill', 'rename', 'delete', 'reorder', 'split'];
const EVERY = '';

/** The settings for the next step. Kept for every kind, so switching back and forth keeps what was typed. */
interface Draft {
  kind: StepKind;
  column: string;
  collapse: boolean;
  to: 'upper' | 'lower' | 'title' | 'sentence';
  find: string; replace: string; matchCase: boolean; wholeCell: boolean; regex: boolean;
  name: string;
  drop: string[];
  order: string[];
  mode: 'value' | 'above' | 'common'; value: string;
  separator: string; parts: string; keep: boolean;
}
const START: Draft = {
  kind: 'trim', column: EVERY, collapse: true, to: 'title', find: '', replace: '', matchCase: false, wholeCell: false, regex: false,
  name: '', drop: [], order: [], mode: 'value', value: '', separator: ' ', parts: '2', keep: false,
};
/** Kinds that need one column (not "every column"). */
const ONE_COLUMN: StepKind[] = ['rename', 'split'];

/** The step a draft describes, or why it cannot be added yet. */
function stepOf(d: Draft, columns: string[]): Step | string {
  const col = d.column && columns.includes(d.column) ? d.column : ONE_COLUMN.includes(d.kind) ? columns[0] : EVERY;
  switch (d.kind) {
    case 'trim': return { kind: 'trim', column: col, collapse: d.collapse };
    case 'dropEmpty': return { kind: 'dropEmpty' };
    case 'dedupe': return { kind: 'dedupe', column: col };
    case 'case': return { kind: 'case', column: col, to: d.to };
    case 'replace': return d.find ? { kind: 'replace', column: col, find: d.find, replace: d.replace, matchCase: d.matchCase, wholeCell: d.wholeCell, regex: d.regex } : 'Enter the text to find.';
    case 'rename': {
      const name = d.name.trim();
      if (!name) return 'Enter the new name.';
      if (columns.some((c) => c !== col && c.toLowerCase() === name.toLowerCase())) return `There is already a column called ${name}.`;
      return { kind: 'rename', column: col, name };
    }
    case 'delete': {
      const drop = d.drop.filter((c) => columns.includes(c));
      if (!drop.length) return 'Choose the columns to delete.';
      if (drop.length >= columns.length) return 'Keep at least one column.';
      return { kind: 'delete', columns: drop };
    }
    case 'reorder': {
      const order = d.order.filter((c) => columns.includes(c));
      return order.length === columns.length && order.some((c, i) => c !== columns[i]) ? { kind: 'reorder', order } : 'Move a column first.';
    }
    case 'fill': return d.mode === 'value' && !d.value ? 'Enter the value to fill in.' : { kind: 'fill', column: col, mode: d.mode, value: d.value };
    case 'split': return d.separator ? { kind: 'split', column: col, separator: d.separator, parts: Number(d.parts), keep: d.keep } : 'Enter the separator to split at.';
  }
}

function StepForm({ columns, onAdd }: { columns: string[]; onAdd: (s: Step) => void }) {
  const [d, setD] = useState<Draft>(START);
  const set = (patch: Partial<Draft>) => setD((cur) => ({ ...cur, ...patch }));
  // Keep the order list in step with the columns as they are now.
  const order = d.order.length === columns.length && d.order.every((c) => columns.includes(c)) ? d.order : columns;
  const step = stepOf({ ...d, order }, columns);
  const colOptions = (every: string | null): [string, string][] => [...(every ? [[EVERY, every] as [string, string]] : []), ...columns.map((c) => [c, c] as [string, string])];
  const colValue = d.column && columns.includes(d.column) ? d.column : ONE_COLUMN.includes(d.kind) ? columns[0] : EVERY;
  const move = (i: number, dir: -1 | 1) => {
    const next = order.slice();
    const j = i + dir;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j], next[i]];
    set({ order: next });
  };
  const add = () => {
    if (typeof step === 'string') return;
    onAdd(step);
    // Clear what belongs to one use only.
    set({ find: '', replace: '', name: '', drop: [], order: [], value: '' });
  };

  return (
    <form className="ds-form" aria-label="New step" onSubmit={(e) => { e.preventDefault(); add(); }}>
      <Select label="Next step" value={d.kind} onChange={(v) => set({ kind: v as StepKind })} options={KIND_ORDER.map((k) => [k, STEP_NAMES[k]])} />
      {d.kind === 'trim' ? (
        <>
          <Select label="Column" value={colValue} onChange={(v) => set({ column: v })} options={colOptions('Every column')} />
          <Switch label="Also turn runs of spaces inside into one" on={d.collapse} onChange={(on) => set({ collapse: on })} />
        </>
      ) : null}
      {d.kind === 'dropEmpty' ? <p className="ds-muted">Removes rows where every cell is empty or only spaces.</p> : null}
      {d.kind === 'dedupe' ? (
        <>
          <Select label="Rows count as repeats when" value={colValue} onChange={(v) => set({ column: v })}
            options={[[EVERY, 'Every cell is the same'], ...columns.map((c) => [c, `${c} is the same`] as [string, string])]} />
          <p className="ds-muted">The first row of each set is kept. Spaces and case count, so trim and change case first if needed.</p>
        </>
      ) : null}
      {d.kind === 'case' ? (
        <div className="ds-form__row">
          <Select label="Column" value={colValue} onChange={(v) => set({ column: v })} options={colOptions('Every column')} />
          <Select label="Change to" value={d.to} onChange={(v) => set({ to: v as Draft['to'] })} options={[['title', 'Title Case'], ['sentence', 'Sentence case'], ['upper', 'UPPER CASE'], ['lower', 'lower case']]} />
        </div>
      ) : null}
      {d.kind === 'replace' ? (
        <>
          <Select label="Column" value={colValue} onChange={(v) => set({ column: v })} options={colOptions('Every column')} />
          <div className="ds-form__row">
            <TextBox label="Find" value={d.find} onChange={(v) => set({ find: v })} mono />
            <TextBox label="Replace with" value={d.replace} onChange={(v) => set({ replace: v })} mono placeholder="Nothing" />
          </div>
          <Switch label="Match case" on={d.matchCase} onChange={(on) => set({ matchCase: on })} />
          <Switch label="Whole cell only" on={d.wholeCell} onChange={(on) => set({ wholeCell: on })} />
          <Switch label="Use a pattern (regular expression)" on={d.regex} onChange={(on) => set({ regex: on })} />
          {d.regex ? <p className="ds-muted">Write $1 in the replacement to use the first group in brackets.</p> : null}
        </>
      ) : null}
      {d.kind === 'rename' ? (
        <div className="ds-form__row">
          <Select label="Column" value={colValue} onChange={(v) => set({ column: v })} options={colOptions(null)} />
          <TextBox label="New name" value={d.name} onChange={(v) => set({ name: v })} />
        </div>
      ) : null}
      {d.kind === 'delete' ? (
        <fieldset className="ds-fieldset">
          <legend>Columns to delete</legend>
          <div className="ds-checks">
            {columns.map((c) => (
              <label key={c} className="ds-check">
                <input type="checkbox" checked={d.drop.includes(c)} onChange={() => set({ drop: d.drop.includes(c) ? d.drop.filter((x) => x !== c) : [...d.drop, c] })} />
                <span title={c}>{c}</span>
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}
      {d.kind === 'reorder' ? (
        <fieldset className="ds-fieldset">
          <legend>New order</legend>
          <ol className="ds-order">
            {order.map((c, i) => (
              <li key={c}>
                <span className="ds-order__name" title={c}>{c}</span>
                <IconButton size="sm" icon="arrow-up" label={`Move ${c} up`} disabled={i === 0} onClick={() => move(i, -1)} />
                <IconButton size="sm" icon="arrow-down" label={`Move ${c} down`} disabled={i === order.length - 1} onClick={() => move(i, 1)} />
              </li>
            ))}
          </ol>
        </fieldset>
      ) : null}
      {d.kind === 'fill' ? (
        <>
          <Select label="Column" value={colValue} onChange={(v) => set({ column: v })} options={colOptions('Every column')} />
          <Select label="Fill with" value={d.mode} onChange={(v) => set({ mode: v as Draft['mode'] })} options={[['value', 'A value'], ['above', 'The value above'], ['common', 'The most common value']]} />
          {d.mode === 'value' ? <TextBox label="Value" value={d.value} onChange={(v) => set({ value: v })} placeholder="For example: Unknown" /> : null}
        </>
      ) : null}
      {d.kind === 'split' ? (
        <>
          <Select label="Column" value={colValue} onChange={(v) => set({ column: v })} options={colOptions(null)} />
          <div className="ds-form__row">
            <Select label="Split at" value={[' ', ',', ';', '-', '/', '|', '@'].includes(d.separator) ? d.separator : 'other'} onChange={(v) => set({ separator: v === 'other' ? '' : v })}
              options={[[' ', 'Space'], [',', 'Comma'], [';', 'Semicolon'], ['-', 'Hyphen'], ['/', 'Slash'], ['|', 'Pipe'], ['@', '@'], ['other', 'Other…']]} />
            <Select label="Into at most" value={d.parts} onChange={(v) => set({ parts: v })} options={['2', '3', '4', '5', '6'].map((n) => [n, `${n} columns`])} />
          </div>
          {![' ', ',', ';', '-', '/', '|', '@'].includes(d.separator) ? <TextBox label="Separator" value={d.separator} onChange={(v) => set({ separator: v })} mono /> : null}
          <Switch label="Keep the original column" on={d.keep} onChange={(on) => set({ keep: on })} />
          <p className="ds-muted">Anything past the last split stays together in the last column.</p>
        </>
      ) : null}
      <div className="ds-form__actions">
        <Button type="submit" variant="secondary" icon="plus" disabled={typeof step === 'string'}>Add step</Button>
      </div>
      {typeof step === 'string' && d.kind !== 'reorder' ? <p className="ds-muted" aria-live="polite">{step}</p> : null}
    </form>
  );
}

function Preview({ table, label }: { table: Table; label: string }) {
  const rows = table.rows.slice(0, PREVIEW);
  return (
    <div className="ds-table-wrap" tabIndex={0} role="region" aria-label={label}>
      <table className="ds-table ds-table--pre">
        <thead>
          <tr><th scope="col" className="ds-rownum">#</th>{table.columns.map((c) => <th key={c} scope="col">{c}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              <td className="ds-rownum">{i + 1}</td>
              {table.columns.map((c, j) => {
                const v = r[j] ?? '';
                return <td key={c} className={v ? undefined : 'is-empty'} title={v.length > 40 ? v : undefined}>{v}</td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function CsvCleaner({ slug, name }: { slug: string; name: string }) {
  const src = useCsvSource(slug);
  const ready = useReady();
  const { table } = src;
  const [steps, setSteps] = useState<Step[]>([]);
  const runsRef = useRef<{ input: Table | null; runs: Run[] }>({ input: null, runs: [] });

  // A new file starts with no steps. Turning the header row on or off keeps them.
  useEffect(() => { setSteps([]); }, [src.file]);

  const runs = useMemo(() => {
    if (!table) return [];
    const prev = runsRef.current.input === table ? runsRef.current.runs : [];
    const out = runSteps(table, steps, prev);
    runsRef.current = { input: table, runs: out };
    return out;
  }, [table, steps]);
  const result = table ? finalTable(table, runs) : null;

  const download = () => { if (result) saveTable(src, result.columns, result.rows, 'cleaned'); };

  return (
    <div className="ds" data-ready={ready || undefined}>
      <style>{css}</style>
      <Workbench
        label={name}
        file={src.file}
        onFile={src.open}
        accept={CSV_ACCEPT}
        acceptTypes={CSV_TYPES}
        dropTitle="Drop a CSV file here"
        dropHint="Add cleaning steps, check the preview, then download the clean file."
        meta={table && src.file ? `${tableSize(table)}, ${formatBytes(src.file.size)}` : undefined}
        download={table ? { onClick: download, disabled: !result } : undefined}
        subbar={table ? <div className="ds-bar"><HeaderSwitch source={src} /></div> : undefined}
        below={!src.file ? <CsvStart source={src} sample={messySample} sampleName="contacts-example.csv" /> : null}
      >
        {src.progress !== null || !table || !result ? <CsvProgress source={src} /> : (
          <div className="ds-stack">
            <CsvNotes source={src} />
            <div className="ds-side">
              <section className="ds-card" aria-labelledby="ds-steps-title">
                <div className="ds-card__head">
                  <h2 className="ds-card__title" id="ds-steps-title">Steps</h2>
                  {steps.length ? <Button size="sm" variant="ghost" icon="refresh" onClick={() => setSteps([])}>Start over</Button> : null}
                </div>
                {runs.length ? (
                  <ol className="ds-steps">
                    {runs.map((r, i) => (
                      <li key={i} className={['ds-step', r.result.problem ? 'ds-step--problem' : ''].join(' ')}>
                        <span className="ds-step__text">
                          <span className="ds-step__what">{describeStep(r.step)}</span>
                          <span className="ds-step__effect">{r.result.problem ?? r.result.effect}</span>
                        </span>
                        <IconButton size="sm" icon="undo" label={`Undo step ${i + 1}: ${describeStep(r.step)}`} onClick={() => setSteps((s) => s.filter((_, j) => j !== i))} />
                      </li>
                    ))}
                  </ol>
                ) : <p className="ds-steps__empty">No steps yet. Steps run in order, from the top.</p>}
                <StepForm columns={result.columns} onAdd={(s) => setSteps((cur) => [...cur, s])} />
              </section>
              <section className="ds-card" aria-labelledby="ds-preview-title">
                <div className="ds-card__head">
                  <h2 className="ds-card__title" id="ds-preview-title">Preview</h2>
                  <p className="ds-muted" role="status">
                    {plural(result.rows.length, 'row')}{result.rows.length !== table.rows.length ? ` (was ${fmtNum(table.rows.length, 0)})` : ''}
                    {', '}{plural(result.columns.length, 'column')}{result.columns.length !== table.columns.length ? ` (was ${fmtNum(table.columns.length, 0)})` : ''}
                  </p>
                </div>
                <Preview table={result} label="Preview of the cleaned rows" />
                <p className="ds-muted">
                  {result.rows.length > PREVIEW ? `Showing the first ${PREVIEW} rows. ` : ''}The download includes every row. Empty cells are marked “empty” here only.
                </p>
              </section>
            </div>
          </div>
        )}
      </Workbench>
    </div>
  );
}
