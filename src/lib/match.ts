// Which tools can open a file. Used by the home page file finder, by tool pages to warn about
// files they cannot open, and to offer the next step for a result.
import { ACCEPT } from '@/engines/kit';
import { POPULAR, RUNNER, TOOLS, type Tool } from '@/tools/registry';

export type Fit = 'exact' | 'family' | 'any' | 'no';

/** How well an accept list ("image/png,.png" or "" for anything) fits a file. */
export function fits(accept: string, file: { name: string; type: string }): Fit {
  const tokens = accept.split(',').map((t) => t.trim().toLowerCase()).filter(Boolean);
  if (!tokens.length) return 'any';
  const name = file.name.toLowerCase();
  const type = (file.type || '').toLowerCase();
  // Longest extension first, so "report.tar.gz" matches ".tar.gz" before ".gz".
  if (tokens.some((t) => t.startsWith('.') && name.endsWith(t))) return 'exact';
  if (type && tokens.includes(type)) return 'exact';
  if (type && tokens.some((t) => t.endsWith('/*') && type.startsWith(t.slice(0, -1)))) return 'family';
  return 'no';
}

const CUSTOM_ACCEPT: Record<string, string> = {
  'image-cropper': ACCEPT.IMAGES.types, 'passport-photo-maker': ACCEPT.IMAGES.types, 'profile-picture-maker': ACCEPT.IMAGES.types,
  'image-color-picker': ACCEPT.IMAGES.types, 'pdf-editor': ACCEPT.PDF.types, 'pdf-signer': ACCEPT.PDF.types,
  'pdf-redactor': ACCEPT.PDF.types, 'pdf-form-filler': ACCEPT.PDF.types,
};
const TEXTLIKE = /^(text\/|application\/(json|xml|javascript|x-yaml|yaml|sql))/;
const TEXT_EXT = /\.(txt|text|log|md|markdown|csv|tsv|json|xml|yaml|yml|html?|css|js|mjs|cjs|sql|svg)$/i;

let cache: Map<string, string> | null = null;
/** Every tool's accept list, built once. Engines are small factories; no library loads here. */
export async function acceptLists(): Promise<Map<string, string>> {
  if (cache) return cache;
  const [{ ENGINES }, { textEngineFor }] = await Promise.all([import('@/engines'), import('@/engines/text')]);
  const map = new Map<string, string>();
  for (const [slug, runner] of Object.entries(RUNNER)) {
    if (runner === 'file') map.set(slug, ENGINES[slug]?.().accept ?? '');
    else if (runner === 'custom') map.set(slug, CUSTOM_ACCEPT[slug] ?? '');
    else {
      // Text tools open text files; only those that name their own types count as exact.
      const e = textEngineFor(slug);
      if (e && e.input !== 'none') map.set(slug, e.accept ?? '.txt,text/plain');
    }
  }
  cache = map;
  return map;
}

export interface Match { tool: Tool; fit: Fit }

/** Tools for a file, best first: tools made for its type, then tools for its family, then any-file tools. */
export async function toolsFor(file: { name: string; type: string }): Promise<{ best: Match[]; any: Match[] }> {
  const lists = await acceptLists();
  const textual = TEXTLIKE.test(file.type) || TEXT_EXT.test(file.name);
  const rank = (t: Tool) => (POPULAR.includes(t.slug) ? 0 : 1);
  const best: Match[] = [], any: Match[] = [];
  for (const tool of TOOLS) {
    const accept = lists.get(tool.slug);
    if (accept === undefined) continue;
    // Generic text tools ("any text file") only show for text, and rank below the specific ones.
    if (RUNNER[tool.slug] === 'text' && !textual) continue;
    const fit = fits(accept, file);
    if (fit === 'exact' || fit === 'family') best.push({ tool, fit });
    else if (fit === 'any') any.push({ tool, fit });
  }
  const order = (a: Match, b: Match) => (a.fit === b.fit ? 0 : a.fit === 'exact' ? -1 : 1) || rank(a.tool) - rank(b.tool);
  best.sort(order);
  return { best, any };
}

/** The formats a file can be converted to, from the conversion tools that open it. */
export function convertsTo(matches: Match[]): { format: string; tool: Tool }[] {
  const out: { format: string; tool: Tool }[] = [];
  for (const { tool } of matches) {
    if (!/ to /i.test(tool.name) || tool.formats.length < 2) continue;
    const format = tool.formats[tool.formats.length - 1];
    if (!out.some((o) => o.format === format)) out.push({ format, tool });
  }
  return out;
}
