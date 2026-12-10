import { useEffect, useMemo, useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { sel, tog } from '@/engines/kit';
import { downloadBlob } from '@/lib/download';
import { formatBytes } from '@/lib/format';
import { optimizeSvg, type OptimizeResult } from '@/engines/more/lib/design-graphics-svg';
import { XmlError } from '@/engines/more/lib/design-graphics-xml';
import { CopyButton, Fields, SvgCodePanel, useOptions, useRecordOnce } from '@/engines/more/lib/design-graphics-ui';
import css from './design-graphics.css?inline';

const SPECS = [
  sel('precision', 'Number precision', 'auto', [
    ['auto', 'Automatic (no visible change)'], ['1', '1 decimal place'], ['2', '2 decimal places'], ['3', '3 decimal places'],
    ['4', '4 decimal places'], ['5', '5 decimal places'], ['keep', 'Keep numbers as they are'],
  ]),
  tog('collapse', 'Collapse groups', true),
  tog('defaults', 'Remove default values', true),
  tog('ids', 'Remove unused IDs', true),
  tog('pretty', 'Indent the code', false),
];

const SAMPLE = `<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<!-- Created with Inkscape (http://www.inkscape.org/) -->
<svg width="120" height="120" viewBox="0 0 120 120" version="1.1" id="svg1"
   xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape"
   xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd"
   xmlns="http://www.w3.org/2000/svg">
  <sodipodi:namedview id="namedview1" pagecolor="#ffffff" inkscape:zoom="2.5" />
  <metadata id="metadata1">Drawn for a test</metadata>
  <g inkscape:label="Layer 1" inkscape:groupmode="layer" id="layer1">
    <g id="g1" transform="translate(10.000000,10.000000)">
      <rect style="fill:#7d6ca0;fill-opacity:1;stroke:none" id="rect1" width="100.000000" height="100.000000" x="0" y="0" rx="16.000000" />
      <path style="fill:none;stroke:#f2c14e;stroke-width:8.000000;stroke-linecap:round;stroke-opacity:1" d="m 24.000000,52.000000 l 18.666667,18.666667 l 33.333333,-37.333334" id="path1" />
    </g>
  </g>
</svg>`;

type State = { result: OptimizeResult; error?: undefined } | { error: string; result?: undefined } | null;

export default function SvgOptimizer({ slug, name }: { slug: string; name: string }) {
  const [source, setSource] = useState('');
  const [fileName, setFileName] = useState('');
  const [o, set] = useOptions(SPECS);
  const [state, setState] = useState<State>(null);
  const record = useRecordOnce(slug);

  // A large file takes a few seconds, so say so before the work starts (the timer lets the page paint first).
  const [working, setWorking] = useState(false);
  useEffect(() => {
    if (!source.trim()) { setState(null); setWorking(false); return undefined; }
    const big = source.length > 500_000;
    if (big) setWorking(true);
    const t = setTimeout(() => {
      try {
        const precision = o.precision === 'auto' ? 'auto' : o.precision === 'keep' ? null : Number(o.precision);
        const result = optimizeSvg(source, { precision, collapseGroups: Boolean(o.collapse), removeDefaults: Boolean(o.defaults), removeUnusedIds: Boolean(o.ids), pretty: Boolean(o.pretty) });
        setState({ result });
      } catch (e) {
        setState({ error: e instanceof XmlError ? `The XML has an error: ${e.message}.` : e instanceof Error ? e.message : 'This SVG cannot be read.' });
      }
      setWorking(false);
    }, big ? 400 : 150);
    return () => clearTimeout(t);
  }, [source, o]);

  const beforeUrl = useMemo(() => (state?.result ? URL.createObjectURL(new Blob([source], { type: 'image/svg+xml' })) : null), [state?.result, source]); // eslint-disable-line react-hooks/exhaustive-deps
  const afterUrl = useMemo(() => (state?.result ? URL.createObjectURL(new Blob([state.result.output], { type: 'image/svg+xml' })) : null), [state?.result]);
  useEffect(() => () => { if (beforeUrl) URL.revokeObjectURL(beforeUrl); }, [beforeUrl]);
  useEffect(() => () => { if (afterUrl) URL.revokeObjectURL(afterUrl); }, [afterUrl]);

  const r = state?.result;
  const outName = `${(fileName && fileName !== 'example.svg' ? fileName.replace(/\.svg$/i, '') : 'optimized')}${fileName && fileName !== 'example.svg' ? '.min' : ''}.svg`;
  const saved = r ? r.before - r.after : 0;

  return (
    <div className="dg">
      <style>{css}</style>
      <div className="dg dg--maker">
        <SvgCodePanel value={source} onChange={setSource} onFile={setFileName} sample={SAMPLE} label="Your SVG" />
        <section className="dg-card dg-controls" aria-label={`${name} settings`}>
          <Fields specs={SPECS} values={o} onChange={set} />
          <p className="dg-note">Removes comments, metadata, editor data, empty groups and default values, and rounds numbers. Text, styles and scripts are kept as they are.</p>
        </section>
      </div>

      {working ? <p className="dg-meta" role="status">Optimising {formatBytes(source.length)}. Large files take a few seconds.</p> : null}
      {state?.error ? <Alert tone="danger" title="This SVG cannot be optimised">{state.error}</Alert> : null}
      {r ? (
        <section className="dg-card" aria-label="Result" aria-live="polite">
          <dl className="stats">
            <div className="stat"><dt>Before</dt><dd>{formatBytes(r.before)}</dd></div>
            <div className="stat"><dt>After</dt><dd>{formatBytes(r.after)}</dd></div>
            <div className="stat"><dt>Saved</dt><dd>{saved > 0 ? `${Math.round((saved / r.before) * 1000) / 10}%` : '0%'}</dd></div>
          </dl>
          <p className="dg-meta">
            {r.changes.length ? <>Removed {r.changes.join(', ')}. </> : null}
            {r.decimals === null ? 'Numbers kept as they are.' : `Numbers rounded to ${r.decimals} decimal place${r.decimals === 1 ? '' : 's'}${o.precision === 'auto' ? ', with more inside scaled parts' : ''}.`}
            {saved <= 0 ? ' This file was already as small as these settings make it.' : ''}
          </p>
          <div className="dg-pair">
            <figure className="dg-figure">
              <figcaption>Before <span>{formatBytes(r.before)}</span></figcaption>
              <div className="dg-canvas">{beforeUrl ? <img src={beforeUrl} alt="The SVG before optimising" /> : null}</div>
            </figure>
            <figure className="dg-figure">
              <figcaption>After <span>{formatBytes(r.after)}</span></figcaption>
              <div className="dg-canvas">{afterUrl ? <img src={afterUrl} alt="The SVG after optimising" /> : null}</div>
            </figure>
          </div>
          <div className="dg-split">
            <label className="dg-card__title" htmlFor="dg-out">Optimised code</label>
            <div className="dg-actions">
              <CopyButton text={r.output} label="Copy code" />
              <Button variant="primary" icon="download" onClick={() => { downloadBlob(new Blob([r.output], { type: 'image/svg+xml' }), outName); record(); }}>Download</Button>
            </div>
          </div>
          <textarea id="dg-out" className="textarea textarea--mono dg-output" readOnly value={r.output.length > 2_000_000 ? `${r.output.slice(0, 2_000_000)}\n…` : r.output} spellCheck={false} />
          {r.output.length > 2_000_000 ? <p className="dg-note">Only the first 2 MB of the code is shown. Copy and Download give all of it.</p> : null}
        </section>
      ) : !state ? <p className="panel__empty">Paste an SVG or open a file. The smaller version appears here.</p> : null}
    </div>
  );
}
