// Random passwords from the browser's secure random numbers (crypto.getRandomValues). Nothing is saved or sent.

export const CHARSETS = {
  upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  lower: 'abcdefghijklmnopqrstuvwxyz',
  digits: '0123456789',
  symbols: '!@#$%^&*()-_=+[]{};:,.?/~',
} as const;
export type CharClass = keyof typeof CHARSETS;

/** Characters that are easy to mix up when read aloud or typed from paper. */
const LOOK_ALIKE = /[O0oIl1]/g;

export function charsets(classes: CharClass[], clear: boolean): string[] {
  return classes.map((c) => (clear ? CHARSETS[c].replace(LOOK_ALIKE, '') : CHARSETS[c]));
}

/** A uniform random whole number from 0 to n - 1. Values that would favour some numbers are thrown away. */
export function randomBelow(n: number): number {
  const limit = Math.floor(0x1_0000_0000 / n) * n;
  const buf = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(buf);
    if (buf[0] < limit) return buf[0] % n;
  }
}

/**
 * A password of `length` characters with at least one character from every set (when it is long enough).
 * Passwords that miss a set are thrown away and made again, so every allowed password is equally likely.
 */
export function makePassword(length: number, sets: string[], pick: (n: number) => number = randomBelow): string {
  const all = sets.join('');
  if (!all) return '';
  const needAll = length >= sets.length;
  for (let tries = 0; tries < 10_000; tries++) {
    let s = '';
    for (let i = 0; i < length; i++) s += all[pick(all.length)];
    if (!needAll || sets.every((set) => [...s].some((ch) => set.includes(ch)))) return s;
  }
  return '';
}

/**
 * Bits of randomness in one password: log2 of how many passwords the settings allow.
 * When every set must appear, the passwords that miss a set are taken away (inclusion–exclusion).
 */
export function passwordBits(length: number, setSizes: number[]): number {
  const n = setSizes.reduce((a, b) => a + b, 0);
  if (!n || length < 1) return 0;
  let fraction = 1;
  if (length >= setSizes.length) {
    const k = setSizes.length;
    for (let mask = 1; mask < 1 << k; mask++) {
      let missing = 0;
      let count = 0;
      for (let i = 0; i < k; i++) if (mask & (1 << i)) { missing += setSizes[i]; count++; }
      fraction += (count % 2 ? -1 : 1) * ((n - missing) / n) ** length;
    }
  }
  return length * Math.log2(n) + Math.log2(Math.max(fraction, Number.MIN_VALUE));
}

export function strengthLabel(bits: number): { label: string; tone: 'danger' | 'warning' | 'success' } {
  if (bits < 45) return { label: 'Weak', tone: 'danger' };
  if (bits < 64) return { label: 'Fair', tone: 'warning' };
  if (bits < 80) return { label: 'Strong', tone: 'success' };
  return { label: 'Very strong', tone: 'success' };
}
