import { useId, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { downloadBlob } from '@/lib/download';
import { recordUse } from '@/lib/history';
import {
  checkFields, FIELD_GROUPS, FIELD_TYPES, FORMAT_EXT, formatRows, generateRows, MAX_ROWS, PRESETS, readParam,
  type FieldType, type MockField, type MockFormat, type PresetId,
} from '@/engines/more/lib/data-studio-mock';
import { copyText, Seg, Switch, TextBox, useDebounced, useReady } from '@/engines/more/lib/data-studio-ui';
// Inlined, so these styles load only on the data studio pages.
import css from './data-studio.css?inline';

const PREVIEW = 100;
const FORMATS: [MockFormat, string][] = [['json', 'JSON'], ['csv', 'CSV'], ['sql', 'SQL'], ['ts', 'TypeScript']];
const PRESET_OPTIONS = Object.entries(PRESETS).map(([id, p]) => [id, p.label]) as [PresetId, string][];
const TYPES_BY_GROUP = FIELD_GROUPS.map((g) => [g, (Object.keys(FIELD_TYPES) as FieldType[]).filter((t) => FIELD_TYPES[t].group === g)] as const);

interface Row extends MockField { id: number }

/** A whole-number box that passes on numbers in range and pulls the box back into range when it loses focus. */
function CountBox({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  const id = useId();
  const [text, setText] = useState(String(value));
  const n = Number(text.replace(/,/g, ''));
  const bad = text.trim() === '' || !Number.isInteger(n) || n < 1 || n > MAX_ROWS;
  return (
    <div className="field">
      <label className="field__label" htmlFor={id}>How many rows</label>
      <div className="number">
        <input id={id} type="text" inputMode="numeric" autoComplete="off" value={text} aria-invalid={bad || undefined} aria-describedby={bad ? `${id}-e` : undefined}
          onChange={(e) => { const t = e.target.value; setText(t); const v = Number(t.replace(/,/g, '')); if (Number.isInteger(v) && v >= 1 && v <= MAX_ROWS) onChange(v); }}
          onBlur={() => { const v = Math.max(1, Math.min(MAX_ROWS, Number.isFinite(n) ? Math.round(n) : value)); setText(String(v)); onChange(v); }} />
      </div>
      {bad ? <p className="field__error" id={`${id}-e`}>Enter 1 to {MAX_ROWS.toLocaleString('en-US')}</p> : null}
    </div>
  );
}

function FieldRow({ f, i, count, onChange, onMove, onRemove }: { f: Row; i: number; count: number; onChange: (patch: Partial<MockField>) => void; onMove: (dir: -1 | 1) => void; onRemove: () => void }) {
  const typeId = useId();
  const info = FIELD_TYPES[f.type];
  const problem = info.param ? readParam(f) : null;
  const label = f.name.trim() || `field ${i + 1}`;
  return (
    <li className="ds-field">
      <TextBox label="Name" value={f.name} onChange={(v) => onChange({ name: v })} mono invalid={!f.name.trim()} className="ds-field__name" />
      <div className="field ds-field__type">
        <label className="field__label" htmlFor={typeId}>Type</label>
        <select id={typeId} className="select" value={f.type} onChange={(e) => { const t = e.target.value as FieldType; onChange({ type: t, param: FIELD_TYPES[t].param?.value ?? '' }); }}>
          {TYPES_BY_GROUP.map(([g, types]) => (
            <optgroup key={g} label={g}>{types.map((t) => <option key={t} value={t}>{FIELD_TYPES[t].label}</option>)}</optgroup>
          ))}
        </select>
      </div>
      <div className="ds-field__moves">
        <IconButton size="sm" icon="arrow-up" label={`Move ${label} up`} disabled={i === 0} onClick={() => onMove(-1)} />
        <IconButton size="sm" icon="arrow-down" label={`Move ${label} down`} disabled={i === count - 1} onClick={() => onMove(1)} />
        <IconButton size="sm" icon="trash" label={`Remove ${label}`} onClick={onRemove} />
      </div>
      {info.param ? (
        <div className="ds-field__param">
          <TextBox label={info.param.label} value={f.param} onChange={(v) => onChange({ param: v })} placeholder={info.param.placeholder} mono invalid={typeof problem === 'string'} />
          {typeof problem === 'string' ? <p className="field__error">{problem}</p> : null}
        </div>
      ) : null}
    </li>
  );
}

/** A random seed for the "New seed" button. */
function freshSeed(): string {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return String(a[0] % 1_000_000).padStart(6, '0');
}

export default function MockDataGenerator({ slug, name }: { slug: string; name: string }) {
  const nextId = useRef(1);
  const ready = useReady();
  const withIds = (fields: MockField[]): Row[] => fields.map((f) => ({ ...f, id: nextId.current++ }));
  const [preset, setPreset] = useState<PresetId>('users');
  const [fields, setFields] = useState<Row[]>(() => withIds(PRESETS.users.fields));
  const [table, setTable] = useState(PRESETS.users.table);
  const [count, setCount] = useState(100);
  const [seed, setSeed] = useState('2026');
  const [format, setFormat] = useState<MockFormat>('json');
  const [create, setCreate] = useState(true);
  const [copied, setCopied] = useState<'ok' | 'failed' | null>(null);
  const recorded = useRef(false);

  const choosePreset = (id: PresetId) => { setPreset(id); setFields(withIds(PRESETS[id].fields)); setTable(PRESETS[id].table); };
  const change = (id: number, patch: Partial<MockField>) => setFields((list) => list.map((f) => (f.id === id ? { ...f, ...patch } : f)));
  const move = (i: number, dir: -1 | 1) => setFields((list) => {
    const j = i + dir;
    if (j < 0 || j >= list.length) return list;
    const next = list.slice();
    [next[i], next[j]] = [next[j], next[i]];
    return next;
  });

  const settled = useDebounced({ fields, count, seed, format, table, create }, 150);
  const problems = useMemo(() => checkFields(settled.fields), [settled.fields]);
  const preview = useMemo(() => {
    if (problems.length) return '';
    const rows = generateRows(settled.fields, Math.min(settled.count, PREVIEW), settled.seed);
    return formatRows(settled.format, settled.fields, rows, settled.table, settled.create);
  }, [settled, problems]);

  const full = () => formatRows(format, fields, generateRows(fields, count, seed), table, create);
  const used = () => { if (!recorded.current) { recorded.current = true; recordUse(slug, 0); } };
  const fileName = `${(table.trim() || 'mock-data').replace(/[^\w.-]+/g, '-')}.${FORMAT_EXT[format]}`;
  const mime = { json: 'application/json', csv: 'text/csv', sql: 'application/sql', ts: 'text/typescript' }[format];
  const canSave = !problems.length && !checkFields(fields).length;

  return (
    <div className="ds" role="region" aria-label={name} data-ready={ready || undefined}>
      <style>{css}</style>
      <div className="ds-mock">
        <section className="ds-card" aria-labelledby="ds-fields-title">
          <Seg label="Start from" value={preset} onChange={choosePreset} options={PRESET_OPTIONS} className="ds-kinds" />
          <div className="ds-card__head">
            <h2 className="ds-card__title" id="ds-fields-title">Fields</h2>
            <Button size="sm" variant="ghost" icon="plus" onClick={() => setFields((l) => [...l, { id: nextId.current++, name: `field_${l.length + 1}`, type: 'word', param: '' }])}>Add field</Button>
          </div>
          <ol className="ds-fields">
            {fields.map((f, i) => (
              <FieldRow key={f.id} f={f} i={i} count={fields.length} onChange={(p) => change(f.id, p)} onMove={(d) => move(i, d)} onRemove={() => setFields((l) => l.filter((x) => x.id !== f.id))} />
            ))}
          </ol>
          {!fields.length ? <p className="ds-steps__empty">No fields. Add one, or start from a preset.</p> : null}
        </section>

        <section className="ds-card" aria-labelledby="ds-output-title">
          <h2 className="ds-card__title" id="ds-output-title">Output</h2>
          <div className="ds-settings">
            <Seg label="Format" value={format} onChange={setFormat} options={FORMATS} className="ds-settings__wide" />
            <CountBox value={count} onChange={setCount} />
            <div className="ds-seed">
              <TextBox label="Seed" value={seed} onChange={setSeed} mono />
              <IconButton icon="refresh" variant="secondary" label="New seed" onClick={() => setSeed(freshSeed())} />
            </div>
            {format === 'sql' || format === 'ts' ? <TextBox label={format === 'sql' ? 'Table name' : 'Array name'} value={table} onChange={setTable} mono /> : null}
            {format === 'sql' ? <div className="field"><span className="field__label" aria-hidden="true">&nbsp;</span><Switch label="Start with CREATE TABLE" on={create} onChange={setCreate} /></div> : null}
          </div>
          {problems.length ? (
            <ul className="ds-problems" role="alert">{problems.map((p) => <li key={p} className="ds-error">{p}</li>)}</ul>
          ) : null}
          <label className="lc-sr" htmlFor="ds-mock-output">Generated data</label>
          <textarea id="ds-mock-output" className="textarea ds-output" readOnly spellCheck={false} value={preview} wrap="off" />
          <div className="ds-output-actions">
            <Button variant="primary" icon="download" disabled={!canSave} onClick={() => { used(); downloadBlob(new Blob([full()], { type: mime }), fileName); }}>Download</Button>
            <Button variant="secondary" icon="copy" disabled={!canSave} onClick={async () => {
              used();
              const ok = await copyText(full());
              setCopied(ok ? 'ok' : 'failed');
              setTimeout(() => setCopied(null), 1600);
            }}>{copied === 'ok' ? 'Copied' : 'Copy all'}</Button>
            <p className="ds-muted" aria-live="polite">
              {copied === 'failed' ? 'This browser did not allow copying. Use Download instead.' : count > PREVIEW ? `Showing the first ${PREVIEW} of ${count.toLocaleString('en-US')} rows. Copy and Download include them all.` : ''}
            </p>
          </div>
          <p className="ds-muted">The data is made up. Email addresses, phone numbers, web addresses and IP numbers use ranges kept for examples, so none of them reach a real person or site. It is not random enough for passwords or keys.</p>
        </section>
      </div>
    </div>
  );
}
