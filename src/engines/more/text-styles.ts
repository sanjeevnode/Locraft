// Engines for src/tools/more/text-styles.ts: Unicode text styles, a social post counter and Markdown tools.
// The mapping, counting and Markdown work lives in ./lib/text-styles*.ts (unit tested); marked loads in run().
import { num, plural, sel, seg, tog } from '../kit';
import type { TextEngine, TextResult } from '../text';
import { STYLES, STYLE_NAME, countGraphemes, cut, styleText, unstyled, type StyleId } from './lib/text-styles';
import { PLATFORMS, codePoints, findHashtags, findLinks, findMentions, mastodonLength, xLength, xLengthFast } from './lib/text-styles-social';
import { buildToc, extractLinks, formatMarkdown, headingsOf, insertToc, type ChangeKind, type FormatOptions } from './lib/text-styles-markdown';

type Message = NonNullable<TextResult['message']>;
const bad = (title: string, text?: string): TextResult => ({ message: { tone: 'danger', title, text } });
const int = (n: number) => n.toLocaleString('en-US');
/** "a, b and c", or "a, b, c and 4 more". */
const list = (items: string[], n = 6) => {
  const shown = items.slice(0, n);
  const more = items.length - shown.length;
  if (more > 0) return `${shown.join(', ')} and ${more} more`;
  return shown.length > 1 ? `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}` : shown.join('');
};
const MD_ACCEPT = '.md,.markdown,.mdown,.mkd,.mdx,.txt,text/markdown,text/plain';
const TSV_CELL = (s: string) => s.replace(/[\t\r\n]+/g, ' ');

// ---------- Unicode styles ----------

/** Single-style pages style this much text; the Fancy Text Generator, with 30 styles at once, less. */
const STYLE_LIMIT = 10_000;
const FANCY_LIMIT = 2_000;
const READERS = 'Screen readers may read these letters one by one, or not at all, and search may not find them. Use them for a few words, not for anything people must be able to read.';

function styleNote(text: string, main: StyleId, wasCut: boolean, limit: number): Message {
  if (wasCut) return { tone: 'warning', title: `Styled the first ${int(limit)} characters`, text: `Styled letters suit short text such as names, bios and headings. ${READERS}` };
  const missing = unstyled(text, main);
  if (missing.length) {
    return { tone: 'info', title: `Some characters have no ${STYLE_NAME[main].toLowerCase()} form`, text: `${list(missing, 12)} ${missing.length === 1 ? 'stays' : 'stay'} as typed. ${READERS}` };
  }
  return { tone: 'info', title: 'Use styled letters sparingly', text: READERS };
}

/** A page for one style: the main style as the result, and a few related styles as rows to copy. */
function styled(main: StyleId, variants: StyleId[], placeholder: string, sample: string, file: string, extra: Partial<TextEngine> = {}): () => TextEngine {
  return () => ({
    input: 'text', placeholder, sample, options: [],
    ...extra,
    run: (s, o) => {
      if (!s) return {};
      const { text, cut: wasCut } = cut(s, STYLE_LIMIT);
      const opts = { marksOnSpaces: o.spaces !== false };
      return {
        output: styleText(text, main, opts),
        outputName: file,
        rows: variants.map((v) => [STYLE_NAME[v], styleText(text, v, opts)] as [string, string]),
        message: styleNote(text, main, wasCut, STYLE_LIMIT),
      };
    },
  });
}

// ---------- Markdown ----------

const LEVELS: [string, string][] = [['1', 'H1 (#)'], ['2', 'H2 (##)'], ['3', 'H3 (###)'], ['4', 'H4'], ['5', 'H5'], ['6', 'H6']];

/** What each kind of change is called in the summary: "2 headings, 3 bullets and 1 divider". */
const CHANGE_NAME: Record<ChangeKind, [one: string, many: string]> = {
  headings: ['heading', 'headings'],
  bullets: ['bullet', 'bullets'],
  numbers: ['list number', 'list numbers'],
  emphasis: ['emphasis marker', 'emphasis markers'],
  breaks: ['line break', 'line breaks'],
  trailing: ['line with trailing spaces', 'lines with trailing spaces'],
  rules: ['divider', 'dividers'],
  wrapped: ['paragraph wrapped', 'paragraphs wrapped'],
};

// ---------- engines ----------

export const TEXT_ENGINES: Record<string, () => TextEngine> = {
  'fancy-text-generator': () => ({
    input: 'text', placeholder: 'Type a name, a bio or a heading', sample: 'Make it stand out 2026', options: [],
    run: (s) => {
      if (!s) return {};
      const { text, cut: wasCut } = cut(s, FANCY_LIMIT);
      const all = STYLES.map(([id, name]) => [name, styleText(text, id)] as [string, string]);
      const rows = all.filter(([, v]) => v !== text);
      if (!rows.length) return { message: { tone: 'info', title: 'No styled forms for these characters', text: 'The styles cover the letters A to Z, digits and some Greek letters. Other scripts stay as typed.' } };
      const multi = text.includes('\n');
      return {
        rows,
        output: rows.map(([k, v]) => (multi ? `${k}\n${v}` : `${k}: ${v}`)).join(multi ? '\n\n' : '\n'),
        outputName: 'fancy-text.txt',
        message: wasCut
          ? { tone: 'warning', title: `Styled the first ${int(FANCY_LIMIT)} characters`, text: `Each style is shown for the first ${int(FANCY_LIMIT)} characters. For longer text, use a single-style page such as the Bold Text Generator.` }
          : { tone: 'info', title: 'Use styled letters sparingly', text: `${READERS} Letters with no form in a style stay as typed.` },
      };
    },
  }),
  'bold-text-generator': styled('bold', ['sansBold', 'boldItalic', 'sansBoldItalic'], 'Type or paste text to make bold', 'Big news today', 'bold-text.txt'),
  'italic-text-generator': styled('italic', ['sansItalic', 'boldItalic', 'sansBoldItalic'], 'Type or paste text to make italic', 'A quiet little note', 'italic-text.txt'),
  'cursive-text-generator': styled('script', ['boldScript', 'fraktur', 'boldFraktur'], 'Type or paste text to write in cursive', 'Lovely Days Ahead', 'cursive-text.txt'),
  'bubble-text-generator': styled('circled', ['negativeCircled', 'squared', 'negativeSquared'], 'Type or paste text to put in bubbles', 'Bubble letters 123', 'bubble-text.txt'),
  'small-caps-text-generator': styled('smallCaps', ['smallCapsKeep', 'superscript'], 'Type or paste text to write in small capitals', 'Quiet Strength', 'small-caps-text.txt'),
  'strikethrough-text-generator': styled('strike', ['strikeShort', 'slash', 'wavy'], 'Type or paste text to cross out', 'Was 49, now 29', 'strikethrough-text.txt', {
    options: [tog('spaces', 'Strike through spaces too', true)],
  }),
  'upside-down-text-generator': styled('upsideDown', ['flipped', 'mirrored', 'reversed'], 'Type or paste text to turn upside down', 'Is this upside down?', 'upside-down-text.txt'),

  'social-character-counter': () => ({
    input: 'text', placeholder: 'Type or paste a post, caption or bio',
    sample: 'Our spring menu is here 🌸 Fresh pasta, three new desserts and a garden terrace. Book a table: https://example.com/book?ref=spring-menu-2026 #food #spring @locraft',
    accept: '.txt,text/plain', options: [],
    run: (s) => {
      if (!s) return {};
      // Past 200,000 characters (far over every limit) the count is in code points, which is much quicker.
      const big = s.length > 200_000;
      const chars = big ? codePoints(s) : countGraphemes(s);
      const links = findLinks(s);
      const tags = findHashtags(s, links);
      const mentions = findMentions(s, links);
      const used = (p: (typeof PLATFORMS)[number]) => (p.count === 'x' ? (big ? xLengthFast(s) : xLength(s)) : p.count === 'mastodon' && !big ? mastodonLength(s) : chars);
      // "Left" comes second, so it stays in view on a phone; it is negative when the post is too long.
      const table = ['Platform\tLeft\tUsed\tLimit'];
      const over: string[] = [];
      for (const p of PLATFORMS) {
        const n = used(p);
        if (n > p.limit) over.push(p.name);
        table.push(`${p.name}\t${int(p.limit - n)}\t${int(n)}\t${int(p.limit)}`);
      }
      // Space-separated, so they paste straight into a post.
      const words = (items: string[]) => (items.length > 100 ? `${items.slice(0, 100).join(' ')} and ${items.length - 100} more` : items.join(' '));
      const rows: [string, string][] = [];
      if (tags.length) rows.push(['Hashtags', words(tags)]);
      if (mentions.length) rows.push(['Mentions', words(mentions.map((m) => m.text))]);
      if (links.length) rows.push([links.length === 1 ? 'Link' : 'Links', words(links.map((l) => l.text))]);
      const notes = [
        'Limits change, and each platform counts a little differently. Most count every character, emoji included, as one.',
        'The X count follows its published rules (links as 23, emoji and some scripts as 2), but it is an approximation.',
      ];
      if (tags.length > 30) notes.push(`Instagram allows at most 30 hashtags in a post; this has ${tags.length}.`);
      if (big) notes.push('This text is very long, so it was counted in code points: an emoji or accent can count as more than one.');
      return {
        stats: [['Characters', int(chars)], ['Hashtags', int(tags.length)], ['Mentions', int(mentions.length)]],
        rows: rows.length ? rows : undefined,
        output: table.join('\n'),
        outputName: 'social-limits.tsv',
        message: {
          tone: tags.length > 30 ? 'warning' : 'info',
          title: over.length ? `Too long for ${list(over, 4)}` : 'Fits every limit listed',
          text: notes.join(' '),
        },
      };
    },
  }),

  'markdown-toc-generator': () => ({
    input: 'text', placeholder: 'Paste Markdown with headings, such as a README',
    sample: '# Project notes\n\n<!-- toc -->\n\n## Install\n\n### With npm\n\n### From source\n\n## Usage\n\n## Usage\n\n## FAQ: what’s new in `v2`?\n',
    accept: MD_ACCEPT,
    options: [
      sel('min', 'From level', '2', LEVELS),
      sel('max', 'To level', '3', LEVELS),
      seg('style', 'List style', 'bullets', [['bullets', 'Bullets'], ['numbers', 'Numbers']]),
      tog('links', 'Link to the headings', true),
      tog('insert', 'Insert into the document', false),
    ],
    run: async (s, o) => {
      if (!s.trim()) return {};
      const m = await import('marked');
      const headings = headingsOf(s, m);
      if (!headings.length) return { message: { tone: 'info', title: 'No headings found', text: 'Headings start with # signs, for example ## Install, or are underlined with === or ---.' } };
      const min = Number(o.min), max = Number(o.max);
      const toc = buildToc(headings, { min, max, numbered: o.style === 'numbers', links: Boolean(o.links) });
      const stats: [string, string][] = [['Headings', int(headings.length)], ['Listed', int(toc.listed)]];
      if (!toc.listed) {
        const levels = [...new Set(headings.map((h) => h.depth))].sort().map((d) => `H${d}`);
        return { stats, message: { tone: 'info', title: `No headings from H${Math.min(min, max)} to H${Math.max(min, max)}`, text: `This document has ${list(levels)} headings. Change the levels to include them.` } };
      }
      const repeats = headings.some((h) => h.repeated);
      const anchors = o.links ? ` Anchors follow GitHub’s rules${repeats ? ', and repeated headings get -1, -2 and so on' : ''}. Other sites may make different anchors.` : '';
      if (o.insert) {
        const r = insertToc(s, toc.text);
        if (!r.found) return { stats, output: toc.text, outputName: 'toc.md', message: { tone: 'warning', title: 'No <!-- toc --> line found', text: `Add a line with <!-- toc --> where the list should go, and it is put there. Here is the list on its own.${anchors}` } };
        return {
          stats, output: r.text, outputName: 'document.md',
          message: { tone: 'success', title: r.replaced ? 'Updated the list between <!-- toc --> and <!-- tocstop -->' : 'Inserted under <!-- toc -->', text: `Run it again after editing: the list between the two markers is replaced.${anchors}` },
        };
      }
      return {
        stats, output: toc.text, outputName: 'toc.md',
        message: { tone: 'info', title: 'Ready to paste', text: `${anchors.trim()} To put it in the document itself, add a <!-- toc --> line where it should go and turn on Insert into the document.`.trim() },
      };
    },
  }),

  'markdown-link-extractor': () => ({
    input: 'text', placeholder: 'Paste Markdown to list its links and images',
    sample: '# Links\n\nRead the [guide](https://example.com/guide "Guide") or the [API docs][api].\n\n![Logo](images/logo.png)\n\nSee <https://example.org> and www.example.net, or write to hello@example.com.\n\nJump to [setup](#setup) or [the FAQ](#faq). This one is [broken][nope].\n\n## Setup\n\n[api]: https://example.com/api\n[old]: https://example.com/old\n',
    accept: MD_ACCEPT,
    options: [
      seg('show', 'Show', 'all', [['all', 'Everything'], ['links', 'Links'], ['images', 'Images']]),
      tog('unique', 'List each address once', false),
    ],
    run: async (s, o) => {
      if (!s.trim()) return {};
      const m = await import('marked');
      const r = extractLinks(s, m);
      const isImage = (k: string) => /image/i.test(k);
      let items = r.items.filter((i) => (o.show === 'images' ? isImage(i.kind) : o.show === 'links' ? !isImage(i.kind) && i.kind !== 'Definition' : true));
      if (o.unique) {
        const seen = new Set<string>();
        items = items.filter((i) => (i.kind === 'Broken reference' || !seen.has(i.url)) && (seen.add(i.url), true));
      }
      const links = r.items.filter((i) => !isImage(i.kind) && i.kind !== 'Definition' && i.kind !== 'Broken reference').length;
      const images = r.items.filter((i) => isImage(i.kind)).length;
      const stats: [string, string][] = [['Links', int(links)], ['Images', int(images)], ['Problems', int(r.problems.length)]];
      if (!r.items.length) return { stats, message: { tone: 'info', title: 'No links or images found', text: 'Links look like [text](https://example.com), images like ![alt](picture.png).' } };
      const LIMIT = 10_000;
      const shown = items.slice(0, LIMIT);
      const table = ['Text\tURL\tKind\tLine', ...shown.map((i) => `${TSV_CELL(i.text)}\t${TSV_CELL(i.url)}\t${i.kind}\t${i.line}`)];
      const notOpened = 'Links are listed, not opened, so this cannot tell whether a page still exists.';
      const unused = r.unused.length ? ` Defined but never used: ${list(r.unused.map((u) => `${u.text} (line ${u.line})`), 5)}.` : '';
      const more = items.length > LIMIT ? ` Showing the first ${int(LIMIT)} of ${int(items.length)}.` : '';
      const message: Message = r.problems.length
        ? { tone: 'warning', title: plural(r.problems.length, 'problem') + ' found', text: `${r.problems.slice(0, 5).map((p) => `Line ${p.line}: ${p.text}`).join(' ')}${r.problems.length > 5 ? ` And ${r.problems.length - 5} more.` : ''} ${notOpened}${unused}${more}` }
        : { tone: 'info', title: `Found ${plural(links, 'link')} and ${plural(images, 'image')}`, text: `${notOpened}${unused}${more}` };
      if (!shown.length) return { stats, message: { tone: 'info', title: o.show === 'images' ? 'No images found' : 'No links found', text: 'Choose Everything to see the rest.' } };
      return { stats, output: table.join('\n'), outputName: 'links.tsv', message };
    },
  }),

  'markdown-formatter': () => ({
    input: 'text', placeholder: 'Paste Markdown to tidy',
    sample: 'Project Title\n=============\n\nSome *emphasis* and __strong__ text,   \nwith a line break.  \n\n* one\n* two\n    * nested\n\n1. first\n1. second\n1. third\n***\n## Usage ##\n```js\nconst keep   = "exactly as written";\n```\n\n| Name | Value |\n|---|---|\n| a   |   1 |\n',
    accept: MD_ACCEPT,
    options: [
      sel('bullet', 'Bullets', '-', [['-', '- Dash'], ['*', '* Asterisk'], ['+', '+ Plus']]),
      sel('em', 'Italic', '_', [['_', '_Underscores_'], ['*', '*Asterisks*']]),
      sel('strong', 'Bold', '**', [['**', '**Asterisks**'], ['__', '__Underscores__']]),
      sel('numbers', 'Numbered lists', 'count', [['count', '1. 2. 3.'], ['same', '1. 1. 1.'], ['keep', 'Keep as written']]),
      sel('breaks', 'Line breaks', 'backslash', [['backslash', 'Backslash at the end'], ['spaces', 'Two spaces at the end']]),
      seg('wrap', 'Lines', 'keep', [['keep', 'Keep'], ['unwrap', 'Unwrap'], ['wrap', 'Wrap']]),
      num('width', 'Wrap at', 40, 200, 80, 'characters', (o) => o.wrap === 'wrap'),
    ],
    run: async (s, o) => {
      if (!s.trim()) return {};
      if (s.length > 1_000_000) return bad('This is too long to format here', 'The Markdown Formatter works on up to 1,000,000 characters at a time. Split the file and format each part.');
      const m = await import('marked');
      const opts: Partial<FormatOptions> = {
        bullet: o.bullet as FormatOptions['bullet'], em: o.em as FormatOptions['em'], strong: o.strong as FormatOptions['strong'],
        numbers: o.numbers as FormatOptions['numbers'], wrap: o.wrap as FormatOptions['wrap'], width: Number(o.width), breaks: o.breaks as FormatOptions['breaks'],
      };
      const r = formatMarkdown(s, opts, m);
      if (!r.safe) return { output: r.text, outputName: 'formatted.md', message: { tone: 'warning', title: 'Left unchanged', text: 'Formatting this would change how it looks, so nothing was changed. Code blocks and tables are never changed.' } };
      const linesIn = s.replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n').length;
      const linesOut = r.text.replace(/\n+$/, '').split('\n').length;
      const done = (Object.keys(CHANGE_NAME) as ChangeKind[]).filter((k) => r.changes[k]);
      const total = done.reduce((n, k) => n + r.changes[k], 0);
      const changed = done.length ? `Changed ${list(done.map((k) => plural(r.changes[k], ...CHANGE_NAME[k])), 8)}. ` : '';
      const tidy = r.text.replace(/\n+$/, '') === s.replace(/\r\n?/g, '\n').replace(/\n+$/, '');
      const message: Message = tidy
        ? { tone: 'success', title: 'Already tidy', text: 'Nothing needed changing.' }
        : r.kept
          ? { tone: 'info', title: `Formatted, except ${plural(r.kept, 'block')}`, text: `${changed}${r.kept === 1 ? 'One block was' : `${r.kept} blocks were`} left as written, because changing ${r.kept === 1 ? 'it' : 'them'} would change how the Markdown looks. Code blocks and tables are never changed.` }
          : { tone: 'success', title: 'Looks the same as before', text: `${changed}Both versions were turned into HTML and compared. Code blocks and tables are copied exactly.` };
      return {
        stats: [['Lines before', int(linesIn)], ['Lines after', int(linesOut)], ['Changes', int(total)]],
        output: r.text, outputName: 'formatted.md', message,
      };
    },
  }),
};
