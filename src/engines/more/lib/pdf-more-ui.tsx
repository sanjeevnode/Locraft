// Shared React parts for the pdf-more hands-on tools: the batch styles, an inspector shell (open a PDF,
// read a report, copy or download its table), a folder picker that also takes dropped folders, and a table.
import { useCallback, useEffect, useId, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { Workbench } from '@/components/custom/shared';
import { messageFor } from '@/engines/errors';
import { downloadBlob } from '@/lib/download';
import { formatBytes } from '@/lib/format';
import { recordUse } from '@/lib/history';
import type { Report } from './pdf-more-pdf';
import { tsvLine } from './pdf-more';
// Inlined, so these styles load only on this batch's pages.
import css from '@/components/custom/more/pdf-more.css?inline';

export const BatchStyle = () => <style>{css}</style>;

/** Counts a use once per visit. Only the tool's slug is recorded: never file names or contents. */
export function useRecordOnce(slug: string) {
  const done = useRef(false);
  return useCallback(() => { if (!done.current) { done.current = true; recordUse(slug, 0); } }, [slug]);
}

export async function copyText(text: string) {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

const SHOWN = 500;

/** A table with sticky headings; numeric columns are right-aligned. Shows the first 500 rows. */
export function DataTable({ columns, rows, numeric = [], label, wrap }: { columns: string[]; rows: (string | number)[][]; numeric?: number[]; label: string; wrap?: number[] }) {
  const right = new Set(numeric);
  const loose = new Set(wrap);
  return (
    <>
      <div className="result-table pm-table" role="region" aria-label={label} tabIndex={0}>
        <table>
          <thead><tr>{columns.map((c, i) => <th key={c} scope="col" className={right.has(i) ? 'num' : undefined}>{c}</th>)}</tr></thead>
          <tbody>
            {rows.slice(0, SHOWN).map((r, i) => (
              <tr key={i}>{columns.map((_, c) => <td key={c} className={[right.has(c) ? 'num' : '', loose.has(c) ? 'pm-wrap' : ''].join(' ').trim() || undefined}>{r[c] ?? ''}</td>)}</tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > SHOWN ? <p className="result-table__more">Showing the first {SHOWN} of {rows.length.toLocaleString('en-US')} rows. Copy or download to get them all.</p> : null}
    </>
  );
}

export function Stats({ items }: { items: [string, string][] }) {
  return <dl className="stats pm-stats">{items.map(([k, v]) => <div key={k} className="stat"><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;
}

export function Progress({ value, label }: { value: number; label: string }) {
  return (
    <div className="pm-progress" role="status">
      <span className="pm-progress__label">{label}</span>
      <span className="pm-progress__track"><span className="pm-progress__bar" style={{ width: `${Math.round(Math.max(0.03, Math.min(1, value)) * 100)}%` }} /></span>
    </div>
  );
}

/** Tabs between a report's tables. Arrow keys move between them. */
function Tabs({ items, value, onChange }: { items: { id: string; label: string }[]; value: string; onChange: (id: string) => void }) {
  return (
    <div className="seg pm-tabs" role="tablist" aria-label="Tables" onKeyDown={(e) => {
      const dir = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (!dir) return;
      e.preventDefault();
      const i = items.findIndex((t) => t.id === value);
      const next = items[(i + dir + items.length) % items.length];
      onChange(next.id);
      (e.currentTarget.querySelector(`[data-id="${next.id}"]`) as HTMLElement | null)?.focus();
    }}>
      {items.map((t) => (
        <button key={t.id} type="button" role="tab" data-id={t.id} aria-selected={t.id === value} tabIndex={t.id === value ? 0 : -1} className={t.id === value ? 'on' : undefined} onClick={() => onChange(t.id)}>{t.label}</button>
      ))}
    </div>
  );
}

export const reportTableTsv = (t: Report['tables'][number]) => [tsvLine(t.columns), ...t.rows.map((r) => tsvLine(r))].join('\n') + '\n';

/** The shell every PDF inspector shares: open a PDF, show progress, then the report. */
export function ReportTool({ slug, name, hint, analyze, fileLabel }: {
  slug: string; name: string; hint: string; fileLabel: string;
  analyze: (bytes: ArrayBuffer, file: File, progress: (f: number) => void) => Promise<Report>;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState('');
  const [copied, setCopied] = useState(false);
  const record = useRecordOnce(slug);
  const tableId = useId();

  useEffect(() => {
    if (!file) { setReport(null); setError(null); return; }
    let alive = true;
    setReport(null); setError(null); setProgress(0);
    (async () => {
      try {
        if (file.size > 500 * 1024 * 1024) throw new Error(`“${file.name}” is ${formatBytes(file.size)}. Files up to 500 MB can be checked in a browser tab.`);
        const bytes = await file.arrayBuffer();
        const r = await analyze(bytes, file, (f) => { if (alive) setProgress(f); });
        if (!alive) return;
        setReport(r); setTab(r.tables[0]?.id ?? ''); record();
      } catch (e) {
        if (alive) setError(e instanceof Error && !('code' in e) ? e.message : messageFor(e).message);
      }
    })();
    return () => { alive = false; };
  }, [file, analyze, record]);

  const table = report?.tables.find((t) => t.id === tab) ?? report?.tables[0];
  const base = file ? file.name.replace(/\.[^.]+$/, '') : 'report';
  const download = table ? () => downloadBlob(new Blob([reportTableTsv(table)], { type: 'text/tab-separated-values;charset=utf-8' }), `${base}-${fileLabel}${report!.tables.length > 1 ? `-${table.id}` : ''}.tsv`) : undefined;

  return (
    <>
      <BatchStyle />
      <Workbench
        label={name} file={file} onFile={setFile} accept="PDF" acceptTypes="application/pdf,.pdf" dropTitle="Drop a PDF here" dropHint={hint}
        meta={file ? `${formatBytes(file.size)}${report?.pages ? `, ${report.pages.toLocaleString('en-US')} ${report.pages === 1 ? 'page' : 'pages'}` : ''}` : undefined}
        download={download ? { onClick: download } : { onClick: () => {}, disabled: true }}
        below={error ? <Alert tone="danger" title="Could not check this file">{error}</Alert> : null}
      >
        <div className="pm-report">
          {!report && !error ? <Progress value={progress} label="Reading every page…" /> : null}
          {report ? (
            <>
              <Stats items={report.stats} />
              {report.notes.map((n, i) => <Alert key={i} tone={n.tone} title={n.title}>{n.text}</Alert>)}
              {table ? (
                <section className="pm-section" aria-labelledby={tableId}>
                  <div className="pm-section__head">
                    <h2 className="pm-h" id={tableId}>{table.label}</h2>
                    {report.tables.length > 1 ? <Tabs items={report.tables} value={table.id} onChange={setTab} /> : null}
                    <Button size="sm" variant="secondary" icon={copied ? 'check' : 'copy'} onClick={async () => {
                      if (await copyText(reportTableTsv(table))) { setCopied(true); setTimeout(() => setCopied(false), 1500); }
                    }}>{copied ? 'Copied' : 'Copy table'}</Button>
                  </div>
                  {table.rows.length ? <DataTable columns={table.columns} rows={table.rows} numeric={table.numeric} label={table.label} wrap={[table.columns.length - 1]} />
                    : <p className="pm-muted">Nothing to list.</p>}
                </section>
              ) : null}
            </>
          ) : null}
        </div>
      </Workbench>
    </>
  );
}

// ---------- choosing folders ----------

export interface Picked { file: File; path: string }

type Entry = { isFile: boolean; isDirectory: boolean; name: string; fullPath: string; file?: (ok: (f: File) => void, bad: (e: unknown) => void) => void; createReader?: () => { readEntries: (ok: (list: Entry[]) => void, bad: (e: unknown) => void) => void } };

/** Reads a dropped folder tree (files and folders dropped together are all read). */
async function readDrop(items: DataTransferItemList, cap: number, onCount: (n: number) => void): Promise<{ files: Picked[]; capped: boolean }> {
  const roots: Entry[] = [];
  for (const it of Array.from(items)) {
    const entry = (it as unknown as { webkitGetAsEntry?: () => Entry | null }).webkitGetAsEntry?.();
    if (entry) roots.push(entry);
  }
  const files: Picked[] = [];
  let capped = false;
  const walk = async (e: Entry): Promise<void> => {
    if (files.length >= cap) { capped = true; return; }
    if (e.isFile && e.file) {
      const f = await new Promise<File | null>((ok) => e.file!(ok, () => ok(null)));
      if (f) { files.push({ file: f, path: e.fullPath.replace(/^\//, '') }); if (files.length % 200 === 0) onCount(files.length); }
    } else if (e.isDirectory && e.createReader) {
      const reader = e.createReader();
      for (;;) {
        const batch = await new Promise<Entry[]>((ok) => reader.readEntries(ok, () => ok([])));
        if (!batch.length) break;
        for (const child of batch) await walk(child);
        if (files.length >= cap) { capped = true; break; }
      }
    }
  };
  for (const r of roots) await walk(r);
  return { files, capped };
}

/** A drop area for a folder or many files, with "Choose a folder" and "Choose files" buttons. */
export function FolderDrop({ title, hint, cap = 100_000, onPick }: { title: string; hint: string; cap?: number; onPick: (files: Picked[], capped: boolean) => void }) {
  const dirRef = useRef<HTMLInputElement>(null);
  const filesRef = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [reading, setReading] = useState<number | null>(null);
  useEffect(() => { dirRef.current?.setAttribute('webkitdirectory', ''); }, []);
  const fromList = (list: FileList | null) => {
    if (!list?.length) return;
    const all = Array.from(list);
    const capped = all.length > cap;
    onPick(all.slice(0, cap).map((f) => ({ file: f, path: (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name })), capped);
  };
  const drop = async (e: DragEvent) => {
    e.preventDefault(); setOver(false);
    const items = e.dataTransfer?.items;
    if (items?.length && typeof (items[0] as unknown as { webkitGetAsEntry?: unknown }).webkitGetAsEntry === 'function') {
      setReading(0);
      const { files, capped } = await readDrop(items, cap, setReading);
      setReading(null);
      if (files.length) onPick(files, capped);
      return;
    }
    fromList(e.dataTransfer?.files ?? null);
  };
  return (
    <div className={['lc-drop', 'pm-drop', over ? 'lc-drop--active' : ''].join(' ')} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={drop}>
      <span className="lc-drop__icon" aria-hidden="true"><Icon name="upload" size={24} /></span>
      <p className="lc-drop__title">{reading !== null ? `Reading the folder… ${reading.toLocaleString('en-US')} files` : over ? 'Release to read this folder' : title}</p>
      <p className="lc-drop__hint">{hint}</p>
      <div className="pm-drop__buttons">
        <Button variant="secondary" onClick={() => dirRef.current?.click()}>Choose a folder</Button>
        <Button variant="ghost" onClick={() => filesRef.current?.click()}>Choose files</Button>
      </div>
      <span className="lc-drop__privacy"><Icon name="shield" size={16} />Nothing is uploaded or changed</span>
      <input ref={dirRef} type="file" multiple {...{ webkitdirectory: '' }} className="lc-sr" tabIndex={-1} aria-hidden="true" data-testid="folder-input" onChange={(e) => { fromList(e.target.files); e.target.value = ''; }} />
      <input ref={filesRef} type="file" multiple className="lc-sr" tabIndex={-1} aria-hidden="true" data-testid="files-input" onChange={(e) => { fromList(e.target.files); e.target.value = ''; }} />
    </div>
  );
}

/** The top bar of the folder tools once a folder is read: what was read, Choose another, and the one Download. */
export function FolderBar({ title, meta, onReset, onDownload, downloadLabel = 'Download CSV', busy }: { title: string; meta: ReactNode; onReset: () => void; onDownload?: () => void; downloadLabel?: string; busy?: boolean }) {
  return (
    <div className="pm-bar">
      <div className="pm-bar__doc"><b className="pm-bar__name">{title}</b><span className="pm-bar__meta">{meta}</span></div>
      <Button variant="ghost" size="sm" icon="refresh" onClick={onReset}>Choose another</Button>
      {onDownload ? <Button variant="primary" icon="download" onClick={onDownload} disabled={busy}>{downloadLabel}</Button> : null}
    </div>
  );
}
