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
