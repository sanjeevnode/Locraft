// Small interface pieces shared by the everyday-time timers: a number box, a switch row and a pause icon.
// Written with createElement because batch helpers live in .ts files; the timers themselves are .tsx.
import { createElement as h, useEffect, useId, useState, type ChangeEvent, type KeyboardEvent, type ReactNode } from 'react';

/**
 * A whole-number box that lets people type freely and passes on only numbers in range.
 * The box is pulled back into range when it loses focus; arrow keys step by one.
 */
export function NumberBox(p: { label: string; value: number; min: number; max: number; onChange: (n: number) => void; disabled?: boolean; suffix?: string }): ReactNode {
  const id = useId();
  const [text, setText] = useState(String(p.value));
  useEffect(() => { if (Number(text) !== p.value || text === '') setText(String(p.value)); }, [p.value]); // eslint-disable-line react-hooks/exhaustive-deps
  const clamp = (n: number) => Math.min(p.max, Math.max(p.min, n));
  return h('div', { className: 'field et-numfield' },
    h('label', { className: 'field__label', htmlFor: id }, p.label),
    h('div', { className: 'number' },
      h('input', {
        id, type: 'text', inputMode: 'numeric', autoComplete: 'off', spellCheck: false, value: text, disabled: p.disabled,
        'aria-describedby': p.suffix ? `${id}-unit` : undefined,
        onChange: (e: ChangeEvent<HTMLInputElement>) => {
          const t = e.target.value.replace(/[^\d]/g, '').slice(0, 6);
          setText(t);
          const n = Number(t);
          if (t !== '' && n >= p.min && n <= p.max) p.onChange(n);
        },
        onBlur: () => { const n = clamp(text === '' ? p.value : Number(text)); setText(String(n)); if (n !== p.value) p.onChange(n); },
        onKeyDown: (e: KeyboardEvent<HTMLInputElement>) => {
          if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
          e.preventDefault();
          const n = clamp((Number(text) || 0) + (e.key === 'ArrowUp' ? 1 : -1));
          setText(String(n)); p.onChange(n);
        },
      }),
      p.suffix ? h('span', { id: `${id}-unit` }, p.suffix) : null,
    ),
  );
}

/** A labelled on/off switch, styled like the other Locraft settings. */
export function SwitchRow(p: { label: string; on: boolean; onChange: (on: boolean) => void; hint?: string }): ReactNode {
  const id = useId();
  return h('div', { className: 'et-switch' },
    h('span', { className: 'et-switch__text' },
      h('span', { className: 'field__label', id }, p.label),
      p.hint ? h('span', { className: 'et-switch__hint' }, p.hint) : null,
    ),
    h('button', { type: 'button', role: 'switch', 'aria-checked': p.on, 'aria-labelledby': id, className: 'switch', onClick: () => p.onChange(!p.on) }),
  );
}

const svg = (size: number, ...children: ReactNode[]) => h('svg', {
  className: 'lc-icon', width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.75,
  strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, focusable: false,
}, ...children);

/** A plain triangle, the partner of the pause bars. */
export const playIcon = (size = 20) => svg(size, h('path', { key: 'a', d: 'M7 4.5v15l12-7.5z' }));
/** Two bars, drawn like the icons in src/components/ui/Icon.tsx. */
export const pauseIcon = (size = 20) => svg(size, h('path', { key: 'a', d: 'M9 5v14' }), h('path', { key: 'b', d: 'M15 5v14' }));
/** A flag, for laps. */
export const lapIcon = (size = 20) => svg(size, h('path', { key: 'a', d: 'M5 21V4' }), h('path', { key: 'b', d: 'M5 4h11l-2 4 2 4H5' }));
/** Skip to the next phase. */
export const skipIcon = (size = 20) => svg(size, h('path', { key: 'a', d: 'm6 5 9 7-9 7z' }), h('path', { key: 'b', d: 'M18 5v14' }));
