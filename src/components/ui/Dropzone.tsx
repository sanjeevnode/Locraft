import { useEffect, useRef, useState, type DragEvent, type MouseEvent } from 'react';
import { Button } from './Button';
import { Icon } from './Icon';

export interface DropzoneProps {
  onFiles?: (files: File[]) => void;
  accept?: string;
  acceptTypes?: string;
  maxSize?: string;
  multiple?: boolean;
  title?: string;
  hint?: string;
  buttonLabel?: string;
  active?: boolean;
  className?: string;
}

/** Drag files onto it, tap anywhere on it, or use its button. Files are read in the browser only. */
export function Dropzone({ onFiles, accept = 'JPG, PNG, WebP', acceptTypes, maxSize, multiple = true, title = 'Drop files here', hint, buttonLabel = 'Choose files', active, className }: DropzoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const isActive = active ?? dragging;
  const emit = (list: FileList | null | undefined) => { if (list && list.length) onFiles?.(Array.from(list)); };
  const open = () => inputRef.current?.click();
  // The page is drawn before its script runs: a file chosen in that moment is still on the input, so take it now.
  useEffect(() => {
    const el = inputRef.current;
    if (el?.files?.length) { emit(el.files); el.value = ''; }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div
      className={['lc-drop', isActive && 'lc-drop--active', className].filter(Boolean).join(' ')}
      onDragOver={(e: DragEvent) => { e.preventDefault(); setDragging(true); }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e: DragEvent) => { e.preventDefault(); setDragging(false); emit(e.dataTransfer?.files); }}
      onClick={(e: MouseEvent) => { if ((e.target as HTMLElement).closest('button, input, a')) return; open(); }}
    >
      <span className="lc-drop__icon" aria-hidden="true"><Icon name="upload" size={24} /></span>
      <p className="lc-drop__title">{isActive ? 'Release to add files' : title}</p>
      {hint ? <p className="lc-drop__hint">{hint}</p> : null}
      <Button variant="secondary" onClick={open}>{buttonLabel}</Button>
      <p className="lc-drop__accept">{accept}{maxSize ? ` · up to ${maxSize}` : ''}</p>
      <span className="lc-drop__privacy"><Icon name="shield" size={16} />Files stay on this device</span>
      <input
        ref={inputRef} type="file" className="lc-sr" tabIndex={-1} aria-hidden="true" data-testid="file-input"
        multiple={multiple} accept={acceptTypes}
        onChange={(e) => { emit(e.target.files); e.target.value = ''; }}
      />
    </div>
  );
}
