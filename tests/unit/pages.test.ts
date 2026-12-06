import { describe, expect, it } from 'vitest';
import { parsePageGroups, parsePages } from '@/engines/pages';

describe('page lists', () => {
  it('reads single pages, ranges and open ranges', () => {
    expect(parsePages('1-3, 5', 10)).toEqual([0, 1, 2, 4]);
    expect(parsePages('8-', 10)).toEqual([7, 8, 9]);
    expect(parsePages('-2', 10)).toEqual([0, 1]);
    expect(parsePages('3, 1, 2', 3)).toEqual([2, 0, 1]);
    expect(parsePages('5-3', 6)).toEqual([4, 3, 2]);
    expect(parsePages('last', 4)).toEqual([3]);
  });
  it('treats empty or "all" as every page', () => {
    expect(parsePages('', 3)).toEqual([0, 1, 2]);
    expect(parsePages('all', 2)).toEqual([0, 1]);
  });
  it('keeps groups for splitting', () => {
    expect(parsePageGroups('1-2, 3-', 5)).toEqual([[0, 1], [2, 3, 4]]);
  });
  it('explains mistakes', () => {
    expect(() => parsePages('12', 10)).toThrow('This PDF has 10 pages, so page 12 does not exist.');
    expect(() => parsePages('0', 10)).toThrow('Page numbers start at 1.');
    expect(() => parsePages('abc', 10)).toThrow('is not a page or range');
  });
});
