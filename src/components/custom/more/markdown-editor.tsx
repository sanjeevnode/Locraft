import { useCallback, useDeferredValue, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { downloadBlob } from '@/lib/download';
import { useHandoff } from '@/lib/handoff';
import { recordUse } from '@/lib/history';
import type { MarkedModule } from '@/engines/more/lib/text-styles-markdown';
import {
  codeEdit, continueList, fileBase, htmlDocument, inlineWrap, linePrefix, makeLink, sanitizeHtml, type Edit, type LineKind,
} from '@/engines/more/lib/text-styles-editor';
// Inlined, so these styles load only on this page, not on every tool page.
import css from './markdown-editor.css?inline';

type Action = 'bold' | 'italic' | 'heading' | 'link' | 'bullet' | 'number' | 'code' | 'quote';
interface Tool { id: Action; label: string; keys: string; mac: string; icon: ReactNode }

/** Line icons on a 24px grid, drawn like the site's own icons. */
const svg = (children: ReactNode) => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
);
const TOOLS: Tool[] = [
  { id: 'bold', label: 'Bold', keys: 'Control+B', mac: '⌘B', icon: svg(<path d="M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z" strokeWidth="2.25" />) },
  { id: 'italic', label: 'Italic', keys: 'Control+I', mac: '⌘I', icon: svg(<path d="M11 5h7M6 19h7M14.5 5l-5 14" />) },
  { id: 'heading', label: 'Heading', keys: 'Control+Alt+1 Control+Alt+2 Control+Alt+3', mac: '⌘⌥1 to 3', icon: svg(<path d="M6 5v14M17 5v14M6 12h11" />) },
  { id: 'link', label: 'Link', keys: 'Control+K', mac: '⌘K', icon: svg(<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />) },
  { id: 'bullet', label: 'Bulleted list', keys: 'Control+Shift+8', mac: '⌘⇧8', icon: svg(<><path d="M10 6h10M10 12h10M10 18h10" /><circle cx="5" cy="6" r="1" fill="currentColor" /><circle cx="5" cy="12" r="1" fill="currentColor" /><circle cx="5" cy="18" r="1" fill="currentColor" /></>) },
  { id: 'number', label: 'Numbered list', keys: 'Control+Shift+7', mac: '⌘⇧7', icon: svg(<path d="M11 6h9M11 12h9M11 18h9M4 4.5l1.5-1V9M3.5 13a1.5 1.5 0 0 1 3 0c0 1.2-3 2-3 3.5h3M3.5 19.5a1.5 1.5 0 1 0 1.5-1.5 1.5 1.5 0 1 0-1.5-1.5" />) },
  { id: 'code', label: 'Code', keys: 'Control+E', mac: '⌘E', icon: svg(<path d="m16 18 6-6-6-6M8 6l-6 6 6 6" />) },
  { id: 'quote', label: 'Quote', keys: 'Control+Shift+9', mac: '⌘⇧9', icon: svg(<path d="M6 7h3a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1zM10 11v1c0 2.5-1.5 4.5-4 5M15 7h3a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1h-3a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1zM19 11v1c0 2.5-1.5 4.5-4 5" />) },
];

const EXAMPLE = `# Trip notes

A **weekend** in the hills, with _plenty_ of time to walk.

## Packing list

- [x] Boots
- [ ] Rain jacket
- [ ] Map of the [trail](https://example.com/trail)

## Plan

1. Take the early train
2. Walk to the lake
3. Lunch at the café

> Leave before the afternoon rain.

| Day | Distance |
|-----|---------:|
| Sat | 12 km |
| Sun | 8 km |

\`\`\`
Total: 20 km
\`\`\`
`;

/** The preview renders at most this much, so a very long document cannot freeze typing. Exports use it all. */
const PREVIEW_LIMIT = 300_000;
/** The start of a long text, cut at a line end so a block is not split in the middle of a line. */
const previewPart = (s: string) => {
  if (s.length <= PREVIEW_LIMIT) return s;
  const nl = s.lastIndexOf('\n', PREVIEW_LIMIT);
  return s.slice(0, nl > 0 ? nl : PREVIEW_LIMIT);
};

async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

/** True on Apple devices, where the shortcuts use ⌘. False on the server and in the first render. */
function useMac(): boolean {
  const [mac, setMac] = useState(false);
  useEffect(() => { setMac(/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)); }, []);
  return mac;
}
/** True once the screen is wide enough for the editor and preview side by side. */
function useWide(): boolean {
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const q = window.matchMedia('(min-width: 1024px)');
    const update = () => setWide(q.matches);
    update();
    q.addEventListener('change', update);
    return () => q.removeEventListener('change', update);
  }, []);
  return wide;
}

export default function MarkdownEditor({ slug, name }: { slug: string; name: string }) {
  const [text, setText] = useState('');
  const [tab, setTab] = useState<'write' | 'preview'>('write');
  const [preview, setPreview] = useState('');
  const [status, setStatus] = useState('');
  const marked = useRef<MarkedModule | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const toolRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const [focusTool, setFocusTool] = useState(0);
  const recorded = useRef(false);
  const mac = useMac();
  const wide = useWide();
  const id = useId();
  const inputId = `${id}-md`;

  const record = useCallback(() => {
    if (recorded.current) return;
    recorded.current = true;
    recordUse(slug, 0);
  }, [slug]);

  const load = useCallback(async () => (marked.current ??= await import('marked')), []);

  // The preview follows the text, a little later for long documents so typing stays smooth.
  useEffect(() => {
    let alive = true;
    const wait = text.length > 1_000_000 ? 800 : text.length > 100_000 ? 300 : 60;
    const t = setTimeout(async () => {
      const m = await load();
      const html = text.trim() ? sanitizeHtml(m.marked.parse(previewPart(text), { gfm: true, async: false }), { mode: 'preview', idPrefix: 'md-' }) : '';
      if (alive) setPreview(html);
    }, wait);
    return () => { alive = false; clearTimeout(t); };
  }, [text, load]);

  useEffect(() => { if (!status) return undefined; const t = setTimeout(() => setStatus(''), 2500); return () => clearTimeout(t); }, [status]);

  // Opened with a Markdown file from the home page or another tool.
  useHandoff((files) => { files[0]?.text().then((t) => { setText(t); record(); }).catch(() => {}); });

  const deferred = useDeferredValue(text);
  const counts = useMemo(() => {
    const words = deferred.match(/[\p{L}\p{N}][\p{L}\p{N}'’_-]*/gu)?.length ?? 0;
    const lines = deferred ? deferred.split('\n').length : 0;
    return { words, lines };
  }, [deferred]);

  /** Applies an edit through the browser's own editing, so Ctrl+Z undoes it like typing. */
  const apply = (e: Edit) => {
    const el = area.current;
    if (!el) return;
    el.focus();
    const expected = el.value.slice(0, e.from) + e.insert + el.value.slice(e.to);
    el.setSelectionRange(e.from, e.to);
    let done = false;
    if (document.activeElement === el) {
      try { done = document.execCommand('insertText', false, e.insert); } catch { done = false; }
    }
    if (!done || el.value !== expected) {
      el.value = expected;
      setText(expected);
    }
    el.setSelectionRange(e.select[0], e.select[1]);
    if (expected.trim()) record();
  };

  const act = (a: Action | LineKind) => {
    const el = area.current;
    if (!el) return;
    const { value: v, selectionStart: s, selectionEnd: e } = el;
    switch (a) {
      case 'bold': return apply(inlineWrap(v, s, e, '**', 'bold text'));
      case 'italic': return apply(inlineWrap(v, s, e, '_', 'italic text'));
      case 'code': return apply(codeEdit(v, s, e));
      case 'link': return apply(makeLink(v, s, e));
      default: return apply(linePrefix(v, s, e, a));
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    // AltGr is reported as Ctrl+Alt on Windows: it types characters (², ³ and more), so it is left alone.
    const mod = (e.ctrlKey || e.metaKey) && !e.getModifierState('AltGraph');
    let a: Action | LineKind | null = null;
    if (mod && !e.altKey && !e.shiftKey) a = ({ b: 'bold', i: 'italic', k: 'link', e: 'code' } as const)[e.key.toLowerCase() as 'b'] ?? null;
    else if (mod && e.shiftKey && !e.altKey) a = ({ Digit8: 'bullet', Digit7: 'number', Digit9: 'quote' } as const)[e.code as 'Digit8'] ?? null;
    else if (mod && e.altKey && !e.shiftKey) a = ({ Digit1: 'h1', Digit2: 'h2', Digit3: 'h3' } as const)[e.code as 'Digit1'] ?? null;
    if (a) { e.preventDefault(); act(a); return; }
    if (e.key === 'Enter' && !mod && !e.shiftKey && !e.altKey && !e.nativeEvent.isComposing) {
      const el = e.currentTarget;
      if (el.selectionStart !== el.selectionEnd) return;
      const edit = continueList(el.value, el.selectionStart);
      if (edit) { e.preventDefault(); apply(edit); }
    }
  };

  // The toolbar is one Tab stop; arrow keys move between its buttons.
  const onToolKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const dir = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    const to = e.key === 'Home' ? 0 : e.key === 'End' ? TOOLS.length - 1 : dir ? (focusTool + dir + TOOLS.length) % TOOLS.length : -1;
    if (to < 0) return;
    e.preventDefault();
    setFocusTool(to);
    toolRefs.current[to]?.focus();
  };

  // Links inside the document jump within the preview; others open in a new tab.
  const onPreviewClick = (e: MouseEvent<HTMLDivElement>) => {
    const a = (e.target as Element).closest('a');
    const href = a?.getAttribute('href') ?? '';
    if (!href.startsWith('#')) return;
    e.preventDefault();
    let frag = href.slice(1);
    try { frag = decodeURIComponent(frag); } catch { /* as written */ }
    const find = (f: string) => previewRef.current?.querySelector(`[id="md-${f.replace(/["\\]/g, '\\$&')}"]`);
    // GitHub anchors are lower case, but links to them are often written with capitals.
    const target = find(frag) ?? find(frag.toLowerCase());
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    target?.scrollIntoView({ block: 'start', behavior: reduce ? 'auto' : 'smooth' });
  };

  const exportHtml = async () => {
    const m = await load();
    return sanitizeHtml(m.marked.parse(text, { gfm: true, async: false }), { mode: 'export' });
  };
  const title = () => (/^ {0,3}#{1,6}[ \t]+(.+?)[ \t]*#*[ \t]*$/m.exec(text)?.[1] ?? '').replace(/\]\([^)]*\)|[*_`~[\]]/g, '').trim() || 'Document';

  const openFile = async (f: File | undefined) => {
    if (!f) return;
    const t = await f.text();
    setText(t);
    if (t.trim()) record();
    setStatus(`Opened ${f.name}`);
  };

  const empty = !text.trim();
  const shortcut = (t: Tool) => (mac ? t.mac : t.id === 'heading' ? 'Ctrl+Alt+1 to 3' : t.keys.replace('Control', 'Ctrl'));
  const hasImages = preview.includes('class="mde__img"');
  const writeTab = `${id}-tab-write`, previewTab = `${id}-tab-preview`;
  const writePane = `${id}-pane-write`, previewPane = `${id}-pane-preview`;

  return (
    <div className="mde" role="region" aria-label={name}>
      <style>{css}</style>
      <div className="mde__bar">
        <div className="mde__tools" role="toolbar" aria-label="Formatting" aria-controls={inputId} onKeyDown={onToolKey}>
          {TOOLS.map((t, i) => (
            <button
              key={t.id} ref={(el) => { toolRefs.current[i] = el; }} type="button" className="mde__tool"
              tabIndex={i === focusTool ? 0 : -1} aria-label={t.label} aria-keyshortcuts={t.keys} title={`${t.label} (${shortcut(t)})`}
              // A mouse or finger press keeps the selection in the editor.
              onMouseDown={(e) => e.preventDefault()}
              onFocus={() => setFocusTool(i)}
              onClick={() => {
                // On phones the editor may be behind the Preview tab: show it first.
                if (!wide && tab !== 'write') { setTab('write'); requestAnimationFrame(() => act(t.id)); } else act(t.id);
              }}
            >
              {t.icon}
            </button>
          ))}
        </div>
        <div className="mde__files">
          <Button size="sm" variant="ghost" icon="upload" onClick={() => fileRef.current?.click()}>Open file</Button>
          {empty
            ? <Button size="sm" variant="ghost" onClick={() => { setText(EXAMPLE); record(); }}>Try an example</Button>
            : <Button size="sm" variant="ghost" icon="trash" onClick={() => { area.current?.select(); apply({ from: 0, to: text.length, insert: '', select: [0, 0] }); }}>Clear</Button>}
          <input ref={fileRef} type="file" className="lc-sr" tabIndex={-1} aria-hidden="true" accept=".md,.markdown,.mdown,.mkd,.txt,text/markdown,text/plain"
            onChange={(e) => { openFile(e.target.files?.[0]); e.target.value = ''; }} />
        </div>
      </div>

      {!wide ? (
        <div className="seg mde__tabs" role="tablist" aria-label="Editor and preview" onKeyDown={(e) => {
          if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
          e.preventDefault();
          const next = tab === 'write' ? 'preview' : 'write';
          setTab(next);
          document.getElementById(next === 'write' ? writeTab : previewTab)?.focus();
        }}>
          <button type="button" role="tab" id={writeTab} aria-selected={tab === 'write'} aria-controls={writePane} tabIndex={tab === 'write' ? 0 : -1} className={tab === 'write' ? 'on' : undefined} onClick={() => setTab('write')}>Write</button>
          <button type="button" role="tab" id={previewTab} aria-selected={tab === 'preview'} aria-controls={previewPane} tabIndex={tab === 'preview' ? 0 : -1} className={tab === 'preview' ? 'on' : undefined} onClick={() => setTab('preview')}>Preview</button>
        </div>
      ) : null}

      <div className="mde__panes">
        <div
          id={writePane} className={['mde__pane', !wide && tab !== 'write' ? 'mde__pane--off' : ''].join(' ')}
          {...(!wide ? { role: 'tabpanel', 'aria-labelledby': writeTab } : {})}
        >
          <div className="mde__head">
            <label htmlFor={inputId}>Markdown</label>
            <span className="mde__count">{empty ? '' : `${counts.words.toLocaleString('en-US')} ${counts.words === 1 ? 'word' : 'words'}, ${counts.lines.toLocaleString('en-US')} ${counts.lines === 1 ? 'line' : 'lines'}`}</span>
          </div>
          <textarea
            id={inputId} ref={area} className="mde__input" value={text} spellCheck autoCapitalize="sentences"
            placeholder={'Write Markdown here, for example:\n\n# A heading\n\nSome **bold** and _italic_ text.\n\n- A list item'}
            onChange={(e) => { setText(e.target.value); if (e.target.value.trim()) record(); }}
            onKeyDown={onKeyDown}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { const f = e.dataTransfer.files?.[0]; if (f) { e.preventDefault(); openFile(f); } }}
          />
        </div>
        <section
          id={previewPane} className={['mde__pane', !wide && tab !== 'preview' ? 'mde__pane--off' : ''].join(' ')}
          {...(!wide ? { role: 'tabpanel', 'aria-labelledby': previewTab } : { 'aria-labelledby': `${id}-preview-title` })}
        >
          <div className="mde__head">
            <span id={`${id}-preview-title`}>Preview</span>
            {text.length > PREVIEW_LIMIT
              ? <span className="mde__count">Showing the first {PREVIEW_LIMIT.toLocaleString('en-US')} characters</span>
              : hasImages ? <span className="mde__count">Images are not loaded</span> : null}
          </div>
          {preview
            ? <div ref={previewRef} className="mde__preview" tabIndex={0} onClick={onPreviewClick} dangerouslySetInnerHTML={{ __html: preview }} />
            : <div ref={previewRef} className="mde__preview mde__preview--empty"><Icon name="sparkle" size={16} />The preview appears here as you type.</div>}
        </section>
      </div>

      {wide ? <p className="mde__keys">Shortcuts: {mac ? '⌘B bold, ⌘I italic, ⌘K link, ⌘E code' : 'Ctrl+B bold, Ctrl+I italic, Ctrl+K link, Ctrl+E code'}. Enter continues a list.</p> : null}

      <div className="mde__foot">
        <p className="mde__status" role="status">{status}</p>
        <p className="mde__note"><Icon name="shield" size={16} />Your draft is kept in this tab’s memory only, never saved or sent. It is lost when you close or reload the page, so download it to keep it.</p>
        <div className="mde__actions">
          <Button size="sm" variant="ghost" icon="copy" disabled={empty} onClick={async () => { setStatus((await copyText(await exportHtml())) ? 'HTML copied' : 'Copying is blocked in this browser'); record(); }}>Copy HTML</Button>
          <Button size="sm" variant="secondary" icon="download" disabled={empty} onClick={async () => {
            downloadBlob(new Blob([htmlDocument(title(), await exportHtml())], { type: 'text/html;charset=utf-8' }), `${fileBase(text)}.html`);
            record();
          }}>Download HTML</Button>
          <Button size="sm" variant="primary" icon="download" disabled={empty} onClick={() => {
            downloadBlob(new Blob([text], { type: 'text/markdown;charset=utf-8' }), `${fileBase(text)}.md`);
            record();
          }}>Download .md</Button>
        </div>
      </div>
    </div>
  );
}
