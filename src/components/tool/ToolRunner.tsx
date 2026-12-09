import { useEffect, useRef, useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Dropzone } from '@/components/ui/Dropzone';
import { FileItem } from '@/components/ui/FileItem';
import { Icon } from '@/components/ui/Icon';
import { defaultOptions, engineFor, withoutSecrets, type Engine, type InspectResult, type Options, type Output } from '@/engines';
import { loadFileEngine } from '@/engines/more';
import { Loading } from '@/components/ui/PaperStack';
import { useEngine } from './useEngine';
import { messageFor } from '@/engines/errors';
import { downloadBlob } from '@/lib/download';
import { recordUse, repeatOptions } from '@/lib/history';
import { countRun } from '@/lib/stats';
import { openWithFiles, useHandoff } from '@/lib/handoff';
import { fits, type Match } from '@/lib/match';
import { toolUrl } from '@/tools/registry';
import { baseName, formatBytes, formatChange, formatLabel } from '@/lib/format';
import { Field } from './Field';
import { InfoTable } from './InfoTable';
import { ResultPreview, previewKind } from './ResultPreview';
import { ContinueWith } from './ContinueWith';

type Status = 'queued' | 'processing' | 'done' | 'error';
interface Item { id: string; file: File; status: Status; progress: number; outputs?: Output[]; info?: InspectResult; error?: string }

let counter = 0;
const newId = () => `f${Date.now().toString(36)}${(counter++).toString(36)}`;
const RESULTS_SHOWN = 60;

async function zipAndDownload(outputs: Output[], name: string) {
  const { zipFiles } = await import('@/engines/zip');
  downloadBlob(await zipFiles(outputs.map((o) => ({ name: o.name, blob: o.blob }))), name);
}

/** Runs one tool on the user's files, entirely in this browser tab. */
export default function ToolRunner({ slug, name }: { slug: string; name: string }) {
  const engine = useEngine(slug, engineFor, loadFileEngine);
  if (engine === undefined) return <Loading label={`Opening ${name}`} />;
  if (!engine) return <Alert tone="info" title="Coming soon">This tool is not ready yet.</Alert>;
  return <FileRunner slug={slug} name={name} engine={engine} />;
}

function FileRunner({ slug, name, engine }: { slug: string; name: string; engine: Engine }) {
  const [options, setOptions] = useState<Options>(() => (engine ? defaultOptions(engine) : {}));
  const [items, setItems] = useState<Item[]>([]);
  const [running, setRunning] = useState(false);
  const [combined, setCombined] = useState<{ outputs: Output[]; info?: InspectResult } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [rejected, setRejected] = useState<{ files: File[]; tools: Match[] } | null>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  // Opened from History with "Use again": start from the settings used then.
  useEffect(() => { const o = repeatOptions(); if (o) setOptions((cur) => ({ ...cur, ...o })); }, []);
  // Opened with files from the home page or from another tool's result.
  useHandoff((files) => add(files));


  const perFile = engine.mode !== 'combine';
  const minFiles = engine.mode === 'combine' ? engine.minFiles : 1;
  const maxFiles = engine.mode === 'combine' ? engine.maxFiles : undefined;
  const update = (id: string, patch: Partial<Item>) => setItems((list) => list.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  const add = (incoming: File[]) => {
    setNotice(null);
    setCombined(null);
    // Files this tool cannot open are not added: say so at once, and point to tools that can.
    const files = incoming.filter((f) => fits(engine.accept, f) !== 'no');
    const bad = incoming.filter((f) => fits(engine.accept, f) === 'no');
    setRejected(null);
    if (bad.length) {
      import('@/lib/match').then(({ toolsFor }) => toolsFor(bad[0])).then(({ best }) => setRejected({ files: bad, tools: best.slice(0, 3) }));
    }
    if (!files.length) return;
    // The first file can fill in settings (a PDF's current title, a workbook's sheet names…).
    if (!items.length && files[0] && engine.prefill) {
      engine.prefill(files[0]).then((o) => setOptions((cur) => ({ ...cur, ...o }))).catch(() => { /* keep defaults */ });
    }
    setItems((list) => {
      const next = [...list, ...files.map((file) => ({ id: newId(), file, status: 'queued' as Status, progress: 0 }))];
      return maxFiles ? next.slice(-maxFiles) : next;
    });
  };
  // New settings make earlier results stale: offer to run again instead of downloading old output.
  const settingsChanged = () => {
    if (running) return;
    setCombined(null);
    setItems((list) => list.map((it) => (it.status === 'done' ? { ...it, status: 'queued', progress: 0, outputs: undefined, info: undefined } : it)));
  };
  const remove = (id: string) => { setCombined(null); setItems((list) => list.filter((it) => it.id !== id)); };
  const move = (index: number, dir: -1 | 1) => {
    setCombined(null);
    setItems((list) => {
      const j = index + dir;
      if (j < 0 || j >= list.length) return list;
      const next = [...list];
      [next[index], next[j]] = [next[j], next[index]];
      return next;
    });
  };

  const pending = perFile ? items.filter((it) => it.status === 'queued' || it.status === 'error') : items;
  const doneItems = items.filter((it) => it.status === 'done' && it.outputs?.length);
  const inspected = items.filter((it) => it.status === 'done' && it.info);
  const outputs = doneItems.flatMap((it) => it.outputs!);
  const canRun = !running && (perFile ? pending.length > 0 : items.length >= minFiles && !combined);
  const totalBefore = items.reduce((s, it) => s + it.file.size, 0);

  async function run() {
    if (!canRun) return;
    setRunning(true);
    setNotice(null);
    if (engine.mode === 'combine') {
      setItems((list) => list.map((it) => ({ ...it, status: 'processing', progress: 5, error: undefined })));
      try {
        const result = await engine.run(items.map((it) => it.file), options, (f) => setItems((list) => list.map((it) => ({ ...it, progress: Math.round(f * 100) }))));
        setItems((list) => list.map((it) => ({ ...it, status: 'done', progress: 100 })));
        setCombined('blob' in result ? { outputs: [result] } : result);
        recordUse(slug, items.length, withoutSecrets(engine.options, options));
      } catch (err) {
        setItems((list) => list.map((it) => ({ ...it, status: 'queued', progress: 0 })));
        setNotice(messageFor(err).message);
        countRun(slug, 0, items.length);
      }
    } else {
      let ok = 0, failed = 0;
      for (const it of pending) {
        update(it.id, { status: 'processing', progress: 5, error: undefined });
        try {
          const progress = (f: number) => update(it.id, { progress: Math.round(f * 100) });
          if (engine.mode === 'inspect') {
            update(it.id, { status: 'done', progress: 100, info: await engine.run(it.file, options, progress) });
            ok++;
          } else {
            const result = engine.mode === 'each' ? [await engine.run(it.file, options, progress)] : await engine.run(it.file, options, progress);
            update(it.id, { status: 'done', progress: 100, outputs: result });
            ok++;
          }
        } catch (err) {
          update(it.id, { status: 'error', error: messageFor(err).message });
          failed++;
        }
      }
      if (ok) recordUse(slug, ok, withoutSecrets(engine.options, options));
      countRun(slug, 0, failed);
    }
    setRunning(false);
    requestAnimationFrame(() => resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
  }

  const downloadAll = () => zipAndDownload(outputs, `locraft-${slug}.zip`);
  const downloadItem = (it: Item) => {
    const outs = it.outputs ?? [];
    if (outs.length === 1) downloadBlob(outs[0].blob, outs[0].name);
    else zipAndDownload(outs, `${baseName(it.file.name)}.zip`);
  };

  const visible = engine.options.filter((o) => !o.when || o.when(options));
  const action = engine.action(perFile ? Math.max(pending.length, 1) : Math.max(items.length, minFiles));
  const doneBefore = doneItems.reduce((s, it) => s + it.file.size, 0);
  const doneAfter = outputs.reduce((s, o) => s + o.blob.size, 0);
  const failed = items.filter((it) => it.status === 'error').length;
  const unit = engine.mode === 'expand' ? 'result' : 'file';

  // The main button always offers the next useful step: run, then download.
  let primary;
  if (running) {
    primary = <Button variant="primary" size="lg" block disabled>Working…</Button>;
  } else if (!perFile && combined?.outputs.length === 1) {
    const out = combined.outputs[0];
    primary = <Button variant="primary" size="lg" block icon="download" onClick={() => downloadBlob(out.blob, out.name)}>Download</Button>;
  } else if (!perFile && combined && combined.outputs.length > 1) {
    primary = <Button variant="primary" size="lg" block icon="download" onClick={() => zipAndDownload(combined.outputs, `locraft-${slug}.zip`)}>Download all (ZIP)</Button>;
  } else if (!perFile && combined) {
    primary = <Button variant="primary" size="lg" block disabled icon="check">Done</Button>;
  } else if (engine.mode === 'inspect' && pending.length === 0 && inspected.length > 0) {
    primary = <Button variant="primary" size="lg" block disabled icon="check">All files checked</Button>;
  } else if (perFile && pending.length === 0 && outputs.length > 1) {
    primary = <Button variant="primary" size="lg" block icon="download" onClick={downloadAll}>Download all (ZIP)</Button>;
  } else if (perFile && pending.length === 0 && outputs.length === 1) {
    primary = <Button variant="primary" size="lg" block icon="download" onClick={() => downloadBlob(outputs[0].blob, outputs[0].name)}>Download</Button>;
  } else {
    primary = <Button variant="primary" size="lg" block disabled={!canRun} onClick={run}>{action}</Button>;
  }

  // Tools with one setting or none keep it in a bar beside the main button; more settings get a side panel.
  const side = engine.options.length >= 2 || engine.options.some((o) => o.kind === 'textarea');
  const hasFiles = items.length > 0;
  const fields = visible.map((spec) => (
    <Field key={spec.id} spec={spec} value={options[spec.id]} onChange={(v) => { setOptions((o) => ({ ...o, [spec.id]: v })); settingsChanged(); }} />
  ));
  const note = engine.note ? <p className="runner__hint"><Icon name="info" size={16} />{engine.note}</p> : null;

  // What the bar says: how many files and how big, then where they stand.
  const count = (st: Status) => items.filter((it) => it.status === st).length;
  const states = [
    count('done') && `${count('done')} ready`,
    count('processing') && `${count('processing')} working`,
    count('queued') && (perFile ? `${count('queued')} waiting` : null),
    count('error') && `${count('error')} failed`,
  ].filter(Boolean).join(', ');
  const allDone = perFile && pending.length === 0 && outputs.length > 0;
  const summary = hasFiles ? (
    <p className="runner__summary" aria-live="polite">
      <b>{items.length} {items.length === 1 ? 'file' : 'files'}, {formatBytes(totalBefore)}{allDone && engine.mode === 'each' ? ` → ${formatBytes(doneAfter)}` : ''}</b>
      <span>{!perFile && minFiles > 1 && items.length < minFiles ? `Add at least ${minFiles}` : states || (combined ? 'Done' : 'Ready')}</span>
    </p>
  ) : null;
  const clear = !running ? <Button variant="ghost" size="sm" onClick={() => { setItems([]); setCombined(null); setNotice(null); }}>Clear all</Button> : null;
  const addLabel = maxFiles === 1 ? 'Choose another file' : maxFiles && items.length >= maxFiles ? 'Replace a file' : 'Add more files';

  return (
    <div className={['runner', hasFiles ? 'runner--has-files' : 'runner--empty', side ? 'runner--side' : 'runner--bar'].join(' ')}>
      <div className="runner__files">
        {hasFiles
          ? <Dropzone compact onFiles={add} acceptTypes={engine.accept} multiple={maxFiles !== 1} title={addLabel} extra={clear} />
          : <Dropzone onFiles={add} accept={engine.acceptLabel} acceptTypes={engine.accept} multiple={maxFiles !== 1} title={maxFiles === 2 ? 'Drop two files here' : maxFiles === 1 ? 'Drop a file here' : 'Drop files here'} buttonLabel={maxFiles === 1 ? 'Choose a file' : 'Choose files'} />}
        {!hasFiles && !side && (fields.length || note) ? (
          <div className="runner__panel runner__panel--row" aria-label={`${name} settings`}>{fields}{note}</div>
        ) : null}
        {hasFiles && (
          <div className="file-list" aria-label="Selected files">
            {items.map((it, i) => {
              const outs = it.outputs ?? [];
              const single = outs.length === 1 ? outs[0] : undefined;
              return (
                <div key={it.id} className="file-entry">
                <FileItem
                  name={it.file.name}
                  size={formatBytes(it.file.size)}
                  file={single && engine.mode === 'each' && single.blob.type.startsWith('image/') ? single.blob : it.file}
                  format={single && engine.mode === 'each' ? formatLabel(single.name) : formatLabel(it.file.name)}
                  status={it.status}
                  progress={it.progress}
                  result={single ? formatBytes(single.blob.size) : outs.length > 1 ? `${outs.length} files` : undefined}
                  saved={single && single.blob.size < it.file.size ? formatChange(it.file.size, single.blob.size) : undefined}
                  error={it.error}
                  onDownload={perFile && outs.length ? () => downloadItem(it) : undefined}
                  onRetry={it.status === 'error' ? run : undefined}
                  onRemove={running ? undefined : () => remove(it.id)}
                  onMoveUp={!perFile && !running && i > 0 ? () => move(i, -1) : undefined}
                  onMoveDown={!perFile && !running && i < items.length - 1 ? () => move(i, 1) : undefined}
                />
                {it.info ? <InfoTable info={it.info} /> : null}
                {single && engine.mode === 'each' && previewKind(single.blob, single.name) ? (
                  <details className="preview-toggle" open={items.length === 1}>
                    <summary>Preview</summary>
                    <ResultPreview blob={single.blob} name={single.name} />
                  </details>
                ) : null}
                </div>
              );
            })}
          </div>
        )}
        <div ref={resultRef} className="runner__results">
          {notice ? <Alert tone="danger" title="Could not finish">{notice}</Alert> : null}
          {rejected ? (
            <Alert tone="warning" title={rejected.files.length === 1 ? `“${rejected.files[0].name}” can't be opened here` : `${rejected.files.length} files can't be opened here`}>
              {name} opens {engine.acceptLabel}.{rejected.tools.length ? ' Try:' : ''}
              {rejected.tools.length ? (
                <span className="rejected__tools">
                  {rejected.tools.map((m) => <Button key={m.tool.slug} size="sm" variant="secondary" onClick={() => openWithFiles(toolUrl(m.tool), rejected.files)}>{m.tool.name}</Button>)}
                </span>
              ) : null}
            </Alert>
          ) : null}
          {!perFile && minFiles > 1 && items.length > 0 && items.length < minFiles && !running
            ? <Alert tone="info" title={`Add at least ${minFiles} files`}>{maxFiles === 2 ? 'Add one more file to compare with.' : 'Then put them in the order you want with the arrows.'}</Alert>
            : null}
          {combined?.info ? <InfoTable info={combined.info} /> : null}
          {combined?.outputs.length === 1 ? (
            <>
              <Alert tone="success" title={`${combined.outputs[0].name} is ready`}>
                {formatBytes(combined.outputs[0].blob.size)}, made from {items.length} {items.length === 1 ? 'file' : 'files'} on this device.
              </Alert>
              {previewKind(combined.outputs[0].blob, combined.outputs[0].name) ? <ResultPreview blob={combined.outputs[0].blob} name={combined.outputs[0].name} /> : null}
            </>
          ) : null}
          {combined && combined.outputs.length > 1 ? (
            <section className="result-list" aria-label="Results">
              <h2 className="overline">Results</h2>
              {combined.outputs.slice(0, RESULTS_SHOWN).map((o, i) => (
                <FileItem key={`${o.name}-${i}`} name={o.name} size={formatBytes(o.blob.size)} file={o.blob} format={formatLabel(o.name)} status="done" onDownload={() => downloadBlob(o.blob, o.name)} />
              ))}
            </section>
          ) : null}
          {engine.mode === 'inspect' && engine.summary && inspected.length > 1 && !running
            ? <Alert tone="info" title="Total">{engine.summary(inspected.map((it) => it.file))}</Alert>
            : null}
          {perFile && outputs.length > 0 && !running && engine.mode === 'expand' ? (
            <Alert tone={failed ? 'warning' : 'success'} title={`${outputs.length} ${outputs.length === 1 ? unit : `${unit}s`} ready${failed ? `, ${failed} failed` : ''}`}>
              {formatBytes(doneAfter)} in total, made on this device.
            </Alert>
          ) : null}
          {!running && engine.mode !== 'inspect' && (combined?.outputs.length || outputs.length) ? (
            <ContinueWith slug={slug} results={combined?.outputs.length ? combined.outputs : outputs} />
          ) : null}
          {engine.mode === 'expand' && outputs.length > 0 && (
            <section className="result-list" aria-label="Results">
              <h2 className="overline">Results</h2>
              {outputs.slice(0, RESULTS_SHOWN).map((o, i) => (
                <FileItem key={`${o.name}-${i}`} name={o.name} size={formatBytes(o.blob.size)} file={o.blob} format={formatLabel(o.name)} status="done" onDownload={() => downloadBlob(o.blob, o.name)} />
              ))}
              {outputs.length > RESULTS_SHOWN && <p className="muted">And {outputs.length - RESULTS_SHOWN} more in the ZIP.</p>}
            </section>
          )}
        </div>
        {hasFiles && !side ? (
          <div className="runner__actionbar runner__panel runner__panel--bar" aria-label={`${name} settings`}>
            {fields}
            {summary}
            <div className="runner__primary">{primary}</div>
          </div>
        ) : null}
        {hasFiles && !side && note ? note : null}
      </div>

      {side ? (
        <aside className="runner__panel runner__panel--side" aria-label={`${name} settings`}>
          {fields.length ? <h2 className="h-section">Settings</h2> : null}
          {fields}
          {note}
          {hasFiles ? <div className="runner__sum">{summary}</div> : null}
          {hasFiles ? <div className="runner__primary">{primary}</div> : null}
        </aside>
      ) : null}

      {side && hasFiles ? <div className="runner__actionbar runner__actionbar--mobile">{summary}<div className="runner__primary">{primary}</div></div> : null}
    </div>
  );
}
