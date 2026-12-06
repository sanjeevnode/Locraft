export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB'];
  let v = bytes / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${v >= 100 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}

/** "−35%" when smaller, "+12%" when larger. Uses a real minus sign. */
export function formatChange(before: number, after: number): string {
  if (!before) return '';
  const pct = Math.round(((after - before) / before) * 100);
  if (pct === 0) return '0%';
  return pct < 0 ? `−${Math.abs(pct)}%` : `+${pct}%`;
}

export function extensionOf(name: string): string {
  const m = /\.([a-z0-9]+)$/i.exec(name);
  return m ? m[1].toLowerCase() : '';
}

export function baseName(name: string): string {
  return name.replace(/\.[a-z0-9]+$/i, '') || 'file';
}

/** Short upper-case format label for a file, from its extension. */
export function formatLabel(name: string): string {
  const ext = extensionOf(name);
  return (ext === 'jpeg' || ext === 'jfif' ? 'JPG' : ext || 'FILE').toUpperCase().slice(0, 4);
}

/**
 * Splits a file name for middle truncation: the head may be cut with an ellipsis,
 * the tail always stays visible. The tail is the extension plus the last word-like part of the name
 * (up to 8 characters, starting after a "-", "_", "." or space), or the last 4 characters.
 * "quarterly-report-2026-page-1.jpg" → { head: "quarterly-report-2026-", tail: "page-1.jpg" }
 */
export function splitFileName(name: string, max = 8, fallback = 4): { head: string; tail: string } {
  const dot = name.lastIndexOf('.');
  const ext = dot > 0 && name.length - dot <= 6 ? name.slice(dot) : '';
  const base = ext ? name.slice(0, dot) : name;
  const last = (k: number) => { const n = Math.min(k, base.length - 1); return n > 0 ? base.slice(base.length - n) : ''; };
  const window = last(max);
  const sep = window.search(/[-_. ][^-_. ]/);
  const keep = sep >= 0 ? window.slice(sep + 1) : last(fallback);
  const n = keep.length;
  return { head: base.slice(0, base.length - n), tail: base.slice(base.length - n) + ext };
}
