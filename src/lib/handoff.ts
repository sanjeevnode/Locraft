// Passes files from one page to the next (a dropped file to the tool you pick, or a result to the
// next step), using this browser's IndexedDB. Nothing leaves the device; the files are removed as
// soon as the next page picks them up, and ignored after 15 minutes.
import { useEffect } from 'react';

const DB = 'locraft-handoff';
const STORE = 'files';
const KEY = 'pending';
const MAX_AGE = 15 * 60 * 1000;
export const HANDOFF_PARAM = 'with';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return open().then((db) => new Promise<T>((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = run(t.objectStore(STORE));
    t.oncomplete = () => { db.close(); resolve(req.result); };
    t.onerror = () => { db.close(); reject(t.error); };
  }));
}

/** Keeps files for the next page. Results (blob + name) become File objects. */
export async function stashFiles(files: (File | { blob: Blob; name: string })[]) {
  const list = files.map((f) => (f instanceof File ? f : new File([f.blob], f.name, { type: f.blob.type })));
  await tx('readwrite', (s) => s.put({ at: Date.now(), files: list }, KEY));
}

/** Takes the files waiting for this page, once. */
export async function takeFiles(): Promise<File[]> {
  try {
    const rec = await tx<{ at: number; files: File[] } | undefined>('readonly', (s) => s.get(KEY));
    await tx('readwrite', (s) => s.delete(KEY));
    if (!rec || Date.now() - rec.at > MAX_AGE) return [];
    return rec.files ?? [];
  } catch { return []; }
}

/** Opens a tool with files: stores them, then goes to the tool page with ?with=files. */
export async function openWithFiles(href: string, files: (File | { blob: Blob; name: string })[]) {
  try { await stashFiles(files); location.href = `${href}?${HANDOFF_PARAM}=files`; }
  catch { location.href = href; }
}

/** On a tool page opened with ?with=files: hands the waiting files to `onFiles` and tidies the address. */
export function useHandoff(onFiles: (files: File[]) => void) {
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (params.get(HANDOFF_PARAM) !== 'files') return;
    params.delete(HANDOFF_PARAM);
    history.replaceState(null, '', `${location.pathname}${params.size ? `?${params}` : ''}${location.hash}`);
    takeFiles().then((files) => { if (files.length) onFiles(files); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

export async function clearHandoff() {
  try { await new Promise<void>((res) => { const r = indexedDB.deleteDatabase(DB); r.onsuccess = r.onerror = r.onblocked = () => res(); }); } catch { /* none */ }
}
