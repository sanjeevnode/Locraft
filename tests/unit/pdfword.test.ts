import { describe, expect, it } from 'vitest';
import { dropHeadersFooters, fontStyle, groupLines, isPageNumber, isPara, joinRuns, listMarker, rebuild as rebuildBlocks, textOf, tidyRuns, type Bit, type PageText } from '@/engines/pdfword';

// About half an em per character, like a proportional font.
const bit = (str: string, x: number, y: number, size = 11, extra: Partial<Bit> = {}): Bit => ({ str, x, y, w: str.length * size * 0.5, size, ...extra });
const page = (bits: Bit[], height = 842): PageText => ({ width: 595, height, lines: groupLines(bits) });
/** Lines of body text, 14 pt apart, each about 450 pt wide unless short. */
const lines = (texts: string[], y: number, x = 72, size = 11) => texts.map((t, i) => bit(t, x, y + i * 14, size));
const FULL = 'x'.repeat(82);
/** These pages hold text alone, so every block is a paragraph. */
const rebuild = (pages: PageText[], o: { pageBreaks: boolean }) => rebuildBlocks(pages, o).filter(isPara);

describe('PDF to Word: fonts and lines', () => {
  it('reads bold and italic from font names', () => {
    expect(fontStyle('ABCDEF+Calibri-BoldItalic')).toEqual({ bold: true, italic: true });
    expect(fontStyle('Helvetica-Oblique')).toEqual({ bold: false, italic: true });
    expect(fontStyle('MinionPro-It')).toEqual({ bold: false, italic: true });
    expect(fontStyle('Arial-Black')).toEqual({ bold: true, italic: false });
    expect(fontStyle('CMBX10')).toEqual({ bold: true, italic: false });
    expect(fontStyle('Times-Roman')).toEqual({ bold: false, italic: false });
  });

  it('puts pieces on lines by baseline and reads them left to right', () => {
    const out = groupLines([bit('world', 103, 100), bit('Hello', 72, 100.4), bit('Next line', 72, 114)]);
    expect(out.map((l) => l.text)).toEqual(['Hello world', 'Next line']);
  });

  it('adds a space only for gaps wider than about a quarter of the font size', () => {
    expect(groupLines([bit('exam', 72, 100), bit('ple', 72 + 22 + 0.5, 100)])[0].text).toBe('example');
    expect(groupLines([bit('one', 72, 100), bit('two', 72 + 16.5 + 3.5, 100)])[0].text).toBe('one two');
    expect(groupLines([bit('one ', 72, 100), bit('two', 72 + 22 + 3.5, 100)])[0].text).toBe('one two');
    expect(groupLines([bit('Name', 72, 100), bit('Value', 300, 100)])[0].text).toBe('Name\tValue');
  });

  it('keeps a raised, smaller footnote mark on its line', () => {
    const out = groupLines([bit('Water use fell', 72, 100), bit('2', 149, 96, 7), bit('Next line', 72, 114)]);
    expect(out.map((l) => l.text)).toEqual(['Water use fell2', 'Next line']);
    expect(out[0].size).toBe(11);
  });

  it('keeps bold and italic as runs, with spaces outside them', () => {
    const [line] = groupLines([bit('The figures are', 72, 100), bit('provisional', 72 + 82.5 + 3, 100, 11, { italic: true }), bit('for now.', 72 + 146 + 3, 100)]);
    expect(line.runs).toEqual([{ text: 'The figures are ' }, { text: 'provisional', italic: true }, { text: ' for now.' }]);
  });

  it('finds list markers', () => {
    expect(listMarker('• Item')).toMatchObject({ kind: 'bullet', label: '•' });
    expect(listMarker('◦ Sub item')).toMatchObject({ kind: 'bullet2' });
    expect(listMarker('- Item')).toMatchObject({ kind: 'bullet' });
    expect(listMarker('1. First')).toMatchObject({ kind: 'number', label: '1.' });
    expect(listMarker('a) Option')).toMatchObject({ kind: 'number', label: 'a)' });
    expect(listMarker('(2) Second')).toMatchObject({ kind: 'number', label: '(2)' });
    for (const text of ['1.5 million people', '-5 degrees', 'e.g. this one', 'A. Smith wrote']) expect(listMarker(text), text).toBeNull();
  });

  it('knows page numbers', () => {
    for (const t of ['12', 'Page 3', 'Page 3 of 10', '- 4 -', 'iv', '7 / 9']) expect(isPageNumber(t), t).toBe(true);
    for (const t of ['Chapter 1', '2024 report', 'Total: 12']) expect(isPageNumber(t), t).toBe(false);
  });
});

describe('PDF to Word: joining lines', () => {
  it('mends a word split with a hyphen only before a lowercase letter', () => {
    expect(textOf(joinRuns([{ text: 'an exam-' }], [{ text: 'ple of this' }]))).toBe('an example of this');
    expect(textOf(joinRuns([{ text: 'met Jean-' }], [{ text: 'Pierre today' }]))).toBe('met Jean-Pierre today');
    expect(textOf(joinRuns([{ text: 'a soft\u00AD' }], [{ text: 'ware tool' }]))).toBe('a software tool');
    expect(textOf(joinRuns([{ text: 'first line' }], [{ text: 'second line' }]))).toBe('first line second line');
  });

  it('puts a page break before a word cut over two pages', () => {
    const runs = joinRuns([{ text: 'we ran twelve week-' }], [{ text: 'end workshops' }], true);
    expect(runs).toEqual([{ text: 'we ran twelve ' }, { text: '', br: true }, { text: 'weekend workshops' }]);
  });

  it('tidies spaces and drops characters Word cannot store', () => {
    expect(tidyRuns([{ text: '  a \u0001 b  ' }, { text: ' c\t d ' }])).toEqual([{ text: 'a b c\td' }]);
  });
});

describe('PDF to Word: paragraphs, headings and lists', () => {
  const report = (): PageText[] => [
    page([
      bit('Annual report', 72, 80, 24, { bold: true }),
      bit('Members', 72, 120, 16),
      ...lines([FULL, `${'y'.repeat(70)} rain-`, 'water tanks helped.'], 150),
      ...lines([FULL, 'A second paragraph ends here.'], 200),
      bit('•', 80, 240), bit('First item', 94, 240),
      bit('•', 80, 254), bit('Second item', 94, 254),
      ...lines([FULL, 'and this line carries on the same paragraph'], 290),
      ...lines([FULL, FULL], 330, 90), // indented first line
    ]),
    page(lines(['Page two starts here with a new sentence.'], 80)),
  ];

  it('joins wrapped lines, finds headings in two tiers and keeps list items apart', () => {
    const out = rebuild(report(), { pageBreaks: true });
    expect(out.map((p) => p.kind)).toEqual(['h1', 'h1', 'body', 'body', 'bullet', 'bullet', 'body', 'body', 'body']);
    expect(textOf(out[2].runs)).toBe(`${FULL} ${'y'.repeat(70)} rainwater tanks helped.`);
    expect(textOf(out[4].runs)).toBe('First item');
    expect(out[8]).toMatchObject({ page: 1, endPage: 1 });
  });

  it('uses Heading 2 for the smaller of two heading sizes', () => {
    const out = rebuild([page([bit('Big title', 72, 80, 24), bit('Section', 72, 120, 13.5), ...lines([FULL, FULL, 'End.'], 150)])], { pageBreaks: true });
    expect(out.map((p) => p.kind)).toEqual(['h1', 'h2', 'body']);
  });

  it('does not make a long run of large text a heading', () => {
    const big = Array.from({ length: 5 }, (_, i) => bit('Large introduction text that runs on and on '.repeat(2), 72, 80 + i * 18, 14));
    const out = rebuild([page([...big, ...lines(Array(12).fill(FULL), 200)])], { pageBreaks: true });
    expect(out[0].kind).toBe('body');
  });

  it('carries a sentence over a page end, with or without a page break', () => {
    const pages = [page(lines([FULL, `${FULL} the`], 700)), page(lines(['garden grew.'], 80))];
    const withBreak = rebuild(pages, { pageBreaks: true });
    expect(withBreak).toHaveLength(1);
    expect(withBreak[0]).toMatchObject({ page: 0, endPage: 1 });
    expect(withBreak[0].runs.some((r) => r.br)).toBe(true);
    const without = rebuild(pages, { pageBreaks: false });
    expect(textOf(without[0].runs)).toBe(`${FULL} ${FULL} the garden grew.`);
  });

  it('drops running headers and page numbers', () => {
    const pages = [1, 2, 3].map((n) => page([bit('Riverside Garden', 72, 40, 9), bit(['Annual report', 'Notes', 'Summary'][n - 1], 72, 90, 9), ...lines([FULL, 'Body text.'], 300), bit(String(n), 290, 810, 9)]));
    const out = dropHeadersFooters(pages);
    expect(out.map((p) => p.lines.map((l) => l.text))).toEqual([['Annual report', FULL, 'Body text.'], ['Notes', FULL, 'Body text.'], ['Summary', FULL, 'Body text.']]);
  });
});
