import { useEffect, useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { ACCEPT } from '@/engines/kit';
import { messageFor } from '@/engines/errors';
import type { FormFieldInfo } from '@/engines/pdfedit';
import { downloadBlob } from '@/lib/download';
import { recordUse } from '@/lib/history';
import { countRun } from '@/lib/stats';
import { useHandoff } from '@/lib/handoff';
import { baseName, formatBytes } from '@/lib/format';
import { SingleFile, Studio } from './shared';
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

  async function save() {
    if (!file) return;
    setBusy(true); setError(null);
    try { setResult(await (await import('@/engines/pdfedit')).fillForm(file, values, flatten)); recordUse(slug, 1); }
    catch (e) { setError(messageFor(e).message); countRun(slug, 0, 1); }
    setBusy(false);
  }

  const outName = file ? `${baseName(file.name)}-filled.pdf` : 'filled.pdf';
  const set = (n: string, v: string | boolean) => setValues((cur) => ({ ...cur, [n]: v }));
  const primary = result
    ? <Button variant="primary" size="lg" block icon="download" onClick={() => downloadBlob(result, outName)}>Download {outName}</Button>
    : <Button variant="primary" size="lg" block disabled={!fields?.length || busy} onClick={save} iconRight="arrow-right">{busy ? 'Working…' : 'Save filled PDF'}</Button>;

  let lastPage = -1;
  const stage = (
    <div className="studio__stack">
      <SingleFile file={file} onFile={setFile} accept={ACCEPT.PDF.label} acceptTypes={ACCEPT.PDF.types} title="Drop a PDF form here" />
      {error ? <Alert tone="danger" title="Could not finish">{error}</Alert> : null}
      {fields && !fields.length ? <Alert tone="info" title="No fillable fields">This PDF has no form fields to fill in. Use the PDF Editor to type anywhere on the page instead.</Alert> : null}
      {fields?.length ? (
        <form className="formfields" onSubmit={(e) => { e.preventDefault(); save(); }}>
          {fields.map((f) => {
            const heading = f.page !== lastPage ? <h2 className="overline" key={`h${f.page}`}>Page {f.page + 1}</h2> : null;
            lastPage = f.page;
            const id = `ff-${f.name}`;
            const v = values[f.name];
            let control;
            if (f.kind === 'checkbox') control = <div className="field field__row"><label className="field__label" htmlFor={id}>{f.label}</label><input id={id} type="checkbox" className="checkbox" checked={Boolean(v)} disabled={f.readOnly} onChange={(e) => set(f.name, e.target.checked)} /></div>;
            else if (f.kind === 'radio') control = (
              <fieldset className="field">
                <legend className="field__label">{f.label}</legend>
                <div className="radios">{f.options.map((opt) => <label key={opt} className="radio"><input type="radio" name={id} checked={v === opt} disabled={f.readOnly} onChange={() => set(f.name, opt)} />{opt}</label>)}</div>
              </fieldset>
            );
            else if (f.kind === 'dropdown' || f.kind === 'list') control = (
              <div className="field"><label className="field__label" htmlFor={id}>{f.label}</label>
                <select id={id} className="select" value={String(v ?? '')} disabled={f.readOnly} onChange={(e) => set(f.name, e.target.value)}>
                  <option value="">—</option>{f.options.map((opt) => <option key={opt} value={opt}>{opt}</option>)}
                </select></div>
            );
            else control = (
              <div className="field"><label className="field__label" htmlFor={id}>{f.label}</label>
                {f.kind === 'multiline'
                  ? <textarea id={id} className="textfield textfield--area" rows={3} value={String(v ?? '')} maxLength={f.maxLength} readOnly={f.readOnly} onChange={(e) => set(f.name, e.target.value)} />
                  : <input id={id} className="textfield" value={String(v ?? '')} maxLength={f.maxLength} readOnly={f.readOnly} onChange={(e) => set(f.name, e.target.value)} />}
              </div>
            );
            return <div key={f.name} className="formfields__item">{heading}{control}</div>;
          })}
        </form>
      ) : null}
      {result ? <Alert tone="success" title={`${outName} is ready`} action={<Button size="sm" variant="secondary" icon="download" onClick={() => downloadBlob(result, outName)}>Download</Button>}>{formatBytes(result.size)} · filled in on this device.</Alert> : null}
      {result ? <ContinueWith slug={slug} results={[{ blob: result, name: outName }]} /> : null}
    </div>
  );

  const panel = (
    <>
      <h2 className="h-section">Form</h2>
      <p className="muted">{fields ? `${fields.length} field${fields.length === 1 ? '' : 's'} found.` : 'Open a PDF form to see its fields.'}</p>
      <div className="field field__row">
        <span className="field__label" id="flat-label">Lock the answers (flatten)</span>
        <button type="button" role="switch" aria-checked={flatten} aria-labelledby="flat-label" className="switch" onClick={() => setFlatten((f) => !f)} />
      </div>
      <div className="runner__primary">{primary}</div>
    </>
  );

  return <Studio label={name} stage={stage} panel={panel} bar={fields?.length ? primary : undefined} />;
}
