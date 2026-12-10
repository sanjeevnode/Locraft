import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Dropzone } from '@/components/ui/Dropzone';
import { FileName } from '@/components/custom/shared';
import { formatBytes } from '@/lib/format';
import { AXIS_NAMES, fontKind, isVariable, readFont, weightName, type FontAxis, type FontInfo } from '@/engines/more/lib/design-graphics-font';
import { Choice, useRecordOnce } from '@/engines/more/lib/design-graphics-ui';
import css from './design-graphics.css?inline';

type View = 'text' | 'sizes' | 'weights' | 'chars';
interface Loaded {
  id: number;
  file: File;
  family: string;
  face?: FontFace;
  info?: FontInfo;
  error?: string;
  axes: Record<string, number>;
}
const SIZES = [12, 16, 20, 24, 32, 48, 64, 96];
const MAX_FILE = 60 * 1024 * 1024;
const CHAR_PAGE = 480;
// Common characters for fonts whose character map is packed away (WOFF2): Basic Latin and Latin-1.
const COMMON = [...Array.from({ length: 95 }, (_, i) => 0x20 + i), ...Array.from({ length: 96 }, (_, i) => 0xa0 + i)];
let nextId = 1;

const settingsFor = (f: Loaded) => Object.entries(f.axes).map(([tag, v]) => `"${tag}" ${Math.round(v * 100) / 100}`).join(', ');
const ACCEPT = '.ttf,.otf,.woff,.woff2,font/ttf,font/otf,font/woff,font/woff2,application/font-woff,application/x-font-ttf,application/x-font-otf';

async function load(file: File): Promise<Omit<Loaded, 'id' | 'family'> & { family?: string }> {
  if (file.size > MAX_FILE) return { file, axes: {}, error: 'This file is larger than 60 MB, too large to preview here.' };
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!fontKind(bytes)) return { file, axes: {}, error: 'This is not a TrueType, OpenType, WOFF or WOFF2 font.' };
  let info: FontInfo | undefined;
  try {
    const { unzlibSync } = await import('fflate');
    info = await readFont(bytes, { inflate: (d) => unzlibSync(d) });
  } catch { info = undefined; }
  const axes: Record<string, number> = {};
  for (const a of info?.axes ?? []) axes[a.tag] = a.def;
  return { file, info, axes };
}

export default function FontPreview({ slug, name }: { slug: string; name: string }) {
  const [fonts, setFonts] = useState<Loaded[]>([]);
  const [text, setText] = useState('The quick brown fox jumps over the lazy dog');
  const [size, setSize] = useState(48);
  const [line, setLine] = useState(1.3);
  const [view, setView] = useState<View>('text');
  const [busy, setBusy] = useState(0);
  const faces = useRef(new Set<FontFace>());
  const record = useRecordOnce(slug);

  // Fonts added to the page are taken away again when the tool closes.
  useEffect(() => () => { for (const f of faces.current) document.fonts.delete(f); faces.current.clear(); }, []);

  const add = async (files: File[]) => {
    setBusy((b) => b + files.length);
    for (const file of files) {
      const id = nextId++;
      const family = `lc-preview-${id}`;
      const r = await load(file);
      let face: FontFace | undefined;
      let error = r.error;
      if (!error) {
        try {
          const desc: FontFaceDescriptors = {};
          const wght = r.info?.axes.find((a) => a.tag === 'wght');
          const wdth = r.info?.axes.find((a) => a.tag === 'wdth');
          if (wght) desc.weight = `${wght.min} ${wght.max}`;
          else if (r.info && isVariable(r.info)) desc.weight = '1 1000';
          if (wdth) desc.stretch = `${wdth.min}% ${wdth.max}%`;
          face = new FontFace(family, await file.arrayBuffer(), desc);
          await face.load();
          document.fonts.add(face);
          faces.current.add(face);
          record();
        } catch {
          face = undefined;
          error = 'The browser could not load this font. The file may be damaged or use a format it does not support.';
        }
      }
      setFonts((list) => [...list, { ...r, id, family, face, error }]);
      setBusy((b) => b - 1);
    }
  };
  const remove = (id: number) => setFonts((list) => {
    const f = list.find((x) => x.id === id);
    if (f?.face) { document.fonts.delete(f.face); faces.current.delete(f.face); }
    return list.filter((x) => x.id !== id);
  });
  const setAxis = (id: number, tag: string, v: number) => setFonts((list) => list.map((f) => (f.id === id ? { ...f, axes: { ...f.axes, [tag]: v } } : f)));

  return (
    <div className="dg">
      <style>{css}</style>
      <Dropzone onFiles={add} accept="TTF, OTF, WOFF, WOFF2" acceptTypes={ACCEPT} multiple compact={fonts.length > 0} title="Drop font files here" hint="Open one or several fonts to compare them. They stay on this device." buttonLabel="Choose fonts" />
      {fonts.length || busy ? (
        <section className="dg-card" aria-label="Preview settings">
          <div className="dg-controls-bar">
            <div className="field">
              <label className="field__label" htmlFor="dg-text">Preview text</label>
              <input id="dg-text" className="textfield" type="text" value={text} spellCheck={false} onChange={(e) => setText(e.target.value)} />
            </div>
            <div className="field">
              <div className="field__row"><label className="field__label" htmlFor="dg-size">Size</label><span className="field__value">{size}px</span></div>
              <input id="dg-size" className="range" type="range" min={8} max={200} step={1} value={size} onChange={(e) => setSize(Number(e.target.value))} />
            </div>
            <div className="field">
              <div className="field__row"><label className="field__label" htmlFor="dg-line">Line height</label><span className="field__value">{line.toFixed(2)}</span></div>
              <input id="dg-line" className="range" type="range" min={0.8} max={2.4} step={0.05} value={line} onChange={(e) => setLine(Number(e.target.value))} />
            </div>
          </div>
          <Choice label="Show" value={view} onChange={setView} options={[['text', 'Text'], ['sizes', 'Sizes'], ['weights', 'Weights'], ['chars', 'Characters']]} />
        </section>
      ) : null}
      {busy ? <p className="dg-meta" role="status">Opening {busy === 1 ? 'a font' : `${busy} fonts`}…</p> : null}
      <div className="dg-fonts">
        {fonts.map((f) => <FontCard key={f.id} f={f} text={text} size={size} line={line} view={view} onRemove={() => remove(f.id)} onAxis={(tag, v) => setAxis(f.id, tag, v)} onReset={() => setFonts((list) => list.map((x) => (x.id === f.id ? { ...x, axes: Object.fromEntries((x.info?.axes ?? []).map((a) => [a.tag, a.def])) } : x)))} />)}
      </div>
      {fonts.length === 0 && !busy ? <p className="dg-note">{name} reads the font files on this device. Nothing is uploaded or installed.</p> : null}
    </div>
  );
}

function FontCard({ f, text, size, line, view, onRemove, onAxis, onReset }: {
  f: Loaded; text: string; size: number; line: number; view: View; onRemove: () => void; onAxis: (tag: string, v: number) => void; onReset: () => void;
}) {
  const [allChars, setAllChars] = useState(false);
  const info = f.info;
  const sample = text || 'The quick brown fox jumps over the lazy dog';
  const style: CSSProperties = { fontFamily: `"${f.family}", system-ui`, fontVariationSettings: settingsFor(f) || undefined, lineHeight: line, fontSize: size };
  const title = info?.family ? `${info.family}${info.style ? ` ${info.style}` : ''}` : f.file.name;
  const visibleAxes = (info?.axes ?? []).filter((a) => !a.hidden);
  const wght = info?.axes.find((a) => a.tag === 'wght');
  const kindLabel = info ? `${info.container === 'TrueType' || info.container === 'OpenType' ? `${info.outlines === 'CFF' ? 'OpenType (CFF)' : 'TrueType'}` : info.container}${isVariable(info) ? ', variable' : ''}` : '';

  if (f.error || !f.face) {
    return (
      <section className="dg-card dg-font" aria-label={f.file.name}>
        <div className="dg-font__head">
          <div className="dg-font__title"><FileName name={f.file.name} className="dg-font__name" /><span className="dg-meta">{formatBytes(f.file.size)}</span></div>
          <Button variant="ghost" size="sm" onClick={onRemove}>Remove</Button>
        </div>
        <Alert tone="danger" title="This font could not be opened">{f.error}</Alert>
      </section>
    );
  }

  const codepoints = info && info.codepoints.length ? info.codepoints.filter((c) => c >= 0x20 && !(c >= 0x7f && c < 0xa0)) : COMMON;
  const shown = allChars ? codepoints.slice(0, 6000) : codepoints.slice(0, CHAR_PAGE);
  const weights = wght ? Array.from(new Set([wght.min, ...[100, 200, 300, 400, 500, 600, 700, 800, 900].filter((w) => w > wght.min && w < wght.max), wght.max])) : [];

  return (
    <section className="dg-card dg-font" aria-label={title}>
      <div className="dg-font__head">
        <div className="dg-font__title">
          <h2 className="dg-font__name">{title}</h2>
          <span className="dg-meta">{[kindLabel, info?.glyphs ? `${info.glyphs.toLocaleString('en-US')} glyphs` : '', formatBytes(f.file.size)].filter(Boolean).join(', ')}</span>
        </div>
        <Button variant="ghost" size="sm" onClick={onRemove}>Remove</Button>
      </div>

      {visibleAxes.length ? (
        <div className="dg-axes">
          {visibleAxes.map((a: FontAxis) => {
            const id = `dg-axis-${f.id}-${a.tag}`;
            const v = f.axes[a.tag] ?? a.def;
            const step = a.max - a.min > 20 ? 1 : 0.1;
            return (
              <div className="field" key={a.tag}>
                <div className="field__row"><label className="field__label" htmlFor={id}>{AXIS_NAMES[a.tag] ?? a.name}</label><span className="field__value">{Math.round(v * 10) / 10}</span></div>
                <input id={id} className="range" type="range" min={a.min} max={a.max} step={step} value={v} onChange={(e) => onAxis(a.tag, Number(e.target.value))} />
              </div>
            );
          })}
          <div className="dg-actions" style={{ alignSelf: 'end' }}><Button variant="ghost" size="sm" onClick={onReset}>Reset axes</Button></div>
        </div>
      ) : null}

      {view === 'text' ? <p className="dg-sample" style={style}>{sample}</p> : null}
      {view === 'sizes' ? (
        <ul className="dg-waterfall">
          {SIZES.map((s) => <li key={s}><span className="dg-waterfall__label">{s}px</span><span className="dg-sample" style={{ ...style, fontSize: s }}>{sample}</span></li>)}
        </ul>
      ) : null}
      {view === 'weights' ? (weights.length ? (
        <ul className="dg-waterfall">
          {weights.map((w) => <li key={w}><span className="dg-waterfall__label">{w}</span><span className="dg-sample" style={{ ...style, fontSize: Math.min(size, 48), fontVariationSettings: settingsFor({ ...f, axes: { ...f.axes, wght: w } }) }}>{sample}</span></li>)}
        </ul>
      ) : (
        <>
          <p className="dg-note">{info?.partial && isVariable(info) ? 'This WOFF2 file is variable, but its axes are packed in a way this browser cannot read, so the weights are shown through the browser instead.' : `This file has one weight${info?.weight ? `: ${weightName(info.weight)} (${info.weight})` : ''}. Open the other files of the family to compare them.`}</p>
          {info?.partial && isVariable(info) ? (
            <ul className="dg-waterfall">
              {[100, 300, 400, 500, 700, 900].map((w) => <li key={w}><span className="dg-waterfall__label">{w}</span><span className="dg-sample" style={{ ...style, fontSize: Math.min(size, 48), fontWeight: w }}>{sample}</span></li>)}
            </ul>
          ) : <p className="dg-sample" style={style}>{sample}</p>}
        </>
      )) : null}
      {view === 'chars' ? (
        <>
          {info && !info.codepoints.length ? <p className="dg-note">The character list of a WOFF2 file is packed in a way this browser cannot read, so common Latin characters are shown. Any the font lacks appear in a fallback font.</p> : null}
          <div className="dg-chars" role="list" aria-label={`Characters in ${title}`}>
            {shown.map((c) => {
              const hex = c.toString(16).toUpperCase().padStart(4, '0');
              return (
                <div key={c} className="dg-char" role="listitem" title={`U+${hex}`}>
                  <span className="dg-char__glyph" style={{ fontFamily: style.fontFamily, fontVariationSettings: style.fontVariationSettings }}>{String.fromCodePoint(c)}</span>
                  <span className="dg-char__code">{hex}</span>
                </div>
              );
            })}
          </div>
          {codepoints.length > shown.length ? (
            <div className="dg-split">
              <p className="dg-meta">Showing {shown.length.toLocaleString('en-US')} of {codepoints.length.toLocaleString('en-US')} characters.</p>
              {!allChars ? <Button variant="secondary" size="sm" onClick={() => setAllChars(true)}>Show {Math.min(codepoints.length, 6000).toLocaleString('en-US')}</Button> : null}
            </div>
          ) : null}
        </>
      ) : null}

      <details className="dg-toggle">
        <summary>Details</summary>
        <dl className="dg-details">
          {([
            ['File', f.file.name],
            ['Family', info?.family], ['Style', info?.style], ['Full name', info?.fullName], ['Version', info?.version], ['PostScript name', info?.postscript],
            ['Designer', info?.designer], ['Maker', info?.manufacturer],
            ['Glyphs', info?.glyphs?.toLocaleString('en-US')],
            ['Characters', info?.codepointCount ? info.codepointCount.toLocaleString('en-US') : undefined],
            ['Weight class', info?.weight ? `${info.weight} (${weightName(info.weight)})` : undefined],
            ['Italic', info?.italic === undefined ? undefined : info.italic ? 'Yes' : 'No'],
            ['Units per em', info?.unitsPerEm?.toLocaleString('en-US')],
            ['Format', kindLabel],
            ['Axes', info?.axes.length ? info.axes.map((a) => `${AXIS_NAMES[a.tag] ?? a.name} (${a.tag}) ${a.min} to ${a.max}, default ${a.def}`).join('; ') : undefined],
            ['Named styles', info?.instances.length ? info.instances.map((i) => i.name).join(', ') : undefined],
            ['Tables', info?.tables.join(', ')],
            ['Copyright', info?.copyright && info.copyright.length > 300 ? `${info.copyright.slice(0, 300)}…` : info?.copyright],
          ] as [string, string | undefined][]).filter(([, v]) => v).map(([k, v]) => <div key={k} style={{ display: 'contents' }}><dt>{k}</dt><dd>{v}</dd></div>)}
        </dl>
        {info?.partial ? <p className="dg-note">WOFF2 files pack their tables with Brotli, which this browser cannot unpack, so the names, glyph count and axes are not read. The preview is not affected.</p> : null}
      </details>
    </section>
  );
}
