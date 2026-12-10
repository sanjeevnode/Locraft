import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Workbench } from '@/components/custom/shared';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { recordUse } from '@/lib/history';
import { formatBytes } from '@/lib/format';
import { asciiOf, inspectBytes, offsetHex, parseHexPattern, parseOffset, searchBlob, textPattern, type Pattern } from '@/engines/more/lib/dev-playgrounds';
// Inlined, so these styles load only on this page, not on every tool page.
import css from './hex-viewer.css?inline';

/** Files are read in 64 KB slices, and at most this many slices are kept in memory. */
const CHUNK = 65536;
const MAX_CHUNKS = 96;
const ROW_H = 24;
/** Browsers cannot scroll an element taller than about 17 million pixels, so very long files scroll in proportion. */
const MAX_H = 8_000_000;
type Bpr = 8 | 16 | 32;
const hex2 = (b: number) => (b < 0 ? '--' : b.toString(16).toUpperCase().padStart(2, '0'));
const num = (n: number) => n.toLocaleString('en-US');

/** A row of choices with arrow-key movement, like the segmented controls in the settings. */
function Seg<T extends string | number>({ label, value, options, onChange, className }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void; className?: string }) {
  return (
    <div className={['seg', className].filter(Boolean).join(' ')} role="radiogroup" aria-label={label} onKeyDown={(e) => {
      const dir = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
      if (!dir) return;
      e.preventDefault();
      const i = (options.findIndex(([v]) => v === value) + dir + options.length) % options.length;
      onChange(options[i][0]);
      (e.currentTarget.children[i] as HTMLElement | undefined)?.focus();
    }}>
      {options.map(([v, text]) => (
        <button key={String(v)} type="button" role="radio" aria-checked={v === value} tabIndex={v === value ? 0 : -1} className={v === value ? 'on' : undefined} onClick={() => onChange(v)}>{text}</button>
      ))}
    </div>
  );
}

/** Slices of the file, read on demand and kept in a small cache (least recently used goes first). */
function useSlices(file: File | null) {
  const cache = useRef(new Map<number, Uint8Array>());
  const pending = useRef(new Set<number>());
  const current = useRef<File | null>(null);
  const [version, setVersion] = useState(0);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { current.current = file; cache.current = new Map(); pending.current = new Set(); setError(null); setVersion((v) => v + 1); }, [file]);

  const ensure = useCallback((from: number, to: number) => {
    const f = current.current;
    if (!f || to <= from) return;
    for (let c = Math.floor(from / CHUNK); c <= Math.floor((to - 1) / CHUNK) && c * CHUNK < f.size; c++) {
      const hit = cache.current.get(c);
      if (hit) { cache.current.delete(c); cache.current.set(c, hit); continue; }
      if (pending.current.has(c)) continue;
      pending.current.add(c);
      f.slice(c * CHUNK, Math.min(f.size, (c + 1) * CHUNK)).arrayBuffer().then((buf) => {
        if (current.current !== f) return;
        pending.current.delete(c);
        cache.current.set(c, new Uint8Array(buf));
        while (cache.current.size > MAX_CHUNKS) cache.current.delete(cache.current.keys().next().value as number);
        setVersion((v) => v + 1);
      }, () => { pending.current.delete(c); setError('Part of this file could not be read. It may have been moved or changed.'); });
    }
  }, []);

  /** The byte at an offset, or -1 while its slice is still loading. */
  const byteAt = useCallback((o: number) => {
    const c = cache.current.get(Math.floor(o / CHUNK));
    return c ? c[o % CHUNK] ?? -1 : -1;
  }, []);
  return { ensure, byteAt, version, error };
}

export default function HexViewer({ slug, name }: { slug: string; name: string }) {
  const [file, setFile] = useState<File | null>(null);
  const [kind, setKind] = useState('');
  const [bpr, setBpr] = useState<Bpr>(16);
  const [sel, setSel] = useState(0);
  const [match, setMatch] = useState<{ at: number; len: number } | null>(null);
  const [topRow, setTopRow] = useState(0);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewH, setViewH] = useState(480);
  const [gotoText, setGotoText] = useState('');
  const [gotoError, setGotoError] = useState('');
  const [query, setQuery] = useState('');
  const [mode, setMode] = useState<'text' | 'hex'>('text');
  const [matchCase, setMatchCase] = useState(false);
  const [order, setOrder] = useState<'le' | 'be'>('le');
  const [search, setSearch] = useState<{ state: 'idle' | 'busy' | 'found' | 'none' | 'error'; text: string; progress?: number }>({ state: 'idle', text: '' });
  const scroller = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const expected = useRef(-1);
  const abort = useRef<{ aborted: boolean } | null>(null);
  const counted = useRef(false);
  const { ensure, byteAt, version, error } = useSlices(file);

  const size = file?.size ?? 0;
  const digits = Math.max(8, (Math.max(0, size - 1)).toString(16).length);
  const totalRows = Math.max(1, Math.ceil(size / bpr));
  const visibleRows = Math.max(1, Math.floor(viewH / ROW_H));
  const fullH = totalRows * ROW_H;
  const scaled = fullH > MAX_H;
  const spacerH = scaled ? MAX_H : fullH;
  const maxTop = Math.max(0, totalRows - visibleRows);
  const clampRow = useCallback((r: number) => Math.max(0, Math.min(maxTop, Math.round(r))), [maxTop]);

  // Phones start with 8 bytes a row, which fits their width.
  useEffect(() => { if (window.matchMedia('(max-width: 639px)').matches) setBpr(8); }, []);

  const open = (f: File | null) => {
    if (abort.current) abort.current.aborted = true;
    setFile(f); setSel(0); setMatch(null); setTopRow(0); setScrollTop(0); setSearch({ state: 'idle', text: '' }); setGotoError(''); setKind('');
    if (scroller.current) scroller.current.scrollTop = 0;
    if (!f) return;
    if (!counted.current) { counted.current = true; recordUse(slug, 1); }
    f.slice(0, 4096).arrayBuffer().then(async (buf) => {
      const { detectType } = await import('@/engines/files');
      const t = detectType(new Uint8Array(buf));
      setKind(t && t.mime !== 'application/x-empty' ? t.name : f.size ? 'Unknown type' : '');
    }).catch(() => setKind(''));
  };

  // The rows area's height decides how many rows are shown.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const measure = () => setViewH(Math.max(ROW_H, el.clientHeight - (head.current?.offsetHeight ?? 0)));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [file]);

  const scrollFor = useCallback((row: number) => (scaled ? (maxTop ? (row / maxTop) * Math.max(0, spacerH - viewH) : 0) : row * ROW_H), [scaled, maxTop, spacerH, viewH]);
  const goRow = useCallback((row: number) => {
    const r = clampRow(row);
    setTopRow(r);
    const st = scrollFor(r);
    setScrollTop(st);
    expected.current = st;
    if (scroller.current) scroller.current.scrollTop = st;
  }, [clampRow, scrollFor]);

  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    const st = el.scrollTop;
    setScrollTop(st);
    if (Math.abs(st - expected.current) < 1) return;
    expected.current = -1;
    setTopRow(clampRow(scaled ? (st / Math.max(1, spacerH - viewH)) * maxTop : Math.floor(st / ROW_H)));
  };

  // Very long files: the wheel moves by rows, not by the (much bigger) proportional scroll step.
  const live = useRef({ scaled, topRow, viewH, goRow });
  live.current = { scaled, topRow, viewH, goRow };
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    let acc = 0;
    const onWheel = (e: WheelEvent) => {
      const s = live.current;
      if (!s.scaled || e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      e.preventDefault();
      acc += e.deltaMode === 1 ? e.deltaY * ROW_H : e.deltaMode === 2 ? e.deltaY * s.viewH : e.deltaY;
      const rows = Math.trunc(acc / ROW_H);
      if (rows) { acc -= rows * ROW_H; s.goRow(s.topRow + rows); }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [file]);

  const firstRow = topRow;
  const rowCount = Math.min(totalRows - firstRow, visibleRows + 2);
  const rowsTop = scaled ? scrollTop : firstRow * ROW_H;
  const from = firstRow * bpr, to = Math.min(size, (firstRow + rowCount) * bpr);
  useEffect(() => { ensure(from, to); ensure(sel, Math.min(size, sel + 8)); }, [ensure, from, to, sel, size, version]);

  /** Selects a byte and scrolls so it shows. */
  const select = useCallback((o: number, len = 0) => {
    if (!size) return;
    const at = Math.max(0, Math.min(size - 1, o));
    setSel(at);
    setMatch(len ? { at, len } : null);
    const row = Math.floor(at / bpr);
    if (row < topRow || row >= topRow + visibleRows) goRow(len || Math.abs(row - topRow) > visibleRows * 2 ? row - Math.floor(visibleRows / 3) : row < topRow ? row : row - visibleRows + 1);
  }, [size, bpr, topRow, visibleRows, goRow]);

  // Changing the row width keeps the selected byte in view.
  const changeBpr = (n: Bpr) => {
    setBpr(n);
    requestAnimationFrame(() => {
      const rows = Math.max(1, Math.ceil(size / n));
      const r = Math.max(0, Math.min(Math.max(0, rows - visibleRows), Math.floor(sel / n) - Math.floor(visibleRows / 3)));
      setTopRow(r);
      const full = rows * ROW_H, sc = full > MAX_H, sh = sc ? MAX_H : full, mt = Math.max(0, rows - visibleRows);
      const st = sc ? (mt ? (r / mt) * Math.max(0, sh - viewH) : 0) : r * ROW_H;
      setScrollTop(st); expected.current = st;
      if (scroller.current) scroller.current.scrollTop = st;
    });
  };

  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const page = bpr * Math.max(1, visibleRows - 1);
    const moves: Record<string, number> = {
      ArrowRight: sel + 1, ArrowLeft: sel - 1, ArrowDown: sel + bpr, ArrowUp: sel - bpr, PageDown: sel + page, PageUp: sel - page,
      Home: e.ctrlKey || e.metaKey ? 0 : sel - (sel % bpr), End: e.ctrlKey || e.metaKey ? size - 1 : sel - (sel % bpr) + bpr - 1,
    };
    if (!(e.key in moves)) return;
    e.preventDefault();
    select(moves[e.key]);
  };

  const pick = (target: EventTarget) => {
    const o = Number((target as HTMLElement).closest('[data-o]')?.getAttribute('data-o'));
    if (Number.isFinite(o) && (target as HTMLElement).closest('[data-o]')) { setSel(o); setMatch(null); }
  };

  const go = (e: FormEvent) => {
    e.preventDefault();
    const o = parseOffset(gotoText);
    if (o === null) { setGotoError('Type an offset such as 0x1A0 (hex) or 416 (decimal).'); return; }
    if (o >= size) { setGotoError(`This file ends at ${num(size - 1)} (0x${offsetHex(Math.max(0, size - 1), 1)}).`); return; }
    setGotoError('');
    select(o, 1);
    scroller.current?.focus({ preventScroll: true });
  };

  const find = async (backward: boolean) => {
    if (!file || !size) return;
    const p: Pattern | { error: string } = mode === 'hex' ? parseHexPattern(query) : textPattern(query, !matchCase);
    if ('error' in p) { setSearch({ state: 'error', text: p.error }); return; }
    if (abort.current) abort.current.aborted = true;
    const signal = { aborted: false };
    abort.current = signal;
    const start = backward ? sel : match && match.at === sel ? sel + 1 : sel;
    setSearch({ state: 'busy', text: 'Searching…', progress: 0 });
    try {
      const at = await searchBlob(file, p, start, backward, { signal, onProgress: (f) => setSearch({ state: 'busy', text: 'Searching…', progress: f }) });
      if (at === null || signal.aborted) return;
      if (at < 0) { setSearch({ state: 'none', text: 'Not found in this file.' }); return; }
      const wrapped = backward ? at >= start : at < start;
      select(at, p.bytes.length);
      setSearch({ state: 'found', text: `Found at 0x${offsetHex(at, digits)} (${num(at)})${wrapped ? ', after going round from the other end' : ''}.` });
    } catch {
      setSearch({ state: 'error', text: 'The file could not be read for searching.' });
    }
  };
  const cancel = () => { if (abort.current) abort.current.aborted = true; setSearch({ state: 'idle', text: 'Search cancelled.' }); };

  // The selected byte and the next seven, for the inspector.
  const inspected = useMemo(() => {
    if (!size) return null;
    const n = Math.min(8, size - sel);
    const out = new Uint8Array(n);
    for (let i = 0; i < n; i++) { const b = byteAt(sel + i); if (b < 0) return null; out[i] = b; }
    return out;
  }, [sel, size, byteAt, version]); // eslint-disable-line react-hooks/exhaustive-deps
  const rows = inspected ? inspectBytes(inspected) : null;
  const selByte = byteAt(sel);

  const hexWidth = bpr * 3 + bpr / 8 - 1;
  const rowWidth = `calc(${digits + 2 + hexWidth + 2 + bpr}ch + 2 * var(--space-3))`;

  const grid = (
    <div
      className="hx-scroll" ref={scroller} tabIndex={0} role="region" aria-label="File bytes" aria-describedby="hx-keys"
      onScroll={onScroll} onKeyDown={onKeyDown} onMouseDown={(e) => pick(e.target)}
    >
      <div className="hx-head" ref={head} style={{ minWidth: rowWidth }} aria-hidden="true">
        <span className="hx-off" style={{ width: `${digits}ch` }}>Offset</span>
        <span className="hx-hex" style={{ width: `${hexWidth}ch` }}>
          {Array.from({ length: bpr }, (_, i) => <span key={i} className="hx-b">{hex2(i)}</span>)}
        </span>
        <span className="hx-txt" style={{ width: `${bpr}ch` }}>Text</span>
      </div>
      <div className="hx-spacer" style={{ height: spacerH, minWidth: rowWidth }}>
        <div className="hx-rows" style={{ top: rowsTop }} aria-hidden="true">
          {Array.from({ length: Math.max(0, rowCount) }, (_, k) => {
            const r = firstRow + k, base = r * bpr;
            const cells = [], chars = [];
            for (let i = 0; i < bpr; i++) {
              const o = base + i;
              if (o >= size) { cells.push(<span key={i} className="hx-b" />); chars.push(<span key={i} className="hx-c" />); continue; }
              const b = byteAt(o);
              const cls = [o === sel ? 'is-sel' : '', match && o >= match.at && o < match.at + match.len ? 'is-match' : '', b === 0 ? 'is-zero' : '', b < 0 ? 'is-wait' : ''].filter(Boolean).join(' ');
              cells.push(<span key={i} className={`hx-b ${cls}`} data-o={o}>{hex2(b)}</span>);
              chars.push(<span key={i} className={`hx-c ${cls} ${b >= 0 && (b < 0x20 || b >= 0x7f) ? 'is-dot' : ''}`} data-o={o}>{b < 0 ? ' ' : asciiOf(b)}</span>);
            }
            return (
              <div key={r} className="hx-row">
                <span className="hx-off" style={{ width: `${digits}ch` }}>{offsetHex(base, digits)}</span>
                <span className="hx-hex" style={{ width: `${hexWidth}ch` }}>{cells}</span>
                <span className="hx-txt" style={{ width: `${bpr}ch` }}>{chars}</span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );

  const searching = search.state === 'busy';
  const subbar = (
    <div className="hx-controls">
      <form className="hx-group" onSubmit={go}>
        <label className="hx-label" htmlFor="hx-goto">Go to offset</label>
        <input id="hx-goto" className="textfield textfield--mono hx-input hx-input--short" value={gotoText} placeholder="0x1A0 or 416" spellCheck={false} autoComplete="off"
          aria-invalid={gotoError ? true : undefined} aria-describedby={gotoError ? 'hx-goto-error' : undefined} onChange={(e) => { setGotoText(e.target.value); setGotoError(''); }} />
        <Button type="submit" size="sm" variant="secondary">Go</Button>
      </form>
      <form className="hx-group hx-group--find" onSubmit={(e) => { e.preventDefault(); find(false); }}>
        <label className="hx-label" htmlFor="hx-find">Find</label>
        <input id="hx-find" className="textfield textfield--mono hx-input" value={query} placeholder={mode === 'hex' ? '4F 3A ?? 00' : 'Text to find'} spellCheck={false} autoComplete="off"
          onChange={(e) => { setQuery(e.target.value); if (search.state === 'error') setSearch({ state: 'idle', text: '' }); }} />
        <Seg label="Find as" value={mode} options={[['text', 'Text'], ['hex', 'Hex']]} onChange={(v) => { setMode(v); setSearch({ state: 'idle', text: '' }); }} className="hx-seg" />
        {mode === 'text' ? (
          <span className="hx-switch">
            <span id="hx-case" className="hx-switch__label">Match case</span>
            <button type="button" role="switch" aria-checked={matchCase} aria-labelledby="hx-case" className="switch" onClick={() => setMatchCase((m) => !m)} />
          </span>
        ) : null}
        <IconButton icon="arrow-up" label="Find previous" variant="secondary" disabled={searching || !query} onClick={() => find(true)} />
        <IconButton icon="arrow-down" label="Find next" variant="secondary" disabled={searching || !query} type="submit" />
      </form>
      <div className="hx-group">
        <span className="hx-label" id="hx-bpr-label">Bytes per row</span>
        <Seg label="Bytes per row" value={bpr} options={[[8, '8'], [16, '16'], [32, '32']]} onChange={changeBpr} className="hx-seg hx-seg--bpr" />
      </div>
      {gotoError ? <p className="hx-msg hx-msg--bad" id="hx-goto-error" role="alert">{gotoError}</p> : null}
      <p className={['hx-msg', search.state === 'error' || search.state === 'none' ? 'hx-msg--bad' : ''].join(' ')} role="status">
        {search.text}{searching && search.progress !== undefined ? ` ${Math.round(search.progress * 100)}%` : ''}
        {searching ? <Button size="sm" variant="ghost" onClick={cancel}>Cancel</Button> : null}
      </p>
    </div>
  );

  const meta = file ? `${formatBytes(size)} (${num(size)} bytes)${kind ? `, ${kind}` : ''}` : '';

  return (
    <>
      <style>{css}</style>
      <Workbench
        label={name} file={file} onFile={open} accept="Any file" acceptTypes=""
        dropTitle="Drop any file here" dropHint="It is read in small pieces on this device, so even large files open at once."
        meta={meta}
        subbar={size ? subbar : undefined}
        foot={size ? <><span>Offset 0x{offsetHex(sel, digits)} ({num(sel)}) of {num(size)} bytes</span><span>Row {num(Math.floor(sel / bpr) + 1)} of {num(totalRows)}</span></> : undefined}
      >
        {!size ? (
          <p className="hx-empty">This file is empty: it has no bytes to show.</p>
        ) : (
          <div className={['hx', bpr === 32 ? 'hx--wide' : ''].join(' ')}>
            <div className="hx-main">
              {grid}
              <p className="hx-keys" id="hx-keys">Select a byte, then use the arrow keys, Page Up, Page Down, Home and End. Ctrl+Home and Ctrl+End go to the start and end.</p>
              {error ? <p className="hx-msg hx-msg--bad" role="alert">{error}</p> : null}
              <p className="lc-sr" aria-live="polite">{`Offset ${num(sel)}: ${selByte < 0 ? 'loading' : `byte ${hex2(selByte)}`}`}</p>
            </div>
            <section className="hx-inspect" aria-labelledby="hx-inspect-title">
              <h2 className="hx-inspect__title" id="hx-inspect-title">Selected byte</h2>
              <p className="hx-inspect__at">0x{offsetHex(sel, digits)} ({num(sel)})</p>
              <Seg label="Byte order" value={order} options={[['le', 'Little endian'], ['be', 'Big endian']]} onChange={setOrder} className="hx-seg hx-seg--order" />
              {rows ? (
                <div className="hx-table-wrap">
                  <table className="hx-table">
                    <caption className="lc-sr">The selected byte and the bytes after it, read as {order === 'le' ? 'little-endian' : 'big-endian'} values</caption>
                    <thead><tr><th scope="col">Type</th><th scope="col">Value</th></tr></thead>
                    <tbody>
                      {rows.map((r) => (
                        <tr key={r.label}>
                          <th scope="row">{r.label}</th>
                          <td>{r.one ?? (order === 'le' ? r.le : r.be)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <p className="hx-inspect__wait">Reading…</p>}
              <p className="hx-inspect__note">Numbers wider than a byte also use the bytes after the selected one. A dash means the file ends too soon.</p>
            </section>
          </div>
        )}
      </Workbench>
    </>
  );
}
