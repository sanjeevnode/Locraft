import { useMemo, useState } from 'react';
import { PATTERNS, patternBlock, patternCss, type Pattern, type PatternKind } from '@/engines/more/lib/design-css';
import { ColorInput, GenLayout, Group, Select, Slider, useRecordOnce } from '@/engines/more/lib/design-css-ui';

export default function CssPatternGenerator({ slug, name }: { slug: string; name: string }) {
  const [p, setP] = useState<Pattern>({ kind: 'polka', fg: '#6b5b8c', bg: '#f4f2ee', size: 32, opacity: 80 });
  const record = useRecordOnce(slug);
  const set = (patch: Partial<Pattern>) => setP((x) => ({ ...x, ...patch }));
  const c = useMemo(() => patternCss(p), [p]);
  const code = `.pattern {\n  ${patternBlock(c)}\n}`;

  return (
    <GenLayout
      name={name}
      code={code}
      onCopy={record}
      stageClass="dcss__stage--flush"
      preview={<div className="dcss__fill" data-testid="pattern-preview" style={{ backgroundColor: c.color, backgroundImage: c.image, backgroundSize: c.size, backgroundPosition: c.position }} />}
      previewNote="Made only of CSS gradients: no image files to load."
      controls={<>
        <Group title="Style">
          <Select<PatternKind> label="Pattern" value={p.kind} choices={PATTERNS} onChange={(kind) => set({ kind })} />
          <div className="dcss__row">
            <ColorInput label="Pattern colour" value={p.fg} onChange={(fg) => set({ fg })} />
            <ColorInput label="Background" value={p.bg} onChange={(bg) => set({ bg })} />
          </div>
          <Slider label="Size" value={p.size} min={4} max={200} unit="px" onChange={(size) => set({ size })} />
          <Slider label="Pattern opacity" value={p.opacity} min={0} max={100} unit="%" onChange={(opacity) => set({ opacity })} />
        </Group>
      </>}
    />
  );
}
