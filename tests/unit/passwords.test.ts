import { describe, expect, it } from 'vitest';
import { CHARSETS, charsets, makePassword, passwordBits, randomBelow, strengthLabel } from '@/engines/passwords';

describe('password generator', () => {
  it('picks uniform numbers in range', () => {
    const seen = new Array(7).fill(0);
    for (let i = 0; i < 7000; i++) seen[randomBelow(7)]++;
    expect(seen.every((c) => c > 800 && c < 1200)).toBe(true);
  });

  it('makes passwords of the right length with every chosen kind of character', () => {
    const sets = charsets(['upper', 'lower', 'digits', 'symbols'], false);
    for (let i = 0; i < 200; i++) {
      const p = makePassword(8, sets);
      expect(p).toHaveLength(8);
      for (const set of sets) expect([...p].some((ch) => set.includes(ch))).toBe(true);
      expect([...p].every((ch) => sets.join('').includes(ch))).toBe(true);
    }
  });

  it('leaves out look-alike characters when asked', () => {
    const sets = charsets(['upper', 'lower', 'digits'], true);
    expect(sets.join('')).not.toMatch(/[O0oIl1]/);
    for (let i = 0; i < 50; i++) expect(makePassword(32, sets)).not.toMatch(/[O0oIl1]/);
  });

  it('counts bits of randomness', () => {
    // One set: exactly length × log2(size).
    expect(passwordBits(10, [10])).toBeCloseTo(10 * Math.log2(10), 6);
    // All four sets, 20 characters: a little under 20 × log2(87), because every set must appear.
    const all = Object.values(CHARSETS).map((s) => s.length);
    const bits = passwordBits(20, all);
    expect(bits).toBeLessThan(20 * Math.log2(87));
    expect(bits).toBeGreaterThan(20 * Math.log2(87) - 1);
    // Brute force for a tiny case: length 2 over sets {a} and {b}: "ab" and "ba" only.
    expect(passwordBits(2, [1, 1])).toBeCloseTo(1, 6);
  });

  it('rates strength', () => {
    expect(strengthLabel(30).label).toBe('Weak');
    expect(strengthLabel(50).label).toBe('Fair');
    expect(strengthLabel(70).label).toBe('Strong');
    expect(strengthLabel(128).label).toBe('Very strong');
  });
});
