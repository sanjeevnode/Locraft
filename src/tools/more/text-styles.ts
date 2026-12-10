// Batch: text styles. Unicode letter styles for social posts, a social post counter and Markdown tools.
// Each row: name, one-line description, formats ('' for no file), tile code, runner, and own steps if needed.
import type { MoreSection } from '../registry';

export const sections: MoreSection[] = [
  { category: 'text', group: 'Text styles', rows: [
    ['Fancy Text Generator', 'See your text in 30 Unicode styles at once, ready to copy.', '', 'cat', 'text'],
    ['Bold Text Generator', 'Turn text into bold Unicode letters that paste anywhere.', '', 'cat', 'text'],
    ['Italic Text Generator', 'Write in italic Unicode letters for bios, posts and captions.', '', 'cat', 'text'],
    ['Cursive Text Generator', 'Turn text into cursive script letters you can paste anywhere.', '', 'cat', 'text'],
    ['Bubble Text Generator', 'Put each letter of your text in a circle or a square.', '', 'cat', 'text'],
    ['Small Caps Text Generator', 'Write text in small capital letters made from Unicode characters.', '', 'cat', 'text'],
    ['Strikethrough Text Generator', 'Cross out text with a line that stays when you paste it.', '', 'cat', 'text'],
    ['Upside Down Text Generator', 'Flip text upside down, mirror it or write it backwards.', '', 'cat', 'text'],
    ['Social Character Counter', 'Check a post against the length limits of ten social platforms.', 'TXT', 'cat', 'text'],
  ] },
  { category: 'text', group: 'Markdown', rows: [
    ['Markdown TOC Generator', 'Make a linked table of contents from the headings in Markdown.', 'MD', 'cat', 'text'],
    ['Markdown Link Extractor', 'List every link and image in Markdown, and find broken references.', 'MD', 'ex', 'text'],
    ['Markdown Formatter', 'Tidy Markdown headings, lists, emphasis and spacing without changing how it looks.', 'MD', 'ad', 'text'],
    ['Markdown Editor', 'Write Markdown with a formatting toolbar and a live, safe preview.', 'MD', 'cat', 'custom', [
      ['Write or open a file', 'Type Markdown, or open a .md file from your device.'],
      ['Watch the preview', 'It updates as you type, with scripts and unsafe links removed.'],
      ['Save your work', 'Download Markdown or HTML. The draft is gone when you close the tab.'],
    ]],
  ] },
];
