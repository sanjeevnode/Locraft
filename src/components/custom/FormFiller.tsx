import { useEffect, useRef, useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { ACCEPT } from '@/engines/kit';
import { messageFor } from '@/engines/errors';
import type { FormFieldInfo } from '@/engines/pdfedit';
import { downloadBlob } from '@/lib/download';
import { recordUse } from '@/lib/history';
import { countRun } from '@/lib/stats';
import { useHandoff } from '@/lib/handoff';
import { baseName, formatBytes } from '@/lib/format';
import { FileName, Workbench } from './shared';
import { ContinueWith } from '@/components/tool/ContinueWith';

export default function FormFiller({ slug, name }: { slug: string; name: string }) {
  const [file, setFile] = useState<File | null>(null);
  useHandoff((files) => setFile(files[0] ?? null));
  const [fields, setFields] = useState<FormFieldInfo[] | null>(null);
  const [values, setValues] = useState<Record<string, string | boolean>>({});
  const [flatten, setFlatten] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Blob | null>(null);
  const belowRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setFields(null); setValues({}); setResult(null); setError(null);
    if (!file) return;
    let alive = true;
    import('@/engines/pdfedit').then(({ readForm }) => readForm(file)).then((list) => {
      if (!alive) return;
      setFields(list);
      setValues(Object.fromEntries(list.map((f) => [f.name, f.value])));
    }).catch((e) => alive && setError(messageFor(e).message));
    return () => { alive = false; };
  }, [file]);
  useEffect(() => { setResult(null); }, [values, flatten]);
  // A failed save is reported under the form: bring it into view, the button that started it may be far above.
  useEffect(() => { if (error && fields) belowRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [error, fields]);

  const outName = file ? `${baseName(file.name)}-filled.pdf` : 'filled.pdf';

  /** Fills the form and saves it in one step (the filled copy is kept, so a second click saves it again as is). */
  async function download() {
    if (!file) return;
    if (result) { downloadBlob(result, outName); return; }
    setBusy(true); setError(null);
    try {
      const blob = await (await import('@/engines/pdfedit')).fillForm(file, values, flatten);
      setResult(blob); recordUse(slug, 1);
      downloadBlob(blob, outName);
    } catch (e) { setError(messageFor(e).message); countRun(slug, 0, 1); }
    setBusy(false);
  }

  const set = (n: string, v: string | boolean) => setValues((cur) => ({ ...cur, [n]: v }));

  // Fields in document order, grouped by the page they sit on.
  const groups: { page: number; items: FormFieldInfo[] }[] = [];
  for (const f of fields ?? []) {
    const last = groups[groups.length - 1];
    if (last && last.page === f.page) last.items.push(f); else groups.push({ page: f.page, items: [f] });
  }
  const pages = new Set(groups.map((g) => g.page)).size;

  function control(f: FormFieldInfo) {
    const id = `ff-${f.name}`;
    const v = values[f.name];
    if (f.kind === 'checkbox') return (
      <label className="ffill__check" htmlFor={id}>
        <input id={id} type="checkbox" className="checkbox" checked={Boolean(v)} disabled={f.readOnly} onChange={(e) => set(f.name, e.target.checked)} />
        <span>{f.label}</span>
      </label>
    );
    if (f.kind === 'radio') return (
      <fieldset className="ffill__field">
        <legend className="field__label">{f.label}</legend>
        <div className="radios">{f.options.map((opt) => <label key={opt} className="radio"><input type="radio" name={id} checked={v === opt} disabled={f.readOnly} onChange={() => set(f.name, opt)} />{opt}</label>)}</div>
      </fieldset>
    );
    if (f.kind === 'dropdown' || f.kind === 'list') return (
      <div className="ffill__field">
        <label className="field__label" htmlFor={id}>{f.label}</label>
        <select id={id} className="select" value={String(v ?? '')} disabled={f.readOnly} onChange={(e) => set(f.name, e.target.value)}>
          <option value="">—</option>{f.options.map((opt) => <option key={opt} value={opt}>{opt}</option>)}
        </select>
      </div>
    );
    return (
      <div className="ffill__field">
        <label className="field__label" htmlFor={id}>{f.label}</label>
        {f.kind === 'multiline'
          ? <textarea id={id} className="textfield textfield--area" rows={3} value={String(v ?? '')} maxLength={f.maxLength} readOnly={f.readOnly} onChange={(e) => set(f.name, e.target.value)} />
          : <input id={id} className="textfield" value={String(v ?? '')} maxLength={f.maxLength} readOnly={f.readOnly} onChange={(e) => set(f.name, e.target.value)} />}
      </div>
    );
  }

  const meta = file && fields?.length ? `${fields.length} ${fields.length === 1 ? 'field' : 'fields'}, ${formatBytes(file.size)}` : undefined;

  const subbar = fields?.length ? (
    <label className="ffill-flat">
      <button type="button" role="switch" aria-checked={flatten} className="switch" onClick={() => setFlatten((f) => !f)} />
      <span className="ffill-flat__label">Lock the answers (flatten)</span>
    </label>
  ) : undefined;

  const below = (fields?.length && error) || result ? (
    <div className="ffill-below" ref={belowRef}>
      {fields?.length && error ? <Alert tone="danger" title="Could not finish">{error}</Alert> : null}
      {result ? (
        <Alert tone="success" title="Filled in and saved">
          <FileName name={outName} className="ffill-below__name" />
          <span>{formatBytes(result.size)}, filled in on this device.</span>
        </Alert>
      ) : null}
      {result ? <ContinueWith slug={slug} results={[{ blob: result, name: outName }]} /> : null}
    </div>
  ) : null;

  return (
    <Workbench
      label={name}
      file={file}
      onFile={setFile}
      accept={ACCEPT.PDF.label}
      acceptTypes={ACCEPT.PDF.types}
      dropTitle="Drop a PDF form here"
      dropHint="Type your answers into the form's fields and save a filled-in copy of the PDF."
      meta={meta}
      loading={!fields && !error}
      download={{ onClick: download, disabled: !fields?.length, busy }}
      subbar={subbar}
      below={below}
    >
      {!fields && error ? <div className="ffill-note"><Alert tone="danger" title="Could not finish">{error}</Alert></div> : null}
      {fields && !fields.length ? <div className="ffill-note"><Alert tone="info" title="No fillable fields">This PDF has no form fields to fill in. Use the PDF Editor to type anywhere on the page instead.</Alert></div> : null}
      {fields?.length ? (
        <form className="ffill" onSubmit={(e) => { e.preventDefault(); download(); }}>
          {groups.map((g, gi) => (
            <section key={`${g.page}-${gi}`} className="ffill__page">
              {pages > 1 ? <h2 className="ffill__page-title">Page {g.page + 1}</h2> : null}
              <div className="ffill__sheet">
                {g.items.map((f) => <div key={f.name} className="ffill__item">{control(f)}</div>)}
              </div>
            </section>
          ))}
        </form>
      ) : null}
    </Workbench>
  );
}
