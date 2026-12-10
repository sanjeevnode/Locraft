// Interface pieces shared by the HTML and JavaScript playgrounds: a code box with line numbers and Tab to
// indent, the sandboxed preview frame with its console, and a viewer for logged values. Written with
// createElement because batch helpers live in .ts files; the playgrounds themselves are .tsx.
import { createElement as h, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { recordUse } from '@/lib/history';
import { cleanStack, errorPlace, readMessage, runToken, valText, type Built, type Level, type Region, type Val } from './dev-playgrounds-bridge';

const INDENT = '  ';

// ---------- code box ----------

/** Types text at the caret so the browser's undo still works; falls back to a plain edit. */
function insertText(ta: HTMLTextAreaElement, text: string) {
  ta.focus();
  let ok = false;
  try { ok = document.execCommand('insertText', false, text); } catch { ok = false; }
  if (!ok) {
    ta.setRangeText(text, ta.selectionStart, ta.selectionEnd, 'end');
    ta.dispatchEvent(new Event('input', { bubbles: true }));
  }
}

/** Indents (or outdents) the selected lines, or adds one indent at the caret. */
function indentLines(ta: HTMLTextAreaElement, outdent: boolean) {
  const { selectionStart: s, selectionEnd: e, value } = ta;
  const lineStart = value.lastIndexOf('\n', s - 1) + 1;
  if (!outdent && s === e) { insertText(ta, INDENT); return; }
  let end = e;
  if (end > s && value[end - 1] === '\n') end--;
  const lineEnd = value.indexOf('\n', end);
  const blockEnd = lineEnd < 0 ? value.length : lineEnd;
  const block = value.slice(lineStart, blockEnd);
  const changed = block.split('\n').map((l) => (outdent ? l.replace(/^( {1,2}|\t)/, '') : INDENT + l)).join('\n');
  if (changed === block) return;
  ta.setSelectionRange(lineStart, blockEnd);
  insertText(ta, changed);
  if (s !== e) ta.setSelectionRange(lineStart, lineStart + changed.length);
  else { const firstLineCut = block.split('\n')[0].length - changed.split('\n')[0].length; const at = Math.max(lineStart, s - firstLineCut); ta.setSelectionRange(at, at); }
}

export interface CodeBoxProps {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  /** Ctrl+Enter or Cmd+Enter. */
  onRun?: () => void;
  placeholder?: string;
  className?: string;
  describedBy?: string;
}

/**
 * A plain text box for code: monospace, no spell check, line numbers in a gutter, Tab and Shift+Tab to
 * indent, and new lines that keep the indent. Esc, then Tab, moves on to the next control.
 */
export function CodeBox(p: CodeBoxProps): ReactNode {
  const gutter = useRef<HTMLDivElement>(null);
  const escaped = useRef(false);
  const lineCount = useMemo(() => { let n = 1; for (let i = p.value.indexOf('\n'); i >= 0; i = p.value.indexOf('\n', i + 1)) n++; return n; }, [p.value]);
  const numbers = useMemo(() => Array.from({ length: lineCount }, (_, i) => i + 1).join('\n'), [lineCount]);
  const digits = String(lineCount).length;

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    const ta = e.currentTarget;
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); p.onRun?.(); return; }
    if (e.key === 'Escape') { escaped.current = true; return; }
    if (e.key === 'Tab' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (escaped.current) { escaped.current = false; return; }
      e.preventDefault();
      indentLines(ta, e.shiftKey);
      return;
    }
    escaped.current = false;
    if (e.key === 'Enter' && !e.shiftKey && !e.altKey && !e.nativeEvent.isComposing) {
      const { selectionStart: s, value } = ta;
      const before = value.slice(value.lastIndexOf('\n', s - 1) + 1, s);
      const lead = /^[ \t]*/.exec(before)![0];
      const last = before.trimEnd().slice(-1);
      if (!lead && !(last && '{[('.includes(last))) return;
      e.preventDefault();
      insertText(ta, `\n${lead}${last && '{[('.includes(last) ? INDENT : ''}`);
    }
  };

  return h('div', { className: ['dp-code', p.className].filter(Boolean).join(' ') },
    h('div', { className: 'dp-code__head' },
      h('label', { className: 'dp-code__label', htmlFor: p.id }, p.label),
      h('span', { className: 'dp-code__meta', 'aria-hidden': true }, `${lineCount.toLocaleString('en-US')} ${lineCount === 1 ? 'line' : 'lines'}`),
    ),
    h('div', { className: 'dp-code__box', style: { '--dp-gutter': `${Math.max(2, digits) + 2}ch` } as Record<string, string> },
      h('div', { className: 'dp-code__gutter', ref: gutter, 'aria-hidden': true }, numbers),
      h('textarea', {
        id: p.id, className: 'dp-code__area', value: p.value, placeholder: p.placeholder, wrap: 'off',
        spellCheck: false, autoCapitalize: 'off', autoComplete: 'off', autoCorrect: 'off', 'aria-describedby': p.describedBy,
        onChange: (e: { target: HTMLTextAreaElement }) => p.onChange(e.target.value),
        onKeyDown,
        onBlur: () => { escaped.current = false; },
        onScroll: (e: { currentTarget: HTMLTextAreaElement }) => { if (gutter.current) gutter.current.scrollTop = e.currentTarget.scrollTop; },
      }),
    ),
  );
}

// ---------- console entries ----------

export type EntryLevel = Level | 'system';
export interface Entry {
  id: number;
  level: EntryLevel;
  values?: Val[];
  text?: string;
  where?: string | null;
  stack?: string;
  depth: number;
  count: number;
  key: string;
}
export type RunStatus = 'idle' | 'running' | 'waiting' | 'done' | 'stopped' | 'guarded';

const MAX_ENTRIES = 1000;

/** Adds entries, folding a repeat of the last message into a count (as browser consoles do). */
export function addEntries(list: Entry[], incoming: Entry[]): { list: Entry[]; trimmed: number } {
  const out = list.slice();
  for (const e of incoming) {
    const last = out[out.length - 1];
    if (last && last.key && last.key === e.key) out[out.length - 1] = { ...last, count: last.count + 1 };
    else out.push(e);
  }
  const trimmed = Math.max(0, out.length - MAX_ENTRIES);
  return { list: trimmed ? out.slice(trimmed) : out, trimmed };
}

/** One console line as plain text. */
export function entryText(e: Entry): string {
  const body = e.values ? e.values.map((v) => valText(v, true)).join(' ') : e.text ?? '';
  const where = e.where ? ` (${e.where})` : '';
  const times = e.count > 1 ? ` ×${e.count}` : '';
  return `${'  '.repeat(e.depth)}${e.level === 'log' || e.level === 'system' ? '' : `[${e.level}] `}${body}${where}${times}`;
}

/**
 * Runs code in a sandboxed frame and collects what it reports. Each run gets a fresh frame and a fresh token;
 * messages are accepted only from the current frame's window with the current token.
 */
export function useSandbox(slug: string) {
  const [doc, setDoc] = useState<{ html: string; key: number } | null>(null);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [trimmed, setTrimmed] = useState(0);
  const [status, setStatus] = useState<RunStatus>('idle');
  const [ms, setMs] = useState<number | null>(null);
  const [timers, setTimers] = useState(0);
  const frame = useRef<HTMLIFrameElement | null>(null);
  const token = useRef('');
  const regions = useRef<Region[]>([]);
  const queue = useRef<Entry[]>([]);
  const raf = useRef(0);
  const ids = useRef(0);
  const doneRef = useRef(false);
  const timersRef = useRef(0);
  const recorded = useRef(false);

  const flush = useCallback(() => {
    raf.current = 0;
    const batch = queue.current;
    queue.current = [];
    if (!batch.length) return;
    setEntries((list) => { const r = addEntries(list, batch); if (r.trimmed) setTrimmed((t) => t + r.trimmed); return r.list; });
  }, []);
  const push = useCallback((e: Omit<Entry, 'id' | 'count' | 'key'> & { key?: string }) => {
    queue.current.push({ ...e, id: ++ids.current, count: 1, key: e.key ?? '' });
    if (!raf.current) raf.current = requestAnimationFrame(flush);
  }, [flush]);

  useEffect(() => {
    const onMessage = (ev: MessageEvent) => {
      // Only the current preview's own window may talk to this page, and only with this run's token.
      if (!frame.current || ev.source !== frame.current.contentWindow) return;
      const m = readMessage(ev.data, token.current);
      if (!m) return;
      const r = regions.current;
      switch (m.type) {
        case 'log': {
          let key = '';
          try { const k = m.level + JSON.stringify(m.values); if (k.length < 2000) key = k + m.depth; } catch { key = ''; }
          push({ level: m.level, values: m.values, depth: m.depth, stack: m.stack ? cleanStack(r, m.stack) : undefined, key });
          break;
        }
        case 'error': {
          const where = errorPlace(r, m.line, m.stack);
          const stack = m.stack ? cleanStack(r, m.stack) : undefined;
          // A stack is worth showing when it passes through more than one place.
          const frames = (stack ?? '').split('\n').filter((l) => /^\s*at |@/.test(l)).length;
          push({ level: 'error', text: m.message.replace(/^Uncaught (?!\(in promise\))/, ''), where, stack: frames > 1 ? stack : undefined, depth: 0, key: `e${m.message}${where}` });
          break;
        }
        case 'blocked':
          push({
            level: 'warn', depth: 0, key: `b${m.uri}${m.directive}`,
            text: m.uri === 'eval'
              ? 'Blocked eval. Running code from text (eval, new Function, setTimeout with a string) is switched off here.'
              : `Blocked ${m.uri || 'a request'}${m.directive ? ` (${m.directive})` : ''}. Code here cannot reach other sites.`,
          });
          break;
        case 'clear':
          queue.current = [];
          setEntries([]); setTrimmed(0);
          push({ level: 'system', text: 'The console was cleared.', depth: 0 });
          break;
        case 'guard':
          setStatus('guarded');
          break;
        case 'timers':
          timersRef.current = m.n; setTimers(m.n);
          if (doneRef.current) setStatus((s) => (s === 'running' || s === 'waiting' ? (m.n > 0 ? 'waiting' : 'done') : s));
          break;
        case 'done':
          doneRef.current = true;
          setMs(m.ms);
          setStatus((s) => (s === 'running' ? (timersRef.current > 0 ? 'waiting' : 'done') : s));
          break;
        case 'dropped':
          push({ level: 'system', text: `${m.n.toLocaleString('en-US')} more messages were not shown. Too many arrived at once.`, depth: 0, key: 'dropped' });
          break;
        default: break;
      }
    };
    window.addEventListener('message', onMessage);
    return () => { window.removeEventListener('message', onMessage); cancelAnimationFrame(raf.current); };
  }, [push]);

  /** Starts a fresh frame. `counted` is false for the example that runs when the page opens. */
  const run = useCallback((built: Built, tok: string, counted = true) => {
    token.current = tok;
    regions.current = built.regions;
    queue.current = [];
    doneRef.current = false;
    timersRef.current = 0;
    setEntries([]); setTrimmed(0); setMs(null); setTimers(0);
    setStatus('running');
    setDoc((d) => ({ html: built.html, key: (d?.key ?? 0) + 1 }));
    if (counted && !recorded.current) { recorded.current = true; recordUse(slug, 0); }
  }, [slug]);

  /** Removes the frame: whatever it was doing ends at once. */
  const stop = useCallback(() => {
    token.current = '';
    setDoc(null);
    setTimers(0);
    setStatus((s) => (s === 'running' || s === 'waiting' ? 'stopped' : s));
  }, []);

  const clear = useCallback(() => { queue.current = []; setEntries([]); setTrimmed(0); }, []);

  return { doc, frame, entries, trimmed, status, ms, timers, run, stop, clear, newToken: runToken };
}

/** The sandboxed frame. No allow-same-origin: the code inside cannot reach this page or its storage. */
export function SandboxFrame(p: { doc: { html: string; key: number } | null; frame: { current: HTMLIFrameElement | null }; title: string; className?: string; hidden?: boolean }): ReactNode {
  if (!p.doc) return null;
  return h('iframe', {
    key: p.doc.key, ref: (el: HTMLIFrameElement | null) => { p.frame.current = el; },
    sandbox: 'allow-scripts', srcDoc: p.doc.html, title: p.title, className: p.className,
    referrerPolicy: 'no-referrer', 'aria-hidden': p.hidden || undefined, tabIndex: p.hidden ? -1 : undefined,
  });
}

// ---------- values ----------

const PREVIEW = 90;
/** A short one-line preview, cut to about 90 characters. */
const short = (v: Val) => { const s = valText(v); return s.length > PREVIEW ? `${s.slice(0, PREVIEW)}…` : s; };

function Leaf({ v, top }: { v: Val; top?: boolean }): ReactNode {
  switch (v.t) {
    case 'str': return top ? h('span', { className: 'dp-v dp-v--text' }, v.v, v.more ? h('span', { className: 'dp-v--muted' }, `… ${v.more.toLocaleString('en-US')} more characters`) : null) : h('span', { className: 'dp-v dp-v--str' }, JSON.stringify(v.v) + (v.more ? '…' : ''));
    case 'num': case 'big': return h('span', { className: 'dp-v dp-v--num' }, v.v);
    case 'bool': return h('span', { className: 'dp-v dp-v--bool' }, v.v);
    case 'null': return h('span', { className: 'dp-v dp-v--muted' }, 'null');
    case 'undef': return h('span', { className: 'dp-v dp-v--muted' }, 'undefined');
    case 'circ': return h('span', { className: 'dp-v dp-v--muted' }, '[Circular]');
    case 'fn': return h('span', { className: 'dp-v dp-v--fn' }, v.v);
    case 'sym': case 're': return h('span', { className: 'dp-v dp-v--str' }, v.v);
    case 'date': return h('span', { className: 'dp-v dp-v--num' }, v.v);
    case 'node': return h('span', { className: 'dp-v dp-v--fn' }, v.v);
    case 'ref': return h('span', { className: 'dp-v dp-v--muted' }, v.v);
    default: return h('span', { className: 'dp-v' }, String((v as { v?: unknown }).v ?? ''));
  }
}

function Expandable({ summary, children, open: start = false }: { summary: ReactNode; children: () => ReactNode; open?: boolean }): ReactNode {
  const [open, setOpen] = useState(start);
  return h('details', { className: 'dp-tree', open, onToggle: (e: { currentTarget: HTMLDetailsElement }) => setOpen(e.currentTarget.open) },
    h('summary', null, summary),
    open ? h('div', { className: 'dp-tree__body' }, children()) : null,
  );
}

const keyText = (k: string) => (/^[A-Za-z_$][\w$]*$/.test(k) ? k : JSON.stringify(k));

/** A logged value: plain values inline, objects and arrays as a tree that opens on demand. */
export function ValueView({ v, top = false }: { v: Val; top?: boolean }): ReactNode {
  if (!v || typeof v !== 'object' || typeof (v as { t?: unknown }).t !== 'string') return h('span', { className: 'dp-v' }, '');
  if (v.t === 'list') {
    const rows: ReactNode[] = v.items.map((x, i) => h('div', { key: i, className: 'dp-tree__row' }, h('span', { className: 'dp-tree__key' }, v.kind === 'Set' ? '•' : String(i)), h(ValueView, { v: x })));
    if (v.n > v.items.length) rows.push(h('div', { key: 'more', className: 'dp-tree__row dp-v--muted' }, `…and ${(v.n - v.items.length).toLocaleString('en-US')} more`));
    // "Array(3) [1, 4, 9]"; sets and typed arrays name themselves: "Set(2) {"x", "y"}".
    return h(Expandable, { summary: h('span', { className: 'dp-v dp-v--obj' }, v.kind === 'Array' ? `Array(${v.n}) ` : null, h('span', { className: 'dp-v--muted' }, short(v))), children: () => rows });
  }
  if (v.t === 'map') {
    return h(Expandable, {
      summary: h('span', { className: 'dp-v dp-v--obj' }, h('span', { className: 'dp-v--muted' }, short(v))),
      children: () => v.entries.map(([k, x], i) => h('div', { key: i, className: 'dp-tree__row' }, h(ValueView, { v: k }), h('span', { className: 'dp-v--muted' }, ' => '), h(ValueView, { v: x }))),
    });
  }
  if (v.t === 'obj') {
    const rows = v.entries.map(([k, x]) => h('div', { key: k, className: 'dp-tree__row' }, h('span', { className: 'dp-tree__key' }, `${keyText(k)}:`), h(ValueView, { v: x })));
    if (v.n > v.entries.length) rows.push(h('div', { key: '…more', className: 'dp-tree__row dp-v--muted' }, `…and ${(v.n - v.entries.length).toLocaleString('en-US')} more`));
    return h(Expandable, { summary: h('span', { className: 'dp-v dp-v--obj' }, v.kind === 'Object' ? '' : `${v.kind} `, h('span', { className: 'dp-v--muted' }, short({ ...v, kind: 'Object' }))), children: () => rows });
  }
  if (v.t === 'err') {
    const head = h('span', { className: 'dp-v dp-v--err' }, `${v.name}: ${v.v}`);
    return v.stack ? h(Expandable, { summary: head, children: () => h('pre', { className: 'dp-stack' }, v.stack) }) : head;
  }
  if (v.t === 'table') {
    return h('div', { className: 'dp-table', role: 'region', 'aria-label': 'Table', tabIndex: 0 },
      h('table', null,
        h('thead', null, h('tr', null, h('th', { scope: 'col' }, '(index)'), ...v.cols.map((c, i) => h('th', { key: i, scope: 'col' }, c)))),
        h('tbody', null, ...v.rows.map(([k, cells], r) => h('tr', { key: r }, h('th', { scope: 'row' }, k), ...cells.map((c, i) => h('td', { key: i }, h(ValueView, { v: c, top: true })))))),
      ),
      v.n > v.rows.length ? h('p', { className: 'dp-v--muted' }, `Showing ${v.rows.length} of ${v.n} rows.`) : null,
    );
  }
  return h(Leaf, { v, top });
}

const LEVEL_LABEL: Record<EntryLevel, string> = { log: 'Log', info: 'Info', debug: 'Debug', warn: 'Warning', error: 'Error', system: 'Note' };

/** The console: one row per message, newest at the bottom, with repeats folded into a count. */
export function ConsoleView(p: { entries: Entry[]; trimmed: number; empty: string; label?: string }): ReactNode {
  const list = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  // Stay at the bottom while new messages arrive, unless the person has scrolled up to read.
  useEffect(() => { const el = list.current; if (el && stick.current) el.scrollTop = el.scrollHeight; }, [p.entries]);
  return h('div', {
    className: 'dp-console__list', ref: list, role: 'log', 'aria-live': 'off', 'aria-label': p.label ?? 'Console output', tabIndex: 0,
    onScroll: (e: { currentTarget: HTMLDivElement }) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24; },
  },
    p.trimmed ? h('p', { className: 'dp-entry dp-entry--system' }, `${p.trimmed.toLocaleString('en-US')} older messages were removed to keep the page fast.`) : null,
    p.entries.length === 0 ? h('p', { className: 'dp-console__empty' }, p.empty) : null,
    ...p.entries.map((e) => h('div', { key: e.id, className: `dp-entry dp-entry--${e.level}`, style: e.depth ? { paddingLeft: `calc(var(--space-3) + ${e.depth * 16}px)` } : undefined },
      h('span', { className: 'lc-sr' }, `${LEVEL_LABEL[e.level]}: `),
      h('div', { className: 'dp-entry__body' },
        e.values ? e.values.map((v, i) => h('span', { key: i, className: 'dp-entry__val' }, h(ValueView, { v, top: true }))) : h('span', { className: 'dp-v dp-v--text' }, e.text),
        e.stack ? h(Expandable, { summary: h('span', { className: 'dp-v--muted' }, 'Stack'), children: () => h('pre', { className: 'dp-stack' }, e.stack) }) : null,
      ),
      e.where || e.count > 1 ? h('span', { className: 'dp-entry__meta' },
        e.count > 1 ? h('span', { className: 'dp-entry__count', 'aria-label': `${e.count} times` }, String(e.count)) : null,
        e.where ? h('span', null, e.where) : null,
      ) : null,
    )),
  );
}

/** What the run is doing, in a few words. */
export function statusText(status: RunStatus, ms: number | null, timers: number): string {
  const took = ms === null ? '' : ms < 1 ? ' in under 1 ms' : ` in ${ms < 100 ? ms.toFixed(1) : Math.round(ms).toLocaleString('en-US')} ms`;
  switch (status) {
    case 'running': return 'Running…';
    case 'waiting': return `Ran${took}. ${timers === 1 ? '1 timer is' : `${timers} timers are`} still waiting.`;
    case 'done': return `Finished${took}.`;
    case 'stopped': return 'Stopped.';
    case 'guarded': return 'Stopped: the code ran too long without a break.';
    default: return 'Not run yet.';
  }
}
