// The sandbox side of the HTML and JavaScript playgrounds. Code runs in an <iframe sandbox="allow-scripts">
// (no allow-same-origin), so it has its own opaque origin and cannot touch this page, its storage or its
// cookies. A small script, put first in the preview, passes console output and errors back with postMessage,
// guards against endless loops, and counts the timers still waiting. The page checks that each message comes
// from the preview's own window and carries this run's token before it shows anything.
import { guardHtmlScripts, guardLoops, GUARD } from './dev-playgrounds-guard';

/** A value from the sandbox, made safe to send: plain data only, with limits on depth, length and count. */
export type Val =
  | { t: 'str' | 'num' | 'big' | 'bool' | 'sym' | 'fn' | 'date' | 're' | 'node' | 'ref'; v: string; more?: number }
  | { t: 'null' } | { t: 'undef' } | { t: 'circ' }
  | { t: 'err'; name: string; v: string; stack?: string }
  | { t: 'list'; kind: string; n: number; items: Val[] }
  | { t: 'map'; kind: string; n: number; entries: [Val, Val][] }
  | { t: 'obj'; kind: string; n: number; entries: [string, Val][] }
  | { t: 'table'; cols: string[]; rows: [string, Val[]][]; n: number };

export type Level = 'log' | 'info' | 'debug' | 'warn' | 'error';
/** Messages the bridge sends. Every field is untrusted: it is shown as text only. */
export type BridgeMessage =
  | { type: 'log'; level: Level; values: Val[]; depth: number; stack?: string }
  | { type: 'error'; message: string; line: number; col: number; stack?: string; promise?: boolean }
  | { type: 'blocked'; uri: string; directive: string }
  | { type: 'clear' }
  | { type: 'guard'; ms: number }
  | { type: 'timers'; n: number }
  | { type: 'done'; ms: number }
  | { type: 'dropped'; n: number };

/** How long code may keep the page busy without a break before the guard stops it. */
export const GUARD_MS = 3000;

// Written as plain, older JavaScript: it runs as it is inside the preview, before the person's code.
// It must never contain a closing script tag.
const BRIDGE = String.raw`(function () {
  'use strict';
  var TOKEN = '%TOKEN%', LIMIT = %LIMIT%;
  var W = window, P = W.parent, perf = W.performance;
  var post = function (m) { m.__lc = TOKEN; try { P.postMessage(m, '*'); } catch (e) { /* the page has gone */ } };
  var realSetTimeout = W.setTimeout.bind(W), realClearTimeout = W.clearTimeout.bind(W);
  var realSetInterval = W.setInterval.bind(W), realClearInterval = W.clearInterval.bind(W);
  var hide = function (name, value) { try { Object.defineProperty(W, name, { value: value, configurable: false, writable: false, enumerable: false }); } catch (e) { /* already there */ } };

  // ----- values: turned into plain data the page can show -----
  var MAX_DEPTH = 4, MAX_ITEMS = 100, MAX_STR = 10000, budget = 0;
  var str = function (s) { return s.length > MAX_STR ? { t: 'str', v: s.slice(0, MAX_STR), more: s.length - MAX_STR } : { t: 'str', v: s }; };
  var ctorName = function (o) {
    try {
      var p = Object.getPrototypeOf(o);
      if (p === null) return 'Object';
      var c = p.constructor;
      return c && typeof c.name === 'string' && c.name ? c.name : 'Object';
    } catch (e) { return 'Object'; }
  };
  var fnText = function (f) {
    var name = f.name || '';
    var src = '';
    try { src = Function.prototype.toString.call(f); } catch (e) { /* a proxy */ }
    if (/^class\b/.test(src)) return 'class ' + (name || '(anonymous)');
    var kind = /^async\b/.test(src) ? 'async ' : '';
    if (/^(async\s*)?(\(|[\w$]+\s*=>)/.test(src)) return kind + (name ? name + ' ' : '') + '() =>';
    return kind + 'ƒ ' + (name || '(anonymous)') + '()';
  };
  var nodeText = function (n) {
    try {
      if (n.nodeType === 1) {
        var s = '<' + n.tagName.toLowerCase();
        if (n.id) s += ' id="' + n.id + '"';
        if (typeof n.className === 'string' && n.className) s += ' class="' + n.className + '"';
        return s + '>';
      }
      if (n.nodeType === 3) return '#text "' + String(n.textContent).slice(0, 80) + '"';
      if (n.nodeType === 9) return '#document';
      return n.nodeName;
    } catch (e) { return 'Node'; }
  };
  function label(v) {
    if (Array.isArray(v)) return 'Array(' + v.length + ')';
    var k = ctorName(v);
    if (v instanceof Map || v instanceof Set) return k + '(' + v.size + ')';
    return k;
  }
  function ser(v, depth, seen) {
    budget--;
    var t = typeof v;
    if (v === null) return { t: 'null' };
    if (t === 'undefined') return { t: 'undef' };
    if (t === 'string') return str(v);
    if (t === 'number') return { t: 'num', v: Object.is(v, -0) ? '-0' : String(v) };
    if (t === 'bigint') return { t: 'big', v: String(v) + 'n' };
    if (t === 'boolean') return { t: 'bool', v: String(v) };
    if (t === 'symbol') return { t: 'sym', v: String(v) };
    if (t === 'function') return { t: 'fn', v: fnText(v) };
    if (seen.indexOf(v) >= 0) return { t: 'circ' };
    try {
      if (v instanceof Error) return { t: 'err', name: String(v.name || 'Error'), v: String(v.message), stack: typeof v.stack === 'string' ? v.stack.slice(0, 4000) : undefined };
      if (v instanceof Date) return { t: 'date', v: isNaN(v.getTime()) ? 'Invalid Date' : v.toISOString() };
      if (v instanceof RegExp) return { t: 're', v: String(v) };
      if (typeof Node !== 'undefined' && v instanceof Node) return { t: 'node', v: nodeText(v) };
      if (v === W) return { t: 'ref', v: 'Window' };
      if (typeof Promise !== 'undefined' && v instanceof Promise) return { t: 'ref', v: 'Promise' };
      if (v instanceof WeakMap || v instanceof WeakSet) return { t: 'ref', v: ctorName(v) };
    } catch (e) { return { t: 'ref', v: 'Object' }; }
    if (depth >= MAX_DEPTH || budget <= 0) return { t: 'ref', v: label(v) };
    seen.push(v);
    try {
      var i, items, n;
      if (Array.isArray(v) || (ArrayBuffer.isView(v) && !(v instanceof DataView))) {
        n = v.length; items = [];
        for (i = 0; i < n && i < MAX_ITEMS; i++) items.push(ser(v[i], depth + 1, seen));
        return { t: 'list', kind: Array.isArray(v) ? 'Array' : ctorName(v), n: n, items: items };
      }
      if (v instanceof Set) {
        items = []; i = 0;
        v.forEach(function (x) { if (i++ < MAX_ITEMS) items.push(ser(x, depth + 1, seen)); });
        return { t: 'list', kind: 'Set', n: v.size, items: items };
      }
      if (v instanceof Map) {
        var pairs = []; i = 0;
        v.forEach(function (x, k) { if (i++ < MAX_ITEMS) pairs.push([ser(k, depth + 1, seen), ser(x, depth + 1, seen)]); });
        return { t: 'map', kind: 'Map', n: v.size, entries: pairs };
      }
      if (v instanceof ArrayBuffer) return { t: 'ref', v: 'ArrayBuffer(' + v.byteLength + ')' };
      var keys = Object.keys(v), entries = [];
      for (i = 0; i < keys.length && i < MAX_ITEMS; i++) {
        var d = Object.getOwnPropertyDescriptor(v, keys[i]);
        entries.push([keys[i], d && 'value' in d ? ser(d.value, depth + 1, seen) : { t: 'ref', v: '(getter)' }]);
      }
      return { t: 'obj', kind: ctorName(v), n: keys.length, entries: entries };
    } catch (e) {
      return { t: 'ref', v: 'Object' };
    } finally { seen.pop(); }
  }
  var value = function (v) { budget = 2000; return ser(v, 0, []); };

  // ----- console -----
  var sent = 0, dropped = 0, dropTimer = 0, depth = 0, MAX_MSGS = 5000;
  var send = function (m) {
    if (sent < MAX_MSGS) { sent++; post(m); return; }
    dropped++;
    if (!dropTimer) dropTimer = realSetTimeout(function () { dropTimer = 0; post({ type: 'dropped', n: dropped }); }, 400);
  };
  /** printf-style %s %d %i %f %o %O %c in a first string argument, as browsers do. */
  var format = function (args) {
    if (typeof args[0] !== 'string' || args[0].indexOf('%') < 0) return args;
    var rest = args.slice(1), out = '';
    var text = args[0].replace(/%([sdifoOc%])/g, function (m, f) {
      if (f === '%') return '%';
      if (!rest.length) return m;
      var a = rest.shift();
      if (f === 'c') return '';
      if (f === 'd' || f === 'i') return String(parseInt(a, 10));
      if (f === 'f') return String(parseFloat(a));
      if (f === 's') return typeof a === 'string' ? a : String(a);
      out = a; return '\u0000';
    });
    if (text.indexOf('\u0000') < 0) return [text].concat(rest);
    var parts = text.split('\u0000');
    return [parts[0], out, parts.slice(1).join('')].filter(function (x, i) { return i === 1 || x !== ''; }).concat(rest);
  };
  var emit = function (level, args, stack) {
    var vals = format(Array.prototype.slice.call(args)).map(value);
    send({ type: 'log', level: level, values: vals, depth: depth, stack: stack });
  };
  var here = function () { try { throw new Error(); } catch (e) { return String(e.stack || '').split('\n').slice(3).join('\n'); } };
  var c = W.console;
  ['log', 'info', 'debug', 'warn', 'error', 'dir', 'dirxml', 'trace'].forEach(function (m) {
    var level = m === 'dir' || m === 'dirxml' || m === 'trace' ? 'log' : m;
    c[m] = function () { emit(level, arguments, m === 'trace' ? here() : undefined); };
  });
  c.assert = function (ok) { if (!ok) emit('error', ['Assertion failed'].concat(Array.prototype.slice.call(arguments, 1))); };
  c.clear = function () { send({ type: 'clear' }); };
  var counts = {}, timers = {};
  c.count = function (l) { l = l === undefined ? 'default' : String(l); counts[l] = (counts[l] || 0) + 1; emit('log', [l + ': ' + counts[l]]); };
  c.countReset = function (l) { counts[l === undefined ? 'default' : String(l)] = 0; };
  c.time = function (l) { timers[l === undefined ? 'default' : String(l)] = perf.now(); };
  var elapsed = function (l, end) {
    l = l === undefined ? 'default' : String(l);
    if (!(l in timers)) { emit('warn', ['Timer "' + l + '" does not exist']); return; }
    emit('log', [l + ': ' + (perf.now() - timers[l]).toFixed(3) + ' ms']);
    if (end) delete timers[l];
  };
  c.timeLog = function (l) { elapsed(l, false); };
  c.timeEnd = function (l) { elapsed(l, true); };
  c.group = c.groupCollapsed = function () { if (arguments.length) emit('log', arguments); depth = Math.min(depth + 1, 8); };
  c.groupEnd = function () { depth = Math.max(0, depth - 1); };
  c.table = function (data, only) {
    if (!data || typeof data !== 'object') { emit('log', arguments); return; }
    budget = 2000;
    var keys = Object.keys(data), cols = [], rows = [], seenCols = {}, n = keys.length;
    keys.slice(0, 200).forEach(function (k) {
      var row = data[k], cells = {};
      if (row && typeof row === 'object') Object.keys(row).forEach(function (col) { if (!only || only.indexOf(col) >= 0) { cells[col] = row[col]; if (!seenCols[col]) { seenCols[col] = 1; cols.push(col); } } });
      else { cells['Value'] = row; if (!seenCols['Value']) { seenCols['Value'] = 1; cols.push('Value'); } }
      rows.push([k, cells]);
    });
    cols = cols.slice(0, 20);
    send({ type: 'log', level: 'log', depth: depth, values: [{ t: 'table', n: n, cols: cols, rows: rows.map(function (r) { return [r[0], cols.map(function (col) { return col in r[1] ? ser(r[1][col], 3, []) : { t: 'str', v: '' }; })]; }) }] });
  };

  // ----- errors, promises and blocked requests -----
  W.addEventListener('error', function (e) {
    if (e.target !== W && e.target && e.target.tagName) {
      var el = e.target;
      send({ type: 'error', message: 'Could not load ' + el.tagName.toLowerCase() + (el.src || el.href ? ': ' + (el.src || el.href) : ''), line: 0, col: 0 });
      return;
    }
    var err = e.error;
    send({ type: 'error', message: String(e.message || (err && err.message) || 'Error'), line: e.lineno || 0, col: e.colno || 0, stack: err && typeof err.stack === 'string' ? err.stack.slice(0, 4000) : undefined });
    e.preventDefault();
  }, true);
  W.addEventListener('unhandledrejection', function (e) {
    var r = e.reason;
    var msg = r instanceof Error ? (r.name + ': ' + r.message) : (function () { try { return typeof r === 'string' ? r : JSON.stringify(r); } catch (x) { return String(r); } })();
    send({ type: 'error', promise: true, message: 'Uncaught (in promise) ' + msg, line: 0, col: 0, stack: r instanceof Error && typeof r.stack === 'string' ? r.stack.slice(0, 4000) : undefined });
    e.preventDefault();
  });
  document.addEventListener('securitypolicyviolation', function (e) {
    send({ type: 'blocked', uri: String(e.blockedURI || ''), directive: String(e.effectiveDirective || e.violatedDirective || '') });
  });
  // Dialogs are switched off in the sandbox; show what they would have said.
  W.alert = function (m) { emit('info', ['alert: ' + (m === undefined ? '' : String(m))]); };
  W.confirm = function (m) { emit('info', ['confirm: ' + (m === undefined ? '' : String(m)) + ' (answered Cancel)']); return false; };
  W.prompt = function (m) { emit('info', ['prompt: ' + (m === undefined ? '' : String(m)) + ' (answered Cancel)']); return null; };

  // ----- timers still waiting, so the page can say when a run has finished -----
  var active = {}, count = 0, lastSent = -1, pending = false, done = false;
  var changed = function () {
    if (pending) return;
    pending = true;
    Promise.resolve().then(function () { pending = false; if (count !== lastSent) { lastSent = count; post({ type: 'timers', n: count }); } });
  };
  var add = function (id) { if (!active[id]) { active[id] = 1; count++; changed(); } };
  var drop = function (id) { if (active[id]) { delete active[id]; count--; changed(); } };
  W.setTimeout = function (fn, ms) {
    var args = Array.prototype.slice.call(arguments, 2);
    var id = realSetTimeout(function () { drop(id); if (typeof fn === 'function') fn.apply(W, args); }, ms);
    add(id); return id;
  };
  W.clearTimeout = function (id) { drop(id); realClearTimeout(id); };
  W.setInterval = function (fn, ms) {
    var args = Array.prototype.slice.call(arguments, 2);
    var id = realSetInterval(function () { if (typeof fn === 'function') fn.apply(W, args); }, ms);
    add(id); return id;
  };
  W.clearInterval = function (id) { drop(id); realClearInterval(id); };

  // ----- the loop guard: code that keeps the page busy for LIMIT ms without a break is stopped -----
  var busySince = 0, calls = 0, stopped = false;
  var channel = new MessageChannel();
  channel.port1.onmessage = function () { busySince = 0; };
  hide('%GUARD%', function () {
    if (stopped) throw new RangeError('Stopped: the code ran too long without a break.');
    if (!LIMIT) return true;
    if (busySince === 0) { busySince = perf.now(); channel.port2.postMessage(0); return true; }
    if ((++calls & 1023) === 0) {
      var ms = perf.now() - busySince;
      if (ms > LIMIT) {
        stopped = true;
        post({ type: 'guard', ms: Math.round(ms) });
        throw new RangeError('Stopped: the code ran for over ' + Math.round(LIMIT / 1000) + ' seconds without a break. It may be an endless loop.');
      }
    }
    return true;
  });
  var started = perf.now();
  hide('__lcDone', function () { if (done) return; done = true; post({ type: 'done', ms: perf.now() - started }); });
})();`;

/** The bridge script for one run. `token` ties messages to the run; `limit` is the guard time in ms (0 = off). */
export function bridgeScript(token: string, limit = GUARD_MS): string {
  if (!/^[\w-]+$/.test(token)) throw new Error('Bad token');
  return BRIDGE.replace('%TOKEN%', token).replace('%LIMIT%', String(Math.max(0, Math.round(limit)))).replace('%GUARD%', GUARD);
}

/** A random token for one run. */
export const runToken = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');

/** Stops code from closing its own script or style element early. */
export const escapeScript = (js: string) => js.replace(/<\/(script)/gi, '<\\/$1');
export const escapeStyle = (css: string) => css.replace(/<\/(style)/gi, '<\\/$1');

/** Which part of the document each line belongs to, so error lines can be shown as "JavaScript line 4". */
export interface Region { pane: 'html' | 'css' | 'js'; from: number; lines: number }
export interface Built { html: string; regions: Region[] }

const lines = (s: string) => s.split('\n').length;
const count = (s: string) => (s.match(/\n/g) ?? []).length;

/** Builds a document from parts, noting the first line of each part that came from a pane. */
function assemble(parts: (string | { pane: Region['pane']; text: string })[]): Built {
  let html = '';
  const regions: Region[] = [];
  for (const p of parts) {
    if (typeof p === 'string') { html += p; continue; }
    regions.push({ pane: p.pane, from: count(html) + 1, lines: lines(p.text) });
    html += p.text;
  }
  return { html, regions };
}

const HEAD = '<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n';

/**
 * The preview document for the HTML Playground. The bridge comes first; the HTML pane goes in the body, then
 * the JavaScript pane. Loops in both are guarded when `limit` is above 0.
 */
export function buildPage(p: { html: string; css: string; js: string }, token: string, limit = GUARD_MS): Built {
  const guard = limit > 0;
  return assemble([
    HEAD,
    `<script>${bridgeScript(token, limit)}</script>\n<style>\n`,
    { pane: 'css', text: escapeStyle(p.css) },
    '\n</style>\n</head>\n<body>\n',
    { pane: 'html', text: guard ? guardHtmlScripts(p.html) : p.html },
    '\n<script>\n',
    { pane: 'js', text: escapeScript(guard ? guardLoops(p.js) : p.js) },
    '\n</script>\n<script>window.__lcDone && __lcDone()</script>\n</body>\n</html>\n',
  ]);
}

/** The preview document for the JavaScript Playground: the bridge, then the code, then the end-of-run marker. */
export function buildScript(js: string, token: string, limit = GUARD_MS): Built {
  return assemble([
    HEAD,
    `<script>${bridgeScript(token, limit)}</script>\n</head>\n<body>\n<script>\n`,
    { pane: 'js', text: escapeScript(limit > 0 ? guardLoops(js) : js) },
    '\n</script>\n<script>window.__lcDone && __lcDone()</script>\n</body>\n</html>\n',
  ]);
}

/** The HTML Playground as one clean file to download: no bridge, no guard. */
export function exportPage(p: { html: string; css: string; js: string }, title = 'Playground'): string {
  const esc = title.replace(/[<&]/g, (c) => (c === '<' ? '&lt;' : '&amp;'));
  return `<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>${esc}</title>\n<style>\n${escapeStyle(p.css.trim())}\n</style>\n</head>\n<body>\n${p.html.trim()}\n<script>\n${escapeScript(p.js.trim())}\n</script>\n</body>\n</html>\n`;
}

const PANE_NAME: Record<Region['pane'], string> = { html: 'HTML', css: 'CSS', js: 'JavaScript' };

/** A document line as the person sees it: "JavaScript line 4", or null for lines outside their panes. */
export function placeOf(regions: Region[], line: number): { pane: Region['pane']; line: number; text: string } | null {
  for (const r of regions) {
    if (line >= r.from && line < r.from + r.lines) {
      const l = line - r.from + 1;
      return { pane: r.pane, line: l, text: `${PANE_NAME[r.pane]} line ${l}` };
    }
  }
  return null;
}

/**
 * Where an error happened: its own line when that is in a pane, otherwise the first stack frame that is
 * (errors thrown by the guard point into the bridge, one frame below the person's loop).
 */
export function errorPlace(regions: Region[], line: number, stack?: string): string | null {
  const own = line ? placeOf(regions, line) : null;
  if (own) return own.text;
  for (const m of (stack ?? '').matchAll(/about:srcdoc:(\d+):\d+/g)) {
    const p = placeOf(regions, Number(m[1]));
    if (p) return p.text;
  }
  return null;
}

/** A stack trace with "about:srcdoc:12:5" turned into "JavaScript line 3". Frames from the bridge are left out. */
export function cleanStack(regions: Region[], stack: string): string {
  return stack.split('\n')
    .filter((l) => !/about:srcdoc:\d+/.test(l) || [...l.matchAll(/about:srcdoc:(\d+)/g)].some((m) => placeOf(regions, Number(m[1]))))
    .map((l) => l.replace(/\(?about:srcdoc:(\d+):(\d+)\)?/g, (_m, a: string) => { const p = placeOf(regions, Number(a)); return p ? `(${p.text})` : ''; }))
    .join('\n')
    .trim();
}

/** Checks the shape of a message from the sandbox. Anything unexpected is dropped. */
export function readMessage(data: unknown, token: string): BridgeMessage | null {
  if (!data || typeof data !== 'object') return null;
  const m = data as Record<string, unknown>;
  if (m.__lc !== token || typeof m.type !== 'string') return null;
  switch (m.type) {
    case 'log': return Array.isArray(m.values) && typeof m.level === 'string' && ['log', 'info', 'debug', 'warn', 'error'].includes(m.level) ? { type: 'log', level: m.level as Level, values: m.values as Val[], depth: Number(m.depth) || 0, stack: typeof m.stack === 'string' ? m.stack : undefined } : null;
    case 'error': return { type: 'error', message: String(m.message ?? ''), line: Number(m.line) || 0, col: Number(m.col) || 0, stack: typeof m.stack === 'string' ? m.stack : undefined, promise: m.promise === true };
    case 'blocked': return { type: 'blocked', uri: String(m.uri ?? ''), directive: String(m.directive ?? '') };
    case 'clear': return { type: 'clear' };
    case 'guard': return { type: 'guard', ms: Number(m.ms) || 0 };
    case 'timers': return { type: 'timers', n: Math.max(0, Number(m.n) || 0) };
    case 'done': return { type: 'done', ms: Math.max(0, Number(m.ms) || 0) };
    case 'dropped': return { type: 'dropped', n: Number(m.n) || 0 };
    default: return null;
  }
}

/** One value as plain text, for copying the console and for short previews. */
export function valText(v: Val, top = false): string {
  switch (v.t) {
    case 'str': return top ? v.v + (v.more ? `… (${v.more} more characters)` : '') : JSON.stringify(v.v) + (v.more ? '…' : '');
    case 'null': return 'null';
    case 'undef': return 'undefined';
    case 'circ': return '[Circular]';
    case 'err': return v.stack && v.stack.includes(v.v) ? v.stack : `${v.name}: ${v.v}`;
    case 'list': {
      const inner = v.items.map((x) => valText(x)).join(', ') + (v.n > v.items.length ? `, …${v.n - v.items.length} more` : '');
      return v.kind === 'Array' ? `[${inner}]` : `${v.kind}(${v.n}) {${inner}}`;
    }
    case 'map': return `Map(${v.n}) {${v.entries.map(([k, x]) => `${valText(k)} => ${valText(x)}`).join(', ')}${v.n > v.entries.length ? ', …' : ''}}`;
    case 'obj': {
      const inner = v.entries.map(([k, x]) => `${/^[A-Za-z_$][\w$]*$/.test(k) ? k : JSON.stringify(k)}: ${valText(x)}`).join(', ') + (v.n > v.entries.length ? ', …' : '');
      return `${v.kind === 'Object' ? '' : `${v.kind} `}{${inner}}`;
    }
    case 'table': return [['(index)', ...v.cols].join('\t'), ...v.rows.map(([k, cells]) => [k, ...cells.map((c) => valText(c, true))].join('\t'))].join('\n');
    default: return v.v;
  }
}
