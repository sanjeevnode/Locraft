import { useCallback, useState } from 'react';
import { DEFAULT_BG, browserLayout, drawBrowser, type BrowserOptions, type Dots, type Env, type Theme } from '@/engines/more/lib/image-mockups-draw';
import { BackgroundFields, Group, MOCKUP_FONTS, MockupShell, Range, Seg, TextField, Toggle, useFonts, useShot } from '@/engines/more/lib/image-mockups-ui';

/** A screenshot in a generic browser window: tabs, address bar, window buttons, radius, shadow and background. */
export default function BrowserMockup({ slug, name }: { slug: string; name: string }) {
  const state = useShot();
  const fonts = useFonts(MOCKUP_FONTS);
  const [o, setO] = useState<BrowserOptions>({ theme: 'light', tabs: true, title: 'My project', url: 'example.com', dots: 'colour', radius: 12, shadow: 50, padding: 64, bg: DEFAULT_BG });
  const set = <K extends keyof BrowserOptions>(k: K) => (v: BrowserOptions[K]) => setO((p) => ({ ...p, [k]: v }));
  const shot = state.shot;
  const size = shot ? browserLayout(shot.full, o) : null;
  // `fonts` changes once the site fonts are ready, so the preview is drawn again with them.
  const draw = useCallback((env: Env, full: boolean) => { if (shot) drawBrowser(env, full ? shot.full : shot.preview, o); }, [shot, o, fonts]); // eslint-disable-line react-hooks/exhaustive-deps
  const panel = (
    <>
      <Group title="Window">
        <Seg<Theme> label="Theme" value={o.theme} options={[['light', 'Light'], ['dark', 'Dark']]} onChange={set('theme')} />
        <Toggle label="Tab strip" value={o.tabs} onChange={set('tabs')} />
        {o.tabs ? <TextField label="Tab title" value={o.title} onChange={set('title')} maxLength={80} /> : null}
        <TextField label="Address" value={o.url} onChange={set('url')} placeholder="example.com" maxLength={200} />
        <Seg<Dots> label="Window buttons" value={o.dots} options={[['colour', 'Colour'], ['grey', 'Grey'], ['none', 'None']]} onChange={set('dots')} />
        <Range label="Corner radius" value={o.radius} min={0} max={32} suffix=" px" onChange={set('radius')} />
        <Range label="Shadow" value={o.shadow} min={0} max={100} suffix="%" onChange={set('shadow')} />
      </Group>
      <BackgroundFields bg={o.bg} onBg={set('bg')} padding={o.padding} onPadding={set('padding')} />
    </>
  );
  return <MockupShell slug={slug} name={name} state={state} size={size} draw={shot ? draw : null} panel={panel} suffix="browser" checker={o.bg.kind === 'none'}
    dropTitle="Drop a screenshot to put in a browser window" dropHint="Adds a browser frame with your own address, then saves a PNG." />;
}
