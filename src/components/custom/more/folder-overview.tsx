// Folder Overview: what fills a folder. Only names, sizes and dates are read, never the contents: the number
// of files, a table by extension, the 20 largest files, the deepest paths and a capped text tree, with CSV export.
import { useMemo, useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { downloadBlob } from '@/lib/download';
import { formatBytes } from '@/lib/format';
import { csvLine, depthOf, extOf, folderStats, treeText, tsvLine, type FileEntry } from '@/engines/more/lib/pdf-more';
import { BatchStyle, DataTable, FolderBar, FolderDrop, Stats, copyText, useRecordOnce, type Picked } from '@/engines/more/lib/pdf-more-ui';

export default function FolderOverview({ slug }: { slug: string; name: string }) {
  const [picked, setPicked] = useState<{ files: Picked[]; capped: boolean } | null>(null);
  const [copied, setCopied] = useState('');
  const record = useRecordOnce(slug);

  const entries = useMemo<FileEntry[]>(() => (picked ? picked.files.map((p) => ({ path: p.path, size: p.file.size, modified: p.file.lastModified })) : []), [picked]);
  const stats = useMemo(() => (entries.length ? folderStats(entries) : null), [entries]);
  const tree = useMemo(() => (entries.length ? treeText(entries, formatBytes) : ''), [entries]);

  const pick = (files: Picked[], capped: boolean) => { setPicked({ files, capped }); record(); };
  const copy = async (what: string, text: string) => { if (await copyText(text)) { setCopied(what); setTimeout(() => setCopied(''), 1500); } };

  const csv = () => {
    const lines = [csvLine(['Path', 'Extension', 'Size (bytes)', 'Size', 'Depth', 'Modified'])];
    for (const e of [...entries].sort((a, b) => a.path.localeCompare(b.path))) {
      lines.push(csvLine([e.path, extOf(e.path), e.size, formatBytes(e.size), depthOf(e.path), e.modified ? new Date(e.modified).toISOString().slice(0, 19).replace('T', ' ') : '']));
    }
    downloadBlob(new Blob([lines.join('\r\n') + '\r\n'], { type: 'text/csv;charset=utf-8' }), 'folder-overview.csv');
  };

  const root = entries[0]?.path.includes('/') ? entries[0].path.split('/')[0] : null;
  const byExtRows = stats ? stats.byExt.map((x) => [x.ext ? `.${x.ext}` : '(none)', x.count.toLocaleString('en-US'), formatBytes(x.size), `${((x.size / Math.max(1, stats.total)) * 100).toFixed(1)}%`]) : [];
  const extTsv = [tsvLine(['Extension', 'Files', 'Size', 'Share']), ...byExtRows.map((r) => tsvLine(r))].join('\n') + '\n';

  return (
    <>
      <BatchStyle />
      {!picked || !stats ? (
        <FolderDrop title="Drop a folder here" hint="Only names, sizes and dates are read, never the contents." onPick={pick} />
      ) : (
        <div className="pf">
          <FolderBar title={root ? `${root}/` : `${entries.length.toLocaleString('en-US')} files`} meta={`${entries.length.toLocaleString('en-US')} files, ${formatBytes(stats.total)}`} onReset={() => setPicked(null)} onDownload={csv} />
          <Stats items={[['Files', stats.count.toLocaleString('en-US')], ['Total size', formatBytes(stats.total)], ['Folders', stats.folders.toLocaleString('en-US')], ['Deepest level', String(stats.maxDepth)]]} />
          {picked.capped ? <Alert tone="warning" title="Only the first 100,000 files were read">Choose a smaller folder to see the rest.</Alert> : null}
          <p className="pm-muted">Empty folders are not shown: browsers only list folders that hold files.</p>

          <section className="pm-section" aria-labelledby="fo-ext">
            <div className="pm-section__head">
              <h2 className="pm-h" id="fo-ext">By file type</h2>
              <Button size="sm" variant="secondary" icon={copied === 'ext' ? 'check' : 'copy'} onClick={() => copy('ext', extTsv)}>{copied === 'ext' ? 'Copied' : 'Copy table'}</Button>
            </div>
            <DataTable label="By file type" columns={['Extension', 'Files', 'Size', 'Share']} rows={byExtRows} numeric={[1, 2, 3]} />
          </section>

          <section className="pm-section" aria-labelledby="fo-large">
            <h2 className="pm-h" id="fo-large">{Math.min(20, stats.largest.length)} largest files</h2>
            <DataTable label="Largest files" columns={['File', 'Size', 'Share']} rows={stats.largest.map((e) => [e.path, formatBytes(e.size), `${((e.size / Math.max(1, stats.total)) * 100).toFixed(1)}%`])} numeric={[1, 2]} wrap={[0]} />
          </section>

          <section className="pm-section" aria-labelledby="fo-deep">
            <h2 className="pm-h" id="fo-deep">Deepest paths</h2>
            <DataTable label="Deepest paths" columns={['Path', 'Levels']} rows={stats.deepest.map((e) => [e.path, String(depthOf(e.path))])} numeric={[1]} wrap={[0]} />
          </section>

          <section className="pm-section" aria-labelledby="fo-tree">
            <div className="pm-section__head">
              <h2 className="pm-h" id="fo-tree">Tree</h2>
              <Button size="sm" variant="secondary" icon={copied === 'tree' ? 'check' : 'copy'} onClick={() => copy('tree', tree)}>{copied === 'tree' ? 'Copied' : 'Copy tree'}</Button>
            </div>
            <pre className="pf-tree" tabIndex={0} aria-label="Folder tree" data-testid="fo-tree">{tree}</pre>
          </section>
        </div>
      )}
    </>
  );
}
