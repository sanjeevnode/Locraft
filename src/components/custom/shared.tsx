import { useEffect, useState, type ReactNode } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Dropzone } from '@/components/ui/Dropzone';
import { Icon } from '@/components/ui/Icon';
import { messageFor } from '@/engines/errors';
import { formatBytes } from '@/lib/format';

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
        <p className="runner__note"><Icon name="shield" size={16} />Runs in this tab. Nothing is uploaded.</p>
      </aside>
      {bar ? <div className="runner__actionbar studio__actionbar">{bar}</div> : null}
    </div>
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
