import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { newSeed, noiseSvg, normHex, svgDataUri, type Noise } from '@/engines/more/lib/design-css';
import { canvasPng, ColorInput, GenLayout, Group, saveBlob, Seg, Slider, Toggle, useFlash, useRecordOnce } from '@/engines/more/lib/design-css-ui';

/** Draws an SVG (as a data URI) onto a canvas of the given size. */
function drawSvg(svg: string, size: number, bg: string | null): Promise<HTMLCanvasElement> {
  return new Promise((ok, fail) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = size; canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (!ctx) { fail(new Error('This browser could not make the image.')); return; }
      if (bg) { ctx.fillStyle = bg; ctx.fillRect(0, 0, size, size); }
      ctx.drawImage(img, 0, 0, size, size);
      ok(canvas);
    };
    img.onerror = () => fail(new Error('This browser could not draw the noise.'));
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });
}

export default function CssNoiseGenerator({ slug, name }: { slug: string; name: string }) {
  const [o, setO] = useState<Noise>({ frequency: 0.8, octaves: 4, opacity: 45, tint: '#28282e', mono: true, size: 200, seed: 7 });
  const [bg, setBg] = useState('#e9dfd3');
  const [clear, setClear] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, flash] = useFlash(4000);
  const record = useRecordOnce(slug);
  const set = (patch: Partial<Noise>) => setO((x) => ({ ...x, ...patch }));

  const svg = useMemo(() => noiseSvg(o), [o]);
  const uri = useMemo(() => svgDataUri(svg), [svg]);
  const code = `.grain {\n  background-color: ${normHex(bg)};\n  background-image: url("${uri}");\n  background-size: ${o.size}px ${o.size}px;\n}`;

  const download = async () => {
    setBusy(true);
    try {
      const canvas = await drawSvg(svg, o.size, clear ? null : normHex(bg));
      saveBlob(await canvasPng(canvas), `noise-${o.size}px.png`);
      record();
      flash(`Saved a ${o.size} × ${o.size} PNG tile.`);
    } catch (e) {
      flash((e as Error).message || 'The image could not be saved.');
    } finally { setBusy(false); }
  };

  return (
    <GenLayout
      name={name}
      code={code}
      onCopy={record}
      stageClass="dcss__stage--flush"
      preview={<div className="dcss__fill" data-testid="noise-preview" style={{ backgroundColor: normHex(bg), backgroundImage: `url("${uri}")`, backgroundSize: `${o.size}px ${o.size}px` }} />}
      previewActions={<>
        <Button size="sm" variant="secondary" icon="refresh" onClick={() => set({ seed: newSeed() % 1000 })}>New grain</Button>
        <Button size="sm" variant="primary" icon="download" onClick={download} disabled={busy} aria-busy={busy || undefined}>{busy ? 'Saving…' : 'Download PNG'}</Button>
      </>}
      previewNote={msg || 'The tile repeats seamlessly. The PNG is one tile.'}
      controls={<>
        <Group title="Grain">
          <Slider label="Frequency" value={o.frequency} min={0.05} max={2} step={0.05} onChange={(frequency) => set({ frequency })} hint="Higher is finer grain." />
          <Slider label="Detail (octaves)" value={o.octaves} min={1} max={6} onChange={(octaves) => set({ octaves })} />
          <Slider label="Noise opacity" value={o.opacity} min={0} max={100} unit="%" onChange={(opacity) => set({ opacity })} />
          <Slider label="Tile size" value={o.size} min={32} max={512} unit="px" onChange={(size) => set({ size })} />
        </Group>
        <Group title="Colour">
          <Seg label="Grain colour" value={o.mono ? 'grey' : 'tint'} choices={[['grey', 'Grey'], ['tint', 'Tinted']]} onChange={(v) => set({ mono: v === 'grey' })} />
          {!o.mono ? <ColorInput label="Tint" value={o.tint} onChange={(tint) => set({ tint })} /> : null}
          <ColorInput label="Background" value={bg} onChange={setBg} />
          <Toggle label="Transparent PNG (no background)" checked={clear} onChange={setClear} />
        </Group>
      </>}
    />
  );
}
