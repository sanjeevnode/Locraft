// Batch everyday-basics: the Age Calculator counts whole months to the last monthly anniversary, then days.
import { describe, expect, it } from 'vitest';
import { defaultOptions, type Options } from '@/engines/kit';
import type { TextResult } from '@/engines/text';
import { TEXT_ENGINES } from '@/engines/more/everyday-basics';

const run = (slug: string, opts: Options = {}): TextResult => {
  const e = TEXT_ENGINES![slug]();
  return e.run('', { ...defaultOptions(e), ...opts }) as TextResult;
};
const ymd = (r: TextResult) => r.stats?.map(([, v]) => v).join(' ');

describe('Age Calculator', () => {
  it('never shows negative days at the end of a month', () => {
    expect(ymd(run('age-calculator', { born: '2000-01-31', on: '2001-03-01' }))).toBe('1 1 1');
    expect(ymd(run('age-calculator', { born: '2000-01-31', on: '2000-03-01' }))).toBe('0 1 1');
    expect(ymd(run('age-calculator', { born: '2000-01-31', on: '2000-02-29' }))).toBe('0 1 0');
  });
  it('counts plain cases and birthdays', () => {
    expect(ymd(run('age-calculator', { born: '1995-06-15', on: '2026-06-15' }))).toBe('31 0 0');
    expect(ymd(run('age-calculator', { born: '1995-06-15', on: '2026-06-14' }))).toBe('30 11 30');
    expect(ymd(run('age-calculator', { born: '2004-02-29', on: '2025-03-01' }))).toBe('21 0 1');
  });
  it('refuses a birth date after the other date', () => {
    expect(run('age-calculator', { born: '2030-01-01', on: '2026-01-01' }).message?.tone).toBe('danger');
  });
});
