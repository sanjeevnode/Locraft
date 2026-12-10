import { useRef, useState } from 'react';
import { normHex, px, textPreset, textShadowValue, type TextShadowLayer } from '@/engines/more/lib/design-css';
import { ColorInput, GenLayout, Group, Layers, Presets, Select, Slider, useRecordOnce } from '@/engines/more/lib/design-css-ui';

const FONTS: [string, string][] = [
  ['display', 'Bricolage Grotesque'],
  ['sans', 'Instrument Sans'],
  ['serif', 'Instrument Serif italic'],
  ['mono', 'JetBrains Mono'],
];
const FAMILY: Record<string, string> = {
  display: '"Bricolage Grotesque", system-ui, sans-serif',
  sans: '"Instrument Sans", system-ui, sans-serif',
  serif: '"Instrument Serif", Georgia, serif',
  mono: '"JetBrains Mono", ui-monospace, monospace',
};

export default function TextShadowGenerator({ slug, name }: { slug: string; name: string }) {
  const nextId = useRef(1);
  const withIds = (ls: Omit<TextShadowLayer, 'id'>[]) => ls.map((l) => ({ ...l, id: nextId.current++ }));
  const first = textPreset('neon');
  const [layers, setLayers] = useState<TextShadowLayer[]>(() => withIds(first.layers));
  const [preset, setPreset] = useState('neon');
  const [sel, setSel] = useState(0);
  const [text, setText] = useState('Glow on');
  const [ink, setInk] = useState(first.text);
  const [bg, setBg] = useState(first.bg);
  const [size, setSize] = useState(72);
  const [weight, setWeight] = useState('700');
  const [font, setFont] = useState('display');
  const record = useRecordOnce(slug);

  const i = Math.min(sel, layers.length - 1);
  const layer = layers[i];
  const update = (patch: Partial<TextShadowLayer>) => { setPreset(''); setLayers((ls) => ls.map((l, k) => (k === i ? { ...l, ...patch } : l))); };
  const value = textShadowValue(layers);
  const code = `.shadow-text {\n  color: ${normHex(ink)};\n  font-size: ${px(size)};\n  font-weight: ${weight};\n  text-shadow: ${value};\n}`;

  return (
    <GenLayout
      name={name}
      code={code}
      onCopy={record}
      stageClass="dcss__stage--plain"
      stageStyle={{ background: bg }}
      preview={
        <p className="dcss-text-demo" data-testid="shadow-text" style={{ color: ink, fontSize: `clamp(24px, ${size / 9.6}vw, ${size}px)`, fontWeight: Number(weight), fontFamily: FAMILY[font], fontStyle: font === 'serif' ? 'italic' : undefined, textShadow: value.replace(/\n\s*/g, ' ') }}>
          {text || 'Your text'}
        </p>
      }
      previewNote="The font, sizes and colours are for the preview; the CSS uses your font."
      controls={<>
        <Group title="Text">
          <div className="field">
            <label className="field__label" htmlFor="dcss-text">Preview text</label>
            <input id="dcss-text" className="textfield" type="text" value={text} maxLength={80} onChange={(e) => setText(e.target.value)} />
          </div>
          <Select label="Font" value={font} choices={FONTS} onChange={setFont} />
          <div className="dcss__stack">
            <Slider label="Font size" value={size} min={16} max={160} unit="px" onChange={setSize} />
            <Select label="Weight" value={weight} choices={[['400', 'Regular'], ['600', 'Semibold'], ['700', 'Bold'], ['800', 'Extra bold']]} onChange={setWeight} />
          </div>
          <div className="dcss__row">
            <ColorInput label="Text colour" value={ink} onChange={setInk} />
            <ColorInput label="Background" value={bg} onChange={setBg} />
          </div>
        </Group>
        <Group title="Shadow">
          <Presets items={[['glow', 'Glow'], ['long', 'Long shadow'], ['3d', '3D'], ['outline', 'Outline'], ['neon', 'Neon']]} active={preset} onPick={(k) => {
            const p = textPreset(k);
            setLayers(withIds(p.layers)); setInk(p.text); setBg(p.bg); setSel(0); setPreset(k);
          }} />
          <Layers count={layers.length} selected={i} max={40}
            onSelect={setSel}
            onAdd={() => { setPreset(''); setLayers((ls) => [...ls, ...withIds([{ x: 2, y: 2, blur: 4, color: '#000000', alpha: 0.4 }])]); setSel(layers.length); }}
            onRemove={() => { setPreset(''); setLayers((ls) => ls.filter((_, k) => k !== i)); setSel(Math.max(0, i - 1)); }} />
        </Group>
        {layer ? (
          <Group title={`Layer ${i + 1}`}>
            <div className="dcss__stack">
              <Slider label="X offset" value={layer.x} min={-50} max={50} unit="px" onChange={(x) => update({ x })} />
              <Slider label="Y offset" value={layer.y} min={-50} max={50} unit="px" onChange={(y) => update({ y })} />
            </div>
            <Slider label="Blur" value={layer.blur} min={0} max={100} unit="px" onChange={(blur) => update({ blur })} />
            <ColorInput label="Shadow colour" value={layer.color} onChange={(color) => update({ color })} />
            <Slider label="Shadow opacity" value={Math.round(layer.alpha * 100)} min={0} max={100} unit="%" onChange={(a) => update({ alpha: a / 100 })} />
          </Group>
        ) : null}
      </>}
    />
  );
}
