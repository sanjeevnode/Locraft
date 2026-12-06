import { ToolError } from './errors';

/**
 * Parses a page list like "1-3, 5, 8-" into groups of 0-based page indexes.
 * Empty or "all" means every page. "8-" runs to the last page; "-3" starts at page 1.
 */
export function parsePageGroups(spec: string, pageCount: number): number[][] {
  const s = spec.trim().toLowerCase();
  if (!s || s === 'all') return [Array.from({ length: pageCount }, (_, i) => i)];
  return s.split(/[,;]+/).map((part) => part.trim()).filter(Boolean).map((part) => {
    const m = /^(\d*)\s*(?:-|–|to)\s*(\d*)$/.exec(part);
    let from: number;
    let to: number;
    if (m) {
      from = m[1] ? Number(m[1]) : 1;
      to = m[2] ? Number(m[2]) : pageCount;
    } else if (/^\d+$/.test(part)) {
      from = to = Number(part);
    } else if (part === 'last') {
      from = to = pageCount;
    } else {
      throw new ToolError('invalid_input', `“${part}” is not a page or range. Use numbers like 1-3, 5, 8-.`);
    }
    if (from < 1 || to < 1) throw new ToolError('invalid_input', 'Page numbers start at 1.');
    if (from > pageCount || to > pageCount) throw new ToolError('invalid_input', `This PDF has ${pageCount} ${pageCount === 1 ? 'page' : 'pages'}, so page ${Math.max(from, to)} does not exist.`);
    const step = from <= to ? 1 : -1;
    const out: number[] = [];
    for (let p = from; p !== to + step; p += step) out.push(p - 1);
    return out;
  });
}

export const parsePages = (spec: string, pageCount: number) => parsePageGroups(spec, pageCount).flat();
