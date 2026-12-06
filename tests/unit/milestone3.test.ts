import { describe, expect, it } from 'vitest';
import { parseBookmarks, formatBookmarks, safeText } from '@/engines/pdfedit';
import { resizeRect, centeredRect } from '@/components/custom/CropStudio';
import { aspectLabel, buildIco, describeQr, stripJpeg, stripPng, stripWebp } from '@/engines/imagetools';
import { flatten, jsonToRows, recordsOf } from '@/engines/defs/text-more';
import { documentCounts, readingTime } from '@/engines/docs';
import { pickSheets, plainValue } from '@/engines/sheets';
import { palette } from '@/components/custom/ColorPicker';
import { textToBlocks, titleOf } from '@/engines/docmodel';
import { PDFDocument, StandardFonts } from 'pdf-lib';

describe('PDF bookmarks', () => {
  it('parses nested "Title | page" lines', () => {
    const b = parseBookmarks('Intro | 1\nChapter 1 | 2\n  Part A | 3\n  - Deep | 3\nEnd: 4', 4);
    expect(b.map((x) => [x.title, x.page, x.level])).toEqual([['Intro', 1, 0], ['Chapter 1', 2, 0], ['Part A', 3, 1], ['Deep', 3, 2], ['End', 4, 0]]);
    expect(formatBookmarks(b)).toBe('Intro | 1\nChapter 1 | 2\n  Part A | 3\n    Deep | 3\nEnd | 4');
  });
  it('never skips a nesting level and explains bad lines', () => {
    expect(parseBookmarks('A | 1\n      B | 2', 2)[1].level).toBe(1);
    expect(() => parseBookmarks('No page here', 3)).toThrow(/Line 1/);
    expect(() => parseBookmarks('Late | 9', 3)).toThrow(/3 pages/);
  });
});

describe('PDF text', () => {
  it('replaces characters the built-in fonts cannot draw', async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    expect(safeText(font, 'Café – naïve')).toBe('Café – naïve');
    expect(safeText(font, 'Ş → 中')).toBe('S ? ?');
  });
});

describe('crop box', () => {
  it('keeps the aspect ratio and stays inside the image', () => {
    const r = resizeRect({ x: 10, y: 10, w: 100, h: 100 }, 'se', 500, 20, 1, 300, 200);
    expect(r.w).toBeCloseTo(r.h);
    expect(r.x + r.w).toBeLessThanOrEqual(300);
    expect(r.y + r.h).toBeLessThanOrEqual(200);
  });
  it('moves without leaving the image, and centres a ratio box', () => {
    expect(resizeRect({ x: 10, y: 10, w: 100, h: 50 }, 'move', -50, 500, null, 300, 200)).toEqual({ x: 0, y: 150, w: 100, h: 50 });
    const c = centeredRect(400, 300, 16 / 9, 1);
    expect(c.w / c.h).toBeCloseTo(16 / 9);
    expect(c.w).toBe(400);
  });
});

describe('image utilities', () => {
  it('names aspect ratios', () => {
    expect(aspectLabel(400, 300)).toBe('4:3');
    expect(aspectLabel(1920, 1080)).toBe('16:9');
    expect(aspectLabel(3024, 4031)).toMatch(/≈ 3:4/);
  });
  it('packs PNGs into an ICO', async () => {
    const ico = new Uint8Array(await buildIco([{ size: 16, bytes: new Uint8Array(10) }, { size: 256, bytes: new Uint8Array(20) }]).arrayBuffer());
    expect([...ico.subarray(0, 6)]).toEqual([0, 0, 1, 0, 2, 0]);
    expect(ico[6]).toBe(16);
    expect(ico[22]).toBe(0); // 256 is written as 0
    expect(ico.length).toBe(6 + 32 + 30);
  });
  it('recognises QR code content', () => {
    expect(describeQr('WIFI:T:WPA;S:Home Net;P:pa\\;ss;;')).toEqual(expect.arrayContaining([['Type', 'Wi-Fi network'], ['Network name', 'Home Net'], ['Password', 'pa;ss']]));
    expect(describeQr('https://locraft.sanjeevnode.in')[1]).toEqual(['Type', 'Web link']);
  });
});

describe('lossless metadata removal', () => {
  const seg = (marker: number, body: number[]) => [0xff, marker, 0, body.length + 2, ...body];
  it('drops EXIF and comments from a JPG but keeps the picture data and orientation', () => {
    // Minimal EXIF with Orientation = 6 (big-endian TIFF).
    const exif = [0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0];
    const jpg = new Uint8Array([0xff, 0xd8, ...seg(0xe0, [0x4a, 0x46, 0x49, 0x46, 0]), ...seg(0xe1, exif), ...seg(0xfe, [0x68, 0x69]), 0xff, 0xda, 1, 2, 3, 0xff, 0xd9]);
    const { bytes, removed } = stripJpeg(jpg, true);
    expect(removed).toBe(exif.length + 4 + 6);
    expect([...bytes.subarray(-7)]).toEqual([0xff, 0xda, 1, 2, 3, 0xff, 0xd9]);
    const s = String.fromCharCode(...bytes);
    expect(s).toContain('Exif\0\0MM');
    expect(s).not.toContain('hi');
  });
  it('drops text chunks from a PNG', () => {
    const chunk = (type: string, data: number[]) => [0, 0, 0, data.length, ...[...type].map((c) => c.charCodeAt(0)), ...data, 0, 0, 0, 0];
    const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, ...chunk('IHDR', Array(13).fill(0)), ...chunk('tEXt', [65, 0, 66]), ...chunk('IDAT', [1, 2]), ...chunk('IEND', [])]);
    const { bytes, removed } = stripPng(png, true);
    expect(removed).toBe(15);
    expect(String.fromCharCode(...bytes)).not.toContain('tEXt');
  });
  it('drops EXIF from a WebP and fixes its size and flags', () => {
    const chunk = (tag: string, data: number[]) => [...[...tag].map((c) => c.charCodeAt(0)), data.length, 0, 0, 0, ...data, ...(data.length % 2 ? [0] : [])];
    const body = [...chunk('VP8X', [0x08, 0, 0, 0, 0, 0, 0, 0, 0, 0]), ...chunk('VP8 ', [1, 2, 3, 4]), ...chunk('EXIF', [9, 9, 9])];
    const webp = new Uint8Array([0x52, 0x49, 0x46, 0x46, body.length + 4, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, ...body]);
    const { bytes } = stripWebp(webp, true);
    expect(bytes.length).toBe(webp.length - 12);
    expect(new DataView(bytes.buffer).getUint32(4, true)).toBe(bytes.length - 8);
    expect(bytes[20] & 0x08).toBe(0);
  });
});

describe('JSON to rows', () => {
  it('flattens nested objects into columns', () => {
    expect(flatten({ a: 1, b: { c: 2, d: [1, 2] }, e: [{ x: 1 }] })).toEqual({ a: 1, 'b.c': 2, 'b.d': '1; 2', e: '[{"x":1}]' });
    const t = jsonToRows([{ a: 1 }, { b: 2 }]);
    expect(t?.columns).toEqual(['a', 'b']);
    expect(recordsOf({ data: [{ a: 1 }] })).toEqual([{ a: 1 }]);
  });
});

describe('documents and sheets', () => {
  it('counts words, sentences and reading time', () => {
    const c = documentCounts('Hello world. It’s a test!\n\nSecond paragraph here');
    expect(c).toMatchObject({ words: 8, sentences: 2, paragraphs: 2 });
    expect(readingTime(476, 238)).toBe('2 min');
  });
  it('picks sheets by name or number', () => {
    expect(pickSheets(['Sales', 'Costs', 'Notes'], 'costs, 3')).toEqual([1, 2]);
    expect(() => pickSheets(['Sales'], 'Missing')).toThrow(/Sales/);
  });
  it('turns Excel cell values into plain data', () => {
    expect(plainValue({ formula: 'A1+1', result: 5 } as never)).toBe(5);
    expect(plainValue({ richText: [{ text: 'a' }, { text: 'b' }] } as never)).toBe('ab');
    expect(plainValue(new Date(Date.UTC(2026, 11, 6)))).toBe('2026-12-06');
  });
  it('titles plain text by its first line', () => {
    expect(titleOf(textToBlocks('\n  Shopping list\nmilk'), 'x')).toBe('Shopping list');
  });
});

describe('colour palette', () => {
  it('finds the main colours, most common first', () => {
    const data = new Uint8ClampedArray(100 * 4);
    for (let i = 0; i < 100; i++) { const red = i < 70; data.set(red ? [200, 30, 40, 255] : [240, 240, 240, 255], i * 4); }
    const p = palette(data, 2);
    expect(p[0]).toEqual([200, 30, 40]);
    expect(p[1]).toEqual([240, 240, 240]);
  });
});
