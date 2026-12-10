import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { recordUse } from '@/lib/history';
import { CalcError, evaluate, formatResult, plainNumber, type Angle } from '@/engines/more/lib/everyday-math-expr';
// Inlined, so these styles load only on this page, not on every tool page.
import css from './scientific-calculator.css?inline';

type Action = 'eval' | 'clear' | 'back' | 'mc' | 'mr' | 'm+' | 'm-';
interface Key { label: string; name: string; insert?: string; action?: Action; kind?: 'fn' | 'num' | 'op' | 'eq' | 'mem' }

// The keypad. `name` is what a screen reader says; `insert` is what goes into the expression.
const FN_KEYS: Key[] = [
  { label: 'sin', name: 'sine', insert: 'sin(' },
  { label: 'cos', name: 'cosine', insert: 'cos(' },
  { label: 'tan', name: 'tangent', insert: 'tan(' },
  { label: 'ln', name: 'natural logarithm', insert: 'ln(' },
  { label: 'log', name: 'logarithm base 10', insert: 'log(' },
  { label: 'sin⁻¹', name: 'inverse sine', insert: 'sin⁻¹(' },
  { label: 'cos⁻¹', name: 'inverse cosine', insert: 'cos⁻¹(' },
  { label: 'tan⁻¹', name: 'inverse tangent', insert: 'tan⁻¹(' },
  { label: 'eˣ', name: 'e to the power', insert: 'e^(' },
  { label: '10ˣ', name: '10 to the power', insert: '10^(' },
  { label: 'x²', name: 'square', insert: '²' },
  { label: 'xʸ', name: 'power', insert: '^' },
  { label: '√', name: 'square root', insert: '√(' },
  { label: '1/x', name: 'reciprocal', insert: '⁻¹' },
  { label: 'n!', name: 'factorial', insert: '!' },
  { label: 'π', name: 'pi', insert: 'π' },
  { label: 'e', name: 'e, Euler’s number', insert: 'e' },
  { label: 'nCr', name: 'combinations, n C r', insert: ' nCr ' },
  { label: 'nPr', name: 'permutations, n P r', insert: ' nPr ' },
  { label: '%', name: 'percent', insert: '%' },
  { label: '(', name: 'open bracket', insert: '(' },
  { label: ')', name: 'close bracket', insert: ')' },
  { label: 'Ans', name: 'previous answer', insert: 'Ans' },
  { label: '⌫', name: 'delete', action: 'back' },
  { label: 'AC', name: 'clear all', action: 'clear' },
];
const MEM_KEYS: Key[] = [
  { label: 'MC', name: 'memory clear', action: 'mc', kind: 'mem' },
  { label: 'MR', name: 'memory recall', action: 'mr', kind: 'mem' },
  { label: 'M+', name: 'memory add', action: 'm+', kind: 'mem' },
  { label: 'M−', name: 'memory subtract', action: 'm-', kind: 'mem' },
];
const NUM_KEYS: Key[] = [
  ...['7', '8', '9'].map((d) => ({ label: d, name: d, insert: d, kind: 'num' as const })),
  { label: '÷', name: 'divide', insert: '÷', kind: 'op' },
  ...['4', '5', '6'].map((d) => ({ label: d, name: d, insert: d, kind: 'num' as const })),
  { label: '×', name: 'multiply', insert: '×', kind: 'op' },
  ...['1', '2', '3'].map((d) => ({ label: d, name: d, insert: d, kind: 'num' as const })),
  { label: '−', name: 'minus', insert: '−', kind: 'op' },
  { label: '0', name: '0', insert: '0', kind: 'num' },
  { label: '.', name: 'decimal point', insert: '.', kind: 'num' },
  { label: '=', name: 'equals', action: 'eval', kind: 'eq' },
  { label: '+', name: 'plus', insert: '+', kind: 'op' },
];

// After "=", these carry on from the answer (Ans × 2); anything else starts a new calculation.
const CONTINUES = /^(?:[+\-−*×/÷^²³!%]|⁻¹| n[CP]r )/;
// Keys typed anywhere on the page (when no other box has focus) go into the calculator.
const TYPABLE = /^[0-9.+\-*/^()!%,a-zA-Zπ×÷−²³√]$/;
// Delete a whole name or function at once: "sin⁻¹(", "Ans", " nCr ".
const WHOLE = /(?:(?:sin|cos|tan)⁻¹\(|[a-z]+\(|Ans| n[CP]r |⁻¹)$/;

interface Entry { expr: string; value: number }

export default function ScientificCalculator({ slug, name }: { slug: string; name: string }) {
  const [expr, setExpr] = useState('');
  const [angle, setAngle] = useState<Angle>('deg');
  const [ans, setAns] = useState(0);
  const [done, setDone] = useState(false); // true right after "=": the display shows the answer
  const [error, setError] = useState('');
  const [memory, setMemory] = useState(0);
  const [history, setHistory] = useState<Entry[]>([]);
  const [touch, setTouch] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const caret = useRef<number | null>(null);
  const pendingCaret = useRef<number | null>(null);
  const recorded = useRef(false);

  // On touch screens the keypad is the keyboard, so the phone's own keyboard stays closed.
  useEffect(() => { setTouch(window.matchMedia('(pointer: coarse)').matches); }, []);

  useLayoutEffect(() => {
    const el = inputRef.current, p = pendingCaret.current;
    if (el && p !== null && document.activeElement === el) el.setSelectionRange(p, p);
    pendingCaret.current = null;
  }, [expr]);

  const preview = useMemo(() => {
    if (done || !expr.trim()) return null;
    try {
      const v = evaluate(expr, { angle, ans });
      const shown = formatResult(v);
      // A plain number needs no preview of itself.
      return shown.replace(/,/g, '') === expr.trim() ? null : shown;
    } catch { return null; }
  }, [expr, angle, ans, done]);

  const setText = (next: string, at: number) => {
    setExpr(next);
    caret.current = at;
    pendingCaret.current = at;
  };

  const insert = (text: string) => {
    setError('');
    let base = expr, pos = caret.current ?? expr.length;
    if (done) {
      if (CONTINUES.test(text)) { base = 'Ans'; pos = 3; } else { base = ''; pos = 0; }
      setDone(false);
    }
    pos = Math.min(pos, base.length);
    setText(base.slice(0, pos) + text + base.slice(pos), pos + text.length);
  };

  const back = () => {
    setError('');
    if (done) { setDone(false); setText('', 0); return; }
    const pos = caret.current ?? expr.length;
    const before = expr.slice(0, pos);
    const cut = before.match(WHOLE)?.[0].length ?? (before ? 1 : 0);
    setText(before.slice(0, before.length - cut) + expr.slice(pos), pos - cut);
  };

  const clear = () => { setError(''); setDone(false); setText('', 0); };

  /** The value of what is on screen, for the memory keys: the expression, or the last answer. */
  const current = (): number | null => {
    if (done || !expr.trim()) return ans;
    try { return evaluate(expr, { angle, ans }); } catch (e) { setError(e instanceof CalcError ? e.message : 'This cannot be worked out'); return null; }
  };

  const run = () => {
    const src = expr.trim();
    if (!src || done) return;
    try {
      const v = evaluate(src, { angle, ans });
      setAns(v);
      setDone(true);
      setError('');
      setHistory((h) => [{ expr: src, value: v }, ...h].slice(0, 50));
      if (!recorded.current) { recorded.current = true; recordUse(slug, 0); }
    } catch (e) {
      setError(e instanceof CalcError ? e.message : 'This cannot be worked out');
    }
  };

  const press = (k: Key) => {
    if (k.insert !== undefined) return insert(k.insert);
    switch (k.action) {
      case 'eval': return run();
      case 'clear': return clear();
      case 'back': return back();
      case 'mc': return setMemory(0);
      case 'mr': return insert(plainNumber(memory));
      case 'm+': case 'm-': {
        const v = current();
        if (v !== null) setMemory((m) => (k.action === 'm+' ? m + v : m - v));
        return;
      }
      default: return undefined;
    }
  };

  // Typing works anywhere on the page while nothing else has focus, and on the keypad itself.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
      const t = e.target as HTMLElement;
      const inside = rootRef.current?.contains(t);
      if (t === inputRef.current || (!inside && t !== document.body)) return;
      const onButton = t.tagName === 'BUTTON';
      const handled = () => { e.preventDefault(); e.stopPropagation(); };
      if (e.key === 'Enter' || e.key === '=') { if (onButton && e.key === 'Enter') return; handled(); run(); return; }
      if (e.key === 'Escape') { handled(); clear(); return; }
      if (e.key === 'Backspace') { handled(); back(); return; }
      if (TYPABLE.test(e.key)) { handled(); insert(e.key); }
    };
    // Capture, so "/" divides here instead of jumping to the site search.
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  // A plain function, not a component: the buttons keep their identity (and focus) between renders.
  const keyButton = (k: Key) => (
    <button
      key={k.label}
      type="button"
      className={['sci__key', k.kind ? `sci__key--${k.kind}` : ''].join(' ')}
      aria-label={k.name === k.label ? undefined : k.name}
      // A mouse or finger press keeps the typing caret where it was.
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => press(k)}
    >
      {k.label}
    </button>
  );

  const result = done ? formatResult(ans) : '';

  return (
    <div className="sci" ref={rootRef} aria-label={name} role="region">
      <style>{css}</style>
      <div className="sci__main">
        <div className="sci__bar">
          <div className="seg sci__angle" role="radiogroup" aria-label="Angle unit">
            {(['deg', 'rad'] as const).map((a) => (
              <button key={a} type="button" role="radio" aria-checked={angle === a} className={angle === a ? 'on' : undefined} onClick={() => { setAngle(a); if (done) setDone(false); }}>
                {a === 'deg' ? 'Degrees' : 'Radians'}
              </button>
            ))}
          </div>
          <span className="sci__memory" aria-live="polite">{memory !== 0 ? <>Memory <b>{formatResult(memory)}</b></> : null}</span>
        </div>

        <div className={['sci__display', error ? 'sci__display--error' : ''].join(' ')}>
          <label className="lc-sr" htmlFor="sci-expr">Calculation</label>
          <input
            id="sci-expr" ref={inputRef} className="sci__expr" type="text" value={expr}
            inputMode={touch ? 'none' : 'text'} autoComplete="off" autoCapitalize="off" spellCheck={false}
            placeholder="0"
            aria-describedby="sci-help"
            onChange={(e) => { setError(''); setDone(false); setExpr(e.target.value); caret.current = e.target.selectionStart; }}
            onSelect={(e) => { caret.current = e.currentTarget.selectionStart; }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === '=') { e.preventDefault(); run(); return; }
              if (e.key === 'Escape') { e.preventDefault(); clear(); return; }
              // Right after "=", typing an operator carries on from the answer.
              if (done && e.key.length === 1 && !e.ctrlKey && !e.metaKey) { e.preventDefault(); insert(e.key); }
            }}
          />
          <div className="sci__answer">
            <output className="sci__result" htmlFor="sci-expr" aria-live="polite">
              {done ? <><span className="lc-sr">equals </span>{result}</> : null}
            </output>
            {!done && preview ? <span className="sci__preview" aria-hidden="true">= {preview}</span> : null}
          </div>
          {error ? <p className="sci__error" role="alert"><Icon name="alert" size={16} />{error}</p> : null}
        </div>

        <div className="sci__pad">
          <div className="sci__keys" role="group" aria-label="Functions">
            {FN_KEYS.map(keyButton)}
          </div>
          <div className="sci__side">
            <div className="sci__keys sci__keys--mem" role="group" aria-label="Memory">
              {MEM_KEYS.map(keyButton)}
            </div>
            <div className="sci__keys sci__keys--num" role="group" aria-label="Numbers and operations">
              {NUM_KEYS.map(keyButton)}
            </div>
          </div>
        </div>
        <p className="sci__help" id="sci-help">
          You can type too: Enter works it out and Esc clears. 50% is 0.5, and 200{'\u00a0'}+{'\u00a0'}10% adds 10% of 200. A number next to a bracket, π or e multiplies, so 2π is 2{'\u00a0'}×{'\u00a0'}π. The letter e is always Euler’s number, 2.718…, so write powers of ten as 3×10^5.
        </p>
      </div>

      <section className="sci__history" aria-labelledby="sci-history-title">
        <div className="sci__history-head">
          <h2 className="sci__history-title" id="sci-history-title">History</h2>
          {history.length ? <Button size="sm" variant="ghost" icon="trash" onClick={() => setHistory([])}>Clear</Button> : null}
        </div>
        {history.length ? (
          <ol className="sci__list">
            {history.map((h, i) => (
              <li key={`${history.length - i}`}>
                <button type="button" className="sci__entry" onClick={() => { setError(''); setDone(false); setText(h.expr, h.expr.length); }} aria-label={`${h.expr} equals ${formatResult(h.value)}. Use this calculation again`}>
                  <span className="sci__entry-expr">{h.expr}</span>
                  <span className="sci__entry-value">= {formatResult(h.value)}</span>
                </button>
              </li>
            ))}
          </ol>
        ) : (
          <p className="sci__empty">Your calculations appear here. Select one to use it again. Nothing is saved after you leave the page.</p>
        )}
      </section>
    </div>
  );
}
