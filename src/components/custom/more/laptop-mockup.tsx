import { useCallback, useState } from 'react';
import { DEFAULT_BG, drawLaptop, laptopLayout, type Env, type Fit, type LaptopOptions } from '@/engines/more/lib/image-mockups-draw';
import { BackgroundFields, ColorField, Group, MockupShell, Range, Seg, Toggle, useShot } from '@/engines/more/lib/image-mockups-ui';

const LAPTOP_COLOURS: [string, string][] = [['#c9ccd1', 'Silver'], ['#7d8088', 'Graphite'], ['#2e333d', 'Midnight'], ['#d9c9b4', 'Sand']];

/** A screenshot on a generic laptop: a lid with the screen and a base, in any colour. */
export default function LaptopMockup({ slug, name }: { slug: string; name: string }) {
  const state = useShot();
  const [o, setO] = useState<LaptopOptions>({ color: '#c9ccd1', fit: 'fill', shadow: 45, padding: 96, bg: { ...DEFAULT_BG, gradient: 'slate' }, camera: true });
  const set = <K extends keyof LaptopOptions>(k: K) => (v: LaptopOptions[K]) => setO((p) => ({ ...p, [k]: v }));
  const shot = state.shot;
  const size = shot ? laptopLayout(o) : null;
  const draw = useCallback((env: Env, full: boolean) => { if (shot) drawLaptop(env, full ? shot.full : shot.preview, o); }, [shot, o]);
  const panel = (
    <>
      <Group title="Laptop">
        <Seg<Fit> label="Screenshot" value={o.fit} options={[['fill', 'Fill'], ['fit', 'Fit']]} onChange={set('fit')} />
        <ColorField label="Body colour" value={o.color} onChange={set('color')} presets={LAPTOP_COLOURS} />
        <Toggle label="Camera dot" value={o.camera} onChange={set('camera')} />
        <Range label="Shadow" value={o.shadow} min={0} max={100} suffix="%" onChange={set('shadow')} />
      </Group>
      <BackgroundFields bg={o.bg} onBg={set('bg')} padding={o.padding} onPadding={set('padding')} maxPadding={300} />
      <p className="imk-note">The screen is 16:10. Fill crops the screenshot to it; Fit shows all of it with black bars.</p>
    </>
  );
  return <MockupShell slug={slug} name={name} state={state} size={size} draw={shot ? draw : null} panel={panel} suffix="laptop" checker={o.bg.kind === 'none'}
    dropTitle="Drop a screenshot to put on a laptop" dropHint="Places it on a generic laptop, then saves a PNG." />;
}
