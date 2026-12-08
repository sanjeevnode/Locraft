import { useEffect, useRef, useState, type DragEvent, type MouseEvent, type ReactNode } from 'react';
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
  /** Once files are added the drop area shrinks to one line, and files can be dropped anywhere on the page. */
  compact?: boolean;
  /** Extra controls at the end of the compact line (Clear all). */
  extra?: ReactNode;
  className?: string;
}

const hasFiles = (e: globalThis.DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files');

/** Drag files onto it, tap anywhere on it, or use its button. Files are read in the browser only. */
export function Dropzone({ onFiles, accept = 'JPG, PNG, WebP', acceptTypes, maxSize, multiple = true, title = 'Drop files here', hint, buttonLabel = 'Choose files', active, compact = false, extra, className }: DropzoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const isActive = active ?? dragging;
  const emit = (list: FileList | null | undefined) => { if (list && list.length) onFiles?.(Array.from(list)); };
  const open = () => inputRef.current?.click();
  const emitRef = useRef(emit);
  emitRef.current = emit;
  // The page is drawn before its script runs: a file chosen in that moment is still on the input, so take it now.
  useEffect(() => {
    const el = inputRef.current;
    if (el?.files?.length) { emit(el.files); el.value = ''; }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // The compact line takes files dropped anywhere on the page.
  useEffect(() => {
    if (!compact) return;
    let depth = 0;
    const enter = (e: globalThis.DragEvent) => { if (hasFiles(e)) { depth++; setDragging(true); } };
    const leave = () => { depth = Math.max(0, depth - 1); if (!depth) setDragging(false); };
    const over = (e: globalThis.DragEvent) => { if (hasFiles(e)) e.preventDefault(); };
    const drop = (e: globalThis.DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setDragging(false);
      emitRef.current(e.dataTransfer?.files);
    };
    addEventListener('dragenter', enter);
    addEventListener('dragleave', leave);
    addEventListener('dragover', over);
    addEventListener('drop', drop);
    return () => { removeEventListener('dragenter', enter); removeEventListener('dragleave', leave); removeEventListener('dragover', over); removeEventListener('drop', drop); };
  }, [compact]);

  const input = (
    <input
      ref={inputRef} type="file" className="lc-sr" tabIndex={-1} aria-hidden="true" data-testid="file-input"
      multiple={multiple} accept={acceptTypes}
      onChange={(e) => { emit(e.target.files); e.target.value = ''; }}
    />
  );

  if (compact) {
    return (
      <div className={['lc-drop lc-drop--compact', isActive && 'lc-drop--active', className].filter(Boolean).join(' ')}>
        <Icon name="upload" size={20} />
        <p className="lc-drop__line">
          {isActive ? <b>Release to add files</b> : <>
            <button type="button" className="lc-drop__add" onClick={open}>{title}</button>
            <span className="lc-drop__more">: drop them anywhere on the page, or <button type="button" className="lc-drop__link" onClick={open}>choose files</button></span>
          </>}
        </p>
        {extra}
        {input}
      </div>
    );
  }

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
      <p className="lc-drop__accept">{accept.split(' · ').map((a) => <span key={a}>{a}</span>)}{maxSize ? <span>up to {maxSize}</span> : null}</p>
      <span className="lc-drop__privacy"><Icon name="shield" size={16} />Files stay on this device</span>
      {input}
    </div>
  );
}
