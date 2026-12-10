import { useRef, useState } from 'react';
import { BOX_PRESETS, boxShadowValue, px, type ShadowLayer } from '@/engines/more/lib/design-css';
import { ColorInput, GenLayout, Group, Layers, Presets, Slider, Toggle, useRecordOnce } from '@/engines/more/lib/design-css-ui';

export default function BoxShadowGenerator({ slug, name }: { slug: string; name: string }) {
  const nextId = useRef(1);
  const make = (l: Omit<ShadowLayer, 'id'>): ShadowLayer => ({ ...l, id: nextId.current++ });
  const [layers, setLayers] = useState<ShadowLayer[]>(() => BOX_PRESETS.soft.map(make));
  const [preset, setPreset] = useState('soft');
  const [sel, setSel] = useState(0);
  const [card, setCard] = useState('#ffffff');
  const [page, setPage] = useState('#eef0f4');
  const [radius, setRadius] = useState(16);
  const record = useRecordOnce(slug);

  const i = Math.min(sel, layers.length - 1);
  const layer = layers[i];
  const update = (patch: Partial<ShadowLayer>) => { setPreset(''); setLayers((ls) => ls.map((l, k) => (k === i ? { ...l, ...patch } : l))); };
  const value = boxShadowValue(layers);
  const code = `.card {\n  border-radius: ${px(radius)};\n  box-shadow: ${value};\n}`;

  return (
    <GenLayout
      name={name}
      code={code}
      onCopy={record}
      stageClass="dcss__stage--plain"
      stageStyle={{ background: page }}
      preview={<div className="dcss-shadow-card" data-testid="shadow-card" style={{ background: card, borderRadius: radius, boxShadow: value.replace(/\n\s*/g, ' ') }} />}
      previewNote="The card and page colours are only for the preview."
      controls={<>
        <Group title="Shadow">
          <Presets items={[['soft', 'Soft'], ['sharp', 'Sharp'], ['floating', 'Floating'], ['inner', 'Inner']]} active={preset} onPick={(k) => { setLayers(BOX_PRESETS[k].map(make)); setSel(0); setPreset(k); }} />
          <Layers count={layers.length} selected={i}
            onSelect={setSel}
            onAdd={() => { setPreset(''); setLayers((ls) => [...ls, make({ x: 0, y: 8, blur: 16, spread: 0, color: '#1f2433', alpha: 0.2, inset: false })]); setSel(layers.length); }}
            onRemove={() => { setPreset(''); setLayers((ls) => ls.filter((_, k) => k !== i)); setSel(Math.max(0, i - 1)); }} />
        </Group>
        {layer ? (
          <Group title={`Layer ${i + 1}`}>
            <div className="dcss__stack">
              <Slider label="X offset" value={layer.x} min={-100} max={100} unit="px" onChange={(x) => update({ x })} />
              <Slider label="Y offset" value={layer.y} min={-100} max={100} unit="px" onChange={(y) => update({ y })} />
              <Slider label="Blur" value={layer.blur} min={0} max={200} unit="px" onChange={(blur) => update({ blur })} />
              <Slider label="Spread" value={layer.spread} min={-100} max={100} unit="px" onChange={(spread) => update({ spread })} />
            </div>
            <ColorInput label="Shadow colour" value={layer.color} onChange={(color) => update({ color })} />
            <Slider label="Shadow opacity" value={Math.round(layer.alpha * 100)} min={0} max={100} unit="%" onChange={(a) => update({ alpha: a / 100 })} />
            <Toggle label="Inset (inside the box)" checked={layer.inset} onChange={(inset) => update({ inset })} />
          </Group>
        ) : null}
        <Group title="Preview card">
          <div className="dcss__row">
            <ColorInput label="Card colour" value={card} onChange={setCard} />
            <ColorInput label="Page colour" value={page} onChange={setPage} />
          </div>
          <Slider label="Corner radius" value={radius} min={0} max={100} unit="px" onChange={setRadius} />
        </Group>
      </>}
    />
  );
}
