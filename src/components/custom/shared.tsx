import { useEffect, useState, type ReactNode } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Dropzone } from '@/components/ui/Dropzone';
import { Icon } from '@/components/ui/Icon';
import { messageFor } from '@/engines/errors';
import { formatBytes, splitFileName } from '@/lib/format';
import { Loading } from '@/components/ui/PaperStack';

/** Asks for one file, then shows its name with a "Choose another" button. */
export function SingleFile({ file, onFile, accept, acceptTypes, title }: { file: File | null; onFile: (f: File | null) => void; accept: string; acceptTypes: string; title: string }) {
  if (!file) return <Dropzone onFiles={(f) => onFile(f[0] ?? null)} accept={accept} acceptTypes={acceptTypes} multiple={false} title={title} buttonLabel="Choose a file" />;
  return (
    <div className="studio__file">
      <span className="studio__file-name" title={file.name}>{file.name}</span>
      <span className="muted">{formatBytes(file.size)}</span>
      <Button size="sm" variant="ghost" icon="refresh" onClick={() => onFile(null)}>Choose another</Button>
    </div>
  );
}

/** The editor layout: work area on the left, settings and the download button on the right. */
export function Studio({ stage, panel, bar, label }: { stage: ReactNode; panel: ReactNode; bar?: ReactNode; label: string }) {
  return (
    <div className="studio">
      <div className="studio__main">{stage}</div>
      <aside className="runner__panel studio__panel" aria-label={`${label} settings`}>
        {panel}
        <p className="runner__note"><Icon name="shield" size={16} />Runs in this tab, nothing is uploaded</p>
      </aside>
      {bar ? <div className="runner__actionbar studio__actionbar">{bar}</div> : null}
    </div>
  );
}

/** A file name on one line: cut in the middle, the end and extension always shown, spaces kept. */
export function FileName({ name, className }: { name: string; className?: string }) {
  const { head, tail } = splitFileName(name);
  return (
    <span className={['lc-file__name', className].filter(Boolean).join(' ')} title={name}>
      <span className="lc-file__name-head">{head}</span>
      <span className="lc-file__name-tail">{tail}</span>
    </span>
  );
}

export interface WorkbenchProps {
  /** The tool's name, for screen readers. */
  label: string;
  file: File | null;
  onFile: (f: File | null) => void;
  accept: string;
  acceptTypes: string;
  /** "Drop a PDF here" */
  dropTitle: string;
  /** One sentence under it: what the tool does with the file. */
  dropHint?: string;
  /** Under the name: pages, size… Defaults to the file size. */
  meta?: ReactNode;
  /** Top-bar extras on wide screens (undo, redo, zoom). Phones get them in the tool bar. */
  actions?: ReactNode;
  /** The one main action. Its name stays "Download" for everyone; phones show only the icon. */
  download?: { onClick: () => void; disabled?: boolean; busy?: boolean; label?: string };
  /** Tool buttons (use the class "bench__tool"). On phones this row becomes the bottom bar. */
  tools?: ReactNode;
  /** A short hint at the end of the tool row (wide screens). */
  hint?: ReactNode;
  /** An optional second row (find and redact, crop shapes…). */
  subbar?: ReactNode;
  /** A rail on the left of the canvas (page thumbnails). */
  rail?: ReactNode;
  /** Settings for the selected item: a small floating bar over the canvas, only while something is selected. */
  props?: ReactNode;
  /** A quiet line under the canvas (page, number of changes). */
  foot?: ReactNode;
  /** True while the file is being opened. */
  loading?: boolean;
  /** Errors, results and "Continue with", under the workbench. */
  below?: ReactNode;
  children?: ReactNode;
}

/**
 * The hands-on editors' layout. Before a file: one wide drop area and nothing else. With a file: a top bar
 * (name, Choose another, Download), the tools, and the file itself as large as the screen allows.
 */
export function Workbench(p: WorkbenchProps) {
  if (!p.file) {
    return (
      <div className="bench-start">
        <Dropzone onFiles={(f) => p.onFile(f[0] ?? null)} accept={p.accept} acceptTypes={p.acceptTypes} multiple={false} title={p.dropTitle} hint={p.dropHint} buttonLabel="Choose a file" />
        {p.below}
      </div>
    );
  }
  return (
    <>
      <div className={['bench', p.tools ? 'bench--tools' : '', p.props ? 'bench--props' : ''].join(' ')} aria-label={p.label}>
        <div className="bench__top">
          <div className="bench__doc">
            <FileName name={p.file.name} className="bench__name" />
            <span className="bench__meta">{p.meta ?? formatBytes(p.file.size)}</span>
          </div>
          <Button variant="ghost" size="sm" icon="refresh" className="bench__another" onClick={() => p.onFile(null)}>Choose another</Button>
          {p.actions ? <div className="bench__actions">{p.actions}</div> : null}
          {p.download ? (
            <Button variant="primary" size="md" icon="download" className="bench__download" disabled={p.download.disabled || p.download.busy} aria-busy={p.download.busy || undefined} onClick={p.download.onClick}>
              {p.download.busy ? 'Working…' : p.download.label ?? 'Download'}
            </Button>
          ) : null}
        </div>
        {p.tools ? <div className="bench__tools" role="toolbar" aria-label="Tools">{p.tools}{p.hint ? <span className="bench__hint">{p.hint}</span> : null}</div> : null}
        {p.subbar ? <div className="bench__subbar">{p.subbar}</div> : null}
        <div className={['bench__body', p.rail ? 'bench__body--rail' : ''].join(' ')}>
          {p.rail ? <nav className="bench__rail" aria-label="Pages">{p.rail}</nav> : null}
          <div className="bench__canvas">
            {p.props ? <div className="bench__props" role="toolbar" aria-label="Selected item">{p.props}</div> : null}
            {p.loading ? <Loading label={`Opening ${p.file.name}`} /> : p.children}
          </div>
        </div>
        {p.foot ? <div className="bench__foot">{p.foot}</div> : null}
      </div>
      {p.below}
    </>
  );
}

/** Decodes an image file into a canvas (rotated in quarter turns if asked). */
export function useImageCanvas(file: File | null, quarterTurns = 0) {
  const [state, setState] = useState<{ canvas: HTMLCanvasElement | null; error: string | null; loading: boolean }>({ canvas: null, error: null, loading: false });
  useEffect(() => {
    if (!file) { setState({ canvas: null, error: null, loading: false }); return; }
    let alive = true;
    setState((s) => ({ ...s, loading: true, error: null }));
    (async () => {
      try {
        const { decodeImage, makeCanvas } = await import('@/engines/image');
        const img = await decodeImage(file, 2);
        try {
          const turn = ((quarterTurns % 4) + 4) % 4;
          const swap = turn % 2 === 1;
          const { canvas, ctx } = makeCanvas(swap ? img.height : img.width, swap ? img.width : img.height);
          ctx.translate(canvas.width / 2, canvas.height / 2);
          ctx.rotate((turn * Math.PI) / 2);
          ctx.drawImage(img.source, -img.width / 2, -img.height / 2, img.width, img.height);
          if (alive) setState({ canvas, error: null, loading: false });
        } finally { img.close(); }
      } catch (e) {
        if (alive) setState({ canvas: null, error: messageFor(e).message, loading: false });
      }
    })();
    return () => { alive = false; };
  }, [file, quarterTurns]);
  return state;
}

export function ErrorNote({ text }: { text: string | null }) {
  return text ? <Alert tone="danger" title="Could not open this file">{text}</Alert> : null;
}

/** Puts an existing canvas into the page (React cannot render canvas objects directly). */
export function CanvasView({ canvas, className, label }: { canvas: HTMLCanvasElement; className?: string; label: string }) {
  return (
    <div
      className={className}
      role="img"
      aria-label={label}
      ref={(el) => {
        if (!el) return;
        if (el.firstChild !== canvas) { el.replaceChildren(canvas); }
      }}
    />
  );
}

export function useObjectUrl(blob: Blob | null) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!blob) { setUrl(null); return; }
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return url;
}
