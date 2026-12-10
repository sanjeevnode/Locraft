import { useEffect, useState, type KeyboardEvent } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/tool/Field';
import { ContinueWith } from '@/components/tool/ContinueWith';
import { ErrorNote, Workbench } from '@/components/custom/shared';
import { ACCEPT, type Options, type Output } from '@/engines/kit';
import { messageFor } from '@/engines/errors';
import { downloadBlob } from '@/lib/download';
import { recordUse } from '@/lib/history';
import { formatBytes } from '@/lib/format';
import { Aborted, EFFECTS, defaultsOf, makeTick, type Effect, type EffectId, type Img } from '@/engines/more/lib/image-effects';
import { FORMAT_OPTION } from '@/engines/more/lib/image-effects-io';
import { ImgCanvas, copyImg, shrink, useOnce, usePicture } from '@/engines/more/lib/image-effects-ui';
// Inlined, so these styles load only on this page, not on every tool page.
import css from './image-effects.css?inline';

const PREVIEW_SIDE = 1400;
const THUMB_SIDE = 220;

const allDefaults = () => Object.fromEntries(EFFECTS.map((e) => [e.id, defaultsOf(e)])) as Record<EffectId, Options>;

/** Applies one effect to a copy of a working image. */
async function render(effect: Effect, o: Options, base: Img, scale: number, signal?: { aborted: boolean }): Promise<Img> {
  const img = copyImg(base);
  await effect.apply(img, o, { scale, tick: makeTick(undefined, signal) });
  return img;
}

export default function ImageEffects({ slug, name }: { slug: string; name: string }) {
  const [file, setFile] = useState<File | null>(null);
  const { pic, error, loading } = usePicture(file, PREVIEW_SIDE);
  const [effectId, setEffectId] = useState<EffectId>('sepia');
  const [opts, setOpts] = useState<Record<EffectId, Options>>(allDefaults);
  const [format, setFormat] = useState('same');
  const [view, setView] = useState<Img | null>(null);
  const [thumbs, setThumbs] = useState<Partial<Record<EffectId, Img>>>({});
  const [thumbBase, setThumbBase] = useState<Img | null>(null);
  const [compare, setCompare] = useState(false);
  const [rendering, setRendering] = useState(false);
  const [busy, setBusy] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [result, setResult] = useState<Output | null>(null);
  const once = useOnce();
  const effect = EFFECTS.find((e) => e.id === effectId)!;
  const o = opts[effectId];
  const scale = pic ? pic.img.width / pic.width : 1;

  const open = (f: File | null) => { setFile(f); setResult(null); setNotice(null); setView(null); setThumbs({}); setCompare(false); once.reset(); };

  // Small previews of every effect, made one after another once the picture is open.
  useEffect(() => {
    if (!pic) { setThumbBase(null); return; }
    const small = shrink(pic.img, THUMB_SIDE);
    setThumbBase(small);
    const signal = { aborted: false };
    (async () => {
      for (const e of EFFECTS) {
        try {
          const img = await render(e, defaultsOf(e), small, small.width / pic.width, signal);
          if (signal.aborted) return;
          setThumbs((t) => ({ ...t, [e.id]: img }));
        } catch (err) { if (err instanceof Aborted) return; }
      }
    })();
    return () => { signal.aborted = true; };
  }, [pic]);

  // The large preview (and the chosen effect's small one) follow the settings.
  useEffect(() => {
    if (!pic) return;
    const signal = { aborted: false };
    setRendering(true);
    const frame = requestAnimationFrame(async () => {
      try {
        const img = await render(effect, o, pic.img, scale, signal);
        if (signal.aborted) return;
        setView(img);
        setRendering(false);
        if (thumbBase) {
          const small = await render(effect, o, thumbBase, thumbBase.width / pic.width, signal);
          if (!signal.aborted) setThumbs((t) => ({ ...t, [effect.id]: small }));
        }
      } catch (err) {
        if (!(err instanceof Aborted)) { setNotice(messageFor(err).message); setRendering(false); }
      }
    });
    return () => { signal.aborted = true; cancelAnimationFrame(frame); };
  }, [pic, effect, o, thumbBase]);

  const setOption = (id: string, v: string | number | boolean) => { setOpts((all) => ({ ...all, [effectId]: { ...all[effectId], [id]: v } })); setResult(null); };
  const pick = (id: EffectId) => { setEffectId(id); setResult(null); setCompare(false); };

  /** Full size: open the original again, apply the effect in steps with progress, then save. */
  async function download() {
    if (!file || busy !== null) return;
    setBusy(0); setNotice(null);
    const io = await import('@/engines/more/lib/image-effects-io');
    const { sameFormat } = await import('@/engines/image');
    let p: Awaited<ReturnType<typeof io.openFull>> | null = null;
    try {
      p = await io.openFull(file);
      setBusy(5);
      await effect.apply(p.image, o, { scale: p.width / p.originalWidth, tick: makeTick((f) => setBusy(Math.round(5 + f * 85))) });
      setBusy(92);
      const type = io.outputType({ format }, file, sameFormat);
      const out = { blob: await io.saveFull(p, type), name: io.effectName(file, effect.suffix, type) };
      downloadBlob(out.blob, out.name);
      setResult(out);
      once.run(() => recordUse(slug, 1, {}));
      if (p.scaled) setNotice(`This photo was too large for this device at full size, so it was saved at ${p.width} × ${p.height} pixels.`);
    } catch (err) {
      setNotice(messageFor(err).message);
    } finally {
      if (p) io.release(p);
      setBusy(null);
    }
  }

  // Arrow keys move between effects, as in any radio group.
  const onStripKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const dir = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    const i = EFFECTS.findIndex((x) => x.id === effectId);
    let next = -1;
    if (dir) next = (i + dir + EFFECTS.length) % EFFECTS.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = EFFECTS.length - 1;
    if (next < 0) return;
    e.preventDefault();
    pick(EFFECTS[next].id);
    (e.currentTarget.querySelectorAll('button')[next] as HTMLButtonElement | undefined)?.focus();
  };

  const visible = effect.options.filter((s) => !s.when || s.when(o));
  const shown = compare ? pic?.img ?? null : view;

  const below = notice || result ? (
    <div className="fx-below">
      {notice ? <Alert tone={result ? 'warning' : 'danger'} title={result ? 'Saved smaller' : 'Could not finish'}>{notice}</Alert> : null}
      {result ? (
        <>
          <Alert tone="success" title={`${result.name} downloaded`}>{formatBytes(result.blob.size)}, made on this device. Nothing was uploaded.</Alert>
          <ContinueWith slug={slug} results={[result]} />
        </>
      ) : null}
    </div>
  ) : undefined;

  return (
    <>
      <style>{css}</style>
      <Workbench
        label={name}
        file={file}
        onFile={open}
        accept={ACCEPT.IMAGES.label}
        acceptTypes={ACCEPT.IMAGES.types}
        dropTitle="Drop a photo to try effects on"
        dropHint="Shows every effect on your photo. Pick one, tune it, and save it at full size."
        meta={pic ? `${pic.width} × ${pic.height} px, ${formatBytes(file?.size ?? 0)}` : undefined}
        download={{ onClick: download, disabled: !pic, busy: busy !== null }}
        loading={loading}
        foot={busy !== null ? (
          <div className="fx-progress" role="status" aria-live="polite">
            <span>Applying {effect.label.toLowerCase()} at full size</span>
            <progress max={100} value={busy} aria-label="Progress" />
            <span className="fx-progress__pct">{busy}%</span>
          </div>
        ) : undefined}
        below={below}
      >
        <ErrorNote text={error} />
        {pic ? (
          <div className="fx">
            <div className="fx__stage">
              <div className="fx__frame" aria-busy={rendering || undefined}>
                <ImgCanvas img={shown} className="fx__view" label={compare ? 'The original photo' : `The photo with ${effect.label.toLowerCase()}`} />
              </div>
              <p className="fx__caption">
                <span>{compare ? 'Original' : `${effect.label}, preview`}</span>
                <span className="fx__caption-note">Saved at full size, {pic.width} × {pic.height} px</span>
              </p>
            </div>
            <section className="fx__panel" aria-label={`${effect.label} settings`}>
              <div className="fx__panel-head">
                <h2 className="h-section fx__title">{effect.label}</h2>
                <Button size="sm" variant="ghost" onClick={() => { setOpts((all) => ({ ...all, [effectId]: defaultsOf(effect) })); setResult(null); }}>Reset</Button>
              </div>
              {visible.map((spec) => <Field key={`${effectId}-${spec.id}`} spec={spec} value={o[spec.id]} onChange={(v) => setOption(spec.id, v)} />)}
              <Field spec={FORMAT_OPTION} value={format} onChange={(v) => { setFormat(String(v)); setResult(null); }} />
              <button type="button" className="fx__compare" aria-pressed={compare} onClick={() => setCompare((c) => !c)}>
                {compare ? 'Showing the original' : 'Compare with the original'}
              </button>
            </section>
            <div className="fx__strip" role="radiogroup" aria-label="Effects" onKeyDown={onStripKey}>
              {EFFECTS.map((e) => {
                const on = e.id === effectId;
                return (
                  <button key={e.id} type="button" role="radio" aria-checked={on} tabIndex={on ? 0 : -1} className="fx__thumb" onClick={() => pick(e.id)}>
                    <span className="fx__thumb-pic">
                      {thumbs[e.id] ? <ImgCanvas img={thumbs[e.id]!} className="fx__thumb-canvas" label="" /> : <span className="fx__thumb-wait" aria-hidden="true" />}
                    </span>
                    <span className="fx__thumb-label">{e.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}
      </Workbench>
    </>
  );
}
