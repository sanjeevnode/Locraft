import { useCallback, useState } from 'react';
import { DEFAULT_BG, TABLET, drawSlab, slabLayout, type Camera, type Env, type Fit, type Orientation, type SlabOptions } from '@/engines/more/lib/image-mockups-draw';
import { BODY_COLOURS, BackgroundFields, ColorField, Group, MockupShell, Range, Seg, Toggle, useShot } from '@/engines/more/lib/image-mockups-ui';

/** A screenshot on a generic tablet: bezel colour, camera dot, buttons, portrait or landscape. */
export default function TabletMockup({ slug, name }: { slug: string; name: string }) {
  const state = useShot();
  const [o, setO] = useState<SlabOptions>({ color: '#4b4f58', camera: 'dot', buttons: true, orientation: 'landscape', fit: 'fill', shadow: 50, padding: 96, bg: { ...DEFAULT_BG, gradient: 'mint' } });
  const set = <K extends keyof SlabOptions>(k: K) => (v: SlabOptions[K]) => setO((p) => ({ ...p, [k]: v }));
  const shot = state.shot;
  const size = shot ? slabLayout(TABLET, o) : null;
  const draw = useCallback((env: Env, full: boolean) => { if (shot) drawSlab(env, full ? shot.full : shot.preview, TABLET, o, 'tablet'); }, [shot, o]);
  const panel = (
    <>
      <Group title="Tablet">
        <Seg<Orientation> label="Orientation" value={o.orientation} options={[['portrait', 'Portrait'], ['landscape', 'Landscape']]} onChange={set('orientation')} />
        <Seg<Fit> label="Screenshot" value={o.fit} options={[['fill', 'Fill'], ['fit', 'Fit']]} onChange={set('fit')} />
        <Seg<Camera> label="Camera" value={o.camera} options={[['dot', 'Dot'], ['none', 'None']]} onChange={set('camera')} />
        <ColorField label="Bezel colour" value={o.color} onChange={set('color')} presets={BODY_COLOURS} />
        <Toggle label="Buttons" value={o.buttons} onChange={set('buttons')} />
        <Range label="Shadow" value={o.shadow} min={0} max={100} suffix="%" onChange={set('shadow')} />
      </Group>
      <BackgroundFields bg={o.bg} onBg={set('bg')} padding={o.padding} onPadding={set('padding')} maxPadding={300} />
      <p className="imk-note">Fill crops the screenshot to the screen. Fit shows all of it, with black bars where the shapes differ.</p>
    </>
  );
  return <MockupShell slug={slug} name={name} state={state} size={size} draw={shot ? draw : null} panel={panel} suffix="tablet" checker={o.bg.kind === 'none'}
    dropTitle="Drop a screenshot to put on a tablet" dropHint="Places it on a generic tablet frame, then saves a PNG." />;
}
