import { useCallback, useId, useMemo, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { downloadBlob } from '@/lib/download';
import { messageFor } from '@/engines/errors';
import { DEFAULT_BG, type Env } from '@/engines/more/lib/image-mockups-draw';
import { LANGUAGES, MAX_LINES, THEMES, WRAP_COLS, codeLayout, codeSvg, drawCode, type CodeOptions, type Lang } from '@/engines/more/lib/image-mockups-code';
import { BackgroundFields, Group, MockupStyles, Preview, Range, SavedNote, Seg, SelectField, TextField, Toggle, fmtPx, renderScene, useFonts, useRecordOnce, type Saved } from '@/engines/more/lib/image-mockups-ui';

const SAMPLE = `// Count the words in a sentence
function countWords(text) {
  const words = text.trim().split(/\\s+/);
  return words.filter(Boolean).length;
}

console.log(countWords("Made on this device")); // 4
`;
const FONTS = ['450 16px "JetBrains Mono"', '500 13px "JetBrains Mono"'];

/** Code as a picture: highlighted with a small tokenizer, in a window card on a background. PNG or SVG. */
export default function CodeToImage({ slug, name }: { slug: string; name: string }) {
  const codeId = useId();
  const fonts = useFonts(FONTS);
  const [o, setO] = useState<CodeOptions>({ code: SAMPLE, lang: 'javascript', theme: 'night', fontSize: 16, lineNumbers: true, frame: true, title: 'words.js', padding: 56, bg: { ...DEFAULT_BG, gradient: 'dusk' }, width: 'auto' });
  const set = <K extends keyof CodeOptions>(k: K) => (v: CodeOptions[K]) => setO((p) => ({ ...p, [k]: v }));
  const [format, setFormat] = useState<'png' | 'svg'>('png');
  const [scale, setScale] = useState<'1' | '2'>('2');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<Saved | null>(null);
  const [error, setError] = useState<string | null>(null);
  const record = useRecordOnce(slug);
  const layout = useMemo(() => codeLayout(o), [o]);
  const empty = !o.code.trim();
  const size = { w: layout.w, h: layout.h };
  const draw = useCallback((env: Env) => { drawCode(env, o); }, [o, fonts]); // eslint-disable-line react-hooks/exhaustive-deps

  const download = async () => {
    if (empty) return;
    setBusy(true); setError(null); setSaved(null);
    try {
      const base = `code-${o.lang}`;
      if (format === 'svg') {
        const blob = new Blob([codeSvg(o)], { type: 'image/svg+xml' });
        downloadBlob(blob, `${base}.svg`);
        setSaved({ w: Math.ceil(layout.w), h: Math.ceil(layout.h), reduced: false, bytes: blob.size, name: `${base}.svg` });
      } else {
        await document.fonts.load(FONTS[0]).catch(() => []);
        const r = await renderScene(size, (env) => drawCode(env, o), Number(scale));
        const fileName = `${base}${scale === '2' && !r.reduced ? '@2x' : ''}.png`;
        downloadBlob(r.blob, fileName);
        setSaved({ w: r.w, h: r.h, reduced: r.reduced, bytes: r.blob.size, name: fileName });
      }
      record(0);
    } catch (e) { setError(messageFor(e).message); }
    setBusy(false);
  };
  const out = format === 'svg' ? { w: Math.ceil(layout.w), h: Math.ceil(layout.h) } : { w: Math.round(layout.w * Number(scale)), h: Math.round(layout.h * Number(scale)) };
  const wrapped = layout.rows.length > Math.min(layout.total, MAX_LINES);

  return (
    <div className="imk">
      <MockupStyles />
      <div className="imk-bar">
        <div className="imk-bar__doc">
          <span className="imk-bar__name">Code image</span>
          <span className="imk-muted">{layout.total} line{layout.total === 1 ? '' : 's'}, {LANGUAGES.find(([v]) => v === o.lang)?.[1]}</span>
        </div>
        <div className="imk-bar__save">
          <div className="seg imk-scale" role="radiogroup" aria-label="Format">
            {(['png', 'svg'] as const).map((v) => <button key={v} type="button" role="radio" aria-checked={format === v} className={format === v ? 'on' : undefined} onClick={() => setFormat(v)}>{v.toUpperCase()}</button>)}
          </div>
          {format === 'png' ? (
            <div className="seg imk-scale" role="radiogroup" aria-label="Download scale">
              {(['1', '2'] as const).map((v) => <button key={v} type="button" role="radio" aria-checked={scale === v} className={scale === v ? 'on' : undefined} onClick={() => setScale(v)}>{v}×</button>)}
            </div>
          ) : null}
          <Button variant="primary" icon="download" onClick={download} disabled={empty || busy} aria-busy={busy || undefined}>{busy ? 'Working…' : 'Download'}</Button>
        </div>
      </div>
      <SavedNote saved={saved} error={error} />
      <div className="imk-grid">
        <div className="imk-group">
          <div className="field">
            <label className="field__label" htmlFor={codeId}>Code</label>
            <textarea id={codeId} className="imk-code" rows={9} spellCheck={false} autoCapitalize="off" autoCorrect="off" value={o.code} placeholder="Paste your code here" onChange={(e) => { set('code')(e.target.value); setSaved(null); }} />
          </div>
          <div className="imk-stage">
            {empty ? <p className="imk-muted">Paste some code to see the picture.</p> : <Preview size={size} draw={draw} label={`${name} preview`} checker={o.bg.kind === 'none'} />}
            {!empty ? <p className="imk-muted imk-stage__size">Saves as {format.toUpperCase()}, {fmtPx(out.w)} × {fmtPx(out.h)} px</p> : null}
          </div>
          {layout.cut ? <p className="imk-note">Only the first {MAX_LINES} of {layout.total} lines are shown, so the picture stays a size browsers can save.</p> : null}
          {wrapped ? <p className="imk-note">Lines longer than {WRAP_COLS} characters continue on the next row.</p> : null}
        </div>
        <div className="imk-panel">
          <Group title="Code">
            <SelectField<Lang> label="Language" value={o.lang} options={LANGUAGES.map(([v, l]) => [v, l])} onChange={set('lang')} />
            <SelectField label="Colour theme" value={o.theme} options={THEMES.map((t) => [t.id, t.name])} onChange={set('theme')} />
            <Range label="Font size" value={o.fontSize} min={12} max={28} suffix=" px" onChange={set('fontSize')} />
            <Toggle label="Line numbers" value={o.lineNumbers} onChange={set('lineNumbers')} />
          </Group>
          <Group title="Window">
            <Toggle label="Window frame" value={o.frame} onChange={set('frame')} />
            {o.frame ? <TextField label="Window title" value={o.title} onChange={set('title')} placeholder="No title" maxLength={80} /> : null}
            <Seg<'auto' | '60' | '80'> label="Width" value={o.width === 'auto' ? 'auto' : (String(o.width) as '60' | '80')} options={[['auto', 'Fit code'], ['60', '60 columns'], ['80', '80 columns']]} onChange={(v) => set('width')(v === 'auto' ? 'auto' : Number(v))} />
          </Group>
          <BackgroundFields bg={o.bg} onBg={set('bg')} padding={o.padding} onPadding={set('padding')} maxPadding={160} />
          <p className="imk-note">The SVG names JetBrains Mono and falls back to another monospace font where it is not installed. Each word keeps its column either way.</p>
        </div>
      </div>
    </div>
  );
}
