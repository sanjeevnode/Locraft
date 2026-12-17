import { describe, expect, it } from 'vitest';
import { groupLines, isPara, layoutPage, pageSetup, readDrawing, rebuild, textOf, type Bit, type Block, type Cell, type PageText, type TableBlock } from '@/engines/pdfword';
import { latticeGrids, mergeRules, rivers, streamTables, type Drawing, type Rule } from '@/engines/pdftable';

// About half an em per character, like a proportional font.
const bit = (str: string, x: number, y: number, size = 10, extra: Partial<Bit> = {}): Bit => ({ str, x, y, w: str.length * size * 0.5, size, ...extra });
/** Text that ends at `x`, as right-aligned figures do. */
const ending = (str: string, x: number, y: number, size = 10) => bit(str, x - str.length * size * 0.5, y, size);
const NONE: Drawing = { h: [], v: [], fills: [] };
/** Rules for a full grid over the column edges `xs` and row edges `ys`. */
const grid = (xs: number[], ys: number[]): Drawing => ({
  h: ys.map((at): Rule => ({ at, a: xs[0], b: xs[xs.length - 1] })),
  v: xs.map((at): Rule => ({ at, a: ys[0], b: ys[ys.length - 1] })),
  fills: [],
});
const page = (bits: Bit[], draw: Drawing = NONE): PageText => layoutPage({ width: 595, height: 842, bits, draw });
const tables = (blocks: Block[]) => blocks.filter((b): b is TableBlock => b.kind === 'table');
const cellText = (c: Cell) => c.blocks.map((b) => (isPara(b) ? textOf(b.runs) : '[picture]')).join(' / ');
const texts = (t: TableBlock) => t.rows.map((r) => r.map(cellText));
const FULL = 'x'.repeat(90);

describe('PDF tables: drawn lines', () => {
  it('joins the pieces of a line drawn cell by cell and drops specks', () => {
    const out = mergeRules([{ at: 100, a: 50, b: 150 }, { at: 100.4, a: 150, b: 250 }, { at: 100, a: 251, b: 300 }, { at: 100, a: 400, b: 403 }, { at: 140, a: 50, b: 300 }]);
    expect(out.map((r) => [Math.round(r.at), r.a, r.b])).toEqual([[100, 50, 300], [140, 50, 300]]);
  });

  it('reads stroked lines, thin filled bars and shading from drawing commands', () => {
    const OPS = { save: 1, restore: 2, transform: 3, constructPath: 4, stroke: 5, fill: 6, setFillRGBColor: 7, setStrokeRGBColor: 8, endPath: 9 };
    const rect = (x: number, y: number, w: number, h: number) => [0, x, y, 1, x + w, y, 1, x + w, y + h, 1, x, y + h, 4];
    const ops: [number, unknown[]][] = [
      [OPS.setStrokeRGBColor, ['#333333']],
      [OPS.constructPath, [OPS.stroke, [[0, 50, 700, 1, 250, 700]], null]], // a line across
      [OPS.save, []], [OPS.transform, [1, 0, 0, 1, 100, 0]],
      [OPS.constructPath, [OPS.stroke, [[0, 0, 600, 1, 0, 700]], null]], // a line down, moved 100 to the right
      [OPS.restore, []],
      [OPS.setFillRGBColor, ['#eeeeee']],
      [OPS.constructPath, [OPS.fill, [rect(50, 650, 200, 0.5)], null]], // a border drawn as a thin bar
      [OPS.constructPath, [OPS.fill, [rect(50, 660, 200, 30)], null]], // shading
      [OPS.constructPath, [OPS.endPath, [rect(0, 0, 595, 842)], null]], // a clip, not drawn
    ];
    // PDF units count from the bottom-left; the base turns them into points from the top-left of an 842 pt page.
    const { draw } = readDrawing(OPS, ops.map((o) => o[0]), ops.map((o) => o[1]), [1, 0, 0, -1, 0, 842]);
    expect(draw.h.map((r) => [Math.round(r.at), r.a, r.b, r.color])).toEqual([[142, 50, 250, '#333333'], [192, 50, 250, '#eeeeee']]);
    expect(draw.v.map((r) => [r.at, r.a, r.b])).toEqual([[100, 142, 242]]);
    expect(draw.fills).toEqual([{ x0: 50, y0: 152, x1: 250, y1: 182, color: '#eeeeee' }]);
  });
});

describe('PDF tables: grids drawn with lines', () => {
  const xs = [72, 200, 280, 360], ys = [100, 120, 140, 160];
  const cells = () => [
    bit('Region', 76, 114, 10, { bold: true }), ending('Q1', 276, 114), ending('Q2', 356, 114),
    bit('North', 76, 134), ending('1,200', 276, 134), ending('1,350', 356, 134),
    bit('South', 76, 154), ending('900', 276, 154), ending('1,100', 356, 154),
  ];

  it('puts the text into rows and columns and leaves the rest of the page alone', () => {
    const p = page([bit('Sales by region', 72, 80), ...cells(), bit('Figures in thousands.', 72, 190)], grid(xs, ys));
    expect(p.lines.map((l) => l.text)).toEqual(['Sales by region', 'Figures in thousands.']);
    const out = rebuild([p], { pageBreaks: true });
    expect(out.map((b) => b.kind)).toEqual(['body', 'table', 'body']);
    const [t] = tables(out);
    expect(texts(t)).toEqual([['Region', 'Q1', 'Q2'], ['North', '1,200', '1,350'], ['South', '900', '1,100']]);
    expect(t.widths).toEqual([128, 80, 80]);
    expect(t.rows[0][0].edges).toEqual({ top: '#000000', bottom: '#000000', left: '#000000', right: '#000000' });
  });

  it('keeps cells apart where a banded table draws its column lines on some rows only', () => {
    // The lines down are there on the second row only; the other rows show no border between cells.
    const draw: Drawing = {
      h: ys.map((at): Rule => ({ at, a: 72, b: 360 })),
      v: [{ at: 72, a: 100, b: 160 }, { at: 360, a: 100, b: 160 }, { at: 200, a: 120, b: 140 }, { at: 280, a: 120, b: 140 }],
      fills: [],
    };
    const total = [bit('Both regions together', 76, 154)];
    const [t] = tables(rebuild([page([...cells().slice(0, 6), ...total], draw)], { pageBreaks: true }));
    expect(texts(t)).toEqual([['Region', 'Q1', 'Q2'], ['North', '1,200', '1,350'], ['Both regions together']]);
    expect(t.rows[0].map((c) => c.cols)).toEqual([1, 1, 1]);
    expect(t.rows[0][1].edges).toEqual({ top: '#000000', bottom: '#000000' });
    expect(t.rows[2][0].cols).toBe(3);
  });

  it('keeps bold text and tells right-aligned figures', () => {
    const [t] = tables(rebuild([page(cells(), grid(xs, ys))], { pageBreaks: true }));
    const para = (r: number, c: number) => t.rows[r][c].blocks[0];
    expect(isPara(para(0, 0)) && (para(0, 0) as { runs: { bold?: boolean }[] }).runs[0].bold).toBe(true);
    expect([para(1, 1), para(2, 1), para(2, 2)].map((b) => isPara(b) && b.align)).toEqual(['right', 'right', 'right']);
    expect(isPara(para(1, 0)) && para(1, 0).kind === 'body' && !(para(1, 0) as { align?: string }).align).toBe(true);
  });

  it('joins a cell whose text wraps, and merges cells where a line between them is missing', () => {
    const draw = grid(xs, ys);
    // No line between the first two columns of the last row: one cell across both.
    draw.v = [{ at: 72, a: 100, b: 160 }, { at: 200, a: 100, b: 140 }, { at: 280, a: 100, b: 160 }, { at: 360, a: 100, b: 160 }];
    const [t] = tables(rebuild([page([
      bit('Team', 76, 113), bit('Notes', 204, 113), bit('Status', 284, 113),
      bit('Support', 76, 130), bit('Answered every', 204, 128, 8), bit('ticket in a day', 204, 137, 8), bit('Done', 284, 130),
      bit('Summary for all teams', 76, 154), bit('OK', 284, 154),
    ], draw)], { pageBreaks: true }));
    expect(texts(t)).toEqual([['Team', 'Notes', 'Status'], ['Support', 'Answered every ticket in a day', 'Done'], ['Summary for all teams', 'OK']]);
    expect(t.rows[2].map((c) => [c.c, c.cols])).toEqual([[0, 2], [2, 1]]);
  });

  it('merges cells down where the line under them is missing', () => {
    const draw = grid([72, 200, 280], [100, 120, 140]);
    draw.h = [{ at: 100, a: 72, b: 280 }, { at: 120, a: 200, b: 280 }, { at: 140, a: 72, b: 280 }];
    const [t] = tables(rebuild([page([bit('Both rows', 76, 124), bit('A1', 204, 114), bit('A2', 204, 134)], draw)], { pageBreaks: true }));
    expect(t.rows.map((r) => r.map((c) => [cellText(c), c.rows]))).toEqual([[['Both rows', 2], ['A1', 1]], [['A2', 1]]]);
  });

  it('reads the shading of a header row, and the rows of a table ruled only around its columns', () => {
    const draw = grid([72, 200, 280], [100, 180]);
    draw.h.push({ at: 120, a: 72, b: 280 });
    draw.fills.push({ x0: 72, y0: 100, x1: 280, y1: 120, color: '#1f3a5f' });
    const names = ['Pune', 'Kochi', 'Surat', 'Indore'];
    const [t] = tables(rebuild([page([bit('City', 76, 114), bit('Visits', 204, 114), ...names.flatMap((n, i) => [bit(n, 76, 134 + i * 13), ending(String(12 + i), 276, 134 + i * 13)])], draw)], { pageBreaks: true }));
    expect(texts(t)).toEqual([['City', 'Visits'], ['Pune', '12'], ['Kochi', '13'], ['Surat', '14'], ['Indore', '15']]);
    expect(t.rows.map((r) => r[0].fill)).toEqual(['#1f3a5f', undefined, undefined, undefined, undefined]);
    // The rows inside have no line drawn between them, so they get no border there.
    expect([t.rows[1][0].edges.bottom, t.rows[1][0].edges.left, t.rows[4][0].edges.bottom]).toEqual([undefined, '#000000', '#000000']);
  });

  it('does not take a box around a paragraph, or the axes of a chart, for a table', () => {
    const box = grid([72, 520], [100, 160]);
    const p = page([bit('A note set in a box, which is', 80, 120), bit('only a paragraph with a frame.', 80, 134)], box);
    expect(p.grids).toEqual([]);
    expect(rebuild([p], { pageBreaks: true }).map((b) => b.kind)).toEqual(['body']);
    const chart: Drawing = { h: [100, 130, 160, 190, 220].map((at) => ({ at, a: 100, b: 400 })), v: [{ at: 100, a: 100, b: 220 }], fills: [] };
    expect(latticeGrids({ ...chart, h: mergeRules(chart.h), v: mergeRules(chart.v) }, [bit('50', 80, 134), bit('Sales', 220, 240)], groupLines).grids).toEqual([]);
  });
});

describe('PDF tables: columns without lines', () => {
  const people = () => [
    bit('Name', 72, 100, 10, { bold: true }), bit('Role', 230, 100, 10, { bold: true }), ending('Age', 420, 100),
    bit('Asha Verma', 72, 114), bit('Designer', 230, 114), ending('34', 420, 114),
    bit('Rahul Nair', 72, 128), bit('Engineer', 230, 128), ending('41', 420, 128),
    bit('Meera Shah', 72, 142), bit('Manager', 230, 142), ending('29', 420, 142),
  ];

  it('finds the gaps that run down between columns', () => {
    const gaps = rivers(groupLines(people()));
    expect(gaps).toHaveLength(2);
    expect(gaps[0].x).toBeGreaterThan(125);
    expect(gaps[0].x).toBeLessThan(230);
  });

  it('makes a table without borders from text that keeps to columns', () => {
    const out = rebuild([page([bit('Our team', 72, 70), ...people(), bit(`${FULL}`, 72, 180), bit('A closing line.', 72, 193)])], { pageBreaks: true });
    expect(out.map((b) => b.kind)).toEqual(['body', 'table', 'body']);
    const [t] = tables(out);
    expect(texts(t)).toEqual([['Name', 'Role', 'Age'], ['Asha Verma', 'Designer', '34'], ['Rahul Nair', 'Engineer', '41'], ['Meera Shah', 'Manager', '29']]);
    expect(t.rows.flat().every((c) => !c.edges.top && !c.edges.bottom && !c.edges.left && !c.edges.right)).toBe(true);
    expect(t.rows.slice(1).map((r) => isPara(r[2].blocks[0]) && r[2].blocks[0].align)).toEqual(['right', 'right', 'right']);
  });

  it('draws the border where a rule runs under the header row', () => {
    const [t] = tables(rebuild([page(people(), { h: [{ at: 104, a: 70, b: 422 }], v: [], fills: [] })], { pageBreaks: true }));
    expect(t.rows[0].map((c) => c.edges.bottom)).toEqual(['#000000', '#000000', '#000000']);
    expect(t.rows[2][0].edges).toEqual({ top: undefined, bottom: undefined, left: undefined, right: undefined });
  });

  it('keeps the second line of a wrapped cell in its row', () => {
    const rows = [
      bit('Paper A4', 72, 100), ending('320.00', 420, 100),
      bit('Blue pens, box of ten,', 72, 118), ending('85.50', 420, 118),
      bit('assorted colours', 72, 129),
      bit('Stapler', 72, 147), ending('240.00', 420, 147),
    ];
    const [t] = tables(rebuild([page(rows)], { pageBreaks: true }));
    expect(texts(t)).toEqual([['Paper A4', '320.00'], ['Blue pens, box of ten, assorted colours', '85.50'], ['Stapler', '240.00']]);
  });

  it('leaves list items with a wide gap after the marker as a list', () => {
    const list = ['First point', 'Second point', 'Third point'].flatMap((t, i) => [bit(`${i + 1}.`, 72, 100 + i * 14), bit(t, 110, 100 + i * 14)]);
    expect(streamTables(groupLines(list))).toEqual([]);
    expect(rebuild([page(list)], { pageBreaks: true }).map((b) => b.kind)).toEqual(['number', 'number', 'number']);
  });

  it('reads two columns of running text one after the other', () => {
    const line = (c: number, i: number) => `Column ${c} line ${i} of the running text goes on here`;
    const bits = Array.from({ length: 8 }, (_, i) => [bit(line(1, i), 50, 100 + i * 12, 9.5), bit(line(2, i), 310, 100 + i * 12, 9.5)]).flat();
    const out = rebuild([page(bits)], { pageBreaks: true });
    expect(tables(out)).toEqual([]);
    const text = out.filter(isPara).map((b) => textOf(b.runs)).join(' ');
    expect(text.indexOf(line(1, 7))).toBeLessThan(text.indexOf(line(2, 0)));
    expect(text.indexOf(line(2, 0))).toBeGreaterThan(0);
  });
});

describe('PDF tables: pages', () => {
  const part = (first: number) => page([
    bit('No.', 76, 114), bit('Product', 204, 114),
    bit(String(first), 76, 134), bit(`Product ${first}`, 204, 134),
    bit(String(first + 1), 76, 154), bit(`Product ${first + 1}`, 204, 154),
  ], grid([72, 200, 360], [100, 120, 140, 160]));

  it('keeps a table on each page, or joins them into one without page breaks', () => {
    expect(tables(rebuild([part(1), part(3)], { pageBreaks: true })).map((t) => t.rows.length)).toEqual([3, 3]);
    const [one, ...more] = tables(rebuild([part(1), part(3)], { pageBreaks: false }));
    expect(more).toEqual([]);
    // The header row printed again on the second page is left out.
    expect(texts(one)).toEqual([['No.', 'Product'], ['1', 'Product 1'], ['2', 'Product 2'], ['3', 'Product 3'], ['4', 'Product 4']]);
    expect(one).toMatchObject({ page: 0, endPage: 1 });
  });

  it('takes the page size and margins from where the content sits', () => {
    const setup = pageSetup([{ ...part(1), width: 842, height: 595 }]);
    expect(setup).toMatchObject({ width: 842, height: 595, left: 72 });
    expect(Math.round(setup.right)).toBe(185); // never more than 22% of the page width
  });
});
