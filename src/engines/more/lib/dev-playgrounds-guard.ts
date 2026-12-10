// The loop guard for the HTML and JavaScript playgrounds. A sandboxed preview often runs on the same thread as
// this page, so an endless loop in it would freeze the whole tab, Stop button included. Before code runs, every
// loop condition and function body gets a cheap call to the guard (defined by the sandbox bridge), which stops
// code that keeps the page busy for too long without a break.
//
// This is a light tokenizer, not a parser: it knows strings, comments, template literals and regular
// expressions well enough to find real `for`, `while` and function bodies. Every insertion is on the same line,
// so error line numbers still match what was typed. If the code cannot be read (an unclosed string, say), it is
// returned unchanged and the browser reports the syntax error itself.

/** The name the bridge gives the guard function inside the sandbox. */
export const GUARD = '__lcGuard';

type Kind = 'name' | 'num' | 'str' | 'tmpl' | 'regex' | 'punct';
interface Tok { kind: Kind; value: string; start: number; end: number }

// After these words a "/" starts a regular expression, not a division.
const BEFORE_EXPR = new Set(['return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw', 'case', 'do', 'else', 'yield', 'await', 'extends']);
// A "(" after these words is not a function's parameter list.
const NOT_FUNCTION = new Set(['if', 'for', 'while', 'switch', 'catch', 'with', 'return', 'typeof', 'await', 'yield', 'new', 'in', 'of', 'instanceof', 'delete', 'void', 'case', 'throw', 'super', 'import']);
const ID_START = /[A-Za-z_$\u0080-￿]/;
const ID_PART = /[\w$\u0080-￿]/;
const PUNCT3 = ['>>>=', '...', '===', '!==', '**=', '<<=', '>>=', '>>>', '&&=', '||=', '??='];
const PUNCT2 = ['=>', '?.', '++', '--', '&&', '||', '??', '==', '!=', '<=', '>=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '**', '<<', '>>'];

class Unreadable extends Error {}

function regexAllowed(prev: Tok | undefined): boolean {
  if (!prev) return true;
  if (prev.kind === 'num' || prev.kind === 'str' || prev.kind === 'tmpl' || prev.kind === 'regex') return false;
  if (prev.kind === 'name') return BEFORE_EXPR.has(prev.value);
  // ")" and "]" end an expression; "}" usually ends a block, after which a statement (and a regex) may start.
  return !(prev.value === ')' || prev.value === ']' || prev.value === '++' || prev.value === '--');
}

/** Splits JavaScript into tokens, skipping white space and comments. Throws Unreadable on unclosed literals. */
export function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  // What each open "{" belongs to: a block or object, or a template literal's ${…}.
  const braces: ('brace' | 'tmpl')[] = [];
  let i = 0;
  const n = src.length;

  /** Reads template text from i (just after "`" or "}") to the closing "`" or the next "${". */
  const templateText = (from: number) => {
    let j = from;
    while (j < n) {
      const c = src[j];
      if (c === '\\') { j += 2; continue; }
      if (c === '`') { out.push({ kind: 'tmpl', value: src.slice(from, j + 1), start: from, end: j + 1 }); return j + 1; }
      if (c === '$' && src[j + 1] === '{') {
        out.push({ kind: 'tmpl', value: src.slice(from, j + 2), start: from, end: j + 2 });
        braces.push('tmpl');
        return j + 2;
      }
      j++;
    }
    throw new Unreadable('template');
  };

  while (i < n) {
    const c = src[i];
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === '\f' || c === '\v' || c === ' ' || c === ' ' || c === ' ' || c === '﻿') { i++; continue; }
    if (c === '/' && src[i + 1] === '/') { const e = src.indexOf('\n', i); i = e < 0 ? n : e; continue; }
    if (c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); if (e < 0) throw new Unreadable('comment'); i = e + 2; continue; }
    if (c === '#' && i === 0 && src[1] === '!') { const e = src.indexOf('\n'); i = e < 0 ? n : e; continue; }
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < n && src[j] !== c) { if (src[j] === '\\') j++; else if (src[j] === '\n') throw new Unreadable('string'); j++; }
      if (j >= n) throw new Unreadable('string');
      out.push({ kind: 'str', value: src.slice(i, j + 1), start: i, end: j + 1 });
      i = j + 1;
      continue;
    }
    if (c === '`') { i = templateText(i + 1); continue; }
    if (ID_START.test(c) || c === '\\' || (c === '#' && ID_START.test(src[i + 1] ?? ''))) {
      let j = i + 1;
      while (j < n && (ID_PART.test(src[j]) || src[j] === '\\')) j++;
      out.push({ kind: 'name', value: src.slice(i, j), start: i, end: j });
      i = j;
      continue;
    }
    if (/\d/.test(c) || (c === '.' && /\d/.test(src[i + 1] ?? ''))) {
      let j = i + 1;
      while (j < n && /[\w.]/.test(src[j])) {
        // 1e-5 and 1E+5
        if ((src[j] === 'e' || src[j] === 'E') && (src[j + 1] === '-' || src[j + 1] === '+') && !/^0[xX]/.test(src.slice(i, j))) j += 2;
        else j++;
      }
      out.push({ kind: 'num', value: src.slice(i, j), start: i, end: j });
      i = j;
      continue;
    }
    if (c === '/' && regexAllowed(out[out.length - 1])) {
      let j = i + 1, inClass = false;
      for (; j < n; j++) {
        const d = src[j];
        if (d === '\\') { j++; continue; }
        if (d === '\n') throw new Unreadable('regex');
        if (inClass) { if (d === ']') inClass = false; continue; }
        if (d === '[') inClass = true;
        else if (d === '/') break;
      }
      if (j >= n) throw new Unreadable('regex');
      j++;
      while (j < n && ID_PART.test(src[j])) j++;
      out.push({ kind: 'regex', value: src.slice(i, j), start: i, end: j });
      i = j;
      continue;
    }
    if (c === '{') { braces.push('brace'); out.push({ kind: 'punct', value: c, start: i, end: i + 1 }); i++; continue; }
    if (c === '}') {
      if (braces.pop() === 'tmpl') { i = templateText(i + 1); continue; }
      out.push({ kind: 'punct', value: c, start: i, end: i + 1 });
      i++;
      continue;
    }
    const p = PUNCT3.find((x) => src.startsWith(x, i)) ?? PUNCT2.find((x) => src.startsWith(x, i)) ?? c;
    // "?." followed by a digit is a conditional operator and a number (a?.5:1).
    const value = p === '?.' && /\d/.test(src[i + 2] ?? '') ? '?' : p;
    out.push({ kind: 'punct', value, start: i, end: i + value.length });
    i += value.length;
  }
  if (braces.includes('tmpl')) throw new Unreadable('template');
  return out;
}

/** Index of the token that closes the bracket at `open`, or -1. */
function closing(toks: Tok[], open: number): number {
  let depth = 0;
  for (let k = open; k < toks.length; k++) {
    const v = toks[k].kind === 'punct' ? toks[k].value : '';
    if (v === '(' || v === '[' || v === '{') depth++;
    else if (v === ')' || v === ']' || v === '}') { depth--; if (depth === 0) return k; }
  }
  return -1;
}
function opening(toks: Tok[], close: number): number {
  let depth = 0;
  for (let k = close; k >= 0; k--) {
    const v = toks[k].kind === 'punct' ? toks[k].value : '';
    if (v === ')' || v === ']' || v === '}') depth++;
    else if (v === '(' || v === '[' || v === '{') { depth--; if (depth === 0) return k; }
  }
  return -1;
}

const isPunct = (t: Tok | undefined, v: string) => !!t && t.kind === 'punct' && t.value === v;
const isProperty = (t: Tok | undefined) => isPunct(t, '.') || isPunct(t, '?.');

/**
 * Adds guard calls to loops and function bodies. Returns the code unchanged when it cannot be read.
 * No new lines are added, so line numbers stay the same.
 */
export function guardLoops(code: string, guard = GUARD): string {
  let toks: Tok[];
  try { toks = tokenize(code); } catch (e) { if (e instanceof Unreadable) return code; throw e; }
  const call = `${guard}()`;
  const inserts: [number, string][] = [];
  /** A statement at the start of the block that opens at token k, unless it starts with a directive ("use strict"). */
  const atBlockStart = (k: number) => {
    if (!isPunct(toks[k], '{') || toks[k + 1]?.kind === 'str') return;
    inserts.push([toks[k].end, `${call};`]);
  };

  for (let k = 0; k < toks.length; k++) {
    const t = toks[k];
    if (t.kind === 'name' && (t.value === 'while' || t.value === 'for') && !isProperty(toks[k - 1])) {
      let open = k + 1;
      if (t.value === 'for' && toks[open]?.kind === 'name' && toks[open].value === 'await') open++;
      if (!isPunct(toks[open], '(')) continue;
      const close = closing(toks, open);
      if (close < 0 || close === open + 1) continue;
      if (t.value === 'while') {
        inserts.push([toks[open].end, `${call} && (`], [toks[close].start, ')']);
        continue;
      }
      // for: a classic loop has two semicolons at the top level of its brackets.
      const semis: number[] = [];
      let depth = 0;
      for (let m = open + 1; m < close; m++) {
        const v = toks[m].kind === 'punct' ? toks[m].value : '';
        if (v === '(' || v === '[' || v === '{') depth++;
        else if (v === ')' || v === ']' || v === '}') depth--;
        else if (v === ';' && depth === 0) semis.push(m);
      }
      if (semis.length === 2) {
        const [a, b] = semis;
        if (b === a + 1) inserts.push([toks[a].end, ` ${call}`]);
        else inserts.push([toks[a].end, ` ${call} && (`], [toks[b].start, ')']);
      } else if (semis.length === 0) {
        atBlockStart(close + 1); // for…of and for…in: guard the body when it is a block
      }
      continue;
    }
    if (isPunct(t, '=>')) { atBlockStart(k + 1); continue; }
    if (isPunct(t, ')') && isPunct(toks[k + 1], '{')) {
      const open = opening(toks, k);
      if (open < 0 || !isPunct(toks[open], '(')) continue;
      const before = toks[open - 1];
      if (!before) continue;
      let fn = false;
      if (before.kind === 'name' && !NOT_FUNCTION.has(before.value)) {
        // "class A extends mixin(B) {" opens a class body, not a function body.
        let m = open - 2;
        while (m >= 0 && (isProperty(toks[m]) || toks[m].kind === 'name') && !(toks[m].kind === 'name' && toks[m].value === 'extends')) m--;
        fn = !(m >= 0 && toks[m].kind === 'name' && toks[m].value === 'extends');
        // `function (` and `function name(` are functions; so are methods `name(…) {`.
      } else if (isPunct(before, '*') || isPunct(before, ']')) {
        fn = true; // function* () {, *gen() {, [Symbol.iterator]() {
      }
      if (fn) atBlockStart(k + 1);
    }
  }
  if (!inserts.length) return code;
  // Stable sort, so two insertions at one place keep the order they were found in.
  const order = inserts.map((x, i) => [x[0], i, x[1]] as const).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const parts: string[] = [];
  let from = 0;
  for (const [at, , text] of order) { parts.push(code.slice(from, at), text); from = at; }
  parts.push(code.slice(from));
  return parts.join('');
}

const JS_TYPES = /^(|text\/javascript|application\/javascript|text\/ecmascript|application\/ecmascript|module)$/i;

/** Guards the inline scripts of an HTML document (scripts with a src are left alone). Line numbers stay the same. */
export function guardHtmlScripts(html: string, guard = GUARD): string {
  return html.replace(/(<script\b)([^>]*)(>)([\s\S]*?)(<\/script\s*>)/gi, (all, a: string, attrs: string, b: string, body: string, end: string) => {
    if (/\bsrc\s*=/i.test(attrs)) return all;
    const type = /\btype\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attrs);
    const t = (type?.[1] ?? type?.[2] ?? type?.[3] ?? '').trim();
    if (!JS_TYPES.test(t)) return all;
    return a + attrs + b + guardLoops(body, guard) + end;
  });
}
