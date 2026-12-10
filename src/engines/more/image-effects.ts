// Engines for src/tools/more/image-effects.ts: one file tool per effect, all on the same pixel loops
// (src/engines/more/lib/image-effects.ts). Photos are worked on in rows, yielding to the page as they go.
import { ACCEPT, plural, tog, type EachEngine, type Engine, type ExpandEngine, type Options, type Output, type Progress } from '../kit';
import { ToolError } from '../errors';
import { CVD_TYPES, EFFECTS, makeTick, simulateCvd, type CvdType, type Effect } from './lib/image-effects';
import { FORMAT_OPTION, effectName, openFull, outputType, release, saveFull } from './lib/image-effects-io';

const TRANSPARENCY = 'Transparency is kept in PNG and WebP; JPG puts see-through parts on white.';

async function applyEffect(file: File, effect: Effect, o: Options, progress: Progress): Promise<Output> {
  const { sameFormat } = await import('../image');
  const p = await openFull(file);
  try {
    progress(0.1);
    await effect.apply(p.image, o, { scale: p.width / p.originalWidth, tick: makeTick((f) => progress(0.1 + f * 0.8)) });
    progress(0.92);
    const type = outputType(o, file, sameFormat);
    return { blob: await saveFull(p, type), name: effectName(file, effect.suffix, type) };
  } finally {
    release(p);
  }
}

function effectTool(effect: Effect): EachEngine {
  return {
    mode: 'each', accept: ACCEPT.IMAGES.types, acceptLabel: ACCEPT.IMAGES.label,
    options: [...effect.options, FORMAT_OPTION],
    note: effect.note ? `${effect.note} ${TRANSPARENCY}` : TRANSPARENCY,
    action: (n) => `${effect.verb} ${plural(n, 'image')}`,
    run: (file, o, progress) => applyEffect(file, effect, o, progress),
  };
}

const colourBlindness = (): ExpandEngine => ({
  mode: 'expand', accept: ACCEPT.IMAGES.types, acceptLabel: ACCEPT.IMAGES.label,
  options: [...CVD_TYPES.map(([id, label, why]) => tog(id, `${label} (${why})`, id === 'protanopia' || id === 'deuteranopia' || id === 'tritanopia')), FORMAT_OPTION],
  note: 'One picture per type you choose, using the Machado (2009) model in linear light: full strength for the -opia types, 0.6 for the milder -omaly types. It shows roughly what people see; each person differs.',
  action: (n) => `Simulate on ${plural(n, 'image')}`,
  run: async (file, o, progress) => {
    const chosen = CVD_TYPES.filter(([id]) => o[id]).map(([id]) => id);
    if (!chosen.length) throw new ToolError('invalid_input', 'Choose at least one type of colour blindness to simulate.');
    const { sameFormat } = await import('../image');
    const p = await openFull(file);
    const original = new Uint8ClampedArray(p.image.data);
    const type = outputType(o, file, sameFormat);
    const out: Output[] = [];
    const span = 0.9 / chosen.length;
    try {
      for (let k = 0; k < chosen.length; k++) {
        if (k) p.image.data.set(original);
        await simulateCvd(p.image, chosen[k] as CvdType, makeTick((f) => progress(0.05 + span * (k + f * 0.8))));
        out.push({ blob: await saveFull(p, type), name: effectName(file, chosen[k], type) });
        progress(0.05 + span * (k + 1));
      }
    } finally {
      release(p);
    }
    return out;
  },
});

export const FILE_ENGINES: Record<string, () => Engine> = {
  ...Object.fromEntries(EFFECTS.filter((e) => e.id !== 'cvd').map((e) => [e.slug, () => effectTool(e)])),
  'color-blindness-simulator': colourBlindness,
};
