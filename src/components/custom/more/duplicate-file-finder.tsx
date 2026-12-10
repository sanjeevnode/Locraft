// Duplicate File Finder: files of the same size are compared by a hash of their contents (xxHash128 from
// hash-wasm, read in 4 MB pieces), then listed in groups with the space that removing copies would free.
import { useEffect, useRef, useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { downloadBlob } from '@/lib/download';
import { formatBytes } from '@/lib/format';
import { csvLine, groupBy, reclaimable, sameSizeGroups } from '@/engines/more/lib/pdf-more';
import { BatchStyle, FolderBar, FolderDrop, Progress, Stats, useRecordOnce, type Picked } from '@/engines/more/lib/pdf-more-ui';

const CHUNK = 4 * 1024 * 1024;
const PAGE = 50;

interface Item { path: string; size: number; file: File; hash?: string }
interface Result { groups: Item[][]; files: number; candidates: number; bytesRead: number; failed: number; capped: boolean }

async function hashAll(items: Item[], onProgress: (done: number, total: number) => void, alive: () => boolean): Promise<number> {
  const { createXXHash128 } = await import('hash-wasm');
  const hasher = await createXXHash128();
  const total = items.reduce((s, i) => s + i.size, 0);
  let done = 0, failed = 0, lastTick = performance.now();
  for (const it of items) {
    if (!alive()) return failed;
    hasher.init();
    try {
      for (let off = 0; off < it.size; off += CHUNK) {
        hasher.update(new Uint8Array(await it.file.slice(off, off + CHUNK).arrayBuffer()));
        done += Math.min(CHUNK, it.size - off);
        if (performance.now() - lastTick > 100) { onProgress(done, total); lastTick = performance.now(); await new Promise((r) => setTimeout(r, 0)); if (!alive()) return failed; }
      }
      it.hash = `${it.size}:${hasher.digest('hex')}`;
    } catch { failed++; it.hash = undefined; }
  }
  onProgress(total, total);
  return failed;
}

export default function DuplicateFileFinder({ slug }: { slug: string; name: string }) {
  const [picked, setPicked] = useState<{ files: Picked[]; capped: boolean } | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [progress, setProgress] = useState<[number, number]>([0, 1]);
  const [shown, setShown] = useState(PAGE);
  const record = useRecordOnce(slug);
  const run = useRef(0);

  useEffect(() => {
    setResult(null); setShown(PAGE); setProgress([0, 1]);
    if (!picked) return;
    const id = ++run.current;
    const alive = () => run.current === id;
    (async () => {
      const items: Item[] = picked.files.map((p) => ({ path: p.path, size: p.file.size, file: p.file }));
      const candidates = sameSizeGroups(items).flat();
      const failed = await hashAll(candidates, (d, t) => { if (alive()) setProgress([d, t]); }, alive);
      if (!alive()) return;
      const groups = groupBy(candidates.filter((c) => c.hash), (c) => c.hash!)
        .map((g) => g.sort((a, b) => a.path.localeCompare(b.path)))
        .sort((a, b) => (b.length - 1) * b[0].size - (a.length - 1) * a[0].size);
      setResult({ groups, files: items.length, candidates: candidates.length, bytesRead: candidates.reduce((s, c) => s + c.size, 0), failed, capped: picked.capped });
      record();
    })();
    return () => { run.current++; };
  }, [picked, record]);

  const csv = () => {
    if (!result) return;
    const lines = [csvLine(['Group', 'Copies', 'Size (bytes)', 'Size', 'Path'])];
    result.groups.forEach((g, i) => g.forEach((f) => lines.push(csvLine([i + 1, g.length, f.size, formatBytes(f.size), f.path]))));
    downloadBlob(new Blob([lines.join('\r\n') + '\r\n'], { type: 'text/csv;charset=utf-8' }), 'duplicate-files.csv');
  };

  const root = picked?.files[0]?.path.includes('/') ? picked.files[0].path.split('/')[0] : null;
  const free = result ? reclaimable(result.groups) : 0;
  const dupFiles = result ? result.groups.reduce((s, g) => s + g.length - 1, 0) : 0;

  return (
    <>
      <BatchStyle />
      {!picked ? (
        <FolderDrop title="Drop a folder here" hint="Or choose many files. Files of the same size are compared by their contents." onPick={(files, capped) => setPicked({ files, capped })} />
      ) : (
        <div className="pf">
          <FolderBar
            title={root ? `${root}/` : `${picked.files.length.toLocaleString('en-US')} files`}
            meta={`${picked.files.length.toLocaleString('en-US')} files, ${formatBytes(picked.files.reduce((s, p) => s + p.file.size, 0))}`}
            onReset={() => setPicked(null)} onDownload={result?.groups.length ? csv : undefined} />
          {!result ? <Progress value={progress[0] / Math.max(1, progress[1])} label={`Comparing files of the same size… ${formatBytes(progress[0])} of ${formatBytes(progress[1])}`} /> : (
            <>
              <Stats items={[['Files checked', result.files.toLocaleString('en-US')], ['Duplicate groups', result.groups.length.toLocaleString('en-US')], ['Extra copies', dupFiles.toLocaleString('en-US')], ['Space to free', formatBytes(free)]]} />
              {result.capped ? <Alert tone="warning" title="Only the first 100,000 files were read">Choose a smaller folder to check the rest.</Alert> : null}
              {result.failed ? <Alert tone="warning" title={`${result.failed} files could not be read`}>They may have been moved or are locked by another app. They are left out.</Alert> : null}
              {!result.groups.length ? <Alert tone="success" title="No duplicates found">{result.candidates ? `${result.candidates.toLocaleString('en-US')} files had the same size as another file, but their contents differ.` : 'No two files have the same size, so none can be identical.'} Empty files are not counted.</Alert> : (
                <>
                  <p className="pm-muted">Keeping one file of each group and removing the other copies would free {formatBytes(free)}. Nothing is deleted here: use the list to tidy up in your file manager.</p>
                  <ol className="pf-groups" aria-label="Groups of identical files">
                    {result.groups.slice(0, shown).map((g, i) => (
                      <li key={g[0].hash} className="pf-group">
                        <div className="pf-group__head"><span>{g.length} identical files, {formatBytes(g[0].size)} each</span><span className="pf-group__free">{formatBytes((g.length - 1) * g[0].size)} to free</span></div>
                        <ul aria-label={`Group ${i + 1}`}>{g.map((f) => <li key={f.path}><span>{f.path}</span></li>)}</ul>
                      </li>
                    ))}
                  </ol>
                  {result.groups.length > shown ? <Button variant="secondary" className="pf-more" onClick={() => setShown((s) => s + PAGE)}>Show {Math.min(PAGE, result.groups.length - shown)} more groups</Button> : null}
                </>
              )}
            </>
          )}
        </div>
      )}
    </>
  );
}
