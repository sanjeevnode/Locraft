import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { extensionOf } from '@/lib/format';

const TEXT_EXT = new Set(['txt', 'csv', 'tsv', 'json', 'md', 'markdown', 'html', 'htm', 'xml', 'svg', 'css', 'js', 'sql', 'yaml', 'yml', 'webmanifest', 'log']);
const MAX_TEXT = 512 * 1024;

export function previewKind(blob: Blob, name: string): 'image' | 'text' | null {
  const ext = extensionOf(name);
  if (blob.type.startsWith('image/') && ext !== 'ico' && ext !== 'svg') return 'image';
  if ((blob.type.startsWith('text/') || blob.type === 'application/json' || TEXT_EXT.has(ext)) && blob.size <= MAX_TEXT) return 'text';
  return null;
}

/** Shows a result before download: the picture, or the first part of the text with a Copy button. */
export function ResultPreview({ blob, name, as }: { blob: Blob; name: string; as?: 'image' | 'text' }) {
  const kind = as ?? previewKind(blob, name);
  const [url, setUrl] = useState<string | null>(null);
  const [text, setText] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (kind === 'image') {
      const u = URL.createObjectURL(blob);
      setUrl(u);
      return () => URL.revokeObjectURL(u);
    }
    if (kind === 'text') {
      let alive = true;
      blob.text().then((t) => { if (alive) setText(t); });
      return () => { alive = false; };
    }
    return undefined;
  }, [blob, kind]);

  if (kind === 'image') {
    return url ? <div className="preview preview--image"><img src={url} alt={`Preview of ${name}`} /></div> : null;
  }
  if (kind === 'text' && text !== null) {
    return (
      <div className="preview preview--text">
        <textarea className="textarea textarea--mono" readOnly value={text} aria-label={`Preview of ${name}`} spellCheck={false} />
        <div className="preview__actions">
          <Button size="sm" variant="secondary" icon={copied ? 'check' : 'copy'} onClick={async () => {
            try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* clipboard blocked */ }
          }}>{copied ? 'Copied' : 'Copy text'}</Button>
        </div>
      </div>
    );
  }
  return null;
}
