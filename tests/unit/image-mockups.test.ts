// Batch image-mockups: layout maths, colour helpers, the drawing calls and the Code to Image highlighter.
import { describe, expect, it } from 'vitest';
import {
  ASPECTS, DOT_COLOURS, MAX_AREA, MAX_SIDE, PHONE, TABLET, beautyLayout, browserLayout, containRect, contrast, coverCrop, drawBeauty,
  drawBrowser, drawLaptop, drawMacWindow, drawSlab, drawWindowsWindow, ellipsize, gradientLine, inkOn, laptopLayout, luminance, parseHex,
  safeScale, shade, slabLayout, toHex, unitFor, windowLayout, wrapText, type Background, type Ctx, type Env, type Shot,
} from '@/engines/more/lib/image-mockups-draw';
import { LANGUAGES, MAX_CHARS, MAX_LINES, MAX_ROWS, THEMES, codeLayout, codeSvg, drawCode, tidyCode, toLines, tokenize, wrapLines, type CodeOptions, type Lang, type Tok } from '@/engines/more/lib/image-mockups-code';
import { contrast as wcag } from '@/engines/more/lib/image-mockups-draw';

/** A canvas context stand-in that records every call and property set. */
function recorder() {
  const calls: { op: string; args: unknown[] }[] = [];
  const state: Record<string, unknown> = {};
  const ctx = new Proxy({} as Record<string, unknown>, {
    get(_t, key: string) {
      if (key in state) return state[key];
      if (key === 'measureText') return (s: string) => ({ width: s.length * 7 });
      if (key === 'createLinearGradient') return (...args: unknown[]) => { calls.push({ op: 'gradient', args }); return { addColorStop: (...a: unknown[]) => calls.push({ op: 'stop', args: a }) }; };
      return (...args: unknown[]) => { calls.push({ op: key, args }); };
    },
    set(_t, key: string, v) { state[key] = v; calls.push({ op: `set:${key}`, args: [v] }); return true; },
  });
  return { env: { ctx: ctx as unknown as Ctx, scale: 1 } as Env, calls, sets: (k: string) => calls.filter((c) => c.op === `set:${k}`).map((c) => c.args[0]) };
}
const shot = (w: number, h: number): Shot => ({ w, h, img: { width: w, height: h } as unknown as CanvasImageSource });
const BG: Background = { kind: 'gradient', color: '#ffffff', gradient: 'dusk' };

describe('colour helpers', () => {
  it('reads hex colours and writes them back', () => {
    expect(parseHex('#ff8000')).toEqual([255, 128, 0]);
    expect(parseHex('#abc')).toEqual([170, 187, 204]);
    expect(toHex([255, 128, 0])).toBe('#ff8000');
    expect(toHex([300, -5, 12.4])).toBe('#ff000c');
  });
  it('matches the WCAG luminance and contrast figures', () => {
    expect(luminance('#ffffff')).toBeCloseTo(1, 6);
    expect(luminance('#000000')).toBe(0);
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 6);
    expect(wcag('#777777', '#ffffff')).toBeCloseTo(4.48, 2);
    expect(contrast('#ffffff', '#ffffff')).toBe(1);
  });
  it('picks readable text and mixes shades', () => {
    expect(inkOn('#111111')).toBe('#ffffff');
    expect(inkOn('#f7d56a')).toBe('#1c1b20');
    expect(shade('#000000', 0.5)).toBe('#808080');
    expect(shade('#ffffff', -1)).toBe('#000000');
  });
});

describe('geometry', () => {
  it('runs gradient lines like CSS angles', () => {
    gradientLine(100, 50, 90).forEach((v, i) => expect(v).toBeCloseTo([0, 25, 100, 25][i], 9));
    gradientLine(100, 50, 180).forEach((v, i) => expect(v).toBeCloseTo([50, 0, 50, 50][i], 9));
    gradientLine(100, 100, 135).forEach((v, i) => expect(v).toBeCloseTo([0, 0, 100, 100][i], 9));
  });
  it('crops to cover and letterboxes to fit', () => {
    expect(coverCrop(200, 100, 100, 100)).toEqual({ x: 50, y: 0, w: 100, h: 100 });
    expect(containRect(200, 100, { x: 0, y: 0, w: 100, h: 100 })).toEqual({ x: 0, y: 25, w: 100, h: 50 });
  });
  it('cuts and wraps text to a width', () => {
    const m = (s: string) => s.length * 10;
    expect(ellipsize('hello world', 1000, m)).toBe('hello world');
    expect(ellipsize('hello world', 60, m)).toBe('hello…');
    expect(ellipsize('hello', 5, m)).toBe('');
    expect(wrapText('one two three four', 90, m)).toEqual(['one two', 'three', 'four']);
    const two = wrapText('aaa bbb ccc ddd eee', 70, m, 2);
    expect(two).toHaveLength(2);
    expect(two[1].endsWith('…')).toBe(true);
    expect(wrapText('   ', 100, m)).toEqual([]);
  });
  it('keeps downloads inside what a browser canvas can hold', () => {
    expect(safeScale(1000, 800, 2)).toBe(2);
    const s = safeScale(6000, 4000, 2);
    expect(6000 * s * 4000 * s).toBeLessThanOrEqual(MAX_AREA + 1);
    expect(safeScale(20000, 100, 1) * 20000).toBeCloseTo(MAX_SIDE, 6);
  });
});

describe('frame layouts', () => {
  it('sizes chrome to the screenshot', () => {
    expect(unitFor(1280)).toBe(1);
    expect(unitFor(100)).toBe(0.5);
    expect(unitFor(2560)).toBe(2);
    expect(unitFor(100000)).toBe(4);
  });
  it('adds tab strip, toolbar and padding around a browser screenshot', () => {
    const L = browserLayout({ w: 1280, h: 800 }, { tabs: true, padding: 64 });
    expect([L.w, L.h]).toEqual([1408, 800 + 40 + 48 + 128]);
    expect(L.content).toEqual({ x: 64, y: 64 + 88, w: 1280, h: 800 });
    const retina = browserLayout({ w: 2560, h: 1600 }, { tabs: false, padding: 64 });
    expect([retina.w, retina.h]).toEqual([2560 + 256, 1600 + 96 + 256]);
  });
  it('adds a 40-unit title bar for window frames', () => {
    const L = windowLayout({ w: 640, h: 400 }, 32);
    expect(L.u).toBe(0.5);
    expect([L.w, L.h]).toEqual([640 + 32, 400 + 20 + 32]);
  });
  it('lays out a phone upright and on its side', () => {
    const p = slabLayout(PHONE, { buttons: true, orientation: 'portrait', padding: 100 });
    expect([p.w, p.h]).toEqual([600 + 44 + 12 + 200, 1300 + 44 + 12 + 200]);
    expect(p.screen).toEqual({ x: 100 + 6 + 22, y: 100 + 6 + 22, w: 600, h: 1300 });
    const l = slabLayout(PHONE, { buttons: true, orientation: 'landscape', padding: 100 });
    expect([l.w, l.h]).toEqual([p.h, p.w]);
    expect(l.screen.w).toBe(1300);
    expect(l.screen.h).toBe(600);
    // The screen sits inside the body in both orientations.
    for (const L of [p, l]) {
      expect(L.screen.x).toBeGreaterThan(L.body.x);
      expect(L.screen.x + L.screen.w).toBeLessThan(L.body.x + L.body.w);
      expect(L.screen.y + L.screen.h).toBeLessThan(L.body.y + L.body.h);
    }
    const t = slabLayout(TABLET, { buttons: false, orientation: 'portrait', padding: 0 });
    expect([t.w, t.h]).toEqual([820 + 72, 1180 + 72]);
  });
  it('puts a 16:10 screen in the laptop lid above a wider base', () => {
    const L = laptopLayout({ padding: 50 });
    expect(L.screen.w / L.screen.h).toBe(1.6);
    expect(L.base.w).toBeGreaterThan(L.lid.w);
    expect(L.w).toBe(L.base.w + 100);
    expect(L.lid.x - 50).toBeCloseTo((L.base.w - L.lid.w) / 2, 6);
  });
  it('fits the beautifier to ratios and fixed social sizes', () => {
    const o = { bg: BG, padding: 64, radius: 12, shadow: 50, inset: 0, bar: 'none' as const, aspect: 'auto', caption: '', captionAt: 'top' as const };
    expect(beautyLayout({ w: 1280, h: 800 }, o).out).toEqual({ w: 1408, h: 928 });
    const wide = beautyLayout({ w: 1280, h: 800 }, { ...o, aspect: '16:9' }).out;
    expect(wide.w / wide.h).toBeCloseTo(16 / 9, 2);
    expect(wide.h).toBe(928);
    const post = beautyLayout({ w: 3000, h: 400 }, { ...o, aspect: 'post' });
    expect(post.out).toEqual({ w: 1080, h: 1080 });
    expect(post.k).toBeLessThan(1);
    const cap = beautyLayout({ w: 1280, h: 800 }, { ...o, caption: 'Release notes', inset: 16, bar: 'light' });
    expect(cap.lines).toEqual(['Release notes']);
    expect(cap.out.h).toBeGreaterThan(928 + 32 + 36);
    expect(cap.shot.y).toBeGreaterThan(cap.capY);
    expect(ASPECTS.filter((a) => a.size).length).toBeGreaterThanOrEqual(4);
  });
});

describe('drawing', () => {
  it('draws three round macOS-style buttons in the usual colours', () => {
    const r = recorder();
    drawMacWindow(r.env, shot(1280, 800), { theme: 'light', title: 'Notes', radius: 12, shadow: 50, padding: 64, bg: BG, dots: 'colour' });
    for (const c of DOT_COLOURS) expect(r.sets('fillStyle')).toContain(c);
    expect(r.calls.filter((c) => c.op === 'fillText').map((c) => c.args[0])).toContain('Notes');
    expect(r.calls.some((c) => c.op === 'drawImage')).toBe(true);
    // The shadow blur follows the export scale.
    const r2 = recorder(); r2.env.scale = 2;
    drawMacWindow(r2.env, shot(1280, 800), { theme: 'light', title: '', radius: 12, shadow: 50, padding: 64, bg: BG, dots: 'colour' });
    expect(Number(r2.sets('shadowBlur')[0])).toBeCloseTo(Number(r.sets('shadowBlur')[0]) * 2, 6);
  });
  it('draws the Windows glyphs as lines, with no round buttons', () => {
    const r = recorder();
    drawWindowsWindow(r.env, shot(1280, 800), { theme: 'dark', title: 'Settings', radius: 8, shadow: 0, padding: 0, bg: { ...BG, kind: 'none' }, dots: 'none' });
    expect(r.calls.filter((c) => c.op === 'stroke').length).toBeGreaterThanOrEqual(4);
    for (const c of DOT_COLOURS) expect(r.sets('fillStyle')).not.toContain(c);
    expect(r.calls.some((c) => c.op === 'fillText' && c.args[0] === 'Settings')).toBe(true);
    expect(r.calls.some((c) => c.op === 'fillRect' && c.args[2] === 1280 && c.args[3] === 800 + 40)).toBe(false);
  });
  it('writes the address into the browser bar and cuts long ones', () => {
    const r = recorder();
    drawBrowser(r.env, shot(1280, 800), { theme: 'light', tabs: true, title: 'Docs', url: 'example.com/' + 'a'.repeat(400), dots: 'grey', radius: 10, shadow: 30, padding: 40, bg: BG });
    const texts = r.calls.filter((c) => c.op === 'fillText').map((c) => String(c.args[0]));
    expect(texts).toContain('Docs');
    const url = texts.find((t) => t.startsWith('example.com'))!;
    expect(url.endsWith('…')).toBe(true);
  });
  it('turns devices for landscape and draws phones, tablets and laptops without errors', () => {
    const r = recorder();
    drawSlab(r.env, shot(2532, 1170), PHONE, { color: '#1f1f23', camera: 'notch', buttons: true, orientation: 'landscape', fit: 'fit', shadow: 40, padding: 50, bg: BG }, 'phone');
    expect(r.calls.some((c) => c.op === 'rotate' && Math.abs(Number(c.args[0]) + Math.PI / 2) < 1e-9)).toBe(true);
    const t = recorder();
    drawSlab(t.env, shot(800, 600), TABLET, { color: '#e4e2df', camera: 'dot', buttons: false, orientation: 'portrait', fit: 'fill', shadow: 0, padding: 0, bg: { ...BG, kind: 'solid' } }, 'tablet');
    expect(t.calls.some((c) => c.op === 'rotate')).toBe(false);
    const l = recorder();
    drawLaptop(l.env, shot(1440, 900), { color: '#c9ccd1', fit: 'fill', shadow: 50, padding: 80, bg: BG, camera: true });
    expect(l.calls.filter((c) => c.op === 'drawImage')).toHaveLength(1);
    const b = recorder();
    drawBeauty(b.env, shot(1280, 800), { bg: BG, padding: 64, radius: 12, shadow: 50, inset: 12, bar: 'dark', aspect: 'story', caption: 'Hello there', captionAt: 'bottom' });
    expect(b.calls.some((c) => c.op === 'fillText' && c.args[0] === 'Hello there')).toBe(true);
    expect(b.calls.some((c) => c.op === 'scale')).toBe(true);
  });
});

const join = (toks: Tok[]) => toks.map((t) => t.v).join('');
const kinds = (code: string, lang: Lang) => tokenize(code, lang).filter((t) => t.v.trim());
const typeOf = (code: string, lang: Lang, text: string) => kinds(code, lang).find((t) => t.v.trim() === text)?.t;

describe('highlighter', () => {
  const SAMPLES: Record<Lang, string> = {
    javascript: 'const re = /a+b/g; let x = 10 / 2; // half\nfunction go(n) { return `n=${n}`; }',
    typescript: 'interface Point { x: number }\ntype Id = string;\n@Component() class Box implements Point {}',
    python: '@cache\ndef area(r: float) -> float:\n    """Doc"""\n    return f"{r}" if r else None  # note',
    html: '<!DOCTYPE html>\n<a href="/x" data-k=v>Hi &amp; bye</a><!-- c --><script>const a = 1;</script><style>p { color: red; }</style>',
    css: '@media (min-width: 600px) {\n  .card:hover > a { color: #ff0000; margin: 4px 0; --gap: 2rem; }\n}',
    json: '{"name": "Locraft", "n": -1.5e3, "ok": true, "x": null, "list": [1, "a"]}',
    sql: "select id, COUNT(*) from users where name = 'O''Brien' -- who\nGROUP BY id;",
    bash: '#!/bin/bash\nfor f in *.txt; do echo "$f" ${#f} $#; ls -la --color=auto "$f"; done # end',
    go: 'package main\nfunc main() { s := `raw`; var n int = 0x1F; fmt.Println(s, n, nil) }',
    rust: "#[derive(Debug)]\nfn first<'a>(s: &'a str) -> char { let c = 'x'; println!(\"{}\", c); Some(1) }",
    java: '@Override\npublic String name() { String t = """\n  hi\n  """; return null; }',
    php: '<?php\n$total = count($items); // sum\necho "Hi $name"; # done\nfunction add(int $a) {} ?>',
  };
  it('keeps every character of the input, in order, for all 12 languages', () => {
    expect(LANGUAGES).toHaveLength(12);
    for (const [lang] of LANGUAGES) expect(join(tokenize(SAMPLES[lang], lang)), lang).toBe(SAMPLES[lang]);
  });
  it('colours JavaScript and TypeScript', () => {
    expect(typeOf(SAMPLES.javascript, 'javascript', 'const')).toBe('kw');
    expect(typeOf(SAMPLES.javascript, 'javascript', '/a+b/g')).toBe('str');
    expect(typeOf(SAMPLES.javascript, 'javascript', '// half')).toBe('com');
    expect(kinds(SAMPLES.javascript, 'javascript').find((t) => t.v.includes('/') && t.t === 'op')?.v.trim()).toBe('/');
    expect(typeOf(SAMPLES.javascript, 'javascript', 'go')).toBe('fn');
    expect(typeOf(SAMPLES.typescript, 'typescript', 'interface')).toBe('kw');
    expect(typeOf(SAMPLES.typescript, 'typescript', 'Point')).toBe('type');
    expect(typeOf(SAMPLES.typescript, 'typescript', 'number')).toBe('type');
    expect(typeOf(SAMPLES.typescript, 'typescript', '@Component')).toBe('meta');
  });
  it('colours Python, Go, Rust, Java and PHP', () => {
    expect(typeOf(SAMPLES.python, 'python', '@cache')).toBe('meta');
    expect(typeOf(SAMPLES.python, 'python', 'area')).toBe('fn');
    expect(typeOf(SAMPLES.python, 'python', '"""Doc"""')).toBe('str');
    expect(typeOf(SAMPLES.python, 'python', 'f"{r}"')).toBe('str');
    expect(typeOf(SAMPLES.python, 'python', 'None')).toBe('const');
    expect(typeOf(SAMPLES.go, 'go', '`raw`')).toBe('str');
    expect(typeOf(SAMPLES.go, 'go', '0x1F')).toBe('num');
    expect(typeOf(SAMPLES.go, 'go', 'nil')).toBe('const');
    expect(typeOf(SAMPLES.rust, 'rust', "'a")).toBe('meta');
    expect(typeOf(SAMPLES.rust, 'rust', "'x'")).toBe('str');
    expect(typeOf(SAMPLES.rust, 'rust', 'println!')).toBe('meta');
    expect(typeOf(SAMPLES.rust, 'rust', '#[derive(Debug)]')).toBe('meta');
    expect(typeOf(SAMPLES.java, 'java', '@Override')).toBe('meta');
    expect(kinds(SAMPLES.java, 'java').some((t) => t.t === 'str' && t.v.startsWith('"""') && t.v.endsWith('"""'))).toBe(true);
    expect(typeOf(SAMPLES.php, 'php', '$total')).toBe('var');
    expect(typeOf(SAMPLES.php, 'php', '<?php')).toBe('meta');
    expect(typeOf(SAMPLES.php, 'php', '# done')).toBe('com');
  });
  it('colours markup, styles, data, queries and shell', () => {
    expect(typeOf(SAMPLES.html, 'html', '<a')).toBe('tag');
    expect(typeOf(SAMPLES.html, 'html', 'href')).toBe('attr');
    expect(typeOf(SAMPLES.html, 'html', '"/x"')).toBe('str');
    expect(typeOf(SAMPLES.html, 'html', 'v')).toBe('str');
    expect(typeOf(SAMPLES.html, 'html', '&amp;')).toBe('const');
    expect(typeOf(SAMPLES.html, 'html', '<!-- c -->')).toBe('com');
    expect(typeOf(SAMPLES.html, 'html', 'const')).toBe('kw');
    expect(typeOf(SAMPLES.html, 'html', 'color')).toBe('prop');
    expect(typeOf(SAMPLES.css, 'css', '@media')).toBe('kw');
    expect(typeOf(SAMPLES.css, 'css', '.card')).toBe('type');
    expect(typeOf(SAMPLES.css, 'css', ':hover')).toBe('kw');
    expect(typeOf(SAMPLES.css, 'css', '#ff0000')).toBe('num');
    expect(typeOf(SAMPLES.css, 'css', '4px')).toBe('num');
    expect(typeOf(SAMPLES.css, 'css', '--gap')).toBe('var');
    expect(typeOf(SAMPLES.json, 'json', '"name"')).toBe('prop');
    expect(typeOf(SAMPLES.json, 'json', '"Locraft"')).toBe('str');
    expect(typeOf(SAMPLES.json, 'json', '-1.5e3')).toBe('num');
    expect(typeOf(SAMPLES.json, 'json', 'null')).toBe('const');
    expect(typeOf(SAMPLES.sql, 'sql', 'select')).toBe('kw');
    expect(typeOf(SAMPLES.sql, 'sql', 'COUNT')).toBe('fn');
    expect(typeOf(SAMPLES.sql, 'sql', "'O''Brien'")).toBe('str');
    expect(typeOf(SAMPLES.sql, 'sql', '-- who')).toBe('com');
    expect(typeOf(SAMPLES.bash, 'bash', '#!/bin/bash')).toBe('com');
    expect(typeOf(SAMPLES.bash, 'bash', '$#')).toBe('var');
    expect(typeOf(SAMPLES.bash, 'bash', '${#f}')).toBe('var');
    expect(typeOf(SAMPLES.bash, 'bash', '-la')).toBe('attr');
    expect(typeOf(SAMPLES.bash, 'bash', 'echo')).toBe('fn');
    expect(typeOf(SAMPLES.bash, 'bash', '# end')).toBe('com');
    // A here-document body is text, not commands; the line after its end word is code again.
    const heredoc = 'cat <<EOF > out.txt\nrm -rf here\nEOF\nls';
    const ht = tokenize(heredoc, 'bash');
    expect(ht.map((t) => t.v).join('')).toBe(heredoc);
    expect(ht.find((t) => t.v.includes('rm -rf'))?.t).toBe('str');
    expect(typeOf(heredoc, 'bash', 'ls')).toBe('fn');
    expect(typeOf('cat <<-\'END\'\n\tx\n\tEND\nwc', 'bash', 'wc')).toBe('fn');
    expect(typeOf('if true; then\n  do_it now\nfi', 'bash', 'do_it')).toBe('fn');
    expect(typeOf('if true; then\n  do_it now\nfi', 'bash', 'now')).toBe('plain');
  });
  it('copes with empty, unfinished and very long input', () => {
    for (const [lang] of LANGUAGES) {
      expect(tokenize('', lang)).toEqual([]);
      const broken = '"unterminated /* open <div class="x';
      expect(join(tokenize(broken, lang))).toBe(broken);
    }
    const big = 'const a = 1;\n'.repeat(20000);
    const t0 = Date.now();
    expect(join(tokenize(big, 'javascript'))).toBe(big);
    expect(Date.now() - t0).toBeLessThan(3000);
  });
});

describe('code image layout', () => {
  const base: CodeOptions = { code: 'let a = 1;', lang: 'javascript', theme: 'night', fontSize: 16, lineNumbers: true, frame: true, title: 'a.js', padding: 40, bg: BG, width: 'auto' };
  it('tidies tabs, line ends and shared indentation', () => {
    expect(tidyCode('\n\n    a\r\n      b\n\t\n')).toBe('a\n  b');
    expect(tidyCode('\tx', 2)).toBe('x');
    expect(tidyCode('')).toBe('');
  });
  it('splits tokens into lines and wraps long ones without losing text', () => {
    const lines = toLines([{ t: 'com', v: '/* a\nb */' }, { t: 'plain', v: ' x' }]);
    expect(lines).toEqual([[{ t: 'com', v: '/* a' }], [{ t: 'com', v: 'b */' }, { t: 'plain', v: ' x' }]]);
    const rows = wrapLines([[{ t: 'str', v: 'x'.repeat(25) }]], 10);
    expect(rows.map((r) => r.n)).toEqual([1, null, null]);
    expect(rows.map((r) => r.toks.map((t) => t.v).join('')).join('')).toBe('x'.repeat(25));
    expect(wrapLines([[], []], 10).map((r) => r.n)).toEqual([1, 2]);
  });
  it('sizes the card from the longest line, the gutter and the padding', () => {
    const L = codeLayout({ ...base, code: 'x'.repeat(50) });
    expect(L.cw).toBeCloseTo(9.6, 6);
    expect(L.gutter).toBeCloseTo(3 * 9.6, 6);
    expect(L.card.w).toBe(Math.ceil(48 + 3 * 9.6 + 50 * 9.6));
    expect(L.w).toBe(L.card.w + 80);
    const narrow = codeLayout({ ...base, lineNumbers: false, width: 80 });
    expect(narrow.card.w).toBe(Math.ceil(48 + 80 * 9.6));
  });
  it('shows at most the first lines of very long code', () => {
    const L = codeLayout({ ...base, code: Array.from({ length: 5000 }, (_, i) => `line${i}`).join('\n') });
    expect(L.cut).toBe(true);
    expect(L.total).toBe(5000);
    expect(L.rows).toHaveLength(MAX_LINES);
    expect(L.h * 2).toBeLessThan(MAX_SIDE * 2);
  });
  it('handles a huge paste without overflowing the stack or highlighting what is not shown', () => {
    // 200,000 lines: spreading them into Math.min used to throw "Maximum call stack size exceeded".
    const many = '\n'.repeat(1000) + Array.from({ length: 200_000 }, (_, i) => `  x${i}`).join('\n');
    expect(tidyCode(many).startsWith('x0\nx1')).toBe(true);
    const t0 = Date.now();
    const L = codeLayout({ ...base, code: many });
    expect(L.total).toBe(200_000);
    expect(L.rows).toHaveLength(MAX_LINES);
    expect(L.cut).toBe(true);
    // One minified line of 2 MB: only MAX_CHARS characters are highlighted and at most MAX_ROWS rows are drawn.
    const one = codeLayout({ ...base, code: 'a=1;'.repeat(500_000) });
    expect(one.total).toBe(1);
    expect(one.cut).toBe(true);
    expect(one.rows.length).toBeLessThanOrEqual(MAX_ROWS);
    expect(one.rows.reduce((n, r) => n + r.toks.reduce((m, t) => m + t.v.length, 0), 0)).toBeLessThanOrEqual(MAX_CHARS);
    expect(Date.now() - t0).toBeLessThan(4000);
    expect(codeLayout({ ...base, code: 'a\nb' }).cut).toBe(false);
  });
  it('keeps the SVG valid XML when the code holds control characters or broken emoji', () => {
    const svg = codeSvg({ ...base, code: 'let s = "a\u0001b\u000cc\ud83d";' });
    // eslint-disable-next-line no-control-regex
    expect(svg).not.toMatch(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/);
    expect(svg).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
    expect(svg).toContain('a\uFFFDb\uFFFDc\uFFFD');
    expect(codeSvg({ ...base, code: 'x = "😀"' })).toContain('😀');
  });
  it('writes a self-contained SVG with escaped text at fixed columns', () => {
    const svg = codeSvg({ ...base, code: 'if (a < b && c > "d") {}', lang: 'javascript' });
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
    expect(svg).toContain('&lt;');
    expect(svg).toContain('&amp;&amp;');
    expect(svg).toContain('&quot;d&quot;');
    expect(svg).not.toMatch(/<script|href=|https?:\/\/(?!www\.w3\.org)/);
    expect(svg).toContain(THEMES[0].c.kw);
    expect(svg).toContain('url(#bg)');
    expect((svg.match(/<text /g) ?? []).length).toBe(2);
    const plain = codeSvg({ ...base, bg: { ...BG, kind: 'none' }, frame: false });
    expect(plain).not.toContain('filter=');
    expect(plain).not.toContain('<circle');
  });
  it('draws every coloured token on the canvas, and line numbers in the gutter', () => {
    const r = recorder();
    drawCode(r.env, { ...base, code: 'const a = 1;\nreturn a;' });
    const texts = r.calls.filter((c) => c.op === 'fillText').map((c) => c.args[0]);
    expect(texts).toEqual(expect.arrayContaining(['1', '2', 'const', 'return', 'a.js']));
    expect(THEMES.length).toBeGreaterThanOrEqual(4);
  });
});
