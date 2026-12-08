import { useEffect, useState } from 'react';
import { Badge } from './Badge';
import { Button } from './Button';
import { Icon, type IconName } from './Icon';
import { IconButton } from './IconButton';
import { extensionOf, splitFileName } from '@/lib/format';

export interface FileItemProps {
  name: string;
  size: string;
  /** Kept for screen readers and older callers; the row shows a picture of the file instead. */
  format?: string;
  /** The file itself: photos show as a small thumbnail. */
  file?: Blob;
  status?: 'queued' | 'processing' | 'done' | 'error';
  progress?: number;
  result?: string;
  saved?: string;
  error?: string;
  onDownload?: () => void;
  onRetry?: () => void;
  onRemove?: () => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  className?: string;
}

// Image types every current browser can draw; HEIC and TIFF fall back to the icon.
const DRAWABLE = /^image\/(jpeg|png|webp|gif|avif|bmp|svg\+xml)$/;
const ARCHIVES = new Set(['zip', 'rar', '7z', 'tar', 'gz', 'tgz', 'bz2', 'xz']);
const TEXTS = new Set(['txt', 'md', 'csv', 'json', 'xml', 'yaml', 'yml', 'html', 'htm', 'css', 'js', 'sql', 'log']);

function iconFor(name: string, type: string): IconName {
  const ext = extensionOf(name);
  if (type === 'application/pdf' || ext === 'pdf') return 'pdf';
  if (type.startsWith('image/') || ['heic', 'heif', 'tif', 'tiff'].includes(ext)) return 'image';
  if (ARCHIVES.has(ext)) return 'archive';
  if (TEXTS.has(ext) || type.startsWith('text/')) return 'text';
  if (['doc', 'docx', 'xls', 'xlsx', 'odt', 'rtf', 'epub'].includes(ext)) return 'document';
  return 'file';
}

/** A small preview of a photo, made from the file in memory and released when the row goes. */
function useThumb(file?: Blob) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!file || !DRAWABLE.test(file.type) || file.size > 40 * 1024 * 1024) { setUrl(null); return; }
    const u = URL.createObjectURL(file);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);
  return url;
}

/** One row per file: waiting, processing with progress, done with download, or failed with the reason. */
export function FileItem({ name, size, format, file, status = 'queued', progress = 0, result, saved, error, onDownload, onRetry, onRemove, onMoveUp, onMoveDown, className }: FileItemProps) {
  const pct = Math.max(0, Math.min(100, Math.round(progress)));
  const thumb = useThumb(file);
  const [broken, setBroken] = useState(false);
  const { head, tail } = splitFileName(name);
  return (
    <div className={['lc-file', status === 'error' && 'lc-file--error', className].filter(Boolean).join(' ')} data-status={status}>
      {thumb && !broken
        ? <img className="lc-file__thumb" src={thumb} alt="" onError={() => setBroken(true)} />
        : <span className="lc-file__fmt" aria-hidden="true" title={format}><Icon name={iconFor(name, file?.type ?? '')} size={20} /></span>}
      <div className="lc-file__main">
        <span className="lc-file__name" title={name}>
          <span className="lc-file__name-head">{head}</span>
          <span className="lc-file__name-tail">{tail}</span>
        </span>
        <div className="lc-file__meta">
          {status === 'done' ? <span className="lc-file__ok" aria-hidden="true"><Icon name="check" size={14} /></span> : null}
          {status === 'done' && result
            ? <span className="lc-file__sizes"><span className="lc-file__before">{size} → </span>{result}</span>
            : <span>{size}</span>}
          {status === 'queued' ? <span className="lc-file__word">Waiting</span> : null}
          {status === 'processing' ? <span><span className="lc-file__word">Processing </span>{pct}%</span> : null}
          {status === 'done' && saved ? <span className="lc-file__saved">{saved}</span> : null}
          {status === 'done' ? <Badge tone="success" icon="check" className="lc-file__badge">Done</Badge> : null}
          {status === 'error' ? <Badge tone="danger" icon="x" className="lc-file__badge">Failed</Badge> : null}
        </div>
        {status === 'processing' ? (
          <div className="lc-progress" role="progressbar" aria-label={`Progress for ${name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
            <div className="lc-progress__bar" style={{ width: `${pct}%` }} />
          </div>
        ) : null}
        {status === 'error' && error ? <span className="lc-file__error">{error}</span> : null}
      </div>
      <div className="lc-file__actions">
        {onMoveUp ? <IconButton icon="arrow-up" label={`Move ${name} up`} size="sm" onClick={onMoveUp} /> : null}
        {onMoveDown ? <IconButton icon="arrow-down" label={`Move ${name} down`} size="sm" onClick={onMoveDown} /> : null}
        {status === 'done' && onDownload ? <IconButton icon="download" label={`Download ${name}`} onClick={onDownload} /> : null}
        {status === 'error' && onRetry ? <Button size="sm" variant="ghost" icon="refresh" onClick={onRetry}>Retry</Button> : null}
        {onRemove ? <IconButton icon="x" label={`${status === 'processing' ? 'Cancel' : 'Remove'} ${name}`} onClick={onRemove} /> : null}
      </div>
    </div>
  );
}
