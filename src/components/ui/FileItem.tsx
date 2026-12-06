import { Badge } from './Badge';
import { Button } from './Button';
import { IconButton } from './IconButton';
import { splitFileName } from '@/lib/format';

export interface FileItemProps {
  name: string;
  size: string;
  format?: string;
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

/** One row per file: waiting, processing with progress, done with download, or failed with reason. */
export function FileItem({ name, size, format = 'FILE', status = 'queued', progress = 0, result, saved, error, onDownload, onRetry, onRemove, onMoveUp, onMoveDown, className }: FileItemProps) {
  const pct = Math.max(0, Math.min(100, Math.round(progress)));
  return (
    <div className={['lc-file', status === 'error' && 'lc-file--error', className].filter(Boolean).join(' ')} data-status={status}>
      <span className="lc-file__fmt" aria-hidden="true">{format}</span>
      <div className="lc-file__main">
        <span className="lc-file__name" title={name}>
          <span className="lc-file__name-head">{splitFileName(name).head}</span>
          <span className="lc-file__name-tail">{splitFileName(name).tail}</span>
        </span>
        <div className="lc-file__meta">
          {status === 'done' && result
            ? <><span className="lc-file__before">{size} →</span><span>{result}</span></>
            : <span>{size}</span>}
          {status === 'queued' ? <span>· Waiting</span> : null}
          {status === 'processing' ? <span>· <span className="lc-file__word">Processing </span>{pct}%</span> : null}
          {status === 'done' && saved ? <span className="lc-file__saved">{saved}</span> : null}
          {status === 'done' ? <Badge tone="success" icon="check">Done</Badge> : null}
          {status === 'error' ? <Badge tone="danger" icon="x">Failed</Badge> : null}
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
        {status === 'done' && onDownload ? <Button size="sm" variant="secondary" icon="download" onClick={onDownload}>Download</Button> : null}
        {status === 'error' && onRetry ? <Button size="sm" variant="ghost" icon="refresh" onClick={onRetry}>Retry</Button> : null}
        {onRemove ? <IconButton icon="x" label={`${status === 'processing' ? 'Cancel' : 'Remove'} ${name}`} onClick={onRemove} /> : null}
      </div>
    </div>
  );
}
