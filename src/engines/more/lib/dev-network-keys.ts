// The Keyboard Tester's layout: a US (ANSI) keyboard, by KeyboardEvent.code. Positions are in quarter-key units,
// so a 1.25-unit Ctrl key is 5 wide. Used by src/components/custom/more/keyboard-tester.tsx and unit tested.

export interface KeyCap { code: string; label: string; short?: string; x: number; y: number; w: number; h: number }
export interface KeyBlock { id: 'main' | 'nav' | 'pad'; name: string; cols: number; keys: KeyCap[] }

const U = 4; // one key = 4 quarter units

function row(y: number, start: number, keys: (string | [code: string, label: string, w?: number, short?: string])[]): KeyCap[] {
  let x = start;
  const out: KeyCap[] = [];
  for (const k of keys) {
    if (typeof k === 'string') {
      // Gaps are written as "+1" (quarter units).
      if (k.startsWith('+')) { x += Number(k.slice(1)); continue; }
      out.push({ code: k, label: k, x, y, w: U, h: 1 });
      x += U;
      continue;
    }
    const [code, label, w = 1, short] = k;
    out.push({ code, label, short, x, y, w: Math.round(w * U), h: 1 });
    x += Math.round(w * U);
  }
  return out;
}
const letters = (s: string) => s.split('').map((c) => [`Key${c}`, c] as [string, string]);
const digits = '1234567890'.split('').map((d) => [`Digit${d}`, d] as [string, string]);

const MAIN: KeyCap[] = [
  ...row(0, 0, [['Escape', 'Esc', 1.25], '+3', ...[1, 2, 3, 4].map((n) => [`F${n}`, `F${n}`] as [string, string]), '+2', ...[5, 6, 7, 8].map((n) => [`F${n}`, `F${n}`] as [string, string]), '+2', ...[9, 10, 11, 12].map((n) => [`F${n}`, `F${n}`] as [string, string])]),
  ...row(1, 0, [['Backquote', '`'], ...digits, ['Minus', '-'], ['Equal', '='], ['Backspace', 'Backspace', 2, '⌫']]),
  ...row(2, 0, [['Tab', 'Tab', 1.5, '⇥'], ...letters('QWERTYUIOP'), ['BracketLeft', '['], ['BracketRight', ']'], ['Backslash', '\\', 1.5]]),
  ...row(3, 0, [['CapsLock', 'Caps Lock', 1.75, 'Caps'], ...letters('ASDFGHJKL'), ['Semicolon', ';'], ['Quote', "'"], ['Enter', 'Enter', 2.25, '⏎']]),
  ...row(4, 0, [['ShiftLeft', 'Shift', 2.25, '⇧'], ...letters('ZXCVBNM'), ['Comma', ','], ['Period', '.'], ['Slash', '/'], ['ShiftRight', 'Shift', 2.75, '⇧']]),
  ...row(5, 0, [['ControlLeft', 'Ctrl', 1.25], ['MetaLeft', 'Meta', 1.25, '◆'], ['AltLeft', 'Alt', 1.25], ['Space', 'Space', 6.25, ' '], ['AltRight', 'Alt', 1.25], ['MetaRight', 'Meta', 1.25, '◆'], ['ContextMenu', 'Menu', 1.25, '☰'], ['ControlRight', 'Ctrl', 1.25]]),
].map((k) => (k.code.startsWith('Key') ? { ...k, label: k.label.toUpperCase() } : k));

const NAV: KeyCap[] = [
  ...row(0, 0, [['PrintScreen', 'PrtSc'], ['ScrollLock', 'ScrLk'], ['Pause', 'Pause']]),
  ...row(1, 0, [['Insert', 'Ins'], ['Home', 'Home'], ['PageUp', 'PgUp']]),
  ...row(2, 0, [['Delete', 'Del'], ['End', 'End'], ['PageDown', 'PgDn']]),
  ...row(4, U, [['ArrowUp', '↑']]),
  ...row(5, 0, [['ArrowLeft', '←'], ['ArrowDown', '↓'], ['ArrowRight', '→']]),
];

const PAD: KeyCap[] = [
  ...row(1, 0, [['NumLock', 'Num'], ['NumpadDivide', '/'], ['NumpadMultiply', '*'], ['NumpadSubtract', '-']]),
  ...row(2, 0, [['Numpad7', '7'], ['Numpad8', '8'], ['Numpad9', '9']]),
  { code: 'NumpadAdd', label: '+', x: 3 * U, y: 2, w: U, h: 2 },
  ...row(3, 0, [['Numpad4', '4'], ['Numpad5', '5'], ['Numpad6', '6']]),
  ...row(4, 0, [['Numpad1', '1'], ['Numpad2', '2'], ['Numpad3', '3']]),
  { code: 'NumpadEnter', label: 'Enter', short: '⏎', x: 3 * U, y: 4, w: U, h: 2 },
  ...row(5, 0, [['Numpad0', '0', 2], ['NumpadDecimal', '.']]),
];

export const LAYOUT: KeyBlock[] = [
  { id: 'main', name: 'Main keys', cols: 15 * U, keys: MAIN },
  { id: 'nav', name: 'Navigation keys', cols: 3 * U, keys: NAV },
  { id: 'pad', name: 'Number pad', cols: 4 * U, keys: PAD },
];
export const ALL_CODES = new Set(LAYOUT.flatMap((b) => b.keys.map((k) => k.code)));

const LOCATIONS = ['Standard', 'Left', 'Right', 'Number pad'];
export const locationName = (n: number) => LOCATIONS[n] ?? String(n);

/** event.key as people read it: " " is Space, "Unidentified" is explained. */
export function keyName(key: string): string {
  if (key === ' ') return 'Space';
  if (key === 'Unidentified') return 'Unidentified';
  if (key === 'Dead') return 'Dead (accent key)';
  return key;
}
