// What you did, kept only in this browser: which tool, when, how many files and the settings.
// Never the files, their names or their contents.
import { useEffect, useState } from 'react';
import type { Options } from '@/engines/kit';
import { clearHandoff } from './handoff';
import { clearStatsQueue, countRun } from './stats';

export interface HistoryEntry { id: string; slug: string; at: number; files: number; options?: Options }

const KEY = 'locraft-history';
const MAX = 60;
const EVENT = 'locraft-history';

export function readHistory(): HistoryEntry[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(list) ? list.filter((e) => e && typeof e.slug === 'string' && typeof e.at === 'number') : [];
  } catch { return []; }
}

function write(list: HistoryEntry[]) {
  try { localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX))); } catch { /* storage full or blocked */ }
  window.dispatchEvent(new Event(EVENT));
}

/** Settings worth repeating: plain values only, and never text a person typed that could be private (passwords). */
function cleanOptions(o?: Options): Options | undefined {
  if (!o) return undefined;
  const out: Options = {};
  for (const [k, v] of Object.entries(o)) {
    if (/pass|secret|owner/i.test(k)) continue;
    if (typeof v === 'string' && v.length > 200) continue;
    out[k] = v;
  }
  return out;
}

/** Records one use of a tool. Uses of the same tool within a minute are merged. */
export function recordUse(slug: string, files = 0, options?: Options) {
  // The anonymous count of the same use: the tool's name and how many files, nothing else.
  countRun(slug, Math.max(1, files));
  const list = readHistory();
  const now = Date.now();
  const last = list[0];
  if (last && last.slug === slug && now - last.at < 60_000) {
    last.at = now;
    last.files += files;
    last.options = cleanOptions(options) ?? last.options;
    write(list);
    return;
  }
  write([{ id: `${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`, slug, at: now, files, options: cleanOptions(options) }, ...list]);
}

export function clearHistory() { write([]); }
export function findEntry(id: string) { return readHistory().find((e) => e.id === id); }

/** The most recent distinct tools, newest first. */
export function recentSlugs(list: HistoryEntry[], n = 6): string[] {
  const seen: string[] = [];
  for (const e of list) if (!seen.includes(e.slug)) { seen.push(e.slug); if (seen.length === n) break; }
  return seen;
}

/** Live history: updates when this tab or another one records a use. */
export function useHistory() {
  const [list, setList] = useState<HistoryEntry[]>([]);
  useEffect(() => {
    const update = () => setList(readHistory());
    update();
    window.addEventListener(EVENT, update);
    const onStorage = (e: StorageEvent) => { if (e.key === KEY) update(); };
    window.addEventListener('storage', onStorage);
    return () => { window.removeEventListener(EVENT, update); window.removeEventListener('storage', onStorage); };
  }, []);
  return list;
}

/** Settings saved with a history entry, when the page was opened with ?repeat=<id>. */
export function repeatOptions(): Options | null {
  try {
    const id = new URLSearchParams(location.search).get('repeat');
    return id ? findEntry(id)?.options ?? null : null;
  } catch { return null; }
}

export function timeAgo(at: number, now = Date.now()): string {
  const s = Math.round((now - at) / 1000);
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d < 7) return `${d} day${d === 1 ? '' : 's'} ago`;
  return new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** Removes everything Locraft keeps in this browser: history, favourites, theme, tools' saved settings
 *  (timers, remembered business details) and offline copies.
 *  The stats switch keeps its setting: clearing data must not turn counting back on. */
export async function clearAllData() {
  try {
    const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i) ?? '');
    for (const k of keys) if (k.startsWith('locraft-') && k !== 'locraft-stats') localStorage.removeItem(k);
  } catch { /* blocked */ }
  window.dispatchEvent(new Event(EVENT));
  try { for (const k of await caches.keys()) if (k.startsWith('locraft-')) await caches.delete(k); } catch { /* no cache storage */ }
  try { await new Promise<void>((res) => { const r = indexedDB.deleteDatabase('keyval-store'); r.onsuccess = r.onerror = r.onblocked = () => res(); }); } catch { /* none */ }
  await clearHandoff();
  clearStatsQueue();
}
