// A small font file reader for Font Preview: TrueType and OpenType (sfnt), WOFF and the header of WOFF2.
// It reads names (family, style, version), the glyph count, weight and italic flags, the variable-font axes
// and named instances (fvar), and which characters the font maps (cmap). Decompression is passed in, so the
// same code runs in the browser (fflate) and in unit tests (node:zlib).

export interface FontAxis { tag: string; name: string; min: number; def: number; max: number; hidden: boolean }
export interface FontInstance { name: string; coords: Record<string, number> }
export interface FontInfo {
  container: 'TrueType' | 'OpenType' | 'WOFF' | 'WOFF2' | 'Collection';
  outlines: 'TrueType' | 'CFF' | 'unknown';
  family?: string; style?: string; fullName?: string; version?: string; postscript?: string;
  designer?: string; manufacturer?: string; copyright?: string; license?: string;
  glyphs?: number; unitsPerEm?: number; weight?: number; italic?: boolean;
  axes: FontAxis[]; instances: FontInstance[];
  /** Mapped characters, in order (may be capped). */
  codepoints: number[];
  codepointCount: number;
  tables: string[];
  /** True when the tables could not be unpacked (WOFF2 here), so only the directory was read. */
  partial: boolean;
}
export interface Unpackers {
  /** zlib inflate, for WOFF tables. */
  inflate?: (data: Uint8Array) => Uint8Array | Promise<Uint8Array>;
  /** Brotli, for WOFF2. Browsers do not offer one yet. */
  brotli?: (data: Uint8Array) => Uint8Array | Promise<Uint8Array>;
}
export class FontError extends Error {}

const tagOf = (v: DataView, o: number) => String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));
const fixed = (v: DataView, o: number) => v.getInt32(o) / 65536;
const MAX_CODEPOINTS = 70_000;

/** The kind of font file, from its first four bytes. */
export function fontKind(bytes: Uint8Array): FontInfo['container'] | null {
  if (bytes.length < 12) return null;
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const t = tagOf(v, 0);
  if (v.getUint32(0) === 0x00010000 || t === 'true') return 'TrueType';
  if (t === 'OTTO') return 'OpenType';
  if (t === 'wOFF') return 'WOFF';
  if (t === 'wOF2') return 'WOFF2';
  if (t === 'ttcf') return 'Collection';
  return null;
}

/** Table bytes by tag. */
type Tables = Map<string, Uint8Array>;

function sfntTables(bytes: Uint8Array, offset = 0): Tables {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const n = v.getUint16(offset + 4);
  const tables: Tables = new Map();
  for (let i = 0; i < n; i++) {
    const r = offset + 12 + i * 16;
    if (r + 16 > bytes.length) throw new FontError('The table list is cut short.');
    const tag = tagOf(v, r), off = v.getUint32(r + 8), len = v.getUint32(r + 12);
    if (off + len > bytes.length) throw new FontError(`The ${tag.trim()} table runs past the end of the file.`);
    tables.set(tag, bytes.subarray(off, off + len));
  }
  return tables;
}

async function woffTables(bytes: Uint8Array, u: Unpackers): Promise<{ tables: Tables; flavor: number }> {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const flavor = v.getUint32(4);
  const n = v.getUint16(12);
  const tables: Tables = new Map();
  for (let i = 0; i < n; i++) {
    const r = 44 + i * 20;
    if (r + 20 > bytes.length) throw new FontError('The table list is cut short.');
    const tag = tagOf(v, r), off = v.getUint32(r + 4), comp = v.getUint32(r + 8), orig = v.getUint32(r + 12);
    if (off + comp > bytes.length) throw new FontError(`The ${tag.trim()} table runs past the end of the file.`);
    const raw = bytes.subarray(off, off + comp);
    if (comp === orig) tables.set(tag, raw);
    else if (u.inflate) tables.set(tag, await u.inflate(raw));
  }
  return { tables, flavor };
}

const WOFF2_TAGS = ['cmap', 'head', 'hhea', 'hmtx', 'maxp', 'name', 'OS/2', 'post', 'cvt ', 'fpgm', 'glyf', 'loca', 'prep', 'CFF ', 'VORG', 'EBDT', 'EBLC',
  'gasp', 'hdmx', 'kern', 'LTSH', 'PCLT', 'VDMX', 'vhea', 'vmtx', 'BASE', 'GDEF', 'GPOS', 'GSUB', 'EBSC', 'JSTF', 'MATH', 'CBDT', 'CBLC', 'COLR', 'CPAL',
  'SVG ', 'sbix', 'acnt', 'avar', 'bdat', 'bloc', 'bsln', 'cvar', 'fdsc', 'feat', 'fmtx', 'fvar', 'gvar', 'hsty', 'just', 'lcar', 'mort', 'morx', 'opbd',
  'prop', 'trak', 'Zapf', 'Silf', 'Glat', 'Gloc', 'Feat', 'Sill'];

async function woff2Tables(bytes: Uint8Array, u: Unpackers): Promise<{ tables: Tables; tags: string[]; flavor: number; partial: boolean }> {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const flavor = v.getUint32(4);
  const n = v.getUint16(12);
  const compressed = v.getUint32(20);
  let p = 48;
  const base128 = () => {
    let acc = 0;
    for (let k = 0; k < 5; k++) {
      const b = bytes[p++];
      if (b === undefined) throw new FontError('The table list is cut short.');
      acc = acc * 128 + (b & 0x7f);
      if (!(b & 0x80)) return acc;
    }
    throw new FontError('A table length is not valid.');
  };
  const dir: { tag: string; length: number }[] = [];
  for (let i = 0; i < n; i++) {
    const flags = bytes[p++];
    if (flags === undefined) throw new FontError('The table list is cut short.');
    let tag: string;
    if ((flags & 63) === 63) { tag = tagOf(v, p); p += 4; } else tag = WOFF2_TAGS[flags & 63];
    const version = (flags >> 6) & 3;
    const orig = base128();
    const transformed = tag === 'glyf' || tag === 'loca' ? version === 0 : version !== 0;
    const length = transformed ? base128() : orig;
    dir.push({ tag, length });
  }
  const tags = dir.map((d) => d.tag);
  const tables: Tables = new Map();
  if (!u.brotli) return { tables, tags, flavor, partial: true };
  const data = await u.brotli(bytes.subarray(p, p + compressed));
  let off = 0;
  for (const d of dir) {
    // Transformed glyf, loca and hmtx are not needed here; every table this reader uses is stored as is.
    tables.set(d.tag, data.subarray(off, off + d.length));
    off += d.length;
  }
  return { tables, tags, flavor, partial: false };
}

const MAC_ROMAN_HIGH = 'ÄÅÇÉÑÖÜáàâäãåçéèêëíìîïñóòôöõúùûü†°¢£§•¶ß®©™´¨≠ÆØ∞±≤≥¥µ∂∑∏π∫ªºΩæø¿¡¬√ƒ≈∆«»… ÀÃÕŒœ–—“”‘’÷◊ÿŸ⁄€‹›ﬁﬂ‡·‚„‰ÂÊÁËÈÍÎÏÌÓÔÒÚÛÙıˆ˜¯˘˙˚¸˝˛ˇ';

/** Name table strings by name id, preferring Windows English, then any Windows or Unicode, then Mac. */
export function readNames(t: Uint8Array): Map<number, string> {
  const v = new DataView(t.buffer, t.byteOffset, t.byteLength);
  const count = v.getUint16(2), strings = v.getUint16(4);
  const best = new Map<number, { rank: number; text: string }>();
  for (let i = 0; i < count; i++) {
    const r = 6 + i * 12;
    if (r + 12 > t.length) break;
    const platform = v.getUint16(r), enc = v.getUint16(r + 2), lang = v.getUint16(r + 4), id = v.getUint16(r + 6), len = v.getUint16(r + 8), off = v.getUint16(r + 10);
    const start = strings + off;
    if (start + len > t.length) continue;
    const raw = t.subarray(start, start + len);
    let text: string, rank: number;
    if (platform === 3 || platform === 0) {
      if (platform === 3 && enc !== 1 && enc !== 10 && enc !== 0) continue;
      let s = '';
      for (let k = 0; k + 1 < raw.length; k += 2) s += String.fromCharCode((raw[k] << 8) | raw[k + 1]);
      text = s;
      rank = platform === 3 && lang === 0x409 ? 0 : platform === 3 ? 1 : 2;
    } else if (platform === 1 && enc === 0) {
      text = Array.from(raw, (b) => (b < 128 ? String.fromCharCode(b) : MAC_ROMAN_HIGH[b - 128] ?? '?')).join('');
      rank = lang === 0 ? 3 : 4;
    } else continue;
    const cur = best.get(id);
    if (!cur || rank < cur.rank) best.set(id, { rank, text: text.replace(/\0/g, '').trim() });
  }
  return new Map([...best].map(([k, x]) => [k, x.text]));
}

export function readFvar(t: Uint8Array, names: Map<number, string>): { axes: FontAxis[]; instances: FontInstance[] } {
  const v = new DataView(t.buffer, t.byteOffset, t.byteLength);
  const axesOff = v.getUint16(4), axisCount = v.getUint16(8), axisSize = v.getUint16(10), instCount = v.getUint16(12), instSize = v.getUint16(14);
  const axes: FontAxis[] = [];
  for (let i = 0; i < axisCount; i++) {
    const r = axesOff + i * axisSize;
    if (r + 20 > t.length) break;
    const tag = tagOf(v, r);
    axes.push({ tag, min: fixed(v, r + 4), def: fixed(v, r + 8), max: fixed(v, r + 12), hidden: (v.getUint16(r + 16) & 1) === 1, name: names.get(v.getUint16(r + 18)) ?? AXIS_NAMES[tag] ?? tag });
  }
  const instances: FontInstance[] = [];
  const instOff = axesOff + axisCount * axisSize;
  for (let i = 0; i < instCount; i++) {
    const r = instOff + i * instSize;
    if (r + 4 + axisCount * 4 > t.length) break;
    const coords: Record<string, number> = {};
    axes.forEach((a, k) => { coords[a.tag] = fixed(v, r + 4 + k * 4); });
    instances.push({ name: names.get(v.getUint16(r)) ?? `Instance ${i + 1}`, coords });
  }
  return { axes, instances };
}
export const AXIS_NAMES: Record<string, string> = { wght: 'Weight', wdth: 'Width', slnt: 'Slant', ital: 'Italic', opsz: 'Optical size', GRAD: 'Grade' };

/** The characters a font maps, from its best Unicode cmap subtable (format 4 or 12). */
export function readCmap(t: Uint8Array): number[] {
  const v = new DataView(t.buffer, t.byteOffset, t.byteLength);
  const n = v.getUint16(2);
  let pick = -1, rank = 99;
  for (let i = 0; i < n; i++) {
    const r = 4 + i * 8;
    if (r + 8 > t.length) break;
    const pid = v.getUint16(r), eid = v.getUint16(r + 2), off = v.getUint32(r + 4);
    if (off + 2 > t.length) continue;
    const format = v.getUint16(off);
    const rk = format === 12 && (pid === 3 && eid === 10 || pid === 0) ? 0 : format === 4 && (pid === 3 && eid === 1 || pid === 0) ? 1 : format === 4 && pid === 3 && eid === 0 ? 2 : 99;
    if (rk < rank) { rank = rk; pick = off; }
  }
  if (pick < 0) return [];
  const out = new Set<number>();
  const format = v.getUint16(pick);
  if (format === 4) {
    const segX2 = v.getUint16(pick + 6), seg = segX2 / 2;
    const ends = pick + 14, starts = ends + segX2 + 2, deltas = starts + segX2, ranges = deltas + segX2;
    for (let s = 0; s < seg; s++) {
      const end = v.getUint16(ends + s * 2), start = v.getUint16(starts + s * 2);
      const delta = v.getInt16(deltas + s * 2), rangeAt = ranges + s * 2, range = v.getUint16(rangeAt);
      for (let c = start; c <= end && c !== 0xffff; c++) {
        let g: number;
        if (range === 0) g = (c + delta) & 0xffff;
        else {
          const gi = rangeAt + range + (c - start) * 2;
          if (gi + 2 > t.length) continue;
          g = v.getUint16(gi);
          if (g) g = (g + delta) & 0xffff;
        }
        if (g) out.add(c);
        if (out.size > MAX_CODEPOINTS) break;
      }
    }
  } else if (format === 12) {
    const groups = v.getUint32(pick + 12);
    for (let k = 0; k < groups; k++) {
      const r = pick + 16 + k * 12;
      if (r + 12 > t.length) break;
      const start = v.getUint32(r), end = v.getUint32(r + 4), glyph = v.getUint32(r + 8);
      for (let c = start; c <= end && c <= 0x10ffff; c++) {
        if (glyph + (c - start) > 0) out.add(c);
        if (out.size > MAX_CODEPOINTS) break;
      }
    }
  }
  return [...out].sort((a, b) => a - b);
}

export async function readFont(input: Uint8Array, u: Unpackers = {}): Promise<FontInfo> {
  const kind = fontKind(input);
  if (!kind) throw new FontError('This is not a TrueType, OpenType, WOFF or WOFF2 font.');
  let tables: Tables;
  let flavorTag: number;
  let partial = false;
  let tags: string[];
  if (kind === 'WOFF') { const r = await woffTables(input, u); tables = r.tables; flavorTag = r.flavor; tags = [...tables.keys()]; }
  else if (kind === 'WOFF2') { const r = await woff2Tables(input, u); tables = r.tables; flavorTag = r.flavor; tags = r.tags; partial = r.partial; }
  else if (kind === 'Collection') {
    const v = new DataView(input.buffer, input.byteOffset, input.byteLength);
    const first = v.getUint32(12);
    tables = sfntTables(input, first);
    flavorTag = v.getUint32(first);
    tags = [...tables.keys()];
  } else { tables = sfntTables(input); flavorTag = new DataView(input.buffer, input.byteOffset).getUint32(0); tags = [...tables.keys()]; }
  const outlines: FontInfo['outlines'] = flavorTag === 0x4f54544f ? 'CFF' : flavorTag === 0x00010000 || flavorTag === 0x74727565 ? 'TrueType' : tags.includes('CFF ') || tags.includes('CFF2') ? 'CFF' : tags.includes('glyf') ? 'TrueType' : 'unknown';
  const info: FontInfo = { container: kind, outlines, axes: [], instances: [], codepoints: [], codepointCount: 0, tables: tags.map((t) => t.trim()).sort(), partial };
  const safe = <T>(fn: () => T): T | undefined => { try { return fn(); } catch { return undefined; } };
  const nameT = tables.get('name');
  const names = (nameT && safe(() => readNames(nameT))) || new Map<number, string>();
  info.family = names.get(16) || names.get(1);
  info.style = names.get(17) || names.get(2);
  info.fullName = names.get(4);
  info.version = names.get(5)?.replace(/^Version\s+/i, '');
  info.postscript = names.get(6);
  info.designer = names.get(9);
  info.manufacturer = names.get(8);
  info.copyright = names.get(0);
  info.license = names.get(13);
  const maxp = tables.get('maxp');
  if (maxp && maxp.length >= 6) info.glyphs = new DataView(maxp.buffer, maxp.byteOffset, maxp.byteLength).getUint16(4);
  const head = tables.get('head');
  if (head && head.length >= 20) {
    const hv = new DataView(head.buffer, head.byteOffset, head.byteLength);
    info.unitsPerEm = hv.getUint16(18);
    if (!info.version) info.version = fixed(hv, 4).toFixed(3);
  }
  const os2 = tables.get('OS/2');
  if (os2 && os2.length >= 64) {
    const ov = new DataView(os2.buffer, os2.byteOffset, os2.byteLength);
    info.weight = ov.getUint16(4);
    info.italic = (ov.getUint16(62) & 1) === 1;
  }
  const fvar = tables.get('fvar');
  if (fvar) Object.assign(info, safe(() => readFvar(fvar, names)) ?? {});
  const cmap = tables.get('cmap');
  if (cmap) {
    const cps = safe(() => readCmap(cmap)) ?? [];
    info.codepointCount = cps.length;
    info.codepoints = cps;
  }
  return info;
}

/** True when a font file has variation axes (also known from a WOFF2 directory alone). */
export const isVariable = (info: FontInfo) => info.axes.length > 0 || info.tables.includes('fvar');

/** "Bold Italic", "Regular", or a weight name from the OS/2 weight class. */
export function weightName(w: number): string {
  const names: [number, string][] = [[100, 'Thin'], [200, 'Extra light'], [300, 'Light'], [400, 'Regular'], [500, 'Medium'], [600, 'Semibold'], [700, 'Bold'], [800, 'Extra bold'], [900, 'Black']];
  return names.reduce((best, cur) => (Math.abs(cur[0] - w) < Math.abs(best[0] - w) ? cur : best))[1];
}
