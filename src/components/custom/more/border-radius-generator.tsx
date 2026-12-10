import { useState } from 'react';
import { radiusValue, type Corners } from '@/engines/more/lib/design-css';
import { ColorInput, GenLayout, Group, Seg, Slider, Toggle, useRecordOnce } from '@/engines/more/lib/design-css-ui';

const CORNERS: [keyof Corners, string][] = [['tl', 'Top left'], ['tr', 'Top right'], ['br', 'Bottom right'], ['bl', 'Bottom left']];
const all = (v: number): Corners => ({ tl: v, tr: v, br: v, bl: v });

export default function BorderRadiusGenerator({ slug, name }: { slug: string; name: string }) {
  const [unit, setUnit] = useState<'px' | '%'>('px');
  const [linked, setLinked] = useState(false);
  const [elliptical, setElliptical] = useState(false);
  const [h, setH] = useState<Corners>({ tl: 48, tr: 12, br: 48, bl: 12 });
  const [v, setV] = useState<Corners>({ tl: 24, tr: 12, br: 24, bl: 12 });
  const [width, setWidth] = useState(280);
  const [height, setHeight] = useState(200);
  const [fill, setFill] = useState('#7d6ca0');
  const record = useRecordOnce(slug);

  const max = unit === '%' ? 100 : 300;
  const setUnitKeep = (u: 'px' | '%') => {
    if (u === unit) return;
    // Convert so the shape stays about the same: % of the box's width (across) and height (down).
    const conv = (c: Corners, side: number): Corners => {
      const f = (x: number) => (u === '%' ? Math.min(100, Math.round((x / side) * 100)) : Math.round((x / 100) * side));
      return { tl: f(c.tl), tr: f(c.tr), br: f(c.br), bl: f(c.bl) };
    };
    setH(conv(h, width));
    setV(conv(v, height));
    setUnit(u);
  };
  const setCorner = (which: 'h' | 'v', k: keyof Corners, x: number) => {
    const set = which === 'h' ? setH : setV;
    set((c) => (linked ? all(x) : { ...c, [k]: x }));
    // Without the elliptical form, both radii of a corner are the same.
    if (!elliptical) (which === 'h' ? setV : setH)((c) => (linked ? all(x) : { ...c, [k]: x }));
  };
  const value = radiusValue(h, unit, elliptical ? v : undefined);
  const code = `.shape {\n  border-radius: ${value};\n}`;

  const sliders = (which: 'h' | 'v') => {
    const c = which === 'h' ? h : v;
    const tail = elliptical ? (which === 'h' ? ', across' : ', down') : '';
    if (linked) return <Slider label={`All corners${tail}`} value={c.tl} min={0} max={max} unit={unit} onChange={(x) => setCorner(which, 'tl', x)} />;
    return (
      <div className="dcss__stack">
        {CORNERS.map(([k, l]) => <Slider key={k} label={`${l}${tail}`} value={c[k]} min={0} max={max} unit={unit} onChange={(x) => setCorner(which, k, x)} />)}
      </div>
    );
  };

  return (
    <GenLayout
      name={name}
      code={code}
      onCopy={record}
      stageClass="dcss__stage--plain"
      preview={<div className="dcss-radius-box" data-testid="radius-box" style={{ width: `min(${width}px, 100%)`, height, borderRadius: value, background: fill }} />}
      controls={<>
        <Group title="Corners">
          <Seg label="Unit" value={unit} choices={[['px', 'Pixels'], ['%', 'Percent']]} onChange={setUnitKeep} />
          <Toggle label="Link all corners" checked={linked} onChange={(on) => { setLinked(on); if (on) { setH(all(h.tl)); setV(all(elliptical ? v.tl : h.tl)); } }} />
          <Toggle label="Elliptical corners" checked={elliptical} onChange={(on) => { setElliptical(on); if (!on) setV(h); }} />
          {sliders('h')}
        </Group>
        {elliptical ? <Group title="Corner height (down)">{sliders('v')}</Group> : null}
        <Group title="Preview box">
          <div className="dcss__stack">
            <Slider label="Width" value={width} min={40} max={600} unit="px" onChange={setWidth} />
            <Slider label="Height" value={height} min={40} max={400} unit="px" onChange={setHeight} />
          </div>
          <ColorInput label="Fill" value={fill} onChange={setFill} />
        </Group>
      </>}
    />
  );
}
