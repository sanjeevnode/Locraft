import { useMemo, useRef, useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Dropzone } from '@/components/ui/Dropzone';
import { FileItem } from '@/components/ui/FileItem';
import { Icon } from '@/components/ui/Icon';
import { defaultOptions, engineFor, type Options, type OptionSpec, type Output } from '@/engines';
import { messageFor } from '@/engines/errors';
import { downloadBlob } from '@/lib/download';
import { formatBytes, formatChange, formatLabel } from '@/lib/format';

type Status = 'queued' | 'processing' | 'done' | 'error';
interface Item { id: string; file: File; status: Status; progress: number; output?: Output; error?: string }

let counter = 0;
const newId = () => `f${Date.now().toString(36)}${(counter++).toString(36)}`;

function Field({ spec, value, onChange }: { spec: OptionSpec; value: string | number | boolean; onChange: (v: string | number | boolean) => void }) {
  const id = `opt-${spec.id}`;
  if (spec.kind === 'segmented') {
    return (
      <div className="field">
        <span className="field__label" id={`${id}-label`}>{spec.label}</span>
        <div className="seg" role="radiogroup" aria-labelledby={`${id}-label`}>
          {spec.choices.map((c) => (
            <button key={c.value} type="button" role="radio" aria-checked={value === c.value} className={value === c.value ? 'on' : undefined} onClick={() => onChange(c.value)}>
              {c.label}
            </button>
          ))}
        </div>
      </div>
    );
  }
  if (spec.kind === 'range') {
    return (
      <div className="field">
        <div className="field__row"><label className="field__label" htmlFor={id}>{spec.label}</label><span className="field__value">{value}{spec.suffix}</span></div>
        <input id={id} className="range" type="range" min={spec.min} max={spec.max} step={spec.step} value={Number(value)} onChange={(e) => onChange(Number(e.target.value))} />
      </div>
    );
  }
  if (spec.kind === 'number') {
    return (
      <div className="field">
        <label className="field__label" htmlFor={id}>{spec.label}</label>
        <div className="number">
          <input id={id} type="number" inputMode="numeric" min={spec.min} max={spec.max} value={Number(value)} onChange={(e) => onChange(Math.max(spec.min, Math.min(spec.max, Number(e.target.value) || 0)))} />
          {spec.suffix ? <span>{spec.suffix}</span> : null}
        </div>
      </div>
    );
  }
  return (
    <div className="field field__row">
      <span className="field__label" id={`${id}-label`}>{spec.label}</span>
      <button type="button" role="switch" aria-checked={Boolean(value)} aria-labelledby={`${id}-label`} className="switch" onClick={() => onChange(!value)} />
    </div>
  );
}

/** Runs one tool on the user's files, entirely in this browser tab. */
export default function ToolRunner({ slug, name }: { slug: string; name: string }) {
  const engine = useMemo(() => engineFor(slug), [slug]);
  const [options, setOptions] = useState<Options>(() => (engine ? defaultOptions(engine) : {}));
  const [items, setItems] = useState<Item[]>([]);
  const [running, setRunning] = useState(false);
  const [combined, setCombined] = useState<{ output: Output; before: number } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const resultRef = useRef<HTMLDivElement>(null);

  if (!engine) return <Alert tone="info" title="Coming soon">This tool is not ready yet.</Alert>;

  const update = (id: string, patch: Partial<Item>) => setItems((list) => list.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  const add = (files: File[]) => {
    setNotice(null);
    setCombined(null);
    setItems((list) => [...list, ...files.map((file) => ({ id: newId(), file, status: 'queued' as Status, progress: 0 }))]);
  };
  const remove = (id: string) => { setCombined(null); setItems((list) => list.filter((it) => it.id !== id)); };
  const move = (index: number, dir: -1 | 1) => { setCombined(null); setItems((list) => {
    const next = [...list];
    const j = index + dir;
    if (j < 0 || j >= next.length) return list;
    [next[index], next[j]] = [next[j], next[index]];
    return next;
  }); };

  const pending = engine.mode === 'each' ? items.filter((it) => it.status === 'queued' || it.status === 'error') : items;
  const done = items.filter((it) => it.status === 'done' && it.output);
  const canRun = !running && (engine.mode === 'each' ? pending.length > 0 : items.length >= engine.minFiles);
  const totalBefore = items.reduce((s, it) => s + it.file.size, 0);

  async function run() {
    if (!engine || !canRun) return;
    setRunning(true);
    setNotice(null);
    if (engine.mode === 'each') {
      for (const it of pending) {
        update(it.id, { status: 'processing', progress: 5, error: undefined });
        try {
          const output = await engine.run(it.file, options, (f) => update(it.id, { progress: Math.round(f * 100) }));
          update(it.id, { status: 'done', progress: 100, output });
        } catch (err) {
          update(it.id, { status: 'error', error: messageFor(err).message });
        }
      }
    } else {
      setItems((list) => list.map((it) => ({ ...it, status: 'processing', progress: 5, error: undefined })));
      try {
        const output = await engine.run(items.map((it) => it.file), options, (f) => setItems((list) => list.map((it) => ({ ...it, progress: Math.round(f * 100) }))));
        setItems((list) => list.map((it) => ({ ...it, status: 'done', progress: 100 })));
        setCombined({ output, before: totalBefore });
      } catch (err) {
        const { message } = messageFor(err);
        setItems((list) => list.map((it) => ({ ...it, status: 'queued', progress: 0 })));
        setNotice(message);
      }
    }
    setRunning(false);
    requestAnimationFrame(() => resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
  }

  async function downloadAll() {
    const { zipFiles } = await import('@/engines/zip');
    const zip = await zipFiles(done.map((it) => ({ name: it.output!.name, blob: it.output!.blob })));
    downloadBlob(zip, `locraft-${slug}.zip`);
  }

  const visible = engine.options.filter((o) => !o.when || o.when(options));
  const accept = engine.acceptLabel;
  const action = engine.action(engine.mode === 'each' ? Math.max(pending.length, 1) : Math.max(items.length, engine.minFiles));
  const doneBefore = done.reduce((s, it) => s + it.file.size, 0);
  const doneAfter = done.reduce((s, it) => s + (it.output?.blob.size ?? 0), 0);
  const failed = items.filter((it) => it.status === 'error').length;

  // The main button always offers the next useful step: run, then download.
  let primary;
  if (running) {
    primary = <Button variant="primary" size="lg" block disabled>Working…</Button>;
  } else if (engine.mode === 'combine' && combined) {
    primary = <Button variant="primary" size="lg" block icon="download" onClick={() => downloadBlob(combined.output.blob, combined.output.name)}>Download {combined.output.name}</Button>;
  } else if (engine.mode === 'each' && pending.length === 0 && done.length > 1) {
    primary = <Button variant="primary" size="lg" block icon="download" onClick={downloadAll}>Download all (ZIP)</Button>;
  } else if (engine.mode === 'each' && pending.length === 0 && done.length === 1) {
    primary = <Button variant="primary" size="lg" block icon="download" onClick={() => downloadBlob(done[0].output!.blob, done[0].output!.name)}>Download {done[0].output!.name}</Button>;
  } else {
    primary = <Button variant="primary" size="lg" block disabled={!canRun} onClick={run} iconRight="arrow-right">{action}</Button>;
  }

  return (
    <div className={['runner', items.length ? 'runner--has-files' : ''].join(' ')}>
      <div className="runner__files">
        <Dropzone
          onFiles={add}
          accept={accept}
          acceptTypes={engine.accept}
          multiple
          title={items.length ? 'Drop more files' : `Drop ${engine.mode === 'combine' && slug === 'pdf-merger' ? 'PDFs' : 'files'} here`}
        />
        {items.length > 0 && (
          <div className="file-list" aria-label="Selected files">
            {items.map((it, i) => (
              <FileItem
                key={it.id}
                name={it.file.name}
                size={formatBytes(it.file.size)}
                format={it.output ? formatLabel(it.output.name) : formatLabel(it.file.name)}
                status={it.status}
                progress={it.progress}
                result={it.output ? formatBytes(it.output.blob.size) : undefined}
                saved={it.output && it.output.blob.size < it.file.size ? formatChange(it.file.size, it.output.blob.size) : undefined}
                error={it.error}
                onDownload={engine.mode === 'each' && it.output ? () => downloadBlob(it.output!.blob, it.output!.name) : undefined}
                onRetry={it.status === 'error' ? run : undefined}
                onRemove={running ? undefined : () => remove(it.id)}
                onMoveUp={engine.mode === 'combine' && !running && i > 0 ? () => move(i, -1) : undefined}
                onMoveDown={engine.mode === 'combine' && !running && i < items.length - 1 ? () => move(i, 1) : undefined}
              />
            ))}
          </div>
        )}
        <div ref={resultRef} className="runner__results">
          {notice ? <Alert tone="danger" title="Could not finish">{notice}</Alert> : null}
          {engine.mode === 'combine' && engine.minFiles > 1 && items.length === 1 && !running
            ? <Alert tone="info" title={`Add at least ${engine.minFiles} files`}>Then put them in the order you want with the arrows.</Alert>
            : null}
          {combined ? (
            <Alert
              tone="success"
              title={`${combined.output.name} is ready`}
              action={<Button size="sm" variant="secondary" icon="download" onClick={() => downloadBlob(combined.output.blob, combined.output.name)}>Download</Button>}
            >
              {formatBytes(combined.output.blob.size)} · made from {items.length} {items.length === 1 ? 'file' : 'files'} on this device.
            </Alert>
          ) : null}
          {engine.mode === 'each' && done.length > 0 && !running ? (
            <Alert
              tone={failed ? 'warning' : 'success'}
              title={`${done.length} ${done.length === 1 ? 'file' : 'files'} ready${failed ? `, ${failed} failed` : ''}`}
              action={done.length > 1
                ? <Button size="sm" variant="secondary" icon="download" onClick={downloadAll}>Download all (ZIP)</Button>
                : <Button size="sm" variant="secondary" icon="download" onClick={() => downloadBlob(done[0].output!.blob, done[0].output!.name)}>Download</Button>}
            >
              {formatBytes(doneBefore)} → {formatBytes(doneAfter)}{doneAfter < doneBefore ? ` (${formatChange(doneBefore, doneAfter)})` : ''}
            </Alert>
          ) : null}
        </div>
        {items.length > 0 && (
          <div className="runner__bar">
            <span>{items.length} {items.length === 1 ? 'file' : 'files'} · {formatBytes(totalBefore)}</span>
            {!running && <Button variant="ghost" size="sm" onClick={() => { setItems([]); setCombined(null); setNotice(null); }}>Clear all</Button>}
          </div>
        )}
      </div>

      <aside className="runner__panel" aria-label={`${name} settings`}>
        {visible.length > 0 && <h2 className="h-section">Settings</h2>}
        {visible.map((spec) => (
          <Field key={spec.id} spec={spec} value={options[spec.id]} onChange={(v) => setOptions((o) => ({ ...o, [spec.id]: v }))} />
        ))}
        <div className="runner__primary">{primary}</div>
        <p className="runner__note"><Icon name="shield" size={16} />Runs in this tab. Nothing is uploaded.</p>
      </aside>

      {items.length > 0 && <div className="runner__actionbar">{primary}</div>}
    </div>
  );
}
