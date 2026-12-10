// Pure helpers for the pdf-more batch: paper sizes, N-up and booklet layouts, a content-stream reader,
// text-to-HTML structuring, table column planning and folder statistics. No browser or library imports,
// so every function here is unit tested in Node.

// ---------- numbers and paper ----------

export const PT_PER_MM = 72 / 25.4;
export const mmOf = (pt: number) => pt / PT_PER_MM;
export const inOf = (pt: number) => pt / 72;
/** 1234.5 → "1,234.5" with at most `d` decimals. */
export const num = (n: number, d = 1) => (Number.isFinite(n) ? n.toLocaleString('en-US', { maximumFractionDigits: d }) : '');

/** Named paper sizes in millimetres, portrait. */
export const PAPERS: [name: string, w: number, h: number][] = [
  ['A0', 841, 1189], ['A1', 594, 841], ['A2', 420, 594], ['A3', 297, 420], ['A4', 210, 297], ['A5', 148, 210], ['A6', 105, 148],
  ['B4', 250, 353], ['B5', 176, 250], ['B5 (JIS)', 182, 257],
  ['Letter', 215.9, 279.4], ['Legal', 215.9, 355.6], ['Tabloid', 279.4, 431.8], ['Executive', 184.15, 266.7], ['Statement', 139.7, 215.9],
  ['Slide 16:9', 254, 142.875], ['Slide 16:9 (wide)', 338.667, 190.5], ['Slide 4:3', 254, 190.5],
  ['Business card', 85, 55], ['Envelope DL', 110, 220], ['Envelope C5', 162, 229],
];

/** The paper a page matches (either way round), within a tolerance in mm. */
export function paperName(wPt: number, hPt: number, tolMm = 3): string | null {
  const w = mmOf(wPt), h = mmOf(hPt);
  let best: [string, number] | null = null;
  for (const [name, pw, ph] of PAPERS) {
    for (const [a, b] of [[pw, ph], [ph, pw]]) {
      const d = Math.max(Math.abs(w - a), Math.abs(h - b));
      if (d <= tolMm && (!best || d < best[1])) best = [name, d];
    }
  }
  return best ? best[0] : null;
}

export function orientationOf(w: number, h: number): 'Portrait' | 'Landscape' | 'Square' {
  if (Math.abs(w - h) < 0.5) return 'Square';
  return w > h ? 'Landscape' : 'Portrait';
}

/** Sheet sizes for layout tools, in points, portrait. */
export const SHEETS: Record<string, [number, number]> = {
  a4: [595.28, 841.89], a3: [841.89, 1190.55], a5: [419.53, 595.28], letter: [612, 792], legal: [612, 1008], tabloid: [792, 1224],
};

// ---------- N-up ----------

export interface Box { x: number; y: number; w: number; h: number }

/** Columns × rows for a landscape sheet (more columns than rows). A portrait sheet swaps them. */
export const NUP_GRID: Record<number, [number, number]> = { 2: [2, 1], 4: [2, 2], 6: [3, 2], 8: [4, 2], 9: [3, 3], 16: [4, 4] };

export function nUpGrid(perSheet: number, landscape: boolean): [cols: number, rows: number] {
  const [c, r] = NUP_GRID[perSheet] ?? [2, 1];
  return landscape ? [c, r] : [r, c];
}

/**
 * The slots on one sheet, in reading order, in PDF points (origin bottom left).
 * `across` fills each row left to right first; `down` fills each column top to bottom first.
 */
export function nUpSlots(perSheet: number, sheetW: number, sheetH: number, marginPt: number, gapPt: number, order: 'across' | 'down'): Box[] {
  const [cols, rows] = nUpGrid(perSheet, sheetW > sheetH);
  const w = Math.max(1, (sheetW - 2 * marginPt - (cols - 1) * gapPt) / cols);
  const h = Math.max(1, (sheetH - 2 * marginPt - (rows - 1) * gapPt) / rows);
  const slots: Box[] = [];
  for (let i = 0; i < cols * rows; i++) {
    const col = order === 'across' ? i % cols : Math.floor(i / rows);
    const row = order === 'across' ? Math.floor(i / cols) : i % rows;
    slots.push({ x: marginPt + col * (w + gapPt), y: sheetH - marginPt - (row + 1) * h - row * gapPt, w, h });
  }
  return slots;
}

/** Scales a page into a slot, keeping its shape, centred. */
export function fitInto(pw: number, ph: number, slot: Box): Box & { scale: number } {
  const scale = Math.min(slot.w / pw, slot.h / ph);
  const w = pw * scale, h = ph * scale;
  return { x: slot.x + (slot.w - w) / 2, y: slot.y + (slot.h - h) / 2, w, h, scale };
}

/** Which way to turn the sheet so pages come out largest: 'landscape' or 'portrait'. */
export function bestSheetOrientation(perSheet: number, sheet: [number, number], page: [number, number], marginPt: number, gapPt: number): 'portrait' | 'landscape' {
  const [a, b] = [Math.min(...sheet), Math.max(...sheet)];
  const scaleFor = (W: number, H: number) => fitInto(page[0], page[1], nUpSlots(perSheet, W, H, marginPt, gapPt, 'across')[0]).scale;
  return scaleFor(b, a) > scaleFor(a, b) + 1e-9 ? 'landscape' : 'portrait';
}

// ---------- booklets ----------

/** One printed sheet: the pages on its front and back, left then right (-1 is a blank page). */
export interface BookletSheet { front: [number, number]; back: [number, number] }
export interface BookletPlan { sheets: BookletSheet[]; blanks: number; total: number; signatures: number }

/**
 * Saddle-stitch imposition. Pages (0-based) are padded with blanks to a multiple of 4, then split into
 * signatures of `sheetsPerSignature` sheets (0 = one signature). Printed on both sides, flipped on the
 * short edge, each signature folds in half into page order. `backCover` keeps the last page last.
 */
export function bookletPlan(pageCount: number, sheetsPerSignature = 0, backCover = false): BookletPlan {
  const total = Math.max(4, Math.ceil(pageCount / 4) * 4);
  const blanks = total - pageCount;
  const order: number[] = Array.from({ length: pageCount }, (_, i) => i);
  if (backCover && pageCount > 1) order.splice(pageCount - 1, 0, ...Array(blanks).fill(-1));
  else order.push(...Array(blanks).fill(-1));
  const per = sheetsPerSignature > 0 ? sheetsPerSignature * 4 : total;
  const sheets: BookletSheet[] = [];
  let signatures = 0;
  for (let start = 0; start < total; start += per) {
    const sig = order.slice(start, start + per);
    signatures++;
    const n = sig.length;
    for (let i = 0; i < n / 4; i++) {
      sheets.push({ front: [sig[n - 1 - 2 * i], sig[2 * i]], back: [sig[2 * i + 1], sig[n - 2 - 2 * i]] });
    }
  }
  return { sheets, blanks, total, signatures };
}

// ---------- content streams ----------

export interface ColorUse { rgb: number; cmyk: number; gray: number; spaces: Set<string>; inline: Set<string>; shadings: Set<string> }

const WS = new Set([0, 9, 10, 12, 13, 32]);
const DELIM = new Set([40, 41, 60, 62, 91, 93, 123, 125, 47, 37]);

/**
 * Reads the operators of a page content stream that set colours: rg/RG (RGB), k/K (CMYK), g/G (grey),
 * cs/CS with the colour-space name, sh with the shading name, and inline images' /CS. Strings, comments
 * and inline image data are skipped, so text that looks like an operator is not counted.
 */
export function colorOps(data: Uint8Array, limit = 16 * 1024 * 1024): ColorUse {
  const out: ColorUse = { rgb: 0, cmyk: 0, gray: 0, spaces: new Set(), inline: new Set(), shadings: new Set() };
  const n = Math.min(data.length, limit);
  let i = 0;
  let lastName = '';
  let inInline = false;
  let inlineKey = '';
  while (i < n) {
    const c = data[i];
    if (WS.has(c)) { i++; continue; }
    if (c === 37) { while (i < n && data[i] !== 10 && data[i] !== 13) i++; continue; } // % comment
    if (c === 40) { // (string) with nesting and escapes
      let depth = 1; i++;
      while (i < n && depth) { const d = data[i]; if (d === 92) i += 2; else { if (d === 40) depth++; else if (d === 41) depth--; i++; } }
      continue;
    }
    if (c === 60 && data[i + 1] !== 60) { while (i < n && data[i] !== 62) i++; i++; continue; } // <hex>
    if ((c === 60 && data[i + 1] === 60) || (c === 62 && data[i + 1] === 62)) { i += 2; continue; }
    if (c === 91 || c === 93 || c === 123 || c === 125 || c === 41 || c === 62) { i++; continue; }
    if (c === 47) { // /Name
      let j = i + 1;
      while (j < n && !WS.has(data[j]) && !DELIM.has(data[j])) j++;
      const name = String.fromCharCode(...data.subarray(i + 1, Math.min(j, i + 128)));
      if (inInline) {
        if (inlineKey === 'CS' || inlineKey === 'ColorSpace') { out.inline.add(name); inlineKey = ''; }
        else inlineKey = name;
      } else lastName = name;
      i = j;
      continue;
    }
    let j = i;
    while (j < n && !WS.has(data[j]) && !DELIM.has(data[j])) j++;
    if (j === i) { i++; continue; }
    const len = j - i;
    // Numbers are operands: only short words can be operators.
    if (len <= 3) {
      const a = data[i], b = len > 1 ? data[i + 1] : 0;
      if (len === 2 && b === 73 && a === 66) { inInline = true; inlineKey = ''; } // BI
      else if (len === 2 && a === 73 && b === 68 && inInline) { // ID: skip binary data up to EI
        inInline = false;
        let k = j + 1;
        while (k < n - 1) {
          if (data[k] === 69 && data[k + 1] === 73 && WS.has(data[k - 1]) && (k + 2 >= n || WS.has(data[k + 2]))) break;
          k++;
        }
        i = k + 2;
        continue;
      } else if (len === 2 && ((a === 114 && b === 103) || (a === 82 && b === 71))) out.rgb++; // rg RG
      else if (len === 1 && (a === 107 || a === 75)) out.cmyk++; // k K
      else if (len === 1 && (a === 103 || a === 71)) out.gray++; // g G
      else if (len === 2 && ((a === 99 && b === 115) || (a === 67 && b === 83)) && lastName) out.spaces.add(lastName); // cs CS
      else if (len === 2 && a === 115 && b === 104 && lastName) out.shadings.add(lastName); // sh
    }
    i = j;
  }
  return out;
}

// ---------- PDF text to HTML ----------

export interface TextRun { text: string; href?: string }
/** One line of text on a page: where it starts, its size, and its runs (links kept). */
export interface TextLine { page: number; x: number; y: number; size: number; runs: TextRun[]; bold?: boolean }
export interface HtmlImage { page: number; y: number; src: string; width: number; height: number; alt: string }

const BULLET = /^\s*([•◦▪▫●○■□‣⁃∙·\-–—*])\s+/;
const NUMBERED = /^\s*((?:\d{1,3}|[a-z]|[ivx]{1,5})[.)])\s+/i;

export const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const safeHref = (u: string) => (/^(https?:|mailto:)/i.test(u) ? u : null);

/** The body text size: the size used by the most characters. */
export function bodySize(lines: TextLine[]): number {
  const count = new Map<number, number>();
  for (const l of lines) {
    const k = Math.round(l.size * 2) / 2;
    count.set(k, (count.get(k) ?? 0) + l.runs.reduce((s, r) => s + r.text.length, 0));
  }
  let best = 12, most = -1;
  for (const [k, c] of count) if (c > most) { best = k; most = c; }
  return best;
}

/** Heading level for a size: the larger sizes above body text become h1, h2, h3 (at most three levels). */
export function headingLevels(lines: TextLine[], body: number): Map<number, number> {
  const sizes = [...new Set(lines.map((l) => Math.round(l.size * 2) / 2))].filter((s) => s >= body * 1.15).sort((a, b) => b - a);
  const map = new Map<number, number>();
  sizes.forEach((s, i) => map.set(s, Math.min(3, i + 1)));
  return map;
}

function runsHtml(runs: TextRun[]): string {
  const merged: TextRun[] = [];
  for (const r of runs) {
    const last = merged[merged.length - 1];
    if (last && last.href === r.href) last.text += r.text; else merged.push({ ...r });
  }
  return merged.map((r) => {
    const href = r.href && safeHref(r.href);
    return href ? `<a href="${escapeHtml(href)}">${escapeHtml(r.text)}</a>` : escapeHtml(r.text);
  }).join('');
}

const lineText = (l: TextLine) => l.runs.map((r) => r.text).join('');

/** Removes a list marker from the start of a line's runs. */
function stripMarker(runs: TextRun[], marker: RegExp): TextRun[] {
  const out = runs.map((r) => ({ ...r }));
  let cut = (marker.exec(lineText({ runs } as TextLine))?.[0].length) ?? 0;
  for (const r of out) {
    if (!cut) break;
    const take = Math.min(cut, r.text.length);
    r.text = r.text.slice(take);
    cut -= take;
  }
  return out.filter((r) => r.text);
}

/**
 * Builds semantic HTML from lines in reading order: headings from larger sizes, paragraphs from line gaps,
 * bulleted and numbered lists from their markers, and images where they sit on the page.
 */
export function linesToHtml(lines: TextLine[], images: HtmlImage[] = [], pageBreaks = true): string {
  const body = bodySize(lines);
  const levels = headingLevels(lines, body);
  const out: string[] = [];
  let para: TextRun[] | null = null;
  let list: { ordered: boolean; items: TextRun[][] } | null = null;
  let prev: TextLine | null = null;
  const flushPara = () => { if (para) { const html = runsHtml(para).trim(); if (html) out.push(`<p>${html}</p>`); para = null; } };
  const flushList = () => {
    if (list) {
      const tag = list.ordered ? 'ol' : 'ul';
      out.push(`<${tag}>\n${list.items.map((it) => `  <li>${runsHtml(it).trim()}</li>`).join('\n')}\n</${tag}>`);
      list = null;
    }
  };
  const flush = () => { flushPara(); flushList(); };
  const byPage = new Map<number, HtmlImage[]>();
  for (const im of images) byPage.set(im.page, [...(byPage.get(im.page) ?? []), im]);
  const imageHtml = (im: HtmlImage) => `<figure><img src="${im.src}" width="${im.width}" height="${im.height}" alt="${escapeHtml(im.alt)}"></figure>`;
  const placeImages = (page: number, aboveY: number) => {
    const list2 = byPage.get(page);
    if (!list2) return;
    const now = list2.filter((im) => im.y >= aboveY);
    if (!now.length) return;
    flush();
    for (const im of now) out.push(imageHtml(im));
    byPage.set(page, list2.filter((im) => im.y < aboveY));
  };
  const pages = [...new Set([...lines.map((l) => l.page), ...images.map((im) => im.page)])].sort((a, b) => a - b);
  for (const page of pages) {
    const pageLines = lines.filter((l) => l.page === page);
    if (pageBreaks && out.length) { flush(); out.push(`<hr data-page="${page}">`); prev = null; }
    for (const line of pageLines) {
      placeImages(page, line.y + line.size);
      const text = lineText(line);
      if (!text.trim()) continue;
      const size = Math.round(line.size * 2) / 2;
      const level = levels.get(size);
      if (level && text.trim().length <= 200) {
        // A heading that wraps onto a second line of the same size joins the first.
        const last = out[out.length - 1];
        if (prev && !para && !list && Math.round(prev.size * 2) / 2 === size && last?.startsWith(`<h${level}>`) && prev.y - line.y < size * 1.8) {
          out[out.length - 1] = last.replace(`</h${level}>`, ` ${runsHtml(line.runs).trim()}</h${level}>`);
        } else { flush(); out.push(`<h${level}>${runsHtml(line.runs).trim()}</h${level}>`); }
        prev = line;
        continue;
      }
      const bullet = BULLET.exec(text), numbered = !bullet && NUMBERED.exec(text);
      if (bullet || numbered) {
        flushPara();
        const ordered = !!numbered;
        if (list && list.ordered !== ordered) flushList();
        list ??= { ordered, items: [] };
        list.items.push(stripMarker(line.runs, bullet ? BULLET : NUMBERED));
        prev = line;
        continue;
      }
      const gap = prev ? prev.y - line.y : 0;
      const newBlock = !prev || gap > Math.max(prev.size, line.size) * 1.75 || gap < 0 || Math.abs(prev.size - line.size) > 1;
      if (list && !newBlock && line.x > (prev?.x ?? 0) - 1) {
        // A wrapped list item continues on the next line.
        const item = list.items[list.items.length - 1];
        item.push({ text: ' ' }, ...line.runs);
        prev = line;
        continue;
      }
      if (newBlock) flush();
      else if (list) flushList();
      if (para) {
        const lastRun = para[para.length - 1];
        // A word broken with a hyphen at the end of a line is joined again.
        if (lastRun && /[a-z]-$/i.test(lastRun.text) && /^[a-z]/.test(text)) lastRun.text = lastRun.text.slice(0, -1);
        else para.push({ text: ' ' });
        para.push(...line.runs);
      } else para = line.runs.map((r) => ({ ...r }));
      prev = line;
    }
    placeImages(page, -Infinity);
  }
  flush();
  return out.join('\n');
}

// ---------- tables (Excel to PDF) ----------

/**
 * Plans column widths: each column gets its natural width (capped), and when the total is wider than the
 * page either everything is scaled down (fit, never below minScale) or columns are split into groups
 * that each fit on a page.
 */
export function planColumns(natural: number[], available: number, fit: boolean, maxCol: number, minScale = 0.5) {
  const widths = natural.map((w) => Math.min(Math.max(w, 12), maxCol));
  const total = widths.reduce((s, w) => s + w, 0);
  if (total <= available) {
    // Spare room is shared out, so the table spans the page.
    const extra = widths.length ? (available - total) / widths.length : 0;
    return { scale: 1, widths: widths.map((w) => w + (fit ? extra : 0)), groups: [widths.map((_, i) => i)] };
  }
  if (fit) {
    const scale = Math.max(minScale, available / total);
    const scaled = widths.map((w) => w * scale);
    const sum = scaled.reduce((s, w) => s + w, 0);
    if (sum <= available + 0.01) return { scale, widths: scaled.map((w) => (w * available) / sum), groups: [widths.map((_, i) => i)] };
    // Still too wide at the smallest size: squeeze the columns (text wraps).
    return { scale, widths: scaled.map((w) => (w * available) / sum), groups: [widths.map((_, i) => i)] };
  }
  const groups: number[][] = [];
  let cur: number[] = [], used = 0;
  widths.forEach((w, i) => {
    const ww = Math.min(w, available);
    if (cur.length && used + ww > available) { groups.push(cur); cur = []; used = 0; }
    cur.push(i); used += ww;
  });
  if (cur.length) groups.push(cur);
  return { scale: 1, widths: widths.map((w) => Math.min(w, available)), groups };
}

/** A cell value as text for print: short decimals, no float noise (0.1 + 0.2 shows 0.3). */
export function cellText(v: string | number | boolean | null | undefined): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(Number(v.toPrecision(12)));
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  return String(v);
}

// ---------- files and folders ----------

export interface FileEntry { path: string; size: number; modified?: number }

export const extOf = (path: string) => {
  const name = path.split('/').pop() ?? '';
  const dot = name.lastIndexOf('.');
  return dot > 0 && dot < name.length - 1 ? name.slice(dot + 1).toLowerCase() : '';
};
export const depthOf = (path: string) => path.split('/').filter(Boolean).length;

/** Files that share a size with at least one other (only these can be duplicates). Empty files are left out. */
export function sameSizeGroups<T extends { size: number }>(entries: T[]): T[][] {
  const bySize = new Map<number, T[]>();
  // Pushed in place: copying the list for every file would be quadratic when thousands share a size.
  for (const e of entries) {
    if (e.size <= 0) continue;
    const g = bySize.get(e.size);
    if (g) g.push(e); else bySize.set(e.size, [e]);
  }
  return [...bySize.values()].filter((g) => g.length > 1).sort((a, b) => b[0].size - a[0].size);
}

/** Groups items by a key (a hash), keeping only keys shared by two or more. */
export function groupBy<T>(items: T[], key: (t: T) => string): T[][] {
  const map = new Map<string, T[]>();
  for (const it of items) { const k = key(it); const g = map.get(k); if (g) g.push(it); else map.set(k, [it]); }
  return [...map.values()].filter((g) => g.length > 1);
}

/** Bytes freed by keeping one file of each group. */
export const reclaimable = (groups: { size: number }[][]) => groups.reduce((s, g) => s + (g.length - 1) * (g[0]?.size ?? 0), 0);

export interface FolderStats {
  count: number; total: number; folders: number; maxDepth: number;
  byExt: { ext: string; count: number; size: number }[];
  largest: FileEntry[]; deepest: FileEntry[];
}

export function folderStats(entries: FileEntry[], top = 20): FolderStats {
  const ext = new Map<string, { count: number; size: number }>();
  const folders = new Set<string>();
  let total = 0, maxDepth = 0;
  for (const e of entries) {
    total += e.size;
    const k = extOf(e.path);
    const cur = ext.get(k) ?? { count: 0, size: 0 };
    cur.count++; cur.size += e.size;
    ext.set(k, cur);
    const parts = e.path.split('/').filter(Boolean);
    for (let i = 1; i < parts.length; i++) folders.add(parts.slice(0, i).join('/'));
    maxDepth = Math.max(maxDepth, parts.length);
  }
  return {
    count: entries.length, total, folders: folders.size, maxDepth,
    byExt: [...ext].map(([e, v]) => ({ ext: e, ...v })).sort((a, b) => b.size - a.size || b.count - a.count || a.ext.localeCompare(b.ext)),
    largest: [...entries].sort((a, b) => b.size - a.size || a.path.localeCompare(b.path)).slice(0, top),
    deepest: [...entries].sort((a, b) => depthOf(b.path) - depthOf(a.path) || b.path.length - a.path.length).slice(0, top),
  };
}

interface TreeNode { name: string; size: number; files: number; kids: Map<string, TreeNode>; file: boolean }

/**
 * A text tree of folders and files with sizes, like the `tree` command. Folders come first, each sorted
 * by name; at most `maxLines` lines, and at most `perFolder` files listed in each folder.
 */
export function treeText(entries: FileEntry[], fmt: (bytes: number) => string, maxLines = 400, perFolder = 25): string {
  const root: TreeNode = { name: '', size: 0, files: 0, kids: new Map(), file: false };
  for (const e of entries) {
    const parts = e.path.split('/').filter(Boolean);
    let node = root;
    node.size += e.size; node.files++;
    parts.forEach((p, i) => {
      const leaf = i === parts.length - 1;
      let kid = node.kids.get(p + (leaf ? '' : '/'));
      if (!kid) { kid = { name: p, size: 0, files: 0, kids: new Map(), file: leaf }; node.kids.set(p + (leaf ? '' : '/'), kid); }
      kid.size += e.size; kid.files++;
      node = kid;
    });
  }
  const lines: string[] = [];
  let cut = false;
  const walk = (node: TreeNode, prefix: string) => {
    const dirs = [...node.kids.values()].filter((k) => !k.file).sort((a, b) => a.name.localeCompare(b.name));
    const files = [...node.kids.values()].filter((k) => k.file).sort((a, b) => a.name.localeCompare(b.name));
    const shown: (TreeNode | string)[] = [...dirs, ...files.slice(0, perFolder)];
    if (files.length > perFolder) shown.push(`… ${files.length - perFolder} more files`);
    shown.forEach((k, i) => {
      if (lines.length >= maxLines) { cut = true; return; }
      const last = i === shown.length - 1;
      const branch = last ? '└── ' : '├── ';
      if (typeof k === 'string') { lines.push(prefix + branch + k); return; }
      lines.push(`${prefix}${branch}${k.name}${k.file ? '' : '/'}  (${k.file ? fmt(k.size) : `${k.files} ${k.files === 1 ? 'file' : 'files'}, ${fmt(k.size)}`})`);
      if (!k.file) walk(k, prefix + (last ? '    ' : '│   '));
    });
  };
  walk(root, '');
  if (cut) lines.push(`… the tree is cut at ${maxLines} lines. The CSV has every file.`);
  return lines.join('\n');
}

/** One CSV line (RFC 4180): fields with commas, quotes or line breaks are quoted. */
export const csvLine = (cells: (string | number)[]) => cells.map((c) => {
  const s = String(c);
  // A leading =, +, - or @ would run as a formula in a spreadsheet: keep it as text.
  const safe = /^[=+\-@]/.test(s) && typeof c === 'string' ? `'${s}` : s;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}).join(',');

/** One TSV line: tabs and line breaks inside cells become spaces. */
export const tsvLine = (cells: (string | number)[]) => cells.map((c) => String(c).replace(/[\t\r\n]+/g, ' ')).join('\t');

/** Page numbers as short ranges: [1,2,3,5,7,8] → "1–3, 5, 7–8". */
export function pageRanges(pages: number[]): string {
  const s = [...new Set(pages)].sort((a, b) => a - b);
  const out: string[] = [];
  for (let i = 0; i < s.length; i++) {
    let j = i;
    while (j + 1 < s.length && s[j + 1] === s[j] + 1) j++;
    out.push(j > i ? `${s[i]}–${s[j]}` : String(s[i]));
    i = j;
  }
  return out.join(', ');
}
