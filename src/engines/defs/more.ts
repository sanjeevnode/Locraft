// Archive formats that need libarchive (RAR, 7Z).
import { ACCEPT, plural, txt, type Engine, type ExpandEngine } from '../kit';

function extractor(accept: { types: string; label: string }): ExpandEngine {
  return {
    mode: 'expand', accept: accept.types, acceptLabel: accept.label,
    options: [txt('password', 'Password (only if the archive has one)', '', 'Leave empty if there is none')],
    note: 'The first time, the archive reader (about 1 MB) loads from Locraft. Only open archives you trust.',
    action: (n) => `Extract ${plural(n, 'archive')}`,
    run: async (file, o, progress) => { progress(0.1); return (await import('../archive')).extractArchive(file, String(o.password), progress); },
  };
}

export const MORE_ENGINES: Record<string, () => Engine> = {
  'rar-extractor': () => extractor(ACCEPT.RAR),
  '7z-extractor': () => extractor(ACCEPT.SEVENZ),
};
