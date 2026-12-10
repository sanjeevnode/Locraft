import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { downloadBlob } from '@/lib/download';
import { buildPage, exportPage, GUARD_MS, runToken } from '@/engines/more/lib/dev-playgrounds-bridge';
import { CodeBox, ConsoleView, SandboxFrame, entryText, useSandbox } from '@/engines/more/lib/dev-playgrounds-ui';
// Inlined, so these styles load only on the playground pages, not on every tool page.
import css from './dev-playgrounds.css?inline';

interface Code { html: string; css: string; js: string }

const STARTER: Code = {
  html: `<main class="card">
  <h1>Hello, playground</h1>
  <p>Edit the HTML, CSS and JavaScript. The preview updates as you type.</p>
  <button id="count" type="button">Clicked 0 times</button>
</main>
`,
  css: `body {
  margin: 0;
  min-height: 100vh;
  display: grid;
  place-items: center;
  font-family: system-ui, sans-serif;
  background: #f4f2ee;
  color: #28282e;
}

.card {
  max-width: 320px;
  padding: 24px;
  border-radius: 12px;
  background: #ffffff;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.08);
}

button {
  padding: 8px 16px;
  border: 0;
  border-radius: 8px;
  background: #6b5b8c;
  color: #ffffff;
  font: inherit;
  cursor: pointer;
}
`,
  js: `const button = document.getElementById('count');
let clicks = 0;

button.addEventListener('click', () => {
  clicks++;
  button.textContent = \`Clicked \${clicks} \${clicks === 1 ? 'time' : 'times'}\`;
  console.log('Clicks so far:', clicks);
});
`,
};

/** The pause after typing before the preview updates: a little longer for very big pages, so typing stays smooth. */
const autoDelay = (c: { html: string; css: string; js: string }) => Math.min(2000, 600 + (c.html.length + c.css.length + c.js.length) / 5000);

/** HTML, CSS and JavaScript boxes with a live preview in a sandbox, and the preview's console below it. */
export default function HtmlPlayground({ slug, name }: { slug: string; name: string }) {
  const [code, setCode] = useState<Code>(STARTER);
  const [auto, setAuto] = useState(true);
  const [layout, setLayout] = useState<'side' | 'stacked'>('side');
  const [ran, setRan] = useState<Code | null>(null);
  const [undo, setUndo] = useState<Code | null>(null);
  const [copied, setCopied] = useState(false);
  const sb = useSandbox(slug);
  const touched = useRef(false);

  const run = useCallback((what: Code = code, counted = true) => {
    const token = runToken();
    sb.run(buildPage(what, token, GUARD_MS), token, counted);
    setRan(what);
  }, [code, sb.run]); // eslint-disable-line react-hooks/exhaustive-deps

  // The example runs once at the start; after that, changes run after a short pause when auto-run is on.
  useEffect(() => { run(STARTER, false); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!auto || !touched.current || ran === code) return;
    const t = setTimeout(() => run(code), autoDelay(code));
    return () => clearTimeout(t);
  }, [code, auto]); // eslint-disable-line react-hooks/exhaustive-deps

  const edit = (part: keyof Code) => (v: string) => { touched.current = true; setUndo(null); setCode((c) => ({ ...c, [part]: v })); };
  const stale = ran !== null && (ran.html !== code.html || ran.css !== code.css || ran.js !== code.js);
  const errors = useMemo(() => sb.entries.filter((e) => e.level === 'error').length, [sb.entries]);

  const startOver = () => {
    setUndo(code);
    setCode(STARTER);
    touched.current = true;
    run(STARTER);
  };
  const download = () => downloadBlob(new Blob([exportPage(code, 'Playground')], { type: 'text/html;charset=utf-8' }), 'playground.html');
  const copyConsole = async () => {
    try { await navigator.clipboard.writeText(sb.entries.map(entryText).join('\n')); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* clipboard blocked */ }
  };

  const status = stale ? (auto ? 'Updating…' : 'Changes not run yet. Press Run.')
    : sb.status === 'guarded' ? 'Stopped: the code ran too long without a break.'
    : sb.status === 'stopped' ? 'Stopped.'
    : sb.status === 'running' ? 'Running…' : 'Up to date';

  return (
    <div className={`dp dp--html dp--${layout}`} role="region" aria-label={name}>
      <style>{css}</style>
      <div className="dp-bar" role="toolbar" aria-label="Playground controls">
        <Button variant="primary" icon="play" onClick={() => { touched.current = true; run(); }} aria-keyshortcuts="Control+Enter">Run</Button>
        <span className="dp-switch">
          <span className="dp-switch__label" id="hp-auto">Auto-run</span>
          <button type="button" role="switch" aria-checked={auto} aria-labelledby="hp-auto" className="switch" onClick={() => setAuto((a) => !a)} />
        </span>
        <div className="seg dp-bar__layout" role="radiogroup" aria-label="Layout">
          {(['side', 'stacked'] as const).map((l) => (
            <button key={l} type="button" role="radio" aria-checked={layout === l} tabIndex={layout === l ? 0 : -1} className={layout === l ? 'on' : undefined}
              onClick={() => setLayout(l)}
              onKeyDown={(e) => { if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) { e.preventDefault(); const next = l === 'side' ? 'stacked' : 'side'; setLayout(next); (e.currentTarget.parentElement?.querySelector(`[data-l="${next}"]`) as HTMLElement | null)?.focus(); } }}
              data-l={l}>
              {l === 'side' ? 'Side by side' : 'Stacked'}
            </button>
          ))}
        </div>
        <span className="dp-bar__end">
          {undo ? <Button variant="ghost" size="sm" icon="undo" onClick={() => { setCode(undo); setUndo(null); run(undo); }}>Undo</Button> : null}
          <Button variant="ghost" size="sm" icon="refresh" onClick={startOver}>Start over</Button>
          <Button variant="secondary" size="sm" icon="download" onClick={download}>Download</Button>
        </span>
      </div>

      <div className="dp-work">
        <div className="dp-editors">
          <CodeBox id="hp-html" label="HTML" value={code.html} onChange={edit('html')} onRun={() => run()} describedBy="hp-keys" placeholder="<h1>Hello</h1>" />
          <CodeBox id="hp-css" label="CSS" value={code.css} onChange={edit('css')} onRun={() => run()} describedBy="hp-keys" placeholder="h1 { color: rebeccapurple; }" />
          <CodeBox id="hp-js" label="JavaScript" value={code.js} onChange={edit('js')} onRun={() => run()} describedBy="hp-keys" placeholder="console.log('Hello');" />
        </div>
        <div className="dp-output">
          <section className="dp-preview" aria-labelledby="hp-preview-title">
            <div className="dp-pane-head">
              <h2 className="dp-pane-title" id="hp-preview-title">Preview</h2>
              <span className={['dp-status', sb.status === 'guarded' ? 'dp-status--bad' : ''].join(' ')} role="status">{status}</span>
            </div>
            <div className="dp-preview__frame">
              <SandboxFrame doc={sb.doc} frame={sb.frame} title="Preview of your page" />
              {!sb.doc ? <p className="dp-preview__empty">{sb.status === 'stopped' || sb.status === 'guarded' ? 'The preview was stopped. Press Run to start it again.' : 'Press Run to see your page.'}</p> : null}
            </div>
          </section>
          <section className="dp-console" aria-labelledby="hp-console-title">
            <div className="dp-pane-head">
              <h2 className="dp-pane-title" id="hp-console-title">Console{errors ? <span className="dp-badge dp-badge--bad">{errors} {errors === 1 ? 'error' : 'errors'}</span> : null}</h2>
              <span className="dp-pane-actions">
                <Button variant="ghost" size="sm" icon={copied ? 'check' : 'copy'} disabled={!sb.entries.length} onClick={copyConsole}>{copied ? 'Copied' : 'Copy'}</Button>
                <Button variant="ghost" size="sm" icon="trash" disabled={!sb.entries.length} onClick={sb.clear}>Clear</Button>
              </span>
            </div>
            <ConsoleView entries={sb.entries} trimmed={sb.trimmed} empty="console.log output and errors from the preview appear here." label="Preview console" />
          </section>
        </div>
      </div>

      <p className="dp-help" id="hp-keys">Tab indents and Shift+Tab outdents. To leave a code box with the keyboard, press Esc, then Tab. Ctrl+Enter runs.</p>
      <p className="dp-note">
        <Icon name="shield" size={16} />
        <span>
          The preview runs in a sandbox in this tab. This page’s security rules apply inside it too, so your code cannot load anything from other sites or send data anywhere, and storage such as localStorage is off.
          {' '}Code that keeps the page busy for over {GUARD_MS / 1000} seconds is stopped. Your work is kept only in this tab and is gone when you leave, so download it to keep it.
        </span>
      </p>
    </div>
  );
}
