import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { buildScript, GUARD_MS, runToken } from '@/engines/more/lib/dev-playgrounds-bridge';
import { CodeBox, ConsoleView, SandboxFrame, entryText, statusText, useSandbox } from '@/engines/more/lib/dev-playgrounds-ui';
// Inlined, so these styles load only on the playground pages, not on every tool page.
import css from './dev-playgrounds.css?inline';

const EXAMPLES: { id: string; label: string; code: string }[] = [
  { id: 'values', label: 'Values and objects', code: `// console.log shows any value. Objects and arrays open up when selected.
const tool = { name: 'JavaScript Playground', private: true, tags: ['sandbox', 'console'] };

console.log('Hello from the sandbox');
console.log(tool);
console.log([1, 2, 3].map((n) => n * n));
console.log(new Map([['a', 1], ['b', 2]]), new Set(['x', 'y']));
console.table([
  { name: 'Ada', born: 1815 },
  { name: 'Grace', born: 1906 },
]);
console.warn('A warning looks like this');
` },
  { id: 'errors', label: 'Errors and line numbers', code: `function parsePrice(text) {
  const value = Number(text.replace('$', ''));
  if (Number.isNaN(value)) {
    throw new Error(\`Not a price: \${text}\`);
  }
  return value;
}

console.log(parsePrice('$12.50'));
console.log(parsePrice('twelve'));
` },
  { id: 'async', label: 'Promises and timers', code: `const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  console.log('Starting');
  await wait(500);
  console.log('Half a second later');
  const results = await Promise.all([1, 2, 3].map(async (n) => {
    await wait(n * 200);
    return n * 10;
  }));
  console.log('All done:', results);
}

main();
` },
  { id: 'classes', label: 'Classes and sorting', code: `class Task {
  constructor(title, due) {
    this.title = title;
    this.due = new Date(due);
  }
  get overdue() {
    return this.due < new Date('2026-12-10');
  }
}

const tasks = [
  new Task('Write report', '2026-12-20'),
  new Task('Pay invoice', '2026-12-01'),
  new Task('Book flights', '2026-12-15'),
];

tasks.sort((a, b) => a.due - b.due);
for (const task of tasks) {
  console.log(task.title, task.overdue ? '(overdue)' : '');
}
console.log(tasks[0]);
` },
  { id: 'ticks', label: 'A ticking timer', code: `// Press Stop to end it early.
let n = 0;
const id = setInterval(() => {
  n++;
  console.log(\`Tick \${n}\`);
  if (n === 10) clearInterval(id);
}, 300);
` },
  { id: 'loop', label: 'A loop that never ends', code: `// This loop never ends. After ${GUARD_MS / 1000} seconds the guard stops it,
// so this tab stays usable.
let i = 0;
while (true) {
  i++;
}
` },
  { id: 'network', label: 'Network requests are blocked', code: `// Code here cannot reach other sites. The request is refused
// before it leaves your device.
fetch('https://example.com/data.json')
  .then((r) => console.log('Status', r.status))
  .catch((e) => console.error('Request failed:', e.message));
` },
];

/** A JavaScript box and a console. The code runs in a hidden sandboxed frame; Stop removes the frame. */
export default function JavascriptPlayground({ slug, name }: { slug: string; name: string }) {
  const [code, setCode] = useState(EXAMPLES[0].code);
  const [example, setExample] = useState(EXAMPLES[0].id);
  const [undo, setUndo] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const sb = useSandbox(slug);
  const consoleRef = useRef<HTMLElement>(null);

  const run = useCallback(() => {
    const token = runToken();
    sb.run(buildScript(code, token, GUARD_MS), token);
    // On narrow screens the console sits below the code: bring it into view so the output is seen.
    const el = consoleRef.current;
    if (el && el.getBoundingClientRect().top > window.innerHeight - 120) {
      el.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    }
  }, [code, sb.run]); // eslint-disable-line react-hooks/exhaustive-deps

  // Ctrl+Enter runs from anywhere on the page (the code box handles it itself while it has focus).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      // Other boxes (the site search, say) keep Ctrl+Enter for themselves.
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !e.defaultPrevented) { e.preventDefault(); run(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [run]);

  const pick = (id: string) => {
    const ex = EXAMPLES.find((x) => x.id === id);
    if (!ex) return;
    setExample(id);
    if (ex.code === code) return;
    setUndo(code);
    setCode(ex.code);
  };
  const busy = sb.status === 'running' || sb.status === 'waiting';
  const errors = useMemo(() => sb.entries.filter((e) => e.level === 'error').length, [sb.entries]);
  const copyConsole = async () => {
    try { await navigator.clipboard.writeText(sb.entries.map(entryText).join('\n')); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* clipboard blocked */ }
  };

  return (
    <div className="dp dp--js" role="region" aria-label={name}>
      <style>{css}</style>
      <div className="dp-bar" role="toolbar" aria-label="Playground controls">
        <Button variant="primary" icon="play" onClick={run} aria-keyshortcuts="Control+Enter">Run</Button>
        <Button variant="secondary" icon="x" onClick={sb.stop} disabled={!busy}>Stop</Button>
        <span className="dp-select">
          <label className="dp-select__label" htmlFor="jp-example">Example</label>
          <select id="jp-example" className="select" value={example} onChange={(e) => pick(e.target.value)}>
            {EXAMPLES.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
          </select>
        </span>
        <span className="dp-bar__end">
          {undo !== null ? <Button variant="ghost" size="sm" icon="undo" onClick={() => { setCode(undo); setUndo(null); }}>Undo</Button> : null}
        </span>
      </div>

      <div className="dp-work dp-work--js">
        <CodeBox id="jp-code" label="JavaScript" value={code} onChange={(v) => { setUndo(null); setCode(v); }} onRun={run} describedBy="jp-keys" className="dp-code--tall" placeholder="console.log('Hello');" />
        <section className="dp-console dp-console--tall" aria-labelledby="jp-console-title" ref={consoleRef}>
          <div className="dp-pane-head">
            <h2 className="dp-pane-title" id="jp-console-title">Console{errors ? <span className="dp-badge dp-badge--bad">{errors} {errors === 1 ? 'error' : 'errors'}</span> : null}</h2>
            <span className="dp-pane-actions">
              <Button variant="ghost" size="sm" icon={copied ? 'check' : 'copy'} disabled={!sb.entries.length} onClick={copyConsole}>{copied ? 'Copied' : 'Copy'}</Button>
              <Button variant="ghost" size="sm" icon="trash" disabled={!sb.entries.length} onClick={sb.clear}>Clear</Button>
            </span>
          </div>
          <p className={['dp-status', 'dp-status--line', sb.status === 'guarded' ? 'dp-status--bad' : ''].join(' ')} role="status">
            {statusText(sb.status, sb.ms, sb.timers)}
          </p>
          <ConsoleView entries={sb.entries} trimmed={sb.trimmed} empty="Press Run. Whatever your code logs appears here." />
          <SandboxFrame doc={sb.doc} frame={sb.frame} title="Sandbox that runs your code" className="dp-hidden-frame" hidden />
        </section>
      </div>

      <p className="dp-help" id="jp-keys">Ctrl+Enter runs. Tab indents and Shift+Tab outdents. To leave the code box with the keyboard, press Esc, then Tab.</p>
      <p className="dp-note">
        <Icon name="shield" size={16} />
        <span>
          Your code runs in a sandbox in this tab, away from this page and its data. This page’s security rules apply inside it, so it cannot reach other sites, and eval and storage such as localStorage are off.
          {' '}Code that keeps the page busy for over {GUARD_MS / 1000} seconds is stopped. Nothing is saved: your code is gone when you leave.
        </span>
      </p>
    </div>
  );
}
