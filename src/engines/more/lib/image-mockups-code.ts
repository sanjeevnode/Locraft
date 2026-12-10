// Batch image-mockups: a small tokenizer-based syntax highlighter (12 languages), themes, and the Code to Image
// layout drawn to a canvas or written as SVG. Pure functions, no regular-expression tricks that run code.
import { gradientById, gradientLine, roundRect, shadowFor, windowDots, type Background, type Env } from './image-mockups-draw';

export type TokType = 'plain' | 'kw' | 'str' | 'num' | 'com' | 'fn' | 'type' | 'const' | 'op' | 'punc' | 'tag' | 'attr' | 'prop' | 'var' | 'meta';
export interface Tok { t: TokType; v: string }

export const LANGUAGES = [
  ['javascript', 'JavaScript'], ['typescript', 'TypeScript'], ['python', 'Python'], ['html', 'HTML'], ['css', 'CSS'], ['json', 'JSON'],
  ['sql', 'SQL'], ['bash', 'Bash'], ['go', 'Go'], ['rust', 'Rust'], ['java', 'Java'], ['php', 'PHP'],
] as const;
export type Lang = (typeof LANGUAGES)[number][0];

const words = (s: string) => new Set(s.split(/\s+/).filter(Boolean));

// ---------- the lexer ----------

type Classify = (m: string, ctx: LexCtx) => TokType;
interface Rule { re: RegExp; t: TokType | Classify; when?: (ctx: LexCtx) => boolean }
interface LexCtx { src: string; pos: number; end: number; prev?: Tok; prevWord?: string }

/** Runs rules (sticky regular expressions) at each position; anything no rule takes is plain text. */
function lex(src: string, rules: Rule[]): Tok[] {
  const out: Tok[] = [];
  let pos = 0;
  let prev: Tok | undefined;
  let prevWord: string | undefined;
  while (pos < src.length) {
    let hit = false;
    for (const r of rules) {
      const ctx: LexCtx = { src, pos, end: pos, prev, prevWord };
      if (r.when && !r.when(ctx)) continue;
      r.re.lastIndex = pos;
      const m = r.re.exec(src);
      if (!m || !m[0]) continue;
      ctx.end = pos + m[0].length;
      const t = typeof r.t === 'function' ? r.t(m[0], ctx) : r.t;
      push(out, t, m[0]);
      if (!/^\s+$/.test(m[0]) && t !== 'com') { prev = { t, v: m[0] }; if (/^[\w$]+$/.test(m[0])) prevWord = m[0]; else if (t !== 'punc' || m[0] !== '.') prevWord = undefined; }
      pos = ctx.end;
      hit = true;
      break;
    }
    if (!hit) { push(out, 'plain', src[pos]); pos++; }
  }
  return out;
}
function push(out: Tok[], t: TokType, v: string) {
  const last = out[out.length - 1];
  if (last && last.t === t) last.v += v; else out.push({ t, v });
}
const nextChar = (ctx: LexCtx) => { const m = /\s*(\S)/y; m.lastIndex = ctx.end; return m.exec(ctx.src)?.[1] ?? ''; };
const prevChar = (ctx: LexCtx) => (ctx.pos > 0 ? ctx.src[ctx.pos - 1] : '\n');

interface IdentSets { kw: Set<string>; types?: Set<string>; consts?: Set<string>; vars?: Set<string>; caps?: boolean; nocase?: boolean }
/** Keyword, type, constant, function call (a name before "("), or a plain name. */
function ident(s: IdentSets): Classify {
  return (m, ctx) => {
    const k = s.nocase ? m.toUpperCase() : m;
    if (s.consts?.has(k)) return 'const';
    if (s.kw.has(k)) return 'kw';
    if (s.types?.has(k)) return 'type';
    if (s.vars?.has(k)) return 'var';
    const pw = ctx.prevWord;
    if (pw && /^(?:def|function|fn|func)$/.test(pw)) return 'fn';
    if (pw && /^(?:class|struct|enum|interface|trait|impl|extends|implements|new|type)$/.test(pw) && /^[A-Za-z_]/.test(m)) return 'type';
    if (nextChar(ctx) === '(') return 'fn';
    if (s.caps && /^[A-Z][A-Za-z0-9]*[a-z][A-Za-z0-9]*$/.test(m)) return 'type';
    return 'plain';
  };
}

const WS: Rule = { re: /\s+/y, t: 'plain' };
const LINE_C: Rule = { re: /\/\/[^\n]*/y, t: 'com' };
const BLOCK_C: Rule = { re: /\/\*[\s\S]*?(?:\*\/|$)/y, t: 'com' };
const DQ: Rule = { re: /"(?:[^"\\\n]|\\.)*"?/y, t: 'str' };
const SQ: Rule = { re: /'(?:[^'\\\n]|\\.)*'?/y, t: 'str' };
const BT: Rule = { re: /`(?:[^`\\]|\\[\s\S])*`?/y, t: 'str' };
const NUM: Rule = { re: /(?:0[xX][\da-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|(?:\d[\d_]*(?:\.[\d_]*)?|\.\d[\d_]*)(?:[eE][+-]?\d+)?)(?:[a-zA-Z]\w*)?/y, t: 'num' };
const OP: Rule = { re: /[+\-*/%=&|^~!<>?:]+/y, t: 'op' };
const PUNC: Rule = { re: /[{}()[\];,.@#\\]/y, t: 'punc' };
const ID = /[A-Za-z_$][\w$]*/y;

// ---------- languages ----------

const JS_KW = 'async await break case catch class const continue debugger default delete do else export extends finally for from function get if import in instanceof let new of return set static super switch this throw try typeof var void while with yield';
const JS_CONST = 'true false null undefined NaN Infinity';
const regexAllowed = (ctx: LexCtx) => {
  const p = ctx.prev;
  if (!p) return true;
  if (p.t === 'kw') return /^(?:return|typeof|case|do|else|in|of|yield|await|void|delete|throw|new)$/.test(p.v);
  if (p.t === 'op') return true;
  if (p.t === 'punc') return !/[)\]}]$/.test(p.v);
  return false;
};
const REGEX: Rule = { re: /\/(?![*/])(?:[^/\\\n[]|\\.|\[(?:[^\]\\\n]|\\.)*\])+\/[dgimsuvy]*/y, t: 'str', when: regexAllowed };
function jsRules(ts: boolean): Rule[] {
  const kw = words(JS_KW + (ts ? ' type interface enum declare namespace abstract implements private protected public readonly as keyof infer is satisfies module override' : ''));
  const types = words(ts ? 'string number boolean any unknown never void object bigint symbol Array Promise Record Partial Readonly Map Set' : 'Array Promise Map Set Object String Number Boolean Date Error RegExp JSON Math');
  return [WS, LINE_C, BLOCK_C, DQ, SQ, BT, REGEX, NUM, { re: /@[A-Za-z_]\w*/y, t: 'meta' },
    { re: ID, t: ident({ kw, types, consts: words(JS_CONST), caps: true }) }, { re: /=>|[+\-*/%=&|^~!<>?:]+/y, t: 'op' }, PUNC];
}

const PY: Rule[] = [WS, { re: /#[^\n]*/y, t: 'com' },
  { re: /(?:[rRbBuUfF]{1,2})?(?:"""[\s\S]*?(?:"""|$)|'''[\s\S]*?(?:'''|$))/y, t: 'str' },
  { re: /(?:[rRbBuUfF]{1,2})?(?:"(?:[^"\\\n]|\\.)*"?|'(?:[^'\\\n]|\\.)*'?)/y, t: 'str' },
  NUM, { re: /@[\w.]+/y, t: 'meta' },
  { re: /[A-Za-z_]\w*/y, t: ident({
    kw: words('and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield match case'),
    types: words('int str float bool list dict set tuple bytes object type complex frozenset'),
    consts: words('True False None'), vars: words('self cls'), caps: true,
  }) }, OP, PUNC];

const GO: Rule[] = [WS, LINE_C, BLOCK_C, DQ, { re: /`[^`]*`?/y, t: 'str' }, { re: /'(?:[^'\\\n]|\\.)*'?/y, t: 'str' }, NUM,
  { re: /[A-Za-z_]\w*/y, t: ident({
    kw: words('break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var'),
    types: words('bool byte complex64 complex128 error float32 float64 int int8 int16 int32 int64 rune string uint uint8 uint16 uint32 uint64 uintptr any'),
    consts: words('true false nil iota'),
  }) }, { re: /:=|[+\-*/%=&|^~!<>?:]+/y, t: 'op' }, PUNC];

const RUST: Rule[] = [WS, LINE_C, BLOCK_C, { re: /b?r(#*)"[\s\S]*?(?:"\1|$)/y, t: 'str' }, { re: /b?"(?:[^"\\]|\\[\s\S])*"?/y, t: 'str' },
  { re: /b?'(?:[^'\\\n]|\\(?:[nrt0\\'"]|x[\da-fA-F]{2}|u\{[\da-fA-F]+\}))'/y, t: 'str' }, { re: /'[A-Za-z_]\w*/y, t: 'meta' },
  { re: /#!?\[[^\]\n]*\]?/y, t: 'meta' }, NUM, { re: /[A-Za-z_]\w*!(?=\s*[([{])/y, t: 'meta' },
  { re: /[A-Za-z_]\w*/y, t: ident({
    kw: words('as async await break const continue crate dyn else enum extern fn for if impl in let loop match mod move mut pub ref return self static struct super trait type unsafe use where while'),
    types: words('i8 i16 i32 i64 i128 isize u8 u16 u32 u64 u128 usize f32 f64 bool char str String Vec Option Result Box Self HashMap'),
    consts: words('true false None Some Ok Err'), caps: true,
  }) }, { re: /=>|->|::|[+\-*/%=&|^~!<>?:]+/y, t: 'op' }, PUNC];

const JAVA: Rule[] = [WS, LINE_C, BLOCK_C, { re: /"""[\s\S]*?(?:"""|$)/y, t: 'str' }, DQ, SQ, NUM, { re: /@[A-Za-z_]\w*/y, t: 'meta' },
  { re: /[A-Za-z_$][\w$]*/y, t: ident({
    kw: words('abstract assert break case catch class const continue default do else enum extends final finally for goto if implements import instanceof interface native new package private protected public return static strictfp super switch synchronized this throw throws transient try var void volatile while record yield sealed permits'),
    types: words('boolean byte char double float int long short String Object Integer Long Double Boolean List Map Set'),
    consts: words('true false null'), caps: true,
  }) }, { re: /->|::|[+\-*/%=&|^~!<>?:]+/y, t: 'op' }, PUNC];

const PHP: Rule[] = [WS, { re: /<\?(?:php|=)?|\?>/y, t: 'meta' }, LINE_C, BLOCK_C, { re: /#(?!\[)[^\n]*/y, t: 'com' }, { re: /#\[[^\]\n]*\]?/y, t: 'meta' },
  { re: /"(?:[^"\\]|\\[\s\S])*"?/y, t: 'str' }, { re: /'(?:[^'\\]|\\[\s\S])*'?/y, t: 'str' }, { re: /\$[A-Za-z_]\w*/y, t: 'var' }, NUM,
  { re: /[A-Za-z_]\w*/y, t: (m, ctx) => ident({
    kw: words('abstract and array as break callable case catch class clone const continue declare default do echo else elseif empty enddeclare endfor endforeach endif endswitch endwhile enum extends final finally fn for foreach function global goto if implements include include_once instanceof insteadof interface isset list match namespace new or print private protected public readonly require require_once return static switch throw trait try unset use var while xor yield'),
    types: words('int string bool float void mixed iterable object never self parent'),
    consts: words('TRUE FALSE NULL'), caps: true,
  })(/^(?:true|false|null)$/i.test(m) ? m.toUpperCase() : m, ctx) },
  { re: /->|=>|::|[+\-*/%=&|^~!<>?:.]+/y, t: 'op' }, PUNC];

const SQL_KW = words(`SELECT FROM WHERE AND OR NOT IN IS NULL AS ON JOIN LEFT RIGHT INNER OUTER FULL CROSS GROUP BY ORDER HAVING LIMIT OFFSET
  INSERT INTO VALUES UPDATE SET DELETE CREATE TABLE VIEW INDEX DROP ALTER ADD COLUMN PRIMARY KEY FOREIGN REFERENCES UNIQUE DEFAULT CHECK
  CONSTRAINT DISTINCT UNION ALL EXISTS BETWEEN LIKE ILIKE CASE WHEN THEN ELSE END ASC DESC WITH RECURSIVE RETURNING BEGIN COMMIT ROLLBACK
  TRANSACTION IF REPLACE TRIGGER FUNCTION PROCEDURE RETURNS DECLARE GRANT REVOKE CASCADE OVER PARTITION WINDOW USING NATURAL FETCH NEXT ROWS ONLY`);
const SQL: Rule[] = [WS, { re: /--[^\n]*/y, t: 'com' }, BLOCK_C, { re: /'(?:[^']|'')*'?/y, t: 'str' }, { re: /"(?:[^"]|"")*"?|`[^`]*`?|\[[^\]\n]*\]/y, t: 'prop' },
  { re: /[@:$][A-Za-z_]\w*|\?|\$\d+/y, t: 'var' }, NUM,
  { re: /[A-Za-z_]\w*/y, t: ident({
    kw: SQL_KW, nocase: true, consts: words('TRUE FALSE'),
    types: words('INT INTEGER BIGINT SMALLINT TINYINT DECIMAL NUMERIC REAL FLOAT DOUBLE PRECISION CHAR VARCHAR TEXT DATE TIME TIMESTAMP TIMESTAMPTZ BOOLEAN BOOL BLOB SERIAL UUID JSON JSONB INTERVAL'),
  }) }, { re: /::|[+\-*/%=<>!|]+/y, t: 'op' }, PUNC];

const BASH: Rule[] = [WS, { re: /#[^\n]*/y, t: 'com', when: (c) => /\s|^$|;/.test(prevChar(c)) },
  // A here-document: the <<WORD line and every line up to WORD on its own line are text, not commands.
  { re: /<<-?[ \t]*(['"]?)([A-Za-z_]\w*)\1[^\n]*(?:\n(?![ \t]*\2(?:\n|$))[^\n]*)*(?:\n[ \t]*\2(?=\n|$))?/y, t: 'str' },
  { re: /"(?:[^"\\]|\\[\s\S])*"?/y, t: 'str' }, { re: /'[^']*'?/y, t: 'str' },
  { re: /\$(?:\{[^}\n]*\}?|\(\(?|[A-Za-z_]\w*|[0-9@#?$!*-])/y, t: 'var' },
  { re: /--?[A-Za-z][\w-]*/y, t: 'attr', when: (c) => /\s/.test(prevChar(c)) },
  { re: /[A-Za-z_]\w*(?==)/y, t: 'var' }, { re: /\d+\b/y, t: 'num' },
  { re: /[A-Za-z_][\w.-]*/y, t: (m, ctx) => {
    if (words('if then else elif fi for while until do done case esac in function select return break continue local export readonly declare').has(m)) return 'kw';
    if (words('true false').has(m)) return 'const';
    // The first word of a command is the command.
    // Looks back from here without copying the source, so long scripts stay quick.
    let i = ctx.pos - 1;
    while (i >= 0 && (ctx.src[i] === ' ' || ctx.src[i] === '\t')) i--;
    if (i < 0 || /[\n;|&({]/.test(ctx.src[i])) return 'fn';
    if (/(?:^|\s)(?:then|do|else|sudo|time|exec|xargs)$/.test(ctx.src.slice(Math.max(0, i - 7), i + 1))) return 'fn';
    return 'plain';
  } }, { re: /&&|\|\||;;|[|&;<>!=]+/y, t: 'op' }, PUNC];

const JSON_RULES: Rule[] = [WS, { re: /"(?:[^"\\\n]|\\.)*"?/y, t: (_m, ctx) => (nextChar(ctx) === ':' ? 'prop' : 'str') },
  { re: /-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/y, t: 'num' }, { re: /true|false|null/y, t: 'const' }, LINE_C, BLOCK_C, { re: /[{}[\]:,]/y, t: 'punc' }];

/** CSS: selectors outside braces, properties and values inside. */
function lexCss(src: string): Tok[] {
  const out: Tok[] = [];
  let depth = 0, pos = 0, inValue = false;
  const take = (re: RegExp) => { re.lastIndex = pos; const m = re.exec(src); return m && m[0] ? m[0] : null; };
  while (pos < src.length) {
    let m: string | null;
    let t: TokType = 'plain';
    // Inside a block, text followed by "{" before any ";" or "}" is a nested selector (as in @media), not a declaration.
    let ahead: string | undefined;
    if (depth > 0 && !inValue) { const re = /[{};]/g; re.lastIndex = pos; ahead = re.exec(src)?.[0]; }
    const sel = !inValue && (depth === 0 || ahead === '{');
    if ((m = take(/\s+/y))) t = 'plain';
    else if ((m = take(/\/\*[\s\S]*?(?:\*\/|$)/y))) t = 'com';
    else if ((m = take(/"(?:[^"\\\n]|\\.)*"?|'(?:[^'\\\n]|\\.)*'?/y))) t = 'str';
    else if ((m = take(/@[\w-]+/y))) t = 'kw';
    else if ((m = take(/[{}]/y))) { t = 'punc'; depth = Math.max(0, depth + (m === '{' ? 1 : -1)); inValue = false; }
    else if ((m = take(/;/y))) { t = 'punc'; inValue = false; }
    else if (!sel && !inValue && (m = take(/--?[A-Za-z_][\w-]*(?=\s*:)/y))) { t = m.startsWith('--') ? 'var' : 'prop'; }
    else if (!sel && !inValue && (m = take(/:/y))) { t = 'punc'; inValue = true; }
    else if (inValue && (m = take(/#[\da-fA-F]{3,8}\b/y))) t = 'num';
    else if ((inValue || depth === 0) && (m = take(/-?(?:\d+\.?\d*|\.\d+)(?:%|[a-zA-Z]+)?/y))) t = 'num';
    else if (inValue && (m = take(/!important/y))) t = 'kw';
    else if (inValue && (m = take(/--[\w-]+/y))) t = 'var';
    else if (inValue && (m = take(/[A-Za-z-][\w-]*(?=\()/y))) t = 'fn';
    else if (inValue && (m = take(/[A-Za-z-][\w-]*/y))) t = 'const';
    else if (sel && (m = take(/::?[\w-]+/y))) t = 'kw';
    else if (sel && (m = take(/[.#][\w-]+/y))) t = 'type';
    else if (sel && (m = take(/\[[^\]\n]*\]?/y))) t = 'attr';
    else if ((m = take(/[A-Za-z][\w-]*|\*/y))) t = sel ? 'tag' : 'prop';
    else if ((m = take(/[>+~,()=*/:]/y))) t = m === ',' || m === '(' || m === ')' || m === ':' ? 'punc' : 'op';
    else { m = src[pos]; t = 'plain'; }
    push(out, t, m);
    pos += m.length;
  }
  return out;
}

/** HTML: tags and attributes, with the insides of <script> and <style> highlighted as JavaScript and CSS. */
function lexHtml(src: string): Tok[] {
  const out: Tok[] = [];
  let pos = 0;
  const take = (re: RegExp) => { re.lastIndex = pos; const m = re.exec(src); return m && m[0] ? m[0] : null; };
  while (pos < src.length) {
    let m: string | null;
    if ((m = take(/<!--[\s\S]*?(?:-->|$)/y))) { push(out, 'com', m); pos += m.length; continue; }
    if ((m = take(/<!DOCTYPE[^>]*>?/iy))) { push(out, 'meta', m); pos += m.length; continue; }
    if ((m = take(/<\/?[A-Za-z][\w:-]*/y))) {
      const name = m.replace(/^<\/?/, '').toLowerCase();
      const closing = m.startsWith('</');
      push(out, 'tag', m); pos += m.length;
      // Inside the tag: attributes until ">".
      while (pos < src.length) {
        let a: string | null;
        if ((a = take(/\s+/y))) push(out, 'plain', a);
        else if ((a = take(/\/?>/y))) { push(out, 'tag', a); pos += a.length; break; }
        else if ((a = take(/=/y))) push(out, 'op', a);
        else if ((a = take(/"[^"]*"?|'[^']*'?/y))) push(out, 'str', a);
        else if ((a = take(/[^\s"'>/=]+/y))) push(out, out[out.length - 1]?.t === 'op' ? 'str' : 'attr', a);
        else { a = src[pos]; push(out, 'plain', a); }
        pos += a.length;
      }
      if (!closing && (name === 'script' || name === 'style')) {
        const end = src.slice(pos).search(new RegExp(`</${name}`, 'i'));
        const inner = end < 0 ? src.slice(pos) : src.slice(pos, pos + end);
        for (const t of name === 'script' ? lex(inner, jsRules(false)) : lexCss(inner)) push(out, t.t, t.v);
        pos += inner.length;
      }
      continue;
    }
    if ((m = take(/&(?:#\d+|#x[\da-fA-F]+|[A-Za-z]\w*);/y))) { push(out, 'const', m); pos += m.length; continue; }
    m = take(/[^<&]+/y) ?? src[pos];
    push(out, 'plain', m); pos += m.length;
  }
  return out;
}

/** Splits code into coloured tokens. Every character of the input is kept, in order. */
export function tokenize(code: string, lang: Lang): Tok[] {
  switch (lang) {
    case 'javascript': return lex(code, jsRules(false));
    case 'typescript': return lex(code, jsRules(true));
    case 'python': return lex(code, PY);
    case 'html': return lexHtml(code);
    case 'css': return lexCss(code);
    case 'json': return lex(code, JSON_RULES);
    case 'sql': return lex(code, SQL);
    case 'bash': return lex(code, BASH);
    case 'go': return lex(code, GO);
    case 'rust': return lex(code, RUST);
    case 'java': return lex(code, JAVA);
    case 'php': return lex(code, PHP);
    default: return [{ t: 'plain', v: code }];
  }
}

// ---------- lines ----------

/** Tabs to spaces, Windows line ends to plain ones, common indentation and blank edges removed. */
export function tidyCode(code: string, tab = 4): string {
  const all = code.replace(/\r\n?/g, '\n').replace(/\t/g, ' '.repeat(tab)).split('\n').map((l) => l.trimEnd());
  let a = 0, b = all.length;
  while (a < b && !all[a].trim()) a++;
  while (b > a && !all[b - 1].trim()) b--;
  const lines = all.slice(a, b);
  // A loop, not Math.min(...list): spreading a very long paste overflows the call stack.
  let indent = Infinity;
  for (const l of lines) if (l.trim()) indent = Math.min(indent, /^ */.exec(l)![0].length);
  return (Number.isFinite(indent) && indent > 0 ? lines.map((l) => l.slice(indent)) : lines).join('\n');
}
/** One list of tokens per line. */
export function toLines(tokens: Tok[]): Tok[][] {
  const lines: Tok[][] = [[]];
  for (const tok of tokens) {
    const parts = tok.v.split('\n');
    parts.forEach((p, i) => {
      if (i > 0) lines.push([]);
      if (p) lines[lines.length - 1].push({ t: tok.t, v: p });
    });
  }
  return lines;
}
export interface Row { n: number | null; toks: Tok[] }
/** Wraps lines longer than `cols` characters; continued rows carry no line number. */
export function wrapLines(lines: Tok[][], cols: number): Row[] {
  const rows: Row[] = [];
  lines.forEach((toks, i) => {
    let cur: Tok[] = [], used = 0, first = true;
    const flush = () => { rows.push({ n: first ? i + 1 : null, toks: cur }); cur = []; used = 0; first = false; };
    for (const t of toks) {
      let v = t.v;
      while (used + v.length > cols) {
        const room = cols - used;
        if (room > 0) cur.push({ t: t.t, v: v.slice(0, room) });
        v = v.slice(room);
        flush();
      }
      if (v) { cur.push({ t: t.t, v }); used += v.length; }
    }
    if (cur.length || first) flush();
  });
  return rows;
}

// ---------- themes ----------

export interface CodeTheme { id: string; name: string; dark: boolean; bg: string; bar: string; fg: string; gutter: string; title: string; c: Record<Exclude<TokType, 'plain'>, string> }
export const THEMES: CodeTheme[] = [
  { id: 'night', name: 'Night', dark: true, bg: '#1e1f29', bar: '#26272f', fg: '#e3e1ea', gutter: '#5c5b6e', title: '#a9a7b8',
    c: { kw: '#c79bf2', str: '#a6d98a', num: '#f6b37f', com: '#757391', fn: '#82b6ff', type: '#f2d27a', const: '#f6b37f', op: '#8fd7e8', punc: '#a9a7b8', tag: '#f28fad', attr: '#f2d27a', prop: '#82b6ff', var: '#f28fad', meta: '#8fd7e8' } },
  { id: 'day', name: 'Day', dark: false, bg: '#fbfaf8', bar: '#f0eeea', fg: '#2a2830', gutter: '#a7a3ad', title: '#6b6772',
    c: { kw: '#8a3fb8', str: '#2f7a3b', num: '#b4561b', com: '#8c8796', fn: '#2b5fb8', type: '#9a6a00', const: '#b4561b', op: '#3a7d8c', punc: '#5f5b66', tag: '#b8325b', attr: '#9a6a00', prop: '#2b5fb8', var: '#b8325b', meta: '#3a7d8c' } },
  { id: 'dusk', name: 'Dusk', dark: true, bg: '#2a2438', bar: '#322b43', fg: '#ece6f7', gutter: '#6d6385', title: '#b3a9c9',
    c: { kw: '#ff8fb8', str: '#f9e08b', num: '#bd9cff', com: '#857a9e', fn: '#7fe0c2', type: '#8ccfff', const: '#bd9cff', op: '#ff8fb8', punc: '#b3a9c9', tag: '#ff8fb8', attr: '#7fe0c2', prop: '#8ccfff', var: '#ffc08a', meta: '#7fe0c2' } },
  { id: 'ocean', name: 'Ocean', dark: true, bg: '#0f2730', bar: '#14313b', fg: '#d9eef2', gutter: '#4f7480', title: '#93b7c0',
    c: { kw: '#7fc8ff', str: '#9be3b0', num: '#ffcf8a', com: '#5f8691', fn: '#ffd479', type: '#80e1d9', const: '#ffa98a', op: '#a8cfe0', punc: '#93b7c0', tag: '#7fc8ff', attr: '#ffd479', prop: '#80e1d9', var: '#ffa98a', meta: '#a8cfe0' } },
  { id: 'paper', name: 'Paper', dark: false, bg: '#f6efe1', bar: '#ece3d0', fg: '#3b342a', gutter: '#a99c84', title: '#7a6e5a',
    c: { kw: '#a2402e', str: '#5c7a1f', num: '#8a4fb0', com: '#9a8c74', fn: '#2c6a8a', type: '#9a6100', const: '#8a4fb0', op: '#6b5d47', punc: '#6b5d47', tag: '#a2402e', attr: '#9a6100', prop: '#2c6a8a', var: '#a2402e', meta: '#2c6a8a' } },
  { id: 'contrast', name: 'High contrast', dark: true, bg: '#000000', bar: '#111111', fg: '#ffffff', gutter: '#8a8a8a', title: '#d0d0d0',
    c: { kw: '#ff9de2', str: '#9dff9d', num: '#ffd27a', com: '#b0b0b0', fn: '#8fd8ff', type: '#ffe96b', const: '#ffd27a', op: '#ffffff', punc: '#e0e0e0', tag: '#ff9de2', attr: '#ffe96b', prop: '#8fd8ff', var: '#ffb08a', meta: '#8fd8ff' } },
];
export const themeById = (id: string) => THEMES.find((t) => t.id === id) ?? THEMES[0];
export const colorOf = (theme: CodeTheme, t: TokType) => (t === 'plain' ? theme.fg : theme.c[t]);

// ---------- layout ----------

export const MAX_LINES = 400;
export const WRAP_COLS = 120;
/** Rows drawn after wrapping, and characters highlighted: a long minified line must not freeze the page. */
export const MAX_ROWS = 600;
export const MAX_CHARS = 60_000;
export const CODE_FONT = '"JetBrains Mono", ui-monospace, "SF Mono", Menlo, Consolas, monospace';
export interface CodeOptions {
  code: string; lang: Lang; theme: string; fontSize: number; lineNumbers: boolean;
  frame: boolean; title: string; padding: number; bg: Background; width: 'auto' | number;
}
/** Everything needed to draw: rows (wrapped, capped), sizes and positions in 1× pixels. */
export function codeLayout(o: CodeOptions) {
  const tidy = tidyCode(o.code);
  // Only what can be shown is highlighted: the first MAX_LINES lines, at most MAX_CHARS characters.
  let total = 1, nth = -1;
  for (let i = tidy.indexOf('\n'); i !== -1; i = tidy.indexOf('\n', i + 1)) { total++; if (total === MAX_LINES + 1) nth = i; }
  let src = nth >= 0 ? tidy.slice(0, nth) : tidy;
  if (src.length > MAX_CHARS) src = src.slice(0, MAX_CHARS);
  const lines = toLines(tokenize(src, o.lang));
  const allRows = wrapLines(lines, WRAP_COLS);
  const rows = allRows.length > MAX_ROWS ? allRows.slice(0, MAX_ROWS) : allRows;
  const cut = total > MAX_LINES || src.length < (nth >= 0 ? nth : tidy.length) || rows.length < allRows.length;
  const fs = o.fontSize, cw = fs * 0.6, lineH = Math.round(fs * 1.6);
  const longest = Math.max(1, ...rows.map((r) => r.toks.reduce((n, t) => n + t.v.length, 0)));
  const cols = Math.max(longest, typeof o.width === 'number' ? o.width : 36);
  const digits = String(lines.length).length;
  const gutter = o.lineNumbers ? (digits + 2) * cw : 0;
  const innerX = 24, innerY = o.frame ? 12 : 22;
  const barH = o.frame ? 40 : 0;
  const card = { x: o.padding, y: o.padding, w: Math.ceil(innerX * 2 + gutter + cols * cw), h: Math.ceil(barH + innerY + 22 + rows.length * lineH) };
  return {
    rows, cut, total, fs, cw, lineH, gutter, barH, card,
    codeX: card.x + innerX + gutter, codeY: card.y + barH + innerY, numX: card.x + innerX + gutter - 2 * cw,
    w: card.w + 2 * o.padding, h: card.h + 2 * o.padding,
  };
}

const R = 12;
/** Draws the code card in 1× units (the caller scales the context). */
export function drawCode(env: Env, o: CodeOptions) {
  const { ctx } = env;
  const L = codeLayout(o);
  const th = themeById(o.theme);
  if (o.bg.kind !== 'none') {
    if (o.bg.kind === 'solid') ctx.fillStyle = o.bg.color;
    else {
      const g = gradientById(o.bg.gradient);
      const grad = ctx.createLinearGradient(...gradientLine(L.w, L.h, g.angle));
      g.stops.forEach((c, i) => grad.addColorStop(i / Math.max(1, g.stops.length - 1), c));
      ctx.fillStyle = grad;
    }
    ctx.fillRect(0, 0, L.w, L.h);
  }
  const c = L.card;
  ctx.save();
  if (o.bg.kind !== 'none' && o.padding > 0) {
    const s = shadowFor(40, 1);
    ctx.shadowColor = `rgba(12, 10, 20, ${s.alpha.toFixed(3)})`; ctx.shadowBlur = s.blur * env.scale; ctx.shadowOffsetY = s.y * env.scale;
  }
  roundRect(ctx, c.x, c.y, c.w, c.h, R); ctx.fillStyle = th.bg; ctx.fill();
  ctx.restore();
  roundRect(ctx, c.x + 0.5, c.y + 0.5, c.w - 1, c.h - 1, R - 0.5); ctx.strokeStyle = th.dark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)'; ctx.lineWidth = 1; ctx.stroke();
  if (o.frame) {
    windowDots(ctx, c.x + 16, c.y + L.barH / 2, 1, 'colour', th.dark ? 'dark' : 'light');
    if (o.title.trim()) {
      ctx.font = `500 13px ${CODE_FONT}`; ctx.fillStyle = th.title; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(o.title.trim().slice(0, 80), c.x + c.w / 2, c.y + L.barH / 2 + 1);
    }
  }
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.font = `450 ${L.fs}px ${CODE_FONT}`;
  const base = (i: number) => L.codeY + i * L.lineH + L.lineH * 0.5 + L.fs * 0.36;
  L.rows.forEach((row, i) => {
    const y = base(i);
    if (o.lineNumbers && row.n !== null) { ctx.fillStyle = th.gutter; ctx.textAlign = 'right'; ctx.fillText(String(row.n), L.numX, y); ctx.textAlign = 'left'; }
    let col = 0;
    for (const t of row.toks) {
      if (t.v.trim()) { ctx.fillStyle = colorOf(th, t.t); ctx.fillText(t.v, L.codeX + col * L.cw, y); }
      col += t.v.length;
    }
  });
  return L;
}

// Characters XML does not allow (most control characters, lone surrogates) become U+FFFD, so the file always opens.
// eslint-disable-next-line no-control-regex
const esc = (s: string) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '\uFFFD').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const n2 = (v: number) => String(Math.round(v * 100) / 100);
/** The same picture as an SVG file. Each token is placed at its own column, so alignment holds in any monospace font. */
export function codeSvg(o: CodeOptions): string {
  const L = codeLayout(o);
  const th = themeById(o.theme);
  const c = L.card;
  const out: string[] = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${Math.ceil(L.w)}" height="${Math.ceil(L.h)}" viewBox="0 0 ${Math.ceil(L.w)} ${Math.ceil(L.h)}">`);
  out.push('<defs>');
  const shadow = o.bg.kind !== 'none' && o.padding > 0;
  if (o.bg.kind === 'gradient') {
    const g = gradientById(o.bg.gradient);
    const [x1, y1, x2, y2] = gradientLine(L.w, L.h, g.angle);
    out.push(`<linearGradient id="bg" gradientUnits="userSpaceOnUse" x1="${n2(x1)}" y1="${n2(y1)}" x2="${n2(x2)}" y2="${n2(y2)}">${g.stops.map((s, i) => `<stop offset="${n2(i / Math.max(1, g.stops.length - 1))}" stop-color="${s}"/>`).join('')}</linearGradient>`);
  }
  if (shadow) { const s = shadowFor(40, 1); out.push(`<filter id="shadow" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="${n2(s.y)}" stdDeviation="${n2(s.blur / 2)}" flood-color="#0c0a14" flood-opacity="${n2(s.alpha)}"/></filter>`); }
  out.push('</defs>');
  if (o.bg.kind === 'gradient') out.push(`<rect width="100%" height="100%" fill="url(#bg)"/>`);
  else if (o.bg.kind === 'solid') out.push(`<rect width="100%" height="100%" fill="${esc(o.bg.color)}"/>`);
  out.push(`<rect x="${c.x}" y="${c.y}" width="${c.w}" height="${c.h}" rx="${R}" fill="${th.bg}"${shadow ? ' filter="url(#shadow)"' : ''}/>`);
  out.push(`<rect x="${c.x + 0.5}" y="${c.y + 0.5}" width="${c.w - 1}" height="${c.h - 1}" rx="${R - 0.5}" fill="none" stroke="${th.dark ? '#ffffff' : '#000000'}" stroke-opacity="0.1"/>`);
  if (o.frame) {
    ['#ff5f57', '#febc2e', '#28c840'].forEach((col, i) => out.push(`<circle cx="${c.x + 16 + 6 + i * 20}" cy="${c.y + L.barH / 2}" r="6" fill="${col}"/>`));
    if (o.title.trim()) out.push(`<text x="${n2(c.x + c.w / 2)}" y="${n2(c.y + L.barH / 2 + 5)}" text-anchor="middle" font-family="${esc(CODE_FONT)}" font-size="13" font-weight="500" fill="${th.title}">${esc(o.title.trim().slice(0, 80))}</text>`);
  }
  out.push(`<g font-family="${esc(CODE_FONT)}" font-size="${L.fs}" xml:space="preserve">`);
  L.rows.forEach((row, i) => {
    const y = n2(L.codeY + i * L.lineH + L.lineH * 0.5 + L.fs * 0.36);
    const parts: string[] = [];
    if (o.lineNumbers && row.n !== null) parts.push(`<tspan x="${n2(L.numX)}" text-anchor="end" fill="${th.gutter}">${row.n}</tspan>`);
    let col = 0;
    for (const t of row.toks) {
      if (t.v.trim()) {
        // Leading spaces inside a token are skipped by moving its start, so no font's space width matters.
        const lead = t.v.length - t.v.trimStart().length;
        parts.push(`<tspan x="${n2(L.codeX + (col + lead) * L.cw)}" text-anchor="start" fill="${colorOf(th, t.t)}">${esc(t.v.trimStart())}</tspan>`);
      }
      col += t.v.length;
    }
    if (parts.length) out.push(`<text y="${y}">${parts.join('')}</text>`);
  });
  out.push('</g></svg>');
  return out.join('\n');
}
