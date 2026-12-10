import { useMemo, useState } from 'react';
import { buttonCss, contrast, shade, type ButtonStyle } from '@/engines/more/lib/design-css';
import { ColorInput, GenLayout, Group, Seg, Select, Slider, Toggle, useRecordOnce } from '@/engines/more/lib/design-css-ui';

type Pin = 'live' | 'hover' | 'active' | 'focus';

export default function CssButtonGenerator({ slug, name }: { slug: string; name: string }) {
  const [s, setS] = useState<ButtonStyle>({
    label: 'Get started', padX: 24, padY: 12, radius: 10, fontSize: 16, weight: '600',
    bg: '#6b5b8c', ink: '#ffffff', borderW: 0, borderC: '#28282e', shadow: 'soft', hoverBg: '#584a76', lift: true, focus: '#f2c14e',
  });
  const [autoHover, setAutoHover] = useState(true);
  const [pin, setPin] = useState<Pin>('live');
  const record = useRecordOnce(slug);
  const set = (patch: Partial<ButtonStyle>) => setS((x) => {
    const next = { ...x, ...patch };
    if (autoHover && patch.bg) next.hoverBg = shade(patch.bg, -0.12);
    return next;
  });

  const code = useMemo(() => buttonCss(s), [s]);
  // The preview uses the same rules, scoped to the stage, with classes that pin a state.
  const previewCss = useMemo(() => {
    const b = '.dcss-btn-stage .button';
    return buttonCss(s, b, { hover: `${b}:hover, ${b}.is-hover`, active: `${b}:active, ${b}.is-active`, focus: `${b}:focus-visible, ${b}.is-focus` });
  }, [s]);
  const ratio = contrast(s.ink, s.bg);

  return (
    <GenLayout
      name={name}
      code={code}
      onCopy={record}
      stageClass="dcss__stage--plain dcss-btn-stage"
      preview={<>
        <style>{previewCss}</style>
        <button type="button" className={['button', pin === 'live' ? '' : `is-${pin}`].join(' ')} data-testid="demo-button">{s.label || 'Button'}</button>
      </>}
      previewNote={
        ratio < 4.5
          ? `Text contrast is ${ratio.toFixed(2)}:1, under the 4.5:1 that WCAG asks for normal text.`
          : `Text contrast is ${ratio.toFixed(2)}:1, which passes WCAG AA for normal text.`
      }
      controls={<>
        <Group title="Show">
          <Seg<Pin> label="State" value={pin} choices={[['live', 'Live'], ['hover', 'Hover'], ['active', 'Pressed'], ['focus', 'Focus']]} onChange={setPin} />
        </Group>
        <Group title="Text">
          <div className="field">
            <label className="field__label" htmlFor="dcss-btn-label">Button text</label>
            <input id="dcss-btn-label" className="textfield" type="text" maxLength={40} value={s.label} onChange={(e) => set({ label: e.target.value })} />
          </div>
          <div className="dcss__stack">
            <Slider label="Font size" value={s.fontSize} min={10} max={40} unit="px" onChange={(fontSize) => set({ fontSize })} />
            <Select label="Weight" value={s.weight} choices={[['400', 'Regular'], ['500', 'Medium'], ['600', 'Semibold'], ['700', 'Bold']]} onChange={(weight) => set({ weight })} />
          </div>
        </Group>
        <Group title="Size and shape">
          <div className="dcss__stack">
            <Slider label="Padding across" value={s.padX} min={0} max={64} unit="px" onChange={(padX) => set({ padX })} />
            <Slider label="Padding down" value={s.padY} min={0} max={40} unit="px" onChange={(padY) => set({ padY })} />
          </div>
          <Slider label="Corner radius" value={s.radius} min={0} max={40} unit="px" onChange={(radius) => set({ radius })} />
          <div className="dcss__stack">
            <Slider label="Border width" value={s.borderW} min={0} max={8} unit="px" onChange={(borderW) => set({ borderW })} />
            <ColorInput label="Border colour" value={s.borderC} onChange={(borderC) => set({ borderC })} />
          </div>
          <Select<ButtonStyle['shadow']> label="Shadow" value={s.shadow} choices={[['none', 'None'], ['soft', 'Soft'], ['lifted', 'Lifted'], ['hard', 'Hard offset']]} onChange={(shadow) => set({ shadow })} />
        </Group>
        <Group title="Colours">
          <div className="dcss__row">
            <ColorInput label="Background" value={s.bg} onChange={(bg) => set({ bg })} />
            <ColorInput label="Text colour" value={s.ink} onChange={(ink) => set({ ink })} />
          </div>
          <Toggle label="Darken on hover automatically" checked={autoHover} onChange={(on) => { setAutoHover(on); if (on) set({ hoverBg: shade(s.bg, -0.12) }); }} />
          {!autoHover ? <ColorInput label="Hover background" value={s.hoverBg} onChange={(hoverBg) => set({ hoverBg })} /> : null}
          <Toggle label="Lift on hover" checked={s.lift} onChange={(lift) => set({ lift })} />
          <ColorInput label="Focus ring" value={s.focus} onChange={(focus) => set({ focus })} />
        </Group>
      </>}
    />
  );
}
