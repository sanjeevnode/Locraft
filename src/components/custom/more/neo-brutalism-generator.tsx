import { useMemo, useState } from 'react';
import { BRUTAL_PRESETS, brutalCss, contrast, type Brutal } from '@/engines/more/lib/design-css';
import { ColorInput, GenLayout, Group, Presets, Slider, Toggle, useRecordOnce } from '@/engines/more/lib/design-css-ui';

export default function NeoBrutalismGenerator({ slug, name }: { slug: string; name: string }) {
  const [b, setB] = useState<Brutal>({ ...BRUTAL_PRESETS.lemon });
  const [preset, setPreset] = useState('lemon');
  const [pressed, setPressed] = useState(false);
  const record = useRecordOnce(slug);
  const set = (patch: Partial<Brutal>) => { setPreset(''); setB((x) => ({ ...x, ...patch })); };

  const code = useMemo(() => brutalCss(b), [b]);
  // The same rules in the preview, scoped to the stage, plus a class that pins the pressed state.
  const previewCss = useMemo(
    () => code
      .replace(/\.brutal-/g, '.dcss-brutal .brutal-')
      .replace('.dcss-brutal .brutal-button:active {', '.dcss-brutal .brutal-button:active, .dcss-brutal .brutal-button.is-pressed {'),
    [code],
  );
  const low = contrast(b.ink, b.fill) < 4.5;

  return (
    <GenLayout
      name={name}
      code={code}
      onCopy={record}
      stageClass="dcss__stage--plain"
      stageStyle={{ background: '#fdfcf7' }}
      preview={
        <div className="dcss-brutal">
          <style>{previewCss}</style>
          <div className="brutal-card" data-testid="brutal-card">
            <h3 className="dcss-brutal__title">Loud and clear</h3>
            <p className="dcss-brutal__text">Thick borders, flat colour and a hard shadow.</p>
            <button type="button" className={['brutal-button', pressed ? 'is-pressed' : ''].join(' ')} data-testid="brutal-button">Press me</button>
          </div>
        </div>
      }
      previewNote={low ? 'The text is hard to read on this fill. Pick a darker text colour or a lighter fill.' : 'Press the button, or turn on Show pressed, to see the pressed state.'}
      controls={<>
        <Group title="Style">
          <Presets items={[['lemon', 'Lemon'], ['bubblegum', 'Bubblegum'], ['mint', 'Mint'], ['sky', 'Sky'], ['tomato', 'Tomato']]} active={preset} onPick={(k) => { setB({ ...BRUTAL_PRESETS[k] }); setPreset(k); }} />
          <Toggle label="Show pressed" checked={pressed} onChange={setPressed} />
        </Group>
        <Group title="Colours">
          <div className="dcss__row">
            <ColorInput label="Button fill" value={b.fill} onChange={(fill) => set({ fill })} />
            <ColorInput label="Card fill" value={b.card} onChange={(card) => set({ card })} />
          </div>
          <ColorInput label="Border and text" value={b.ink} onChange={(ink) => set({ ink })} />
        </Group>
        <Group title="Edges">
          <div className="dcss__stack">
            <Slider label="Border width" value={b.border} min={1} max={8} unit="px" onChange={(border) => set({ border })} />
            <Slider label="Corner radius" value={b.radius} min={0} max={24} unit="px" onChange={(radius) => set({ radius })} />
            <Slider label="Shadow across" value={b.dx} min={0} max={16} unit="px" onChange={(dx) => set({ dx })} />
            <Slider label="Shadow down" value={b.dy} min={0} max={16} unit="px" onChange={(dy) => set({ dy })} />
          </div>
        </Group>
      </>}
    />
  );
}
