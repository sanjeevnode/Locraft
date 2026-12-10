import { useCallback, useEffect, useRef, useState } from 'react';
import { ASPECTS, DEFAULT_BG, beautyLayout, drawBeauty, type Bar, type BeautyOptions, type Env } from '@/engines/more/lib/image-mockups-draw';
import { BackgroundFields, Group, MOCKUP_FONTS, MockupShell, Range, Seg, SelectField, TextField, loadShot, useFonts, useShot, type Loaded } from '@/engines/more/lib/image-mockups-ui';

/** A screenshot on a background with padding, rounded corners, shadow, an inset edge, a window bar and a caption. */
export default function ScreenshotBeautifier({ slug, name }: { slug: string; name: string }) {
  const state = useShot();
  const fonts = useFonts(MOCKUP_FONTS);
  const [o, setO] = useState<BeautyOptions>({ bg: DEFAULT_BG, padding: 72, radius: 14, shadow: 55, inset: 0, bar: 'none', aspect: 'auto', caption: '', captionAt: 'top', captionColor: 'auto' });
  const set = <K extends keyof BeautyOptions>(k: K) => (v: BeautyOptions[K]) => setO((p) => ({ ...p, [k]: v }));
  // A picture for the background, released when replaced or when the tool closes.
  const [bgName, setBgName] = useState<string | null>(null);
  const [bgShot, setBgShot] = useState<Loaded | null>(null);
  const bgRef = useRef<Loaded | null>(null);
  const bgSeq = useRef(0);
  const [bgError, setBgError] = useState<string | null>(null);
  const openBg = async (f: File | null) => {
    const mine = ++bgSeq.current;
    bgRef.current?.close(); bgRef.current = null; setBgShot(null); setBgName(f?.name ?? null); setBgError(null);
    if (!f) return;
    try {
      const s = await loadShot(f);
      // A newer choice, or the tool closing, wins over a slow decode.
      if (mine !== bgSeq.current) { s.close(); return; }
      bgRef.current = s; setBgShot(s);
    } catch { if (mine === bgSeq.current) { setBgName(null); setBgError('That picture could not be opened, so the gradient is used.'); } }
  };
  useEffect(() => () => { bgSeq.current++; bgRef.current?.close(); bgRef.current = null; }, []);

  const shot = state.shot;
  const size = shot ? beautyLayout(shot.full, o).out : null;
  const draw = useCallback((env: Env, full: boolean) => {
    if (!shot) return;
    const image = bgShot ? (full ? bgShot.full : bgShot.preview) : null;
    // Without a chosen picture, the image background falls back to the gradient.
    const bg = o.bg.kind === 'image' ? (image ? { ...o.bg, image } : { ...o.bg, kind: 'gradient' as const }) : o.bg;
    drawBeauty(env, full ? shot.full : shot.preview, { ...o, bg });
  }, [shot, o, bgShot, fonts]); // eslint-disable-line react-hooks/exhaustive-deps
  const fixed = ASPECTS.find((a) => a.id === o.aspect)?.size;
  const panel = (
    <>
      <Group title="Frame">
        <SelectField label="Canvas size" value={o.aspect} options={ASPECTS.map((a) => [a.id, a.label])} onChange={set('aspect')} />
        <Range label="Corner radius" value={o.radius} min={0} max={40} suffix=" px" onChange={set('radius')} />
        <Range label="Shadow" value={o.shadow} min={0} max={100} suffix="%" onChange={set('shadow')} />
        <Range label="Inset edge" value={o.inset} min={0} max={48} step={2} suffix=" px" onChange={set('inset')} />
        <Seg<Bar> label="Window bar" value={o.bar} options={[['none', 'None'], ['light', 'Light'], ['dark', 'Dark']]} onChange={set('bar')} />
      </Group>
      <Group title="Text">
        <TextField label="Caption" value={o.caption} onChange={set('caption')} placeholder="Optional text" maxLength={120} />
        {o.caption.trim() ? (
          <>
            <Seg<'top' | 'bottom'> label="Caption place" value={o.captionAt} options={[['top', 'Above'], ['bottom', 'Below']]} onChange={set('captionAt')} />
            <Seg<'auto' | 'light' | 'dark'> label="Caption colour" value={o.captionColor ?? 'auto'} options={[['auto', 'Auto'], ['light', 'White'], ['dark', 'Dark']]} onChange={set('captionColor')} />
          </>
        ) : null}
      </Group>
      <BackgroundFields bg={o.bg} onBg={set('bg')} padding={o.padding} onPadding={set('padding')} maxPadding={240} image={{ name: bgName, onFile: (f) => { void openBg(f); } }} />
      {bgError && o.bg.kind === 'image' ? <p className="imk-note" role="status">{bgError}</p> : null}
      {fixed ? <p className="imk-note">Social sizes save at exactly {fixed.w} × {fixed.h} px at 1×, with the screenshot scaled to fit.</p> : null}
    </>
  );
  return <MockupShell slug={slug} name={name} state={state} size={size} draw={shot ? draw : null} panel={panel} suffix="beautified" checker={o.bg.kind === 'none'}
    dropTitle="Drop a screenshot to make it look finished" dropHint="Adds a background, padding, rounded corners and a shadow, then saves a PNG." />;
}
