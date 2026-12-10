// Batch text-styles: Unicode styles checked against the standard (NFKC folds each styled letter back to the
// plain one), the X counting rules, GitHub anchors, link extraction, and Markdown formatting round trips.
import { describe, expect, it } from 'vitest';
import * as marked from 'marked';
import { defaultOptions, type Options } from '@/engines/kit';
import type { TextResult } from '@/engines/text';
import { TEXT_ENGINES } from '@/engines/more/text-styles';
import { STYLES, countGraphemes, cut, graphemes, styleText, unstyled, type StyleId } from '@/engines/more/lib/text-styles';
import { codePoints, findHashtags, findLinks, findMentions, mastodonLength, xLength, xLengthFast } from '@/engines/more/lib/text-styles-social';
import {
  buildToc, decodeEntities, extractLinks, formatMarkdown, githubSlug, headingsOf, insertToc, sameHtml, Slugger, splitFrontMatter,
  type FormatOptions,
} from '@/engines/more/lib/text-styles-markdown';
import { ALLOWED, DROPPED, applyEdit, cleanAttr, codeEdit, continueList, fileBase, inlineWrap, linePrefix, makeLink, safeUrl } from '@/engines/more/lib/text-styles-editor';

async function run(slug: string, input = '', opts: Options = {}): Promise<TextResult> {
  const engine = TEXT_ENGINES[slug]();
  return engine.run(input, { ...defaultOptions(engine), ...opts });
}
const row = (r: TextResult, label: string) => r.rows?.find(([k]) => k === label)?.[1];
const stat = (r: TextResult, label: string) => r.stats?.find(([k]) => k === label)?.[1];
const ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const DIGITS = '0123456789';
const cps = (s: string) => [...s].map((c) => c.codePointAt(0)!.toString(16).toUpperCase());

describe('Unicode letter styles', () => {
  // Every styled letter is a compatibility character of the plain one, so NFKC turns it back. A wrong offset
  // or a reserved hole in the block (script B is U+212C, not U+1D49D) would fail here.
  const MATH: StyleId[] = ['bold', 'italic', 'boldItalic', 'script', 'boldScript', 'fraktur', 'boldFraktur', 'doubleStruck', 'monospace', 'sans', 'sansBold', 'sansItalic', 'sansBoldItalic'];
  it.each(MATH)('maps all 52 letters of %s to real characters that fold back with NFKC', (id) => {
    const s = styleText(ALPHA, id);
    expect([...s]).toHaveLength(52);
    expect(s).not.toMatch(/\p{Cn}/u);
    expect(s.normalize('NFKC')).toBe(ALPHA);
    expect([...s].every((c) => c !== c.normalize('NFKC'))).toBe(true);
  });
  it('fills the holes of the block from Letterlike Symbols', () => {
    expect(cps(styleText('BEFHILMRego', 'script'))).toEqual(['212C', '2130', '2131', '210B', '2110', '2112', '2133', '211B', '212F', '210A', '2134']);
    expect(cps(styleText('CHIRZ', 'fraktur'))).toEqual(['212D', '210C', '2111', '211C', '2128']);
    expect(cps(styleText('CHNPQRZ', 'doubleStruck'))).toEqual(['2102', '210D', '2115', '2119', '211A', '211D', '2124']);
    expect(cps(styleText('h', 'italic'))).toEqual(['210E']);
    expect(cps(styleText('A', 'script'))).toEqual(['1D49C']);
    expect(styleText('Hello', 'bold')).toBe('𝐇𝐞𝐥𝐥𝐨');
    expect(styleText('Hello', 'script')).toBe('ℋℯ𝓁𝓁ℴ');
    expect(styleText('Hello', 'fraktur')).toBe('ℌ𝔢𝔩𝔩𝔬');
    expect(styleText('Hello', 'doubleStruck')).toBe('ℍ𝕖𝕝𝕝𝕠');
  });
  it('styles digits where the block has them, and Greek in bold and italic', () => {
    for (const id of ['bold', 'doubleStruck', 'monospace', 'sans', 'sansBold'] as StyleId[]) expect(styleText(DIGITS, id).normalize('NFKC')).toBe(DIGITS);
    expect(styleText('2026', 'italic')).toBe('2026');
    expect(styleText('2026', 'bold')).toBe('𝟐𝟎𝟐𝟔');
    const greek = 'ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩαβγδεζηθικλμνξοπρςστυφχψω';
    for (const id of ['bold', 'italic', 'boldItalic', 'sansBold', 'sansBoldItalic'] as StyleId[]) expect(styleText(greek, id).normalize('NFKC')).toBe(greek);
    expect(styleText('α', 'bold')).toBe('𝛂');
    expect(styleText('∇∂', 'bold')).toBe('𝛁𝛛');
  });
  it('makes circled, squared, bracketed and fullwidth letters', () => {
    expect(styleText('Ab 10', 'circled')).toBe('Ⓐⓑ ①⓪');
    expect(styleText('Ab 10', 'circled').normalize('NFKC')).toBe('Ab 10');
    expect(styleText('Ab 10', 'negativeCircled')).toBe('🅐🅑 ❶⓿');
    expect(styleText('Ab', 'squared')).toBe('🄰🄱');
    expect(styleText('Ab', 'squared').normalize('NFKC')).toBe('AB');
    expect(styleText('Ab', 'negativeSquared')).toBe('🅰🅱');
    expect(styleText('ab1', 'parenthesized').normalize('NFKC')).toBe('(a)(b)(1)');
    expect(styleText('Hi, 5!', 'fullwidth')).toBe('Ｈｉ，　５！');
    expect(styleText('Hi, 5!', 'fullwidth').normalize('NFKC')).toBe('Hi, 5!');
  });
  it('writes small capitals, superscript and subscript, and lists the letters with no form', () => {
    expect(styleText('Hello World', 'smallCaps')).toBe('ʜᴇʟʟᴏ ᴡᴏʀʟᴅ');
    expect(styleText('Hello World', 'smallCapsKeep')).toBe('Hᴇʟʟᴏ Wᴏʀʟᴅ');
    expect(styleText('quiz', 'smallCaps')).toBe('ꞯᴜɪᴢ');
    expect(unstyled('box', 'smallCaps')).toEqual(['x']);
    expect(styleText('x2+1', 'superscript')).toBe('ˣ²⁺¹');
    expect(styleText('abcdefghijklmnoprstuvwxyz', 'superscript').normalize('NFKC')).toBe('abcdefghijklmnoprstuvwxyz');
    expect(styleText('quick', 'superscript')).toBe('qᵘⁱᶜᵏ');
    expect(unstyled('quick', 'superscript')).toEqual(['q']);
    expect(styleText('H2O', 'subscript')).toBe('ₕ₂ₒ');
    expect(styleText('H2O', 'subscript').normalize('NFKC')).toBe('h2o');
    expect(unstyled('bad', 'subscript')).toEqual(['b', 'd']);
  });
  it('keeps accents on styled letters and leaves other scripts and emoji alone', () => {
    expect(styleText('Café', 'bold')).toBe('𝐂𝐚𝐟𝐞́');
    expect(styleText('Café', 'bold').normalize('NFKC')).toBe('Café');
    expect(styleText('日本 👍🏽 Ж', 'bold')).toBe('日本 👍🏽 Ж');
    expect(unstyled('日本', 'bold')).toEqual(['日', '本']);
    expect(styleText('', 'bold')).toBe('');
  });
  it('turns text upside down, and turning it twice gives it back', () => {
    expect(styleText('Hello, world!', 'upsideDown')).toBe('¡pꞁɹoʍ \'oꞁꞁǝH');
    expect(styleText('ab\ncd', 'upsideDown')).toBe('pɔ\nqɐ');
    const round = 'The quick brown fox jumps over 123 lazy dogs? (Yes!) [ok]';
    expect(styleText(styleText(round, 'upsideDown'), 'upsideDown')).toBe(round);
    expect(styleText(styleText(round, 'flipped'), 'flipped')).toBe(round);
    expect(styleText('bed', 'mirrored')).toBe('bɘd');
    expect(styleText('abc 😀👨‍👩‍👧', 'reversed')).toBe('👨‍👩‍👧😀 cba');
    expect(unstyled('Hello', 'upsideDown')).toEqual([]);
  });
  it('draws lines with combining marks after each grapheme, keeping line breaks and emoji whole', () => {
    expect(styleText('ab c', 'strike')).toBe('a̶b̶ ̶c̶');
    expect(styleText('ab c', 'strike', { marksOnSpaces: false })).toBe('a̶b̶ c̶');
    expect(styleText('a\nb', 'underline')).toBe('a̲\nb̲');
    expect(styleText('é👍🏽', 'slash')).toBe('é̸👍🏽̸');
    expect(styleText('ab', 'doubleUnderline')).toBe('a̳b̳');
    expect(styleText('ab', 'spaced')).toBe('a b');
  });
  it('lists 30 styles with unique names', () => {
    expect(STYLES).toHaveLength(30);
    expect(new Set(STYLES.map(([, n]) => n)).size).toBe(30);
  });
  it('counts and cuts by grapheme, never splitting an emoji', () => {
    expect(countGraphemes('👨‍👩‍👧é\r\n')).toBe(3);
    expect(graphemes('ab👍🏽')).toEqual(['a', 'b', '👍🏽']);
    expect(cut('ab👨‍👩‍👧cd', 3)).toEqual({ text: 'ab👨‍👩‍👧', cut: true });
    expect(cut('abc', 3)).toEqual({ text: 'abc', cut: false });
  });
});

describe('text style engines', () => {
  it('shows every style as a row, with all of them to copy at once', async () => {
    const r = await run('fancy-text-generator', 'Hi');
    expect(r.rows).toHaveLength(30);
    expect(row(r, 'Bold')).toBe('𝐇𝐢');
    expect(row(r, 'Script')).toBe('ℋ𝒾');
    expect(r.output?.split('\n')[0]).toBe('Bold: 𝐇𝐢');
    expect(r.message?.title).toBe('Use styled letters sparingly');
    expect(await run('fancy-text-generator', '')).toEqual({});
    const cjk = await run('fancy-text-generator', '日本');
    expect(cjk.rows?.map(([k]) => k)).toEqual(['Upside down', 'Mirrored', 'Strikethrough', 'Slashed', 'Underline', 'Double underline', 'Overline', 'Spaced out']);
  });
  it('caps huge input instead of building megabytes of styled text', async () => {
    const big = 'a'.repeat(5_000_000);
    const t = performance.now();
    const fancy = await run('fancy-text-generator', big);
    expect([...row(fancy, 'Bold')!]).toHaveLength(2000);
    expect(fancy.message?.title).toBe('Styled the first 2,000 characters');
    const bold = await run('bold-text-generator', big);
    expect([...bold.output!]).toHaveLength(10_000);
    expect(bold.message?.tone).toBe('warning');
    expect(performance.now() - t).toBeLessThan(3000);
  });
  it('gives each style page its main style and a few variants', async () => {
    const bold = await run('bold-text-generator', 'Big 1');
    expect(bold.output).toBe('𝐁𝐢𝐠 𝟏');
    expect(bold.rows?.map(([k]) => k)).toEqual(['Sans bold', 'Bold italic', 'Sans bold italic']);
    expect(row(bold, 'Sans bold')).toBe('𝗕𝗶𝗴 𝟭');
    expect((await run('italic-text-generator', 'hi')).output).toBe('ℎ𝑖');
    expect((await run('cursive-text-generator', 'Bye')).output).toBe('ℬ𝓎ℯ');
    const bubble = await run('bubble-text-generator', 'ok');
    expect(bubble.output).toBe('ⓞⓚ');
    expect(row(bubble, 'Negative circled')).toBe('🅞🅚');
    const caps = await run('small-caps-text-generator', 'Max');
    expect(caps.output).toBe('ᴍᴀx');
    expect(caps.message?.title).toBe('Some characters have no small caps form');
    expect(caps.message?.text).toMatch(/^x stays as typed/);
    expect((await run('strikethrough-text-generator', 'a b', { spaces: false })).output).toBe('a̶ b̶');
    expect((await run('upside-down-text-generator', 'yes')).output).toBe('sǝʎ');
  });
});

describe('social post counting', () => {
  it('counts like X: links as 23, emoji as 2, wide scripts as 2, after NFC', () => {
    expect(xLength('Hello')).toBe(5);
    expect(xLength('😀')).toBe(2);
    expect(xLength('👨‍👩‍👧‍👦')).toBe(2);
    expect(xLength('🇬🇧')).toBe(2);
    expect(xLength('日本語')).toBe(6);
    expect(xLength('café')).toBe(4);
    expect(xLength('𝐇𝐢')).toBe(4);
    expect(xLength('See https://example.com/a/very/long/path/that/goes/on?x=1 now')).toBe(4 + 23 + 4);
    expect(xLength('Visit example.com.')).toBe(6 + 23 + 1);
    expect(xLength('a'.repeat(280))).toBe(280);
    expect(xLengthFast('Hi 日本 https://x.com/abc')).toBe(3 + 4 + 1 + 23);
  });
  it('finds links, hashtags and mentions the way the platforms do', () => {
    expect(findLinks('Go to https://a.com/x). And (see https://en.wikipedia.org/wiki/Foo_(bar)) or www.b.org, mail me@c.com').map((l) => l.text))
      .toEqual(['https://a.com/x', 'https://en.wikipedia.org/wiki/Foo_(bar)', 'www.b.org']);
    expect(findHashtags('#food #2026 #spring_menu a#b https://x.com/#frag ＃全角')).toEqual(['#food', '#spring_menu', '#全角']);
    expect(findMentions('hi @locraft and @user@mastodon.social, mail a@b.com').map((m) => m.text)).toEqual(['@locraft', '@user@mastodon.social']);
  });
  it('counts Mastodon links as 23 and remote mentions without the server', () => {
    expect(mastodonLength('hi @user@mastodon.social')).toBe(8);
    expect(mastodonLength('https://example.com/a/b/c/d/e/f/g/h/i/j')).toBe(23);
    expect(codePoints('a😀é')).toBe(3);
  });
  it('builds the platform table with characters left, negative when over', async () => {
    const r = await run('social-character-counter', `${'x'.repeat(290)} #one @two https://example.com`);
    expect(stat(r, 'Characters')).toBe('320');
    expect(stat(r, 'Hashtags')).toBe('1');
    expect(stat(r, 'Mentions')).toBe('1');
    expect(row(r, 'Link')).toBe('https://example.com');
    expect(row(r, 'Hashtags')).toBe('#one');
    const lines = r.output!.split('\n');
    expect(lines[0]).toBe('Platform\tLeft\tUsed\tLimit');
    expect(lines).toContain('X (Twitter)\t-44\t324\t280');
    expect(lines).toContain('Bluesky\t-20\t320\t300');
    expect(lines).toContain('Mastodon\t176\t324\t500');
    expect(lines).toContain('Facebook post\t62,886\t320\t63,206');
    expect(lines).toHaveLength(11);
    expect(r.outputName).toBe('social-limits.tsv');
    expect(r.message?.title).toBe('Too long for X (Twitter), Bluesky and YouTube title');
    expect(r.message?.text).toMatch(/approximation/);
    const short = await run('social-character-counter', 'Short #a #b @c @d');
    expect(short.message?.title).toBe('Fits every limit listed');
    expect(row(short, 'Hashtags')).toBe('#a #b');
  });
  it('stays quick on 5 MB of text', async () => {
    const t = performance.now();
    const r = await run('social-character-counter', 'Hello world #tag 😀 '.repeat(260_000));
    expect(performance.now() - t).toBeLessThan(4000);
    expect(r.message?.text).toMatch(/code points/);
  });
});

describe('GitHub anchors and the table of contents', () => {
  it('slugs headings the way github-slugger does', () => {
    expect(githubSlug('Hello World')).toBe('hello-world');
    expect(githubSlug('FAQ: what’s new in v2?')).toBe('faq-whats-new-in-v2');
    expect(githubSlug('C++ & Rust')).toBe('c--rust');
    expect(githubSlug('😄 Emoji')).toBe('-emoji');
    expect(githubSlug('snake_case and kebab-case')).toBe('snake_case-and-kebab-case');
    expect(githubSlug('Ünïcödé Ελληνικά 日本語')).toBe('ünïcödé-ελληνικά-日本語');
    expect(githubSlug('A – B')).toBe('a--b');
  });
  it('numbers repeated anchors -1, -2, and steps round an existing -1', () => {
    const s = new Slugger();
    expect(['Usage', 'Usage', 'Usage', 'Usage-1', 'usage'].map((h) => s.slug(h))).toEqual(['usage', 'usage-1', 'usage-2', 'usage-1-1', 'usage-3']);
  });
  it('reads headings from Markdown, skipping code, front matter and HTML', () => {
    const md = '---\ntitle: x\n---\n# Title\n\n```\n# not a heading\n```\n\nSetext\n------\n\n## Using `npm` & *yarn*\n\n> ## Quoted\n\n- ## In a list\n\n<h2>HTML</h2>\n\n## [Linked](https://x.com) ![logo](a.png)\n';
    const hs = headingsOf(md, marked);
    expect(hs.map((h) => [h.depth, h.text, h.slug])).toEqual([
      [1, 'Title', 'title'], [2, 'Setext', 'setext'], [2, 'Using npm & yarn', 'using-npm--yarn'], [2, 'Quoted', 'quoted'],
      [2, 'In a list', 'in-a-list'], [2, 'Linked', 'linked'],
    ]);
    expect(hs[2].md).toBe('Using `npm` & yarn');
  });
  it('builds nested bullets and numbers, and nests a skipped level one step', () => {
    const md = '# T\n## A\n### A1\n#### A1a\n## B\n#### B deep\n## A\n';
    const hs = headingsOf(md, marked);
    expect(buildToc(hs, { min: 2, max: 4, numbered: false, links: true }).text).toBe(
      '- [A](#a)\n  - [A1](#a1)\n    - [A1a](#a1a)\n- [B](#b)\n  - [B deep](#b-deep)\n- [A](#a-1)',
    );
    expect(buildToc(hs, { min: 2, max: 3, numbered: true, links: false }).text).toBe('1. A\n   1. A1\n2. B\n3. A');
    const many = headingsOf(Array.from({ length: 11 }, (_, i) => `## H${i}\n### Sub`).join('\n'), marked);
    const toc = buildToc(many, { min: 2, max: 3, numbered: true, links: false }).text.split('\n');
    expect(toc[18]).toBe('10. H9');
    expect(toc[19]).toBe('    1. Sub');
  });
  it('escapes brackets and emphasis in list text, so the links stay links', () => {
    const hs = headingsOf('## Use [brackets] and *stars* and a\\*b and snake_case _x_\n', marked);
    expect(buildToc(hs, { min: 1, max: 6, numbered: false, links: true }).text).toBe('- [Use \\[brackets\\] and stars and a\\*b and snake_case x](#use-brackets-and-stars-and-ab-and-snake_case-x)');
  });
  it('inserts at <!-- toc --> and replaces the old list on the next run', () => {
    const doc = '# T\n\n<!-- toc -->\n\n## A\n';
    const first = insertToc(doc, '- [A](#a)');
    expect(first).toEqual({ text: '# T\n\n<!-- toc -->\n\n- [A](#a)\n\n<!-- tocstop -->\n\n## A\n', found: true, replaced: false });
    const again = insertToc(first.text, '- [A](#a)\n- [B](#b)');
    expect(again.text).toBe('# T\n\n<!-- toc -->\n\n- [A](#a)\n- [B](#b)\n\n<!-- tocstop -->\n\n## A\n');
    expect(again.replaced).toBe(true);
    expect(insertToc('```\n<!-- toc -->\n```', 'x').found).toBe(false);
    expect(insertToc('no marker', 'x').found).toBe(false);
  });
  it('runs as an engine with a marker warning when it cannot insert', async () => {
    const r = await run('markdown-toc-generator', '# T\n\n## Install\n\n## Usage\n\n## Usage\n');
    expect(r.output).toBe('- [Install](#install)\n- [Usage](#usage)\n- [Usage](#usage-1)');
    expect(stat(r, 'Headings')).toBe('4');
    expect(stat(r, 'Listed')).toBe('3');
    expect(r.message?.text).toMatch(/-1, -2/);
    const ins = await run('markdown-toc-generator', '# T\n\n## Install\n', { insert: true });
    expect(ins.message?.title).toBe('No <!-- toc --> line found');
    expect(ins.output).toBe('- [Install](#install)');
    const none = await run('markdown-toc-generator', '# Only a title\n');
    expect(none.message?.title).toBe('No headings from H2 to H3');
    expect((await run('markdown-toc-generator', 'plain text')).message?.title).toBe('No headings found');
  });
  it('decodes entities and splits off front matter', () => {
    expect(decodeEntities('&amp; &lt;b&gt; &#169; &#xA9; &copy; &nope; &#0;')).toBe('& <b> © © © &nope; \ufffd');
    expect(splitFrontMatter('---\na: 1\n---\n# Hi')).toEqual({ head: '---\na: 1\n---\n', body: '# Hi' });
    expect(splitFrontMatter('# Hi\n---\n').head).toBe('');
  });
});

describe('Markdown link extraction', () => {
  const md = [
    '# Links', // 1
    '', // 2
    'Read the [guide](https://example.com/guide "Guide") or the [API docs][api].', // 3
    '', // 4
    '![Logo](images/logo.png) and [![badge](https://img.example/b.svg)](https://ci.example)', // 5
    '', // 6
    'See <https://example.org>, www.example.net, <me@x.com> and you@example.com.', // 7
    '', // 8
    'Jump to [setup](#setup) or [the FAQ](#faq). Broken: [text][nope] and `[code][nope]`.', // 9
    '', // 10
    '> - [Nested](https://nested.example) in a quote', // 11
    '', // 12
    '<a href="https://html.example/a&amp;b">x</a> <img src="/pic.png">', // 13
    '', // 14
    '## Setup', // 15
    '', // 16
    '[api]: https://example.com/api', // 17
    '[old]: https://example.com/old', // 18
    '', // 19
    '[Empty]()', // 20
  ].join('\n');
  it('lists links, images, autolinks, HTML and definitions with their lines', () => {
    const r = extractLinks(md, marked);
    expect(r.items.map((i) => [i.kind, i.text, i.url, i.line])).toEqual([
      ['Link', 'guide', 'https://example.com/guide', 3],
      ['Reference link', 'API docs', 'https://example.com/api', 3],
      ['Image', 'Logo', 'images/logo.png', 5],
      ['Link', '', 'https://ci.example', 5],
      ['Image', 'badge', 'https://img.example/b.svg', 5],
      ['Autolink', 'https://example.org', 'https://example.org', 7],
      ['Bare URL', 'www.example.net', 'http://www.example.net', 7],
      ['Email', 'me@x.com', 'mailto:me@x.com', 7],
      ['Email', 'you@example.com', 'mailto:you@example.com', 7],
      ['Link', 'setup', '#setup', 9],
      ['Link', 'the FAQ', '#faq', 9],
      ['Broken reference', 'text', '', 9],
      ['Link', 'Nested', 'https://nested.example', 11],
      ['HTML link', '', 'https://html.example/a&b', 13],
      ['HTML image', '', '/pic.png', 13],
      ['Definition', '[api]', 'https://example.com/api', 17],
      ['Definition', '[old]', 'https://example.com/old', 18],
      ['Link', 'Empty', '', 20],
    ]);
    expect(r.problems.map((p) => p.line)).toEqual([9, 9, 20]);
    expect(r.problems[0].text).toBe('#faq matches no heading in this document.');
    expect(r.problems[1].text).toBe('[text][nope] points to [nope], which is not defined.');
    expect(r.unused).toEqual([{ line: 18, text: '[old]' }]);
  });
  it('counts lines after front matter and Windows line endings', () => {
    const r = extractLinks('---\ntitle: a\n---\r\n\r\n[x](https://x.y)\r\n', marked);
    expect(r.items).toEqual([{ text: 'x', url: 'https://x.y', kind: 'Link', line: 5 }]);
  });
  it('builds the table and filters it', async () => {
    const r = await run('markdown-link-extractor', md);
    const lines = r.output!.split('\n');
    expect(lines[0]).toBe('Text\tURL\tKind\tLine');
    expect(lines[1]).toBe('guide\thttps://example.com/guide\tLink\t3');
    expect(stat(r, 'Images')).toBe('3');
    expect(stat(r, 'Problems')).toBe('3');
    expect(r.message?.tone).toBe('warning');
    expect(r.message?.text).toMatch(/^Line 9: #faq matches no heading/);
    const imgs = await run('markdown-link-extractor', md, { show: 'images' });
    expect(imgs.output!.split('\n')).toHaveLength(4);
    const once = await run('markdown-link-extractor', '[a](https://x) [b](https://x) [c](https://y)', { unique: true });
    expect(once.output!.split('\n').slice(1).map((l) => l.split('\t')[0])).toEqual(['a', 'c']);
    expect((await run('markdown-link-extractor', 'no links here')).message?.title).toBe('No links or images found');
  });
  it('caps the table at 10,000 rows on huge input', async () => {
    const r = await run('markdown-link-extractor', '[a](https://x.y)\n'.repeat(12_000));
    expect(r.output!.split('\n')).toHaveLength(10_001);
    expect(r.message?.text).toMatch(/Showing the first 10,000 of 12,000/);
  });
});

const fmt = (s: string, o: Partial<FormatOptions> = {}) => formatMarkdown(s, o, marked);
const html = (s: string) => marked.marked.parse(s, { async: false }) as string;

describe('Markdown formatter', () => {
  it('turns setext and closed headings into plain # headings', () => {
    expect(fmt('Title\n=====\n\nSub\n---\n\n## Closed ##\n#   Spaced\n').text).toBe('# Title\n\n## Sub\n\n## Closed\n\n# Spaced\n');
    expect(fmt('C #\n===\n').text).toBe('# C \\#\n');
  });
  it('sets one bullet, counts numbers, and keeps two neighbouring lists apart', () => {
    expect(fmt('* a\n* b\n    * c\n').text).toBe('- a\n- b\n  - c\n');
    expect(fmt('1. a\n1. b\n1. c\n').text).toBe('1. a\n2. b\n3. c\n');
    expect(fmt('3) a\n3) b\n', { numbers: 'same' }).text).toBe('3) a\n3) b\n');
    expect(fmt('1. a\n1. b\n', { numbers: 'keep' }).text).toBe('1. a\n1. b\n');
    const two = fmt('- a\n- b\n\n* c\n');
    expect(two.text).toBe('- a\n- b\n\n* c\n');
    expect(sameHtml(html(two.text), html('- a\n- b\n\n* c\n'))).toBe(true);
    expect(fmt('+ x\n', { bullet: '*' }).text).toBe('* x\n');
  });
  it('rewrites emphasis markers only where the meaning stays the same', () => {
    expect(fmt('Some *em* and __strong__ and ***both***.\n').text).toBe('Some _em_ and **strong** and _**both**_.\n');
    expect(fmt('Some _em_ and **strong**.\n', { em: '*', strong: '__' }).text).toBe('Some *em* and __strong__.\n');
    // Inside a word only * works: changing it to _ would end the emphasis, so the paragraph is left alone.
    expect(fmt('snake*case*word and *ok*\n').text).toBe('snake*case*word and *ok*\n');
    expect(fmt('`*code*` and a\\*b\n').text).toBe('`*code*` and a\\*b\n');
  });
  it('puts one blank line between blocks and removes trailing spaces, keeping line breaks', () => {
    expect(fmt('# A\ntext \nmore  \n\n\n\n- x\n```\ncode  \n```\n').text).toBe('# A\n\ntext\nmore\n\n- x\n\n```\ncode  \n```\n');
    expect(fmt('one  \ntwo\\\nthree\n').text).toBe('one\\\ntwo\\\nthree\n');
    expect(fmt('one  \ntwo\\\nthree\n', { breaks: 'spaces' }).text).toBe('one  \ntwo  \nthree\n');
    expect(fmt('a\\  \nb\n').text).toBe('a\\  \nb\n');
  });
  it('never changes code blocks, tables, HTML, definitions or front matter', () => {
    const code = '```js\nconst a   = 1;   \n\n\n* not a list *\n```';
    const table = '| a  |  b |\n|:---|---:|\n| *x* |   2 |';
    const htmlBlock = '<div align="center">\n  <b>keep   this</b>\n</div>';
    const defs = '[a]: https://a.example  "A"\n[b]: <https://b.example>';
    const front = '---\ntitle:   Keep\nlist:\n  - x\n---\n';
    const indented = '    indented   code\n        more';
    const src = `${front}# T\n\n${code}\n\n${table}\n\n${htmlBlock}\n\n${indented}\n\n${defs}\n`;
    const out = fmt(src).text;
    for (const part of [code, table, htmlBlock, defs, front, indented]) expect(out).toContain(part);
    expect(out.startsWith(front)).toBe(true);
    const open = '# T\n\n```\nunclosed\n\n';
    expect(fmt(open).text).toBe(open);
  });
  it('re-indents list item content, including code, to the new marker width', () => {
    const src = '*   item\n\n    ```\n    code\n    ```\n\n    more text\n';
    const out = fmt(src).text;
    expect(out).toBe('- item\n\n  ```\n  code\n  ```\n\n  more text\n');
    expect(sameHtml(html(out), html(src))).toBe(true);
  });
  it('formats inside quotes and nested lists, with tasks and lazy lines', () => {
    const src = '> quote line\nlazy line\n> > nested\n>\n> * item\n\n- [ ] task *one*\n- [x] done\n  1) sub\n  1) sub two\n';
    const out = fmt(src).text;
    expect(out).toBe('> quote line\n> lazy line\n>\n> > nested\n>\n> - item\n\n- [ ] task _one_\n- [x] done\n  1) sub\n  2) sub two\n');
    expect(sameHtml(html(out), html(src))).toBe(true);
  });
  it('unwraps and wraps paragraphs without starting a list or heading by accident', () => {
    const src = 'A long line of text that\nwraps in the source and\nkeeps going.\n';
    expect(fmt(src, { wrap: 'unwrap' }).text).toBe('A long line of text that wraps in the source and keeps going.\n');
    const wrapped = fmt(`${'word '.repeat(30).trim()}\n`, { wrap: 'wrap', width: 40 }).text;
    expect(wrapped.split('\n').filter(Boolean).every((l) => l.length <= 40)).toBe(true);
    const risky = fmt('The result is 10 - 3 = 7 and then 2 + 2 # 4 and a > b, so 1. is ok\n', { wrap: 'wrap', width: 20 }).text;
    for (const l of risky.split('\n').filter(Boolean)) expect(l).not.toMatch(/^(?:[-+*] |#|>|\d+\. )/);
    expect(sameHtml(html(risky), html('The result is 10 - 3 = 7 and then 2 + 2 # 4 and a > b, so 1. is ok\n'))).toBe(true);
    const code = fmt('Use `a b c d e f g h` here please now\n', { wrap: 'wrap', width: 20 }).text;
    expect(code).toContain('`a b c d e f g h`');
    expect(fmt('Hard  \nbreak kept\n', { wrap: 'unwrap' }).text).toBe('Hard\\\nbreak kept\n');
  });
  it('renders exactly the same as the input on a mixed document', () => {
    const src = [
      'Intro\n=====\n', 'Some *text* with __bold__, `code`, [a link][ref] and <span>html</span>.  ', 'Next line.\n',
      '* one\n* two\n\n  still two\n* three\n', '1. a\n1. b\n   * deep *em*\n', '***\n', '> * quoted list\n> more\n',
      '| t | u |\n|---|---|\n| 1 | 2 |\n', '[ref]: https://example.com\n', '- [x] task\n- [ ] open\n', 'Last para\\\nwith break\n',
    ].join('\n');
    for (const o of [{}, { bullet: '*' as const, em: '*' as const, strong: '__' as const }, { wrap: 'unwrap' as const }, { wrap: 'wrap' as const, width: 40 }]) {
      const r = fmt(src, o);
      expect(r.safe).toBe(true);
      expect(r.kept).toBe(0);
      expect(sameHtml(html(r.text), html(src))).toBe(true);
      // Formatting twice changes nothing more.
      expect(fmt(r.text, o).text).toBe(r.text);
    }
  });
  it('round-trips README-style documents with every option, block by block, and is stable', () => {
    const docs = [
      '# Project [![Build](https://img.shields.io/badge/b.svg)](https://ci)\n\n## Contents\n* [Install](#install)\n    * [CLI](#cli)\n\n## Install\n```bash\nnpm i\n```\n1. Clone\n2. Run\n\n> **Note**\n> A note.\n\n| A | B |\n| - | - |\n| `a` | 1 |\n\nFootnote[^1].\n\n[^1]: The note.\n\n<details>\n<summary>More</summary>\n\nHidden *text*.\n\n</details>\n',
      'Title\n=====\n\nPara.\n* A\n* B\n\n  B again.\n\n      code in item\n\n* C\n---\nText\n***\n+ plus\n+ more\n\n10. ten\n11. eleven\n\n- [ ] todo\n- [x] done\n',
      '* a\n- b\n+ c\n\n1. one\n2) two\n\nInline <b>html</b> <!-- c -->.\n\n<!-- block -->\n\n    code\n\n~~~py\nx\n~~~\n\nNot a heading ###\n### Real ###\n\n* item\n\n  > quote\n\n* item 2\n  ```\n  code\n  ```\n\nsnake_case and 2*3*4.\n',
      '> quote\nlazy\n> - list\n>   more\n>\n> > nested\n\n- a\n - b\n   - c\n\n1. x\n\n   para\n\n2. y\n',
    ];
    const options: Partial<FormatOptions>[] = [{}, { bullet: '*', em: '*' }, { bullet: '+', strong: '__', numbers: 'same' }, { wrap: 'wrap', width: 30 }, { wrap: 'unwrap', breaks: 'spaces' }];
    for (const src of docs) {
      for (const o of options) {
        const r = fmt(src, o);
        expect([r.safe, r.kept], JSON.stringify(o)).toEqual([true, 0]);
        expect(sameHtml(html(r.text), html(src))).toBe(true);
        expect(fmt(r.text, o).text).toBe(r.text);
      }
    }
  });
  it('keeps the whole input when it is empty, unicode or already tidy, and reports changes', async () => {
    expect(fmt('').text).toBe('');
    expect(fmt('# Ünïcödé 👍🏽\n\n日本語のテキスト\n').text).toBe('# Ünïcödé 👍🏽\n\n日本語のテキスト\n');
    const r = await run('markdown-formatter', 'Title\n===\n\n* a  \n* b\n');
    expect(r.output).toBe('# Title\n\n- a\n- b\n');
    expect(stat(r, 'Changes')).toBe('4');
    expect(stat(r, 'Lines before')).toBe('5');
    expect(stat(r, 'Lines after')).toBe('4');
    expect(r.message?.title).toBe('Looks the same as before');
    expect(r.message?.text).toMatch(/^Changed 1 heading, 2 bullets and 1 line with trailing spaces\. Both versions/);
    expect((await run('markdown-formatter', '# Tidy\n\n- a\n')).message?.title).toBe('Already tidy');
    expect((await run('markdown-formatter', 'x'.repeat(2_000_001))).message?.tone).toBe('danger');
  });
  it('formats a large document in reasonable time', () => {
    // About 800,000 characters, under the engine's 1,000,000 cap.
    const big = '## Heading\n\nSome *text* here and there.\n\n* a\n* b\n\n'.repeat(15_000);
    const t = performance.now();
    const r = fmt(big);
    expect(r.safe).toBe(true);
    expect(performance.now() - t).toBeLessThan(8000);
  }, 20_000);
});

describe('Markdown editor helpers', () => {
  const ed = (text: string, e: ReturnType<typeof inlineWrap>) => ({ text: applyEdit(text, e), sel: applyEdit(text, e).slice(e.select[0], e.select[1]) });
  it('wraps and unwraps a selection, keeping spaces outside', () => {
    expect(ed('make this bold', inlineWrap('make this bold', 5, 10, '**', 'bold text'))).toEqual({ text: 'make **this** bold', sel: 'this' });
    expect(ed('make **this** bold', inlineWrap('make **this** bold', 7, 11, '**', 'bold text'))).toEqual({ text: 'make this bold', sel: 'this' });
    expect(ed('make **this** bold', inlineWrap('make **this** bold', 5, 13, '**', 'bold text'))).toEqual({ text: 'make this bold', sel: 'this' });
    expect(ed('ab', inlineWrap('ab', 1, 1, '_', 'italic text'))).toEqual({ text: 'a_italic text_b', sel: 'italic text' });
    expect(ed('one\ntwo', inlineWrap('one\ntwo', 0, 7, '**', 'x')).text).toBe('**one**\n**two**');
  });
  it('adds and removes line prefixes on every selected line', () => {
    const t = 'a\nb\n\nc';
    expect(applyEdit(t, linePrefix(t, 0, t.length, 'bullet'))).toBe('- a\n- b\n\n- c');
    expect(applyEdit('- a\n- b', linePrefix('- a\n- b', 0, 7, 'bullet'))).toBe('a\nb');
    expect(applyEdit(t, linePrefix(t, 0, t.length, 'number'))).toBe('1. a\n2. b\n\n3. c');
    expect(applyEdit('- a\n- b', linePrefix('- a\n- b', 0, 7, 'number'))).toBe('1. a\n2. b');
    expect(applyEdit(t, linePrefix(t, 0, 3, 'quote'))).toBe('> a\n> b\n\nc');
    expect(applyEdit('> a', linePrefix('> a', 1, 1, 'quote'))).toBe('a');
    expect(['Title', '# Title', '## Title', '### Title'].map((l) => applyEdit(l, linePrefix(l, 0, 0, 'heading')))).toEqual(['# Title', '## Title', '### Title', 'Title']);
    expect(applyEdit('## T', linePrefix('## T', 0, 0, 'h2'))).toBe('T');
    expect(applyEdit('T', linePrefix('T', 0, 0, 'h3'))).toBe('### T');
    const caret = linePrefix('x\nword', 6, 6, 'bullet');
    expect(caret.select).toEqual([8, 8]);
  });
  it('makes links and code', () => {
    expect(ed('see docs now', makeLink('see docs now', 4, 8))).toEqual({ text: 'see [docs](https://) now', sel: 'https://' });
    expect(ed('https://x.y', makeLink('https://x.y', 0, 11))).toEqual({ text: '[link text](https://x.y)', sel: 'link text' });
    expect(ed('', makeLink('', 0, 0))).toEqual({ text: '[link text](https://)', sel: 'link text' });
    expect(ed('a\nb', codeEdit('a\nb', 0, 3)).text).toBe('```\na\nb\n```');
    expect(ed('```\na\nb\n```', codeEdit('```\na\nb\n```', 0, 11)).text).toBe('a\nb');
    expect(ed('x', codeEdit('x', 0, 1)).text).toBe('`x`');
  });
  it('continues lists and quotes on Enter, and ends them on an empty item', () => {
    const go = (t: string) => { const e = continueList(t, t.length); return e ? applyEdit(t, e) : null; };
    expect(go('- one')).toBe('- one\n- ');
    expect(go('  * one')).toBe('  * one\n  * ');
    expect(go('9. nine')).toBe('9. nine\n10. ');
    expect(go('1) a')).toBe('1) a\n2) ');
    expect(go('- [x] done')).toBe('- [x] done\n- [ ] ');
    expect(go('> quote')).toBe('> quote\n> ');
    expect(go('- one\n- ')).toBe('- one\n');
    expect(go('> ')).toBe('');
    expect(go('plain')).toBeNull();
    expect(continueList('- ab', 3)).toEqual({ from: 3, to: 3, insert: '\n- ', select: [6, 6] });
  });
  it('names files after the first heading', () => {
    expect(fileBase('Intro\n\n# Trip Notes: Café 2026!\n')).toBe('trip-notes-cafe-2026');
    expect(fileBase('no heading')).toBe('document');
    expect(fileBase('# 日本')).toBe('document');
  });
  it('allows only safe URL schemes, however they are disguised', () => {
    expect(safeUrl('https://example.com', 'href')).toBe('https://example.com');
    expect(safeUrl('mailto:a@b.c', 'href')).toBe('mailto:a@b.c');
    expect(safeUrl('/relative/page', 'href')).toBe('/relative/page');
    expect(safeUrl('#section', 'href')).toBe('#section');
    expect(safeUrl('page?x=a:b', 'href')).toBe('page?x=a:b');
    for (const bad of ['javascript:alert(1)', ' JaVaScRiPt:alert(1)', 'java\tscript:alert(1)', 'java\nscript:x', '\u0001javascript:x', 'vbscript:x', 'data:text/html,<script>', 'file:///etc/passwd']) {
      expect(safeUrl(bad, 'href')).toBeNull();
    }
    expect(safeUrl('data:image/png;base64,AAAA', 'src')).toBe('data:image/png;base64,AAAA');
    expect(safeUrl('data:image/svg+xml,<svg>', 'src')).toBeNull();
    expect(safeUrl('mailto:a@b.c', 'src')).toBeNull();
  });
  it('keeps only allow-listed attributes with safe values', () => {
    expect(cleanAttr('a', 'href', 'javascript:x')).toBeNull();
    expect(cleanAttr('code', 'class', 'language-js evil')).toBe('language-js');
    expect(cleanAttr('code', 'class', 'evil')).toBeNull();
    expect(cleanAttr('td', 'align', 'center')).toBe('center');
    expect(cleanAttr('td', 'align', 'x" onclick="y')).toBeNull();
    expect(cleanAttr('input', 'type', 'text')).toBeNull();
    expect(cleanAttr('p', 'onclick', 'alert(1)')).toBeNull();
    expect(cleanAttr('p', 'style', 'color:red')).toBeNull();
    expect(ALLOWED.script).toBeUndefined();
    for (const t of ['script', 'style', 'iframe', 'object', 'embed', 'svg', 'form']) expect(DROPPED.has(t)).toBe(true);
  });
});

describe('review fixes: big inputs and emoji', () => {
  it('finds links in linear time, even in a 5 MB run of dotted labels', () => {
    const t0 = performance.now();
    expect(findLinks('a.'.repeat(2_500_000))).toEqual([]);
    expect(findLinks('a'.repeat(5_000_000))).toEqual([]);
    expect(performance.now() - t0).toBeLessThan(3000);
  });

  it('still finds bare domains, paths and www links, and skips emails and glued names', () => {
    const s = 'see example.com/path, www.x.org. hello@mail.com foo.com.au/x a.b.c.co.uk ...dots.com e.g. node.js example.community';
    expect(findLinks(s).map((l) => l.text)).toEqual(['example.com/path', 'www.x.org', 'foo.com.au/x', 'a.b.c.co.uk']);
    expect(findLinks('Book: https://example.com/book?ref=spring.')[0].text).toBe('https://example.com/book?ref=spring');
    expect(findLinks('(see https://en.wikipedia.org/wiki/Foo_(bar))')[0].text).toBe('https://en.wikipedia.org/wiki/Foo_(bar)');
  });

  it('skips hashtags and mentions inside links quickly when there are thousands of both', () => {
    const s = '#a https://x.co/b#c @d https://x.co/@e '.repeat(120_000);
    const t0 = performance.now();
    const links = findLinks(s);
    expect(links).toHaveLength(240_000);
    expect(findHashtags(s, links)).toHaveLength(120_000);
    expect(findMentions(s, links)).toHaveLength(120_000);
    expect(performance.now() - t0).toBeLessThan(5000);
  });

  it('leaves keycap and skin-tone emoji whole in every style', () => {
    const s = '1️⃣ #️⃣ 👍🏽 9';
    for (const [id] of STYLES) {
      if (['upsideDown', 'mirrored', 'spaced', 'strike', 'slash', 'underline', 'doubleUnderline', 'overline'].includes(id)) continue;
      const out = styleText(s, id);
      for (const e of ['1️⃣', '#️⃣', '👍🏽']) expect(out.includes(e), `${id} ${e}`).toBe(true);
    }
    expect(styleText('1️⃣ 9', 'bold')).toBe('1️⃣ 𝟗');
    expect(styleText('1️⃣ 2', 'circled')).toBe('1️⃣ ②');
  });

  it('refuses Markdown over 1,000,000 characters in the formatter, with a clear message', async () => {
    const engine = TEXT_ENGINES['markdown-formatter']();
    const r = await engine.run('a'.repeat(1_000_001), defaultOptions(engine));
    expect(r.message?.tone).toBe('danger');
    expect(r.output).toBeUndefined();
  });
});
