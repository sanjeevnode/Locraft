// Batch dev-playgrounds: the loop guard, the sandbox bridge, the HTML minifier, Base64 in and out of files,
// and the Hex Viewer's byte maths, against hand-checked values and round trips.
import { Script, createContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { GUARD, guardHtmlScripts, guardLoops, tokenize } from '@/engines/more/lib/dev-playgrounds-guard';
import { bridgeScript, buildPage, buildScript, cleanStack, errorPlace, escapeScript, exportPage, placeOf, readMessage, valText, type Val } from '@/engines/more/lib/dev-playgrounds-bridge';
import { minifyHtml, tokenizeHtml, type MinifyOptions } from '@/engines/more/lib/dev-playgrounds-html';
import {
  chooseType, encodeBase64, encodeBase64Chunked, fileNameFor, findIn, findLastIn, hexBytes, inspectBytes, looksLikeText, parseHexPattern,
  parseOffset, percentBytes, readBase64, searchBlob, textPattern, utf8At, wrapLines, type Pattern,
} from '@/engines/more/lib/dev-playgrounds';
import { addEntries, entryText, statusText, type Entry } from '@/engines/more/lib/dev-playgrounds-ui';
import { FILE_ENGINES, MAX_ENCODE, TEXT_ENGINES, WARN_ENCODE } from '@/engines/more/dev-playgrounds';
import { defaultOptions, type InspectEngine, type Options } from '@/engines/kit';
import { ToolError } from '@/engines/errors';
import type { TextResult } from '@/engines/text';

/** Runs code in a fresh V8 context with a guard that counts calls and stops after `max` of them. */
function runGuarded(code: string, max = 1e6) {
  let calls = 0;
  const ctx = createContext({ [GUARD]: () => { if (++calls > max) throw new RangeError('guard'); return true; }, out: [] as unknown[] });
  let error: unknown = null;
  try { new Script(code).runInContext(ctx, { timeout: 2000 }); } catch (e) { error = e; }
  return { calls, error, out: (ctx as { out: unknown[] }).out };
}

describe('loop guard', () => {
  it('tokenizes strings, templates, regular expressions and comments without seeing loops inside them', () => {
    const src = 'const s = "for (;;) {}"; // while (true)\n/* for */ const r = /while\\/(x)/g; const t = `a ${ `for ${1}` } b`;';
    const names = tokenize(src).filter((t) => t.kind === 'name').map((t) => t.value);
    expect(names).toEqual(['const', 's', 'const', 'r', 'const', 't']);
    expect(guardLoops(src)).toBe(src);
  });

  it('guards while, do-while and every kind of for loop', () => {
    expect(guardLoops('while (x) y();')).toBe(`while (${GUARD}() && (x)) y();`);
    expect(guardLoops('do { i++ } while (i < 3)')).toBe(`do { i++ } while (${GUARD}() && (i < 3))`);
    expect(guardLoops('for (;;) {}')).toBe(`for (; ${GUARD}();) {}`);
    expect(guardLoops('for (let i = 0; i < n; i++) s += i;')).toBe(`for (let i = 0; ${GUARD}() && ( i < n); i++) s += i;`);
    expect(guardLoops('for (const x of xs) { f(x) }')).toBe(`for (const x of xs) {${GUARD}(); f(x) }`);
    expect(guardLoops('for await (const x of xs) {}')).toBe(`for await (const x of xs) {${GUARD}();}`);
    // A property called "for" or "while" is not a loop.
    expect(guardLoops('obj.while(1); a?.for(2); const o = { while: 1 };')).toBe('obj.while(1); a?.for(2); const o = { while: 1 };');
  });

  it('guards function bodies but not blocks, switches, classes or directives', () => {
    expect(guardLoops('function f(a) { return a }')).toBe(`function f(a) {${GUARD}(); return a }`);
    expect(guardLoops('const g = (a) => { a }')).toBe(`const g = (a) => {${GUARD}(); a }`);
    expect(guardLoops('class A extends mix(B) { m() {} }')).toBe(`class A extends mix(B) { m() {${GUARD}();} }`);
    expect(guardLoops('if (a) { b } switch (x) { case 1: }')).toBe('if (a) { b } switch (x) { case 1: }');
    expect(guardLoops('function s() { "use strict"; }')).toBe('function s() { "use strict"; }');
    expect(guardLoops('const o = { get x() { return 1 }, *gen() {}, [k]() {} }')).toBe(`const o = { get x() {${GUARD}(); return 1 }, *gen() {${GUARD}();}, [k]() {${GUARD}();} }`);
  });

  it('keeps every line number and leaves unreadable code alone', () => {
    const src = 'let i = 0\nwhile (true) {\n  i++\n}\nfor (;;)\n  i--\n';
    expect(guardLoops(src).split('\n').length).toBe(src.split('\n').length);
    expect(guardLoops('const s = "never closed; while (1) {}')).toBe('const s = "never closed; while (1) {}');
    expect(guardLoops('')).toBe('');
  });

  it('stops endless loops and recursion, and keeps working code working', () => {
    expect(runGuarded(guardLoops('while (true) {}'), 1000).error).toBeInstanceOf(Object);
    expect(String(runGuarded(guardLoops('for (;;) {}'), 1000).error)).toContain('guard');
    expect(String(runGuarded(guardLoops('function f(n) { return f(n + 1) + 1 } f(0)'), 1000).error)).toContain('guard');
    const ok = runGuarded(guardLoops('let s = 0; for (let i = 1; i <= 10; i++) { s += i } const sq = [1, 2, 3].map((x) => { return x * x }); let n = 0; do { n++ } while (n < 5); out.push(s, sq.join(","), n, /a\\/b/.test("a/b"), `t${s}`);'));
    expect(ok.error).toBeNull();
    expect(ok.out).toEqual([55, '1,4,9', 5, true, 't55']);
    expect(ok.calls).toBeGreaterThan(10);
  });

  it('guards inline scripts in HTML but not external or data scripts', () => {
    const html = '<p>hi</p><script>while (a) {}</script><script src="x.js"></script><script type="application/json">{"while": 1}</script><script type="module">for (;;) {}</script>';
    expect(guardHtmlScripts(html)).toBe(`<p>hi</p><script>while (${GUARD}() && (a)) {}</script><script src="x.js"></script><script type="application/json">{"while": 1}</script><script type="module">for (; ${GUARD}();) {}</script>`);
  });

  it('keeps real library code valid and working', async () => {
    const { readFileSync } = await import('node:fs');
    for (const f of ['marked/lib/marked.umd.js', 'js-yaml/dist/js-yaml.cjs.js', 'papaparse/papaparse.min.js', 'diff/dist/diff.min.js', 'fflate/umd/index.js']) {
      const src = readFileSync(`node_modules/${f}`, 'utf8');
      const out = guardLoops(src);
      expect(out, f).not.toBe(src);
      expect(out.split('\n').length, f).toBe(src.split('\n').length);
      expect(() => new Script(out), f).not.toThrow();
    }
    const src = readFileSync('node_modules/marked/lib/marked.umd.js', 'utf8');
    const parse = (code: string) => {
      const module = { exports: {} as { marked?: { parse: (s: string) => string } } };
      const ctx = createContext({ [GUARD]: () => true, module, exports: module.exports });
      new Script(code).runInContext(ctx);
      return module.exports.marked!.parse('# Hi\n\n- a\n- **b** `c`\n');
    };
    expect(parse(guardLoops(src))).toBe(parse(src));
  });

  it('reads a large script quickly', () => {
    const code = 'function f(a) { for (let i = 0; i < a; i++) { if (i % 2) continue; } return `x${a}` }\n'.repeat(20000); // about 1.7 MB
    const t0 = performance.now();
    const out = guardLoops(code);
    expect(performance.now() - t0).toBeLessThan(3000);
    expect(out.split('\n').length).toBe(code.split('\n').length);
    expect(out.split(`${GUARD}()`).length - 1).toBe(40000);
  });
});

// ---------- the sandbox bridge ----------

/** Runs the bridge in a fresh V8 context that stands in for the sandboxed frame, then the given code. */
function sandbox(code: string, limit = 3000) {
  const posted: Record<string, unknown>[] = [];
  const listeners: Record<string, (e: unknown) => void> = {};
  const ctx = createContext({
    parent: { postMessage: (m: Record<string, unknown>) => posted.push(m) },
    performance, setTimeout, clearTimeout, setInterval, clearInterval,
    MessageChannel: class { port1 = { onmessage: null }; port2 = { postMessage() { /* never delivered in tests */ } }; },
    document: { addEventListener: (t: string, f: (e: unknown) => void) => { listeners[`doc:${t}`] = f; } },
    addEventListener: (t: string, f: (e: unknown) => void) => { listeners[t] = f; },
    console: {},
  });
  (ctx as Record<string, unknown>).window = ctx;
  new Script(bridgeScript('tok123', limit)).runInContext(ctx);
  let error: unknown = null;
  try { new Script(code).runInContext(ctx, { timeout: 4000 }); } catch (e) { error = e; }
  const logs = posted.filter((m) => m.type === 'log') as unknown as { level: string; values: Val[]; depth: number }[];
  return { posted, logs, error, listeners, ctx };
}
const texts = (logs: { values: Val[] }[]) => logs.map((l) => l.values.map((v) => valText(v, true)).join(' '));

describe('sandbox bridge', () => {
  it('sends console output as plain data, tagged with the run token', () => {
    const { posted, logs } = sandbox('console.log("hi", 42, -0, 10n, true, null, undefined); console.info("note"); console.warn("careful"); console.error("bad")');
    expect(posted.every((m) => m.__lc === 'tok123')).toBe(true);
    expect(texts(logs)).toEqual(['hi 42 -0 10n true null undefined', 'note', 'careful', 'bad']);
    expect(logs.map((l) => l.level)).toEqual(['log', 'info', 'warn', 'error']);
  });

  it('describes objects, arrays, maps, sets, errors, functions and cycles without running getters', () => {
    const { logs } = sandbox(`
      const o = { a: 1, list: [1, 'two'], get secret() { throw new Error('getter ran'); } };
      o.self = o;
      console.log(o);
      console.log(new Map([['k', 1]]), new Set([1, 2]), new Uint8Array([1, 2]));
      console.log(function named() {}, () => 1, class Thing {}, async function go() {});
      console.log(new Error('boom'), new Date(0), /x+/g, Symbol('s'), '😀 émoji');
    `);
    const t = texts(logs);
    expect(t.slice(0, 3)).toEqual([
      '{a: 1, list: [1, "two"], secret: (getter), self: [Circular]}',
      'Map(1) {"k" => 1} Set(2) {1, 2} Uint8Array(2) {1, 2}',
      'ƒ named() () => class Thing async ƒ go()',
    ]);
    expect(t[3]).toContain('Error: boom');
    expect(t[3]).toContain('1970-01-01T00:00:00.000Z /x+/g Symbol(s) 😀 émoji');
  });

  it('keeps big values small: long strings, long arrays and deep nesting are cut', () => {
    const { logs } = sandbox('console.log("x".repeat(20000)); console.log(Array.from({ length: 250 }, (_, i) => i)); console.log({ a: { b: { c: { d: { e: { f: 1 } } } } } });');
    const [str, arr, deep] = logs.map((l) => l.values[0]);
    expect(str).toMatchObject({ t: 'str', more: 10000 });
    expect(arr).toMatchObject({ t: 'list', n: 250 });
    expect((arr as { items: unknown[] }).items).toHaveLength(100);
    expect(valText(deep)).toBe('{a: {b: {c: {d: Object}}}}');
  });

  it('stops sending after 5,000 messages in a run', () => {
    const { logs } = sandbox('for (let i = 0; i < 6000; i++) console.log(i)');
    expect(logs).toHaveLength(5000);
  });

  it('follows printf-style formats, counts, groups, asserts and tables', () => {
    const { logs, posted } = sandbox(`
      console.log('%s is %d years and %c styled', 'Ada', 36.6, 'color: red');
      console.count(); console.count(); console.count('x');
      console.group('Outer'); console.log('inside'); console.groupEnd(); console.log('outside');
      console.assert(1 === 2, 'maths broke'); console.assert(true, 'never shown');
      console.table([{ name: 'Ada', born: 1815 }, { name: 'Grace' }]);
      console.clear();
    `);
    expect(texts(logs).slice(0, 7)).toEqual(['Ada is 36 years and  styled', 'default: 1', 'default: 2', 'x: 1', 'Outer', 'inside', 'outside']);
    expect(logs[5].depth).toBe(1);
    expect(logs[6].depth).toBe(0);
    expect(texts([logs[7]])).toEqual(['Assertion failed maths broke']);
    expect(valText(logs[8].values[0])).toBe('(index)\tname\tborn\n0\tAda\t1815\n1\tGrace\t');
    expect(posted[posted.length - 1].type).toBe('clear');
  });

  it('reports uncaught errors and blocked requests, and stands in for dialogs', () => {
    const { listeners, posted, logs, ctx } = sandbox('alert("hello"); var answer = confirm("sure?");');
    expect(texts(logs)).toEqual(['alert: hello', 'confirm: sure? (answered Cancel)']);
    expect((ctx as Record<string, unknown>).answer).toBe(false);
    let prevented = false;
    listeners.error({ target: ctx, message: 'Uncaught TypeError: x is null', lineno: 12, colno: 3, error: { stack: 'TypeError: x is null\n    at about:srcdoc:12:3' }, preventDefault: () => { prevented = true; } });
    expect(prevented).toBe(true);
    listeners['doc:securitypolicyviolation']({ blockedURI: 'https://example.com/a.js', effectiveDirective: 'script-src-elem' });
    expect(posted.slice(-2)).toMatchObject([
      { type: 'error', message: 'Uncaught TypeError: x is null', line: 12, col: 3 },
      { type: 'blocked', uri: 'https://example.com/a.js', directive: 'script-src-elem' },
    ]);
  });

  it('stops a loop that keeps the page busy too long, and keeps stopping it', () => {
    const { error, posted, ctx } = sandbox(`let n = 0; while (${GUARD}() && true) { n++ }`, 50);
    expect(String(error)).toContain('Stopped: the code ran for over 0 seconds');
    expect(posted.some((m) => m.type === 'guard')).toBe(true);
    let again: unknown = null;
    try { new Script(`${GUARD}()`).runInContext(ctx); } catch (e) { again = e; }
    expect(String(again)).toContain('Stopped');
  });

  it('builds the preview page with the bridge first and maps its lines back to the panes', () => {
    const built = buildPage({ html: '<p>Hi</p>\n<p>There</p>', css: 'p { color: red }', js: 'const a = 1;\nnull.x;\nwhile (a) {}' }, 'tok', 3000);
    const lines = built.html.split('\n');
    const at = (needle: string) => lines.findIndex((l) => l.includes(needle)) + 1;
    expect(built.html.indexOf('postMessage')).toBeLessThan(built.html.indexOf('<p>Hi</p>'));
    expect(placeOf(built.regions, at('null.x'))).toMatchObject({ pane: 'js', line: 2, text: 'JavaScript line 2' });
    expect(placeOf(built.regions, at('<p>There</p>'))).toMatchObject({ pane: 'html', line: 2 });
    expect(placeOf(built.regions, at('color: red'))).toMatchObject({ pane: 'css', line: 1 });
    expect(placeOf(built.regions, 3)).toBeNull();
    expect(built.html).toContain(`while (${GUARD}() && (a)) {}`);
    // A guard error points into the bridge; the next frame down is the person's loop.
    const stack = `RangeError: Stopped\n    at ${GUARD} (about:srcdoc:9:20)\n    at about:srcdoc:${at('while')}:8`;
    expect(errorPlace(built.regions, 9, stack)).toBe('JavaScript line 3');
    expect(cleanStack(built.regions, stack)).toBe('RangeError: Stopped\n    at (JavaScript line 3)');
    const script = buildScript('console.log(1)\nfoo()', 'tok');
    expect(placeOf(script.regions, script.html.split('\n').findIndex((l) => l === 'foo()') + 1)?.text).toBe('JavaScript line 2');
    expect(buildScript('while (x) {}', 'tok', 0).html).toContain('while (x) {}');
  });

  it('keeps scripts from closing early and exports a clean page', () => {
    expect(escapeScript('const s = "</script><b>";')).toBe('const s = "<\\/script><b>";');
    const page = exportPage({ html: '<h1>Hi</h1>', css: 'h1 { color: red }', js: 'console.log("</SCRIPT>")' }, 'My <page>');
    expect(page).toContain('<title>My &lt;page></title>');
    expect(page).toContain('<style>\nh1 { color: red }\n</style>');
    expect(page).toContain('console.log("<\\/SCRIPT>")');
    expect(page).not.toContain('__lc');
  });

  it('accepts only well-formed messages carrying the current token', () => {
    expect(readMessage({ __lc: 'a', type: 'log', level: 'log', values: [], depth: 0 }, 'a')).toMatchObject({ type: 'log' });
    expect(readMessage({ __lc: 'b', type: 'log', level: 'log', values: [], depth: 0 }, 'a')).toBeNull();
    expect(readMessage({ __lc: 'a', type: 'log', level: 'shout', values: [] }, 'a')).toBeNull();
    expect(readMessage({ __lc: 'a', type: 'navigate', url: 'https://example.com' }, 'a')).toBeNull();
    expect(readMessage('hello', 'a')).toBeNull();
    expect(readMessage({ __lc: 'a', type: 'timers', n: -4 }, 'a')).toEqual({ type: 'timers', n: 0 });
    expect(() => bridgeScript("x'; alert(1); '")).toThrow();
  });

  it('folds repeated console lines and says how a run went', () => {
    const e = (id: number, key: string): Entry => ({ id, level: 'log', text: key, depth: 0, count: 1, key });
    const r = addEntries([e(1, 'a')], [e(2, 'a'), e(3, 'b'), e(4, 'b'), e(5, 'a')]);
    expect(r.list.map((x) => [x.text, x.count])).toEqual([['a', 2], ['b', 2], ['a', 1]]);
    const many = addEntries([], Array.from({ length: 1200 }, (_, i) => e(i, `m${i}`)));
    expect([many.list.length, many.trimmed, many.list[0].text]).toEqual([1000, 200, 'm200']);
    expect(entryText({ ...e(1, ''), level: 'error', text: 'Boom', where: 'JavaScript line 4', count: 3 })).toBe('[error] Boom (JavaScript line 4) ×3');
    expect(statusText('done', 0.4, 0)).toBe('Finished in under 1 ms.');
    expect(statusText('waiting', 12.345, 2)).toBe('Ran in 12.3 ms. 2 timers are still waiting.');
    expect(statusText('guarded', null, 0)).toBe('Stopped: the code ran too long without a break.');
  });
});

// ---------- HTML Minifier ----------

const ALL: MinifyOptions = { collapse: true, comments: true, conditional: true, quotes: false };
const mini = async (s: string, o: Partial<MinifyOptions> = {}) => (await minifyHtml(s, { ...ALL, ...o })).html;
async function runText(slug: string, input: string, opts: Options = {}): Promise<TextResult> {
  const engine = TEXT_ENGINES[slug]();
  return engine.run(input, { ...defaultOptions(engine), ...opts });
}

describe('HTML minifier', () => {
  it('collapses white space, but drops it only where it never shows', async () => {
    expect(await mini('<div>\n  <p>\n    Hello   <b>big</b>   world\n  </p>\n</div>')).toBe('<div><p>Hello <b>big</b> world</p></div>');
    expect(await mini('<span>a</span> <span>b</span>')).toBe('<span>a</span> <span>b</span>');
    expect(await mini('<ul>\n  <li>One</li>\n  <li>Two</li>\n</ul>')).toBe('<ul><li>One</li><li>Two</li></ul>');
    expect(await mini('<p>a</p>\n\n', { collapse: false })).toBe('<p>a</p>\n\n');
    expect(await mini('<p>Grüße, 😀   ok</p>')).toBe('<p>Grüße, 😀 ok</p>');
  });

  it('never touches pre, textarea, script or style text it does not minify', async () => {
    const pre = '<pre>\n  a   b\n    <b>c   d</b>\n</pre>';
    expect(await mini(`<div> ${pre} </div>`)).toBe(`<div>${pre}</div>`);
    expect(await mini('<textarea>  keep\n  this </textarea>')).toBe('<textarea>  keep\n  this </textarea>');
    expect(await mini('<script type="text/template">  <b> x </b>  </script>')).toBe('<script type="text/template">  <b> x </b>  </script>');
  });

  it('removes comments, keeping conditional comments when asked', async () => {
    const src = '<p>a<!-- note -->b</p><!--[if IE]><p>Old</p><![endif]-->';
    expect(await mini(src)).toBe('<p>ab</p><!--[if IE]><p>Old</p><![endif]-->');
    expect(await mini(src, { conditional: false })).toBe('<p>ab</p>');
    expect(await mini(src, { comments: false })).toBe(src);
  });

  it('drops optional quotes only when asked, and only where HTML allows it', async () => {
    const src = '<input type="text" value="" class="  a   b " title="two words" data-x="a=b" disabled>';
    expect(await mini(src)).toBe('<input type="text" value="" class="a b" title="two words" data-x="a=b" disabled>');
    expect(await mini(src, { quotes: true })).toBe('<input type=text value class="a b" title="two words" data-x="a=b" disabled>');
    // An unquoted last value before "/>" gets a space, so the slash is not read as part of it.
    expect(await mini('<svg><path d="M0"/><rect/></svg>', { quotes: true })).toBe('<svg><path d=M0 /><rect/></svg>');
    expect(await mini('<br/><img src="a.png" />')).toBe('<br><img src="a.png">');
  });

  it('keeps tag case, odd attributes and broken markup as written', async () => {
    expect(await mini('<DIV Class="x" onclick="a > b">Hi</DIV>')).toBe('<DIV Class="x" onclick="a > b">Hi</DIV>');
    expect(await mini('<p>1 < 2 and 3 > 2</p>')).toBe('<p>1 < 2 and 3 > 2</p>');
    expect(await mini('<p>never closed <a href="x')).toBe('<p>never closed <a href="x');
    expect(await mini('<title>  My   page </title>')).toBe('<title>My page</title>');
    expect(tokenizeHtml('')).toEqual([]);
  });

  it('minifies inline CSS and JavaScript, and keeps scripts it cannot read', async () => {
    const r = await runText('html-minifier', '<style>\n  a { color: #ffffff; }\n</style>\n<p style="color: #ff0000; padding: 0px">x</p>\n<script>\n  function add(first, second) { return first + second; }\n  console.log(add(1, 2));\n</script>\n<script type="application/ld+json">\n  { "@type": "Thing" }\n</script>');
    // Terser picks the short names; the space between the two scripts stays, as it could show between inline text.
    expect(r.output).toMatch(/^<style>a\{color:#fff\}<\/style><p style="color:red;padding:0">x<\/p><script>function add\((\w),(\w)\)\{return \1\+\2\}console\.log\(add\(1,2\)\);<\/script> <script type="application\/ld\+json">\{"@type":"Thing"\}<\/script>$/);
    expect(r.stats?.map(([k]) => k)).toEqual(['Before', 'After', 'Saved']);
    const broken = await runText('html-minifier', '<p>a</p>\n<script>\nlet x = ;\n</script>');
    expect(broken.output).toBe('<p>a</p><script>\nlet x = ;\n</script>');
    expect(broken.message?.tone).toBe('warning');
    expect(broken.message?.text).toMatch(/Script 1 \(line 3\) was kept as it was/);
  });

  it('keeps style attributes valid when minified CSS changes their quotes', async () => {
    // csso writes strings with double quotes, so a style="…" holding 'Open Sans' must switch to single quotes.
    const a = await runText('html-minifier', `<p style="font-family: 'Open Sans', serif">a</p>`);
    expect(a.output).toBe(`<p style='font-family:"Open Sans",serif'>a</p>`);
    const b = await runText('html-minifier', `<p style='font-family: "Open Sans"'>a</p>`);
    expect(b.output).toBe(`<p style='font-family:"Open Sans"'>a</p>`);
    // Both quotes in one value: double quotes, with &quot; inside.
    const c = await runText('html-minifier', `<p style="content: 'it\\'s'; font-family: 'A B'">a</p>`);
    expect(c.output).toMatch(/^<p style="[^"]*">a<\/p>$/);
    expect(c.output).toContain('&quot;');
    const parsed = tokenizeHtml(c.output!).find((t) => t.kind === 'start');
    expect(parsed && 'attrs' in parsed ? parsed.attrs.map((x) => x.name) : []).toEqual(['style']);
  });

  it('stays fast with thousands of scripts on one line, and minifies only the first 1,000', async () => {
    const src = '<script>x</script>'.repeat(50000);
    const t = performance.now();
    const r = await minifyHtml(src, { collapse: true, comments: true, conditional: true, quotes: false }, { js: async (c) => `${c};` });
    expect(performance.now() - t).toBeLessThan(3000);
    expect(r.html.startsWith('<script>x;</script>'.repeat(1000) + '<script>x</script>')).toBe(true);
    expect(r.kept).toBe(49000);
    expect(r.notes).toEqual(['Only the first 1,000 scripts and styles were minified, to keep the page fast. 49,000 more were kept as they were.']);
  });

  it('runs the sample and handles empty and huge input', async () => {
    const engine = TEXT_ENGINES['html-minifier']();
    const r = await engine.run(engine.sample!, defaultOptions(engine));
    expect(r.output).toContain('<pre>\n  kept   exactly\n      as   written</pre><button');
    expect(r.output).toContain('<title>Locraft notes</title>');
    expect(await runText('html-minifier', '   ')).toEqual({});
    const big = '<div class="row">\n  <span>Cell   value</span>\n  <!-- comment -->\n</div>\n'.repeat(60000); // about 5 MB
    const t0 = performance.now();
    const out = await mini(big);
    expect(performance.now() - t0).toBeLessThan(5000);
    expect(out).toBe('<div class="row"><span>Cell value</span></div>'.repeat(60000));
  });
});

// ---------- Base64 ----------

const bytes = (s: string) => new TextEncoder().encode(s);
// RFC 4648, section 10.
const RFC4648: [string, string][] = [['', ''], ['f', 'Zg=='], ['fo', 'Zm8='], ['foo', 'Zm9v'], ['foob', 'Zm9vYg=='], ['fooba', 'Zm9vYmE='], ['foobar', 'Zm9vYmFy']];

describe('Base64', () => {
  it('encodes and decodes the RFC 4648 test vectors', () => {
    for (const [plain, b64] of RFC4648) {
      expect(encodeBase64(bytes(plain))).toBe(b64);
      expect(encodeBase64Chunked(bytes(plain))).toBe(b64);
      if (plain) expect(new TextDecoder().decode((readBase64(b64) as { bytes: Uint8Array }).bytes)).toBe(plain);
    }
  });

  it('round-trips random bytes of every length, in both alphabets', () => {
    for (const n of [1, 2, 3, 4, 5, 255, 256, 24570, 24571, 100_000]) {
      const data = new Uint8Array(n).map((_, i) => (i * 7919 + n) & 255);
      const b64 = encodeBase64Chunked(data);
      expect(b64).toBe(Buffer.from(data).toString('base64'));
      for (const text of [b64, encodeBase64(data, true), wrapLines(b64)]) {
        const r = readBase64(text);
        expect(r.ok && Buffer.from(r.bytes).equals(Buffer.from(data))).toBe(true);
      }
    }
    expect(encodeBase64(new Uint8Array([0xfb, 0xff]), true)).toBe('-_8');
    expect(wrapLines('a'.repeat(160), 76).split('\n').map((l) => l.length)).toEqual([76, 76, 8]);
  });

  it('reads data URLs with their type and name, including ones that are not Base64', () => {
    const png = readBase64('data:image/png;name=dot%20one.png;base64,iVBORw0KGgo=');
    expect(png).toMatchObject({ ok: true, mime: 'image/png', name: 'dot one.png', dataUrl: true, base64: true });
    const text = readBase64('data:text/plain;charset=utf-8,Hello%2C%20W%C3%B6rld');
    expect(text.ok && new TextDecoder().decode(text.bytes)).toBe('Hello, Wörld');
    expect(Array.from(percentBytes('a%zz%41'))).toEqual([97, 37, 122, 122, 65]);
    const pem = readBase64('-----BEGIN CERTIFICATE-----\nZm9v\nYmFy\n-----END CERTIFICATE-----');
    expect(pem.ok && pem.pem === 'CERTIFICATE' && new TextDecoder().decode(pem.bytes)).toBe('foobar');
  });

  it('points at the first mistake', () => {
    expect(readBase64('Zm9v Ym#Fy')).toMatchObject({ ok: false, text: expect.stringContaining('Character 8 is “#”') });
    expect(readBase64('  Zm9v😀')).toMatchObject({ ok: false, text: expect.stringContaining('Character 7 is “😀”') });
    expect(readBase64('Zg==Zg==')).toMatchObject({ ok: false, text: expect.stringContaining('after the = padding') });
    expect(readBase64('Zm9vY')).toMatchObject({ ok: false, title: 'This Base64 is cut short' });
    expect(readBase64('ab+c-d')).toMatchObject({ ok: false, title: 'This mixes two kinds of Base64' });
    expect(readBase64('data:image/png;base64,')).toMatchObject({ ok: false, title: 'Nothing to decode' });
    expect(readBase64('data:image/png;base64')).toMatchObject({ ok: false, title: 'This data URL has no comma' });
    expect(readBase64('   ')).toMatchObject({ ok: false });
  });

  it('reads 5 MB of Base64 quickly', () => {
    const data = new Uint8Array(3_750_000).map((_, i) => i & 255);
    const text = wrapLines(encodeBase64(data));
    const t0 = performance.now();
    const r = readBase64(text);
    expect(performance.now() - t0).toBeLessThan(600);
    expect(r.ok && r.bytes.length).toBe(3_750_000);
  });

  it('chooses the type from the bytes first, then the data URL, then a guess', () => {
    const PNG = { name: 'PNG image', mime: 'image/png', ext: 'png' };
    expect(chooseType(PNG, 'image/jpeg', false)).toMatchObject({ mime: 'image/png', ext: 'png', from: 'contents', conflict: 'The data URL says image/jpeg, but the bytes are a PNG image.' });
    expect(chooseType(PNG, 'image/png', false).conflict).toBeUndefined();
    expect(chooseType({ name: 'Plain text', mime: 'text/plain', ext: 'txt' }, 'text/csv', true)).toMatchObject({ mime: 'text/csv', ext: 'csv', from: 'data URL' });
    expect(chooseType(null, undefined, false)).toMatchObject({ mime: 'application/octet-stream', ext: 'bin', from: 'guess' });
    expect(chooseType({ name: 'Plain text', mime: 'text/plain', ext: 'txt' }, undefined, true)).toMatchObject({ ext: 'txt', from: 'guess' });
    expect(chooseType(null, undefined, false, 'CERTIFICATE')).toMatchObject({ ext: 'der', from: 'PEM label' });
    expect([fileNameFor('', 'pdf'), fileNameFor('report', 'pdf'), fileNameFor('a/b:c?.png', 'jpg'), fileNameFor('..', 'txt')]).toEqual(['decoded.pdf', 'report.pdf', 'a-b-c-.png', 'decoded.txt']);
    expect([looksLikeText(bytes('héllo')), looksLikeText(new Uint8Array([0x89, 0x50, 0, 1])), looksLikeText(new Uint8Array([0xff, 0xfe, 0x41]))]).toEqual([true, false, false]);
    expect(hexBytes(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBe('89 50 4E 47');
  });

  it('Base64 to File decodes the sample PDF, a data URL image and reports bad input', async () => {
    const engine = TEXT_ENGINES['base64-to-file']();
    const pdf = await engine.run(engine.sample!, defaultOptions(engine));
    expect(pdf.file?.name).toBe('decoded.pdf');
    expect(pdf.file?.blob.type).toBe('application/pdf');
    expect(pdf.stats).toEqual([['Format', 'PDF'], ['Size', '424 B']]);
    const named = await runText('base64-to-file', engine.sample!, { name: 'hello' });
    expect(named.file?.name).toBe('hello.pdf');
    const png = await runText('base64-to-file', 'data:image/jpeg;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYPj/HwADAgH/pT3sFwAAAABJRU5ErkJggg==');
    expect(png.file?.name).toBe('decoded.png');
    expect(png.message).toMatchObject({ tone: 'warning', title: 'The type was corrected' });
    const txt = await runText('base64-to-file', 'SGVsbG8sIExvY3JhZnQh');
    expect(txt.file?.name).toBe('decoded.txt');
    expect(await txt.file?.blob.text()).toBe('Hello, Locraft!');
    expect((await runText('base64-to-file', 'not base64!')).message?.tone).toBe('danger');
    expect(await runText('base64-to-file', '')).toEqual({});
  });
});

describe('File to Base64', () => {
  const engine = FILE_ENGINES['file-to-base64']() as InspectEngine;
  const run = (file: File, o: Options = {}) => engine.run(file, { ...defaultOptions(engine), ...o }, () => {});
  const row = (r: { rows: [string, string, string?][] }, k: string) => r.rows.find((x) => x[0] === k);

  it('gives Base64 and a data URL with the file’s type', async () => {
    const r = await run(new File(['Hello, Locraft!'], 'hello.txt', { type: 'text/plain' }));
    expect(r.tone).toBe('success');
    expect(row(r, 'Base64')?.[2]).toBe('SGVsbG8sIExvY3JhZnQh');
    expect(row(r, 'Data URL')?.[2]).toBe('data:text/plain;base64,SGVsbG8sIExvY3JhZnQh');
    expect(row(r, 'File size')?.[1]).toBe('15 B (15 bytes)');
  });

  it('finds the type from the contents when the browser gives none, and offers URL-safe and wrapped text', async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0xfb, 0xff]);
    const r = await run(new File([png], 'picture'), { alphabet: 'url' });
    expect(row(r, 'MIME type')?.[1]).toBe('image/png');
    expect(row(r, 'Base64')?.[2]).toBe('iVBORw0KGgr7_w');
    expect(row(r, 'Data URL')?.[2]).toBe('data:image/png;base64,iVBORw0KGgr7/w==');
    const wrapped = await run(new File([new Uint8Array(120)], 'zeros.bin'), { wrap: true });
    expect(row(wrapped, 'Base64')?.[2]?.split('\n').map((l) => l.length)).toEqual([76, 76, 8]);
    expect(row(wrapped, 'Base64')?.[1].endsWith('…')).toBe(true);
    const empty = await run(new File([], 'empty.txt', { type: 'text/plain' }));
    expect(row(empty, 'Base64')?.[1]).toBe('(empty)');
  });

  it('warns past 10 MB and refuses files over 50 MB', async () => {
    const big = await run(new File([new Uint8Array(WARN_ENCODE + 1)], 'big.bin', { type: 'application/octet-stream' }));
    expect(big.tone).toBe('warning');
    expect(big.note).toContain('so its Base64 is 13.3 MB of text');
    await expect(run(new File([new Uint8Array(MAX_ENCODE + 1)], 'huge.bin'))).rejects.toBeInstanceOf(ToolError);
  });
});

// ---------- Hex Viewer ----------

describe('Hex Viewer maths', () => {
  it('reads offsets in hex and decimal', () => {
    expect(['0x1A0', '1A0h', '$1a0', '1a0', '416', '1,024', ' 0X10 ', '0', 'abc'].map(parseOffset)).toEqual([416, 416, 416, 416, 416, 1024, 16, 0, 2748]);
    expect(['', 'zz', '-5', '1.5', '0xg'].map(parseOffset)).toEqual([null, null, null, null, null]);
  });

  it('reads byte patterns with wildcards and explains mistakes', () => {
    const p = parseHexPattern('4F 3A ?? 00') as Pattern;
    expect([Array.from(p.bytes), Array.from(p.mask!)]).toEqual([[0x4f, 0x3a, 0, 0], [1, 1, 0, 1]]);
    expect(Array.from((parseHexPattern('0x4F,0x3a') as Pattern).bytes)).toEqual([0x4f, 0x3a]);
    expect((parseHexPattern('0x4F,0x3a') as Pattern).mask).toBeUndefined();
    expect(parseHexPattern('4F3')).toMatchObject({ error: expect.stringContaining('two hex digits') });
    expect(parseHexPattern('4G')).toMatchObject({ error: expect.stringContaining('“4G” is not a hex byte') });
    expect(parseHexPattern('?? ??')).toMatchObject({ error: expect.stringContaining('at least one byte') });
    expect(parseHexPattern('')).toHaveProperty('error');
    expect(Array.from((textPattern('AbC', true) as Pattern).bytes)).toEqual([97, 98, 99]);
    expect(Array.from((textPattern('é', false) as Pattern).bytes)).toEqual([0xc3, 0xa9]);
  });

  it('finds patterns forwards and backwards, with wildcards and any case', () => {
    const hay = bytes('xxABCxxabcxxA?Cxx');
    const abc = textPattern('ABC', false) as Pattern;
    expect([findIn(hay, abc), findIn(hay, abc, 3), findLastIn(hay, abc)]).toEqual([2, -1, 2]);
    const any = textPattern('abc', true) as Pattern;
    expect([findIn(hay, any), findIn(hay, any, 3), findLastIn(hay, any), findLastIn(hay, any, 6)]).toEqual([2, 7, 7, 2]);
    const wild = parseHexPattern('41 ?? 43') as Pattern;
    expect([findIn(hay, wild), findIn(hay, wild, 3), findLastIn(hay, wild)]).toEqual([2, 12, 12]);
    expect(findIn(new Uint8Array(2), abc)).toBe(-1);
  });

  it('searches a file in slices, across slice edges, wrapping round at either end', async () => {
    const data = new Uint8Array(10_000);
    data.set(bytes('NEEDLE'), 997);   // crosses a 1,000-byte slice edge
    data.set(bytes('NEEDLE'), 6000);
    const blob = new Blob([data]);
    const p = textPattern('NEEDLE', false) as Pattern;
    const o = { chunk: 1000 };
    expect(await searchBlob(blob, p, 0, false, o)).toBe(997);
    expect(await searchBlob(blob, p, 998, false, o)).toBe(6000);
    expect(await searchBlob(blob, p, 6001, false, o)).toBe(997); // wraps to the start
    expect(await searchBlob(blob, p, 6000, true, o)).toBe(997);
    expect(await searchBlob(blob, p, 997, true, o)).toBe(6000); // wraps to the end
    expect(await searchBlob(blob, textPattern('nope', false) as Pattern, 0, false, o)).toBe(-1);
    expect(await searchBlob(new Blob([bytes('ab')]), p, 0, false)).toBe(-1);
    const progress: number[] = [];
    expect(await searchBlob(blob, p, 6001, false, { chunk: 1000, onProgress: (f) => progress.push(f) })).toBe(997);
    expect(progress.length).toBeGreaterThan(2);
    expect(await searchBlob(blob, p, 0, false, { chunk: 1000, signal: { aborted: true } })).toBeNull();
  });

  it('reads numbers at an offset in both byte orders', () => {
    const rows = inspectBytes(new Uint8Array([0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08]));
    const get = (label: string) => rows.find((r) => r.label === label)!;
    expect(get('Binary').one).toBe('00000001');
    expect([get('Int16').le, get('Int16').be]).toEqual(['513', '258']);
    expect([get('UInt32').le, get('UInt32').be]).toEqual(['67305985', '16909060']);
    expect([get('Int64').le, get('Int64').be]).toEqual(['578437695752307201', '72623859790382856']);
    const ff = inspectBytes(new Uint8Array([0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]));
    expect([ff[1].one, ff[2].one, ff.find((r) => r.label === 'Int64')!.le, ff.find((r) => r.label === 'UInt64')!.be]).toEqual(['-1', '255', '-1', '18446744073709551615']);
    const one = inspectBytes(new Uint8Array([0x3f, 0x80, 0x00, 0x00]));
    expect(one.find((r) => r.label === 'Float32')).toMatchObject({ be: '1', le: '4.60060299e-41' });
    expect(one.find((r) => r.label === 'Float64')).toMatchObject({ le: '—', be: '—' });
    const pi = new Uint8Array(new Float64Array([Math.PI]).buffer);
    expect(inspectBytes(pi).find((r) => r.label === 'Float64')!.le).toBe('3.141592653589793');
    expect(inspectBytes(new Uint8Array([0x41])).find((r) => r.label === 'Int16')).toMatchObject({ le: '—', be: '—' });
  });

  it('describes the UTF-8 character at a byte', () => {
    expect(utf8At(bytes('A'))).toBe('“A” U+0041');
    expect(utf8At(bytes('é'))).toBe('“é” U+00E9 (2 bytes)');
    expect(utf8At(bytes('€'))).toBe('“€” U+20AC (3 bytes)');
    expect(utf8At(bytes('😀'))).toBe('“😀” U+1F600 (4 bytes)');
    expect(utf8At(bytes('😀').subarray(1))).toBe('Middle of a character');
    expect(utf8At(new Uint8Array([0x0a]))).toBe('U+000A (line feed)');
    expect(utf8At(new Uint8Array([0xff]))).toBe('Not valid UTF-8');
    expect(utf8At(new Uint8Array([0xe2, 0x82]))).toBe('Cut off at the end of the file');
    expect(utf8At(new Uint8Array([]))).toBe('—');
  });
});
