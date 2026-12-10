import { useState } from 'react';
import { declBlock, neumorph, normHex, px, type LightFrom, type Neu, type NeuShape } from '@/engines/more/lib/design-css';
import { ColorInput, GenLayout, Group, Seg, Select, Slider, useRecordOnce } from '@/engines/more/lib/design-css-ui';

export default function NeumorphismGenerator({ slug, name }: { slug: string; name: string }) {
  const [o, setO] = useState<Neu>({ color: '#e0e5ec', size: 200, radius: 40, distance: 16, intensity: 0.15, blur: 32, shape: 'flat', light: 'top-left' });
  const [autoBlur, setAutoBlur] = useState(true);
  const record = useRecordOnce(slug);
  const set = (patch: Partial<Neu>) => setO((x) => {
    const next = { ...x, ...patch };
    if (autoBlur && patch.distance !== undefined) next.blur = patch.distance * 2;
    return next;
  });
  const r = neumorph(o);
  const decls: [string, string][] = [
    ['width', px(o.size)], ['height', px(o.size)], ['border-radius', px(o.radius)],
    ['background', r.background], ['box-shadow', r.boxShadow],
  ];
  const code = `/* The page behind the shape needs the same colour: */\nbody {\n  background: ${normHex(o.color)};\n}\n\n${declBlock('.neumorphic', decls)}`;

  return (
    <GenLayout
      name={name}
      code={code}
      onCopy={record}
      stageClass="dcss__stage--plain"
      stageStyle={{ background: normHex(o.color) }}
      preview={<div className="dcss-neu" data-testid="neu-shape" style={{ width: `min(${o.size}px, 80%)`, borderRadius: o.radius, background: r.background, boxShadow: r.boxShadow.replace(/\n\s*/g, ' ') }} />}
      previewNote="Soft shadows are low in contrast. Add a border or a label where people must see the edge."
      controls={<>
        <Group title="Shape">
          <Seg<NeuShape> label="Surface" value={o.shape} choices={[['flat', 'Flat'], ['concave', 'Concave'], ['convex', 'Convex'], ['pressed', 'Pressed']]} onChange={(shape) => set({ shape })} />
          <Select<LightFrom> label="Light from" value={o.light} choices={[['top-left', 'Top left'], ['top-right', 'Top right'], ['bottom-right', 'Bottom right'], ['bottom-left', 'Bottom left']]} onChange={(light) => set({ light })} />
          <ColorInput label="Base colour" value={o.color} onChange={(color) => set({ color })} />
        </Group>
        <Group title="Dimensions">
          <div className="dcss__stack">
            <Slider label="Size" value={o.size} min={40} max={400} unit="px" onChange={(size) => set({ size })} />
            <Slider label="Corner radius" value={o.radius} min={0} max={200} unit="px" onChange={(radius) => set({ radius })} />
          </div>
        </Group>
        <Group title="Shadow">
          <Slider label="Distance" value={o.distance} min={1} max={50} unit="px" onChange={(distance) => set({ distance })} />
          <Slider label="Intensity" value={Math.round(o.intensity * 100)} min={1} max={60} unit="%" onChange={(v) => set({ intensity: v / 100 })} hint="How much lighter and darker the two shadows are than the base." />
          <Slider label="Blur" value={o.blur} min={0} max={100} unit="px" onChange={(blur) => { setAutoBlur(false); set({ blur }); }} hint={autoBlur ? 'Follows the distance (twice as much) until you change it.' : undefined} />
        </Group>
      </>}
    />
  );
}
