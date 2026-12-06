import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { openWithFiles } from '@/lib/handoff';
import { convertsTo, toolsFor, type Match } from '@/lib/match';
import { formatBytes } from '@/lib/format';
import { tileUrl, toolUrl } from '@/tools/registry';

interface Found { file: File; kind: string; mismatch: string | null; best: Match[]; any: Match[] }
const SHOWN = 9;

/**
 * "What can I do with this file?" Drop a file anywhere on the home page (or choose one): Locraft
 * reads its first bytes to tell what it really is, then lists the tools that open it. Picking one
 * opens that tool with the file already added. The file never leaves this device.
 */
export default function FileFinder() {
  const [found, setFound] = useState<Found | null>(null);
  const [dragging, setDragging] = useState(false);
  const [all, setAll] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const depth = useRef(0);

  async function inspect(file: File) {
    const { detectFile, mimeForExtension } = await import('@/engines/files');
    const { extensionOf } = await import('@/lib/format');
    const d = await detectFile(file).catch(() => null);
    const ext = extensionOf(file.name);
    // Match on what the file really is, so a misnamed file still finds the right tools.
    // Plain text has no signature: there the name (.json, .csv, .md…) says more than the bytes.
    const text = !d || d.ext === 'txt';
    const probe = text
      ? { name: file.name, type: file.type || mimeForExtension(file.name) || (d ? 'text/plain' : '') }
      : { name: d.ext && ext !== d.ext ? `${file.name}.${d.ext}` : file.name, type: d.mime };
    const { best, any } = await toolsFor(probe);
    const sameExt = !d || !ext || d.ext === ext || (d.ext === 'jpg' && ext === 'jpeg') || (d.ext === 'tiff' && ext === 'tif') || d.ext === 'txt';
    setAll(false);
    setFound({ file, kind: d?.name ?? (ext ? `${ext.toUpperCase()} file` : 'File'), mismatch: sameExt ? null : `Named .${ext}, but it is really a ${d!.name}.`, best, any });
    document.body.classList.add('is-searching');
    requestAnimationFrame(() => panelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
  }

  // Drag a file over any part of the page.
  useEffect(() => {
    const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files');
    const enter = (e: DragEvent) => { if (!hasFiles(e)) return; e.preventDefault(); depth.current++; setDragging(true); };
    const over = (e: DragEvent) => { if (hasFiles(e)) e.preventDefault(); };
    const leave = () => { depth.current = Math.max(0, depth.current - 1); if (!depth.current) setDragging(false); };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth.current = 0;
      setDragging(false);
      const f = e.dataTransfer?.files?.[0];
      if (f) inspect(f);
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragover', over);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    return () => { window.removeEventListener('dragenter', enter); window.removeEventListener('dragover', over); window.removeEventListener('dragleave', leave); window.removeEventListener('drop', drop); };
  }, []);

  const close = () => { setFound(null); document.body.classList.remove('is-searching'); };
  const open = (m: Match) => found && openWithFiles(toolUrl(m.tool), [found.file]);
  const formats = found ? convertsTo(found.best) : [];
  const list = found ? (all ? found.best : found.best.slice(0, SHOWN)) : [];

  return (
    <>
      <p className="finder__prompt">
        <button type="button" className="finder__pick" onClick={() => inputRef.current?.click()}>
          <Icon name="upload" size={16} />Or drop any file to see what you can do with it
        </button>
        <input ref={inputRef} type="file" className="lc-sr" tabIndex={-1} aria-hidden="true" data-testid="finder-input" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) inspect(f); }} />
      </p>
      {dragging ? <div className="finder__overlay" aria-hidden="true"><div><Icon name="upload" size={28} /><b>Drop to find tools for this file</b><span>It stays on this device</span></div></div> : null}
      {found && document.getElementById('finder-slot') ? createPortal(
        <section className="finder" ref={panelRef} aria-label="Tools for your file" aria-live="polite">
          <div className="finder__head">
            <div>
              <h2 className="h-section">{found.kind}</h2>
              <p className="finder__meta"><span title={found.file.name}>{found.file.name}</span> · {formatBytes(found.file.size)}</p>
              {found.mismatch ? <p className="finder__warn"><Icon name="alert" size={16} />{found.mismatch}</p> : null}
            </div>
            <IconButton icon="x" label="Close" onClick={close} />
          </div>
          {found.best.length === 0 ? (
            <p className="muted">No tool opens this kind of file yet. The tools below work with any file.</p>
          ) : null}
          {formats.length ? (
            <div className="finder__formats">
              <span className="finder__label">Convert to</span>
              {formats.map((f) => <button key={f.format} type="button" className="lc-chip" onClick={() => open({ tool: f.tool, fit: 'exact' })}>{f.format}</button>)}
            </div>
          ) : null}
          {list.length ? (
            <div className="tool-list finder__list">
              {list.map((m) => (
                <button key={m.tool.slug} type="button" className="finder__tool" onClick={() => open(m)}>
                  <img src={tileUrl(m.tool.tile)} alt="" width="40" height="40" />
                  <span><b>{m.tool.name}</b><span>{m.tool.description}</span></span>
                </button>
              ))}
            </div>
          ) : null}
          {found.best.length > SHOWN && !all ? <Button variant="ghost" size="sm" onClick={() => setAll(true)}>Show all {found.best.length} tools</Button> : null}
          {found.any.length ? (
            <details className="finder__any">
              <summary>Tools for any file ({found.any.length})</summary>
              <div className="tool-list finder__list">
                {found.any.map((m) => (
                  <button key={m.tool.slug} type="button" className="finder__tool" onClick={() => open(m)}>
                    <img src={tileUrl(m.tool.tile)} alt="" width="40" height="40" />
                    <span><b>{m.tool.name}</b><span>{m.tool.description}</span></span>
                  </button>
                ))}
              </div>
            </details>
          ) : null}
          <p className="runner__note"><Icon name="shield" size={16} />Read on this device. Pick a tool and the file opens in it, without uploading.</p>
        </section>,
        document.getElementById('finder-slot')!,
      ) : null}
    </>
  );
}
