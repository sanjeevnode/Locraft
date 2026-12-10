import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { blobPath, blobRadius, blobSvg, fillCss, newSeed, px, type Fill } from '@/engines/more/lib/design-css';
import { CodeBlock, ColorInput, GenLayout, Group, saveBlob, Seg, Slider, useRecordOnce } from '@/engines/more/lib/design-css-ui';

export default function CssBlobGenerator({ slug, name }: { slug: string; name: string }) {
  const [seed, setSeed] = useState(20261210);
  const [wobble, setWobble] = useState(60);
  const [points, setPoints] = useState(6);
  const [size, setSize] = useState(240);
  const [fill, setFill] = useState<Fill>({ kind: 'gradient', a: '#f2c14e', b: '#e4572e', angle: 135 });
  const record = useRecordOnce(slug);

  const radius = useMemo(() => blobRadius(seed, wobble), [seed, wobble]);
  const path = useMemo(() => blobPath(seed, { points, wobble, size: 200 }), [seed, points, wobble]);
  const svg = useMemo(() => blobSvg(path, fill, 200), [path, fill]);
  const background = fillCss(fill);
  const code = `.blob {\n  width: ${px(size)};\n  height: ${px(size)};\n  border-radius: ${radius.css};\n  background: ${background};\n}`;
  const setF = (patch: Partial<Fill>) => setFill((f) => ({ ...f, ...patch }));

  return (
    <GenLayout
      name={name}
      code={code}
      onCopy={record}
      stageClass="dcss__stage--plain"
      preview={
        <div className="dcss-blobs">
          <figure className="dcss-blobs__item">
            <div className="dcss-blob" data-testid="blob-css" style={{ width: `min(${size}px, 100%)`, borderRadius: radius.css, background }} />
            <figcaption>CSS border-radius</figcaption>
          </figure>
          <figure className="dcss-blobs__item">
            <img className="dcss-blob-svg" data-testid="blob-svg" alt="The SVG blob" width={size} height={size} style={{ width: `min(${size}px, 100%)` }} src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`} />
            <figcaption>SVG path</figcaption>
          </figure>
        </div>
      }
      previewActions={<Button size="sm" variant="secondary" icon="refresh" onClick={() => setSeed(newSeed())}>Randomise</Button>}
      previewNote="The CSS blob is a box with 8 corner radii. The SVG blob is a smooth curve through random points."
      after={
        <CodeBlock title="SVG" code={svg} onCopy={record}
          actions={<Button size="sm" variant="primary" icon="download" onClick={() => { saveBlob(new Blob([svg], { type: 'image/svg+xml' }), 'blob.svg'); record(); }}>Download SVG</Button>} />
      }
      controls={<>
        <Group title="Shape">
          <Slider label="Wobble" value={wobble} min={0} max={100} unit="%" onChange={setWobble} hint="0% is a circle; higher is more irregular." />
          <Slider label="Size" value={size} min={80} max={480} unit="px" onChange={setSize} />
          <Slider label="SVG points" value={points} min={3} max={12} onChange={setPoints} />
        </Group>
        <Group title="Colours">
          <Seg<Fill['kind']> label="Fill" value={fill.kind} choices={[['solid', 'Solid'], ['gradient', 'Gradient']]} onChange={(kind) => setF({ kind })} />
          <div className="dcss__row">
            <ColorInput label={fill.kind === 'gradient' ? 'From' : 'Colour'} value={fill.a} onChange={(a) => setF({ a })} />
            {fill.kind === 'gradient' ? <ColorInput label="To" value={fill.b} onChange={(b) => setF({ b })} /> : null}
          </div>
          {fill.kind === 'gradient' ? <Slider label="Gradient angle" value={fill.angle} min={0} max={360} unit="°" onChange={(angle) => setF({ angle })} /> : null}
        </Group>
      </>}
    />
  );
}
