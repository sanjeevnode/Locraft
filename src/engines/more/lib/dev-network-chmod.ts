import { clip } from './dev-network';

// Unix file permissions for the chmod Calculator: 12 bits (setuid, setgid, sticky, then read, write and execute
// for owner, group and others) to and from octal, ls -l style and chmod's symbolic modes. Pure functions.

export const BITS = {
  suid: 0o4000, sgid: 0o2000, sticky: 0o1000,
  ur: 0o400, uw: 0o200, ux: 0o100,
  gr: 0o040, gw: 0o020, gx: 0o010,
  or: 0o004, ow: 0o002, ox: 0o001,
} as const;
export type Bit = keyof typeof BITS;
export const BIT_NAMES = Object.keys(BITS) as Bit[];

export const toOctal = (mode: number) => mode.toString(8).padStart(3, '0').replace(/^0(?=\d{3})/, '');

/** "rwxr-xr-x", with s, S, t and T for the special bits. */
export function toSymbolic(mode: number): string {
  const tri = (r: number, w: number, x: number, special: number, on: string) => `${mode & r ? 'r' : '-'}${mode & w ? 'w' : '-'}${mode & special ? (mode & x ? on : on.toUpperCase()) : mode & x ? 'x' : '-'}`;
  return tri(0o400, 0o200, 0o100, 0o4000, 's') + tri(0o40, 0o20, 0o10, 0o2000, 's') + tri(0o4, 0o2, 0o1, 0o1000, 't');
}

/** chmod's own symbolic form: "u=rwx,g=rx,o=rx" (with s and t when set). */
export function toChmodSymbolic(mode: number): string {
  const part = (who: string, shift: number, special: number, sp: string) => {
    let p = '';
    if (mode & (4 << shift)) p += 'r';
    if (mode & (2 << shift)) p += 'w';
    if (mode & (1 << shift)) p += 'x';
    if (mode & special) p += sp;
    return `${who}=${p}`;
  };
  return [part('u', 6, 0o4000, 's'), part('g', 3, 0o2000, 's'), part('o', 0, 0o1000, 't')].join(',');
}

export const words = (mode: number, shift: number) => {
  const w = [mode & (4 << shift) ? 'read' : '', mode & (2 << shift) ? 'write' : '', mode & (1 << shift) ? 'execute' : ''].filter(Boolean);
  return w.length ? w.join(', ') : 'nothing';
};

/** `type` is the file-type letter of an ls -l string (d, l…); `note` says how a short form was read. */
export type ModeRead = { mode: number; how: string; relative: boolean; type?: string; note?: string } | { error: string };

/**
 * Reads a mode: octal (755, 0644, 4755), ls -l style (rwxr-xr-x or -rwxr-xr-x), or chmod symbolic clauses
 * (u=rwx,g=rx,o=r, a+x, go-w). + and − start from `base`, as chmod does from the file's current mode.
 */
export function readMode(input: string, base = 0): ModeRead {
  const t = input.trim();
  if (!t) return { error: 'Enter a mode, such as 755, rwxr-xr-x or u=rwx,g=rx,o=rx.' };
  if (/^\d+$/.test(t)) {
    if (/[89]/.test(t)) return { error: `"${clip(t)}" is not octal: each digit must be from 0 to 7.` };
    const digits = t.replace(/^0+(?=\d{3})/, '');
    if (digits.length > 4) return { error: `"${clip(t)}" has too many digits. Use 3 digits (755), or 4 with the special bits first (4755).` };
    // chmod treats missing digits as leading zeros: 7 is 007, 44 is 044.
    if (digits.length < 3) return { mode: parseInt(digits, 8), how: 'octal', relative: false, note: `chmod reads ${t} as ${digits.padStart(3, '0')}: missing digits count as leading zeros, so the owner and group come first.` };
    return { mode: parseInt(digits, 8), how: 'octal', relative: false };
  }
  const ls = /^([-dlcbpsD]?)([r-][w-][xsS-][r-][w-][xsS-][r-][w-][xtT-])[.+@]?$/.exec(t);
  if (ls) {
    const s = ls[2];
    let m = 0;
    const set = (i: number, bit: number) => { if (s[i] !== '-') m |= bit; };
    set(0, 0o400); set(1, 0o200); set(3, 0o40); set(4, 0o20); set(6, 0o4); set(7, 0o2);
    if (s[2] === 'x' || s[2] === 's') m |= 0o100;
    if (s[2] === 's' || s[2] === 'S') m |= 0o4000;
    if (s[5] === 'x' || s[5] === 's') m |= 0o10;
    if (s[5] === 's' || s[5] === 'S') m |= 0o2000;
    if (s[8] === 'x' || s[8] === 't') m |= 0o1;
    if (s[8] === 't' || s[8] === 'T') m |= 0o1000;
    return { mode: m, how: 'symbolic', relative: false, type: ls[1] || undefined };
  }
  if (/^[rwxstST-]{9,10}$/.test(t)) return { error: `"${clip(t)}" is not a valid permission string. It needs r, w and x (or -) in that order for owner, group and others, like rwxr-xr-x.` };
  // chmod clauses: [ugoa]* then one or more of [+-=][rwxXst]* (or [+-=][ugo]), separated by commas: u+x-w,go=r.
  let mode = base, relative = false;
  for (const clause of t.split(',')) {
    const c = /^([ugoa]*)((?:[-+=](?:[rwxXst]*|[ugo]))+)$/.exec(clause.trim());
    if (!c) return { error: `"${clip(clause)}" is not a chmod clause. Write who (u, g, o or a), then +, - or =, then the permissions, such as u+x or go=r.` };
    const all = c[1] === '' || c[1].includes('a');
    const who = all ? 'ugo' : c[1];
    for (const action of c[2].match(/[-+=](?:[ugo](?![rwxXst])|[rwxXst]*)/g) ?? []) {
      const op = action[0];
      let perms = action.slice(1);
      // Copying another class's bits: g=u.
      if (/^[ugo]$/.test(perms)) {
        const bits = (mode >> { u: 6, g: 3, o: 0 }[perms as 'u' | 'g' | 'o']) & 7;
        perms = `${bits & 4 ? 'r' : ''}${bits & 2 ? 'w' : ''}${bits & 1 ? 'x' : ''}`;
      }
      let add = 0, clear = 0;
      for (const w of who) {
        const sh = { u: 6, g: 3, o: 0 }[w as 'u' | 'g' | 'o'];
        clear |= (7 << sh) | (w === 'u' ? 0o4000 : w === 'g' ? 0o2000 : 0o1000);
        for (const p of perms) {
          if (p === 'r') add |= 4 << sh;
          if (p === 'w') add |= 2 << sh;
          if (p === 'x' || (p === 'X' && mode & 0o111)) add |= 1 << sh;
          if (p === 's' && w === 'u') add |= 0o4000;
          if (p === 's' && w === 'g') add |= 0o2000;
          if (p === 't' && (w === 'o' || all)) add |= 0o1000;
        }
      }
      if (op === '+') { mode |= add; relative = true; }
      else if (op === '-') { mode &= ~add; relative = true; }
      else mode = (mode & ~clear) | add;
    }
  }
  return { mode: mode & 0o7777, how: 'clauses', relative };
}

export function bitsOf(mode: number): Record<Bit, boolean> {
  return Object.fromEntries(BIT_NAMES.map((b) => [b, (mode & BITS[b]) !== 0])) as Record<Bit, boolean>;
}
export function modeOf(on: Partial<Record<Bit, unknown>>): number {
  return BIT_NAMES.reduce((m, b) => (on[b] ? m | BITS[b] : m), 0);
}
