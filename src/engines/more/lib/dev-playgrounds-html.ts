// HTML Minifier: a small HTML tokenizer that removes what browsers ignore. Text inside pre, textarea, script
// and style is never collapsed. CSS and JavaScript minifiers are passed in, so this file needs no libraries
// and can be tested on its own.

export interface MinifyOptions {
  /** Collapse runs of white space, and drop it next to block elements where it never shows. */
  collapse: boolean;
  comments: boolean;
  /** Keep <!--[if IE]> … <![endif]--> when removing comments. */
  conditional: boolean;
  /** Leave out quotes where HTML allows it, and write empty attributes as just their name. */
  quotes: boolean;
}

export interface Minifiers {
  /** A style sheet (the inside of <style>). */
  css?: (css: string) => string;
  /** Declarations (a style="…" attribute). */
  cssBlock?: (decls: string) => string;
  /** A script; `module` for type="module". */
  js?: (code: string, module: boolean) => Promise<string>;
}

/** `kept` counts the scripts and styles left as written (ones that could not be read, and ones past the limit). */
export interface MinifyResult { html: string; notes: string[]; kept: number }

interface Attr { name: string; value?: string; quote: '"' | "'" | '' }
type Tok =
  | { kind: 'text'; text: string; at?: number }
  | { kind: 'comment'; text: string }
  | { kind: 'raw'; text: string } // doctype, CDATA, processing instructions: kept as written
  | { kind: 'start'; name: string; lower: string; attrs: Attr[]; selfClose: boolean }
  | { kind: 'end'; name: string; lower: string };

// Elements whose content is not HTML: kept as text up to the matching end tag.
const RAW_TEXT = new Set(['script', 'style', 'textarea', 'title', 'xmp', 'iframe', 'noembed', 'noframes', 'plaintext']);
// Where white space is shown exactly as written.
const PRE = new Set(['pre', 'textarea', 'listing', 'plaintext', 'xmp']);
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr', 'param', 'keygen']);
// White space next to these tags never shows, so it can go.
const BLOCK = new Set([
  'html', 'head', 'body', 'meta', 'link', 'title', 'base', 'address', 'article', 'aside', 'blockquote', 'br', 'caption', 'center', 'col', 'colgroup',
  'dd', 'details', 'dialog', 'dir', 'div', 'dl', 'dt', 'fieldset', 'figcaption', 'figure', 'footer', 'form', 'frame', 'frameset', 'h1', 'h2', 'h3',
  'h4', 'h5', 'h6', 'header', 'hgroup', 'hr', 'legend', 'li', 'listing', 'main', 'menu', 'nav', 'ol', 'optgroup', 'option', 'p', 'param', 'pre', 'section', 'source',
  'summary', 'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'tr', 'track', 'ul',
]);
const JS_TYPE = /^(|text\/javascript|application\/javascript|text\/ecmascript|application\/ecmascript|module)$/i;
/** At most this many scripts (and as many styles) are minified; the rest are kept as written. */
const MAX_MINIFIED = 1000;
const JSON_TYPE = /^(application\/(ld\+)?json|importmap|speculationrules)$/i;

/** Splits HTML into tags, text and comments. Never fails: anything it cannot read is kept as text. */
export function tokenizeHtml(src: string): Tok[] {
  const out: Tok[] = [];
  const n = src.length;
  let i = 0, text = '';
  const flush = () => { if (text) { out.push({ kind: 'text', text }); text = ''; } };
  while (i < n) {
    const lt = src.indexOf('<', i);
    if (lt < 0) { text += src.slice(i); break; }
    text += src.slice(i, lt);
    i = lt;
    if (src.startsWith('<!--', i)) {
      const end = src.indexOf('-->', i + 4);
      const stop = end < 0 ? n : end + 3;
      flush();
      out.push({ kind: 'comment', text: src.slice(i, stop) });
      i = stop;
      continue;
    }
    if (src.startsWith('<![CDATA[', i)) {
      const end = src.indexOf(']]>', i);
      const stop = end < 0 ? n : end + 3;
      flush(); out.push({ kind: 'raw', text: src.slice(i, stop) }); i = stop;
      continue;
    }
    if (src[i + 1] === '!' || src[i + 1] === '?') {
      const end = src.indexOf('>', i);
      const stop = end < 0 ? n : end + 1;
      flush(); out.push({ kind: 'raw', text: src.slice(i, stop).replace(/\s+/g, ' ') }); i = stop;
      continue;
    }
    const endTag = /^<\/([A-Za-z][^\s/>]*)[^>]*>/.exec(src.slice(i, i + 256));
    if (endTag) {
      flush();
      out.push({ kind: 'end', name: endTag[1], lower: endTag[1].toLowerCase() });
      i += endTag[0].length;
      continue;
    }
    const startName = /^<([A-Za-z][^\s/>]*)/.exec(src.slice(i, i + 256));
    if (!startName) { text += '<'; i++; continue; }
    // Attributes: name, name=value, name="value", name='value'.
    let j = i + startName[0].length;
    const attrs: Attr[] = [];
    let selfClose = false, closed = false;
    while (j < n) {
      while (j < n && /\s/.test(src[j])) j++;
      if (src[j] === '>') { j++; closed = true; break; }
      if (src[j] === '/' && src[j + 1] === '>') { selfClose = true; j += 2; closed = true; break; }
      if (src[j] === '/') { j++; continue; }
      const m = /^[^\s"'>/=]+|^[^\s>]/.exec(src.slice(j, j + 1024));
      if (!m) break;
      const name = m[0];
      j += name.length;
      let k = j;
      while (k < n && /\s/.test(src[k])) k++;
      if (src[k] !== '=') { attrs.push({ name, quote: '' }); continue; }
      k++;
      while (k < n && /\s/.test(src[k])) k++;
      const q = src[k];
      if (q === '"' || q === "'") {
        const close = src.indexOf(q, k + 1);
        if (close < 0) { j = n; break; }
        attrs.push({ name, value: src.slice(k + 1, close), quote: q });
        j = close + 1;
      } else {
        let e = k;
        while (e < n && !/[\s>]/.test(src[e])) e++;
        attrs.push({ name, value: src.slice(k, e), quote: '' });
        j = e;
      }
    }
    if (!closed) { text += src.slice(i); break; }
    flush();
    const lower = startName[1].toLowerCase();
    out.push({ kind: 'start', name: startName[1], lower, attrs, selfClose });
    i = j;
    if (RAW_TEXT.has(lower) && !selfClose) {
      const re = new RegExp(`</${lower}[\\s/>]`, 'ig');
      re.lastIndex = i;
      const m = re.exec(src);
      const stop = m ? m.index : n;
      out.push({ kind: 'text', text: src.slice(i, stop), at: i });
      i = stop;
    }
  }
  flush();
  return out;
}

const isConditional = (c: string) => /^<!--\[if\s/i.test(c) || /<!\[endif\]\s*-->$/i.test(c) || /^<!--<!\[endif\]/i.test(c);
const attrOf = (t: Extract<Tok, { kind: 'start' }>, name: string) => t.attrs.find((a) => a.name.toLowerCase() === name)?.value;
function writeAttr(a: Attr, o: MinifyOptions): string {
  if (a.value === undefined) return ` ${a.name}`;
  if (o.quotes && a.value === '') return ` ${a.name}`;
  // Unquoted values may not hold spaces, quotes, =, <, > or `.
  if (o.quotes && /^[^\s"'`=<>]+$/.test(a.value)) return ` ${a.name}=${a.value}`;
  // The original quote, unless the value now holds it (minified CSS can swap ' for "): then the other quote,
  // or " with &quot; when the value holds both.
  let v = a.value;
  let q: '"' | "'" = a.quote || (v.includes('"') && !v.includes("'") ? "'" : '"');
  if (v.includes(q)) {
    const other = q === '"' ? "'" : '"';
    if (!v.includes(other)) q = other;
    else { q = '"'; v = v.replace(/"/g, '&quot;'); }
  }
  return ` ${a.name}=${q}${v}${q}`;
}

/**
 * Minifies HTML. Scripts and styles that cannot be minified are kept as they were, with a note saying where.
 */
export async function minifyHtml(src: string, o: MinifyOptions, m: Minifiers = {}): Promise<MinifyResult> {
  const notes: string[] = [];
  let toks = tokenizeHtml(src);
  if (o.comments) toks = toks.filter((t) => t.kind !== 'comment' || (o.conditional && isConditional(t.text)));
  // Text on both sides of a removed comment joins up.
  const merged: Tok[] = [];
  for (const t of toks) {
    const last = merged[merged.length - 1];
    if (t.kind === 'text' && last?.kind === 'text') merged[merged.length - 1] = { kind: 'text', text: last.text + t.text };
    else merged.push(t);
  }
  toks = merged;

  let scriptNo = 0, styleNo = 0;
  const out: string[] = [];
  let pre = 0, inHead = false, rawOf: string | null = null, rawStart: Extract<Tok, { kind: 'start' }> | null = null;
  // Line numbers for notes, counted forward as the scripts and styles come. Each line break is looked at once,
  // so thousands of scripts on one long line stay fast.
  let seenLine = 1, nextBreak = src.indexOf('\n');
  const lineAt = (at: number) => {
    while (nextBreak >= 0 && nextBreak < at) { seenLine++; nextBreak = src.indexOf('\n', nextBreak + 1); }
    return seenLine;
  };
  let skipped = 0;
  const blockish = (t: Tok | undefined) => !t || ((t.kind === 'start' || t.kind === 'end') && BLOCK.has(t.lower)) || t.kind === 'raw';

  for (let k = 0; k < toks.length; k++) {
    const t = toks[k];
    if (t.kind === 'start') {
      const written = t.attrs.map((a) => {
        const lname = a.name.toLowerCase();
        let value = a.value;
        if (value !== undefined && o.collapse && lname === 'class') value = value.replace(/\s+/g, ' ').trim();
        if (value !== undefined && lname === 'style' && m.cssBlock && !value.includes('&') && value.trim()) {
          try { value = m.cssBlock(value); } catch { /* keep as written */ }
        }
        return writeAttr({ ...a, value }, o);
      });
      // <path d=M0/> would read as d="M0/", so an unquoted last value gets a space before "/>". HTML's own
      // empty elements (br, img…) need no slash at all.
      const close = t.selfClose && !VOID.has(t.lower) ? (/=[^"']*$/.test(written[written.length - 1] ?? '') ? ' />' : '/>') : '>';
      out.push(`<${t.name}${written.join('')}${close}`);
      if (PRE.has(t.lower)) pre++;
      if (t.lower === 'head') inHead = true;
      if (t.lower === 'body') inHead = false;
      if (RAW_TEXT.has(t.lower) && !t.selfClose) { rawOf = t.lower; rawStart = t; }
      continue;
    }
    if (t.kind === 'end') {
      out.push(`</${t.name}>`);
      if (PRE.has(t.lower)) pre = Math.max(0, pre - 1);
      if (t.lower === 'head') inHead = false;
      if (t.lower === rawOf) { rawOf = null; rawStart = null; }
      continue;
    }
    if (t.kind === 'comment' || t.kind === 'raw') { out.push(t.text); continue; }

    // Text.
    if (rawOf) {
      const start = rawStart!;
      let body = t.text;
      const line = t.at !== undefined ? lineAt(t.at) : 0;
      if (rawOf === 'script' && !attrOf(start, 'src')) {
        scriptNo++;
        const type = (attrOf(start, 'type') ?? '').trim();
        if (body.trim() && JS_TYPE.test(type) && m.js && scriptNo > MAX_MINIFIED) skipped++;
        else if (body.trim() && JS_TYPE.test(type) && m.js) {
          try { body = await m.js(body, type.toLowerCase() === 'module'); } catch (e) {
            const err = e as { message?: string; line?: number; col?: number };
            notes.push(`Script ${scriptNo}${line ? ` (line ${line + (err.line ? err.line - 1 : 0)})` : ''} was kept as it was: ${err.message ?? 'it could not be read'}.`);
          }
        } else if (body.trim() && JSON_TYPE.test(type)) {
          try { body = JSON.stringify(JSON.parse(body)).replace(/<\/(script)/gi, '<\\/$1'); } catch { notes.push(`Script ${scriptNo}${line ? ` (line ${line})` : ''} is not valid JSON, so it was kept as it was.`); }
        }
      } else if (rawOf === 'style') {
        styleNo++;
        if (body.trim() && m.css && styleNo > MAX_MINIFIED) skipped++;
        else if (body.trim() && m.css) {
          try { body = m.css(body); } catch (e) { notes.push(`Style ${styleNo}${line ? ` (line ${line})` : ''} was kept as it was: ${(e as Error).message}.`); }
        }
      } else if (rawOf === 'title' && o.collapse) {
        body = body.replace(/[ \t\n\r\f]+/g, ' ').trim(); // browsers show a title with its spaces collapsed
      }
      out.push(body);
      continue;
    }
    if (pre > 0 || !o.collapse) { out.push(t.text); continue; }
    let s = t.text.replace(/[ \t\n\r\f]+/g, ' ');
    if (inHead) s = s.trim() ? s : '';
    if (s.startsWith(' ') && blockish(toks[k - 1])) s = s.slice(1);
    if (s.endsWith(' ') && blockish(toks[k + 1])) s = s.slice(0, -1);
    out.push(s);
  }
  if (skipped) notes.push(`Only the first ${MAX_MINIFIED.toLocaleString('en-US')} scripts and styles were minified, to keep the page fast. ${skipped.toLocaleString('en-US')} more were kept as they were.`);
  return { html: out.join(''), notes, kept: notes.length - (skipped ? 1 : 0) + skipped };
}
