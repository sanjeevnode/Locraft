import { useCallback, useState } from 'react';
import { DEFAULT_BG, drawWindowsWindow, windowLayout, type Env, type Theme, type WindowOptions } from '@/engines/more/lib/image-mockups-draw';
import { BackgroundFields, Group, MOCKUP_FONTS, MockupShell, Range, Seg, TextField, useFonts, useShot } from '@/engines/more/lib/image-mockups-ui';

/** A screenshot in a Windows 11-style window: title on the left, minimise, maximise and close drawn as lines. */
export default function WindowsWindowFrame({ slug, name }: { slug: string; name: string }) {
  const state = useShot();
  const fonts = useFonts(MOCKUP_FONTS);
  const [o, setO] = useState<WindowOptions>({ theme: 'light', title: 'Untitled', dots: 'none', radius: 8, shadow: 45, padding: 64, bg: { ...DEFAULT_BG, gradient: 'sea' } });
  const set = <K extends keyof WindowOptions>(k: K) => (v: WindowOptions[K]) => setO((p) => ({ ...p, [k]: v }));
  const shot = state.shot;
  const size = shot ? windowLayout(shot.full, o.padding) : null;
  const draw = useCallback((env: Env, full: boolean) => { if (shot) drawWindowsWindow(env, full ? shot.full : shot.preview, o); }, [shot, o, fonts]); // eslint-disable-line react-hooks/exhaustive-deps
  const panel = (
    <>
      <Group title="Window">
        <Seg<Theme> label="Theme" value={o.theme} options={[['light', 'Light'], ['dark', 'Dark']]} onChange={set('theme')} />
        <TextField label="Title" value={o.title} onChange={set('title')} maxLength={100} placeholder="No title" />
        <Range label="Corner radius" value={o.radius} min={0} max={24} suffix=" px" onChange={set('radius')} />
        <Range label="Shadow" value={o.shadow} min={0} max={100} suffix="%" onChange={set('shadow')} />
      </Group>
      <BackgroundFields bg={o.bg} onBg={set('bg')} padding={o.padding} onPadding={set('padding')} />
    </>
  );
  return <MockupShell slug={slug} name={name} state={state} size={size} draw={shot ? draw : null} panel={panel} suffix="window" checker={o.bg.kind === 'none'}
    dropTitle="Drop a screenshot to frame" dropHint="Puts it in a Windows 11-style window with a title bar, then saves a PNG." />;
}
