// Word documents: read with mammoth (BSD-2), write with docx (MIT). Office metadata is plain XML
// inside the ZIP, read and cleaned with fflate. Everything runs in this tab.
import type { Block, Run } from './docmodel';
import { ToolError } from './errors';
import type { InfoRow, InspectResult } from './kit';
import { baseName, extensionOf, formatBytes } from '@/lib/format';

async function mammoth() {
  const m = await import('mammoth');
  return (m as unknown as { default?: typeof m }).default ?? m;
}

async function docxBuffer(file: File) {
  const buf = await file.arrayBuffer();
  const head = new Uint8Array(buf.slice(0, 4));
  if (head[0] !== 0x50 || head[1] !== 0x4b) {
    if (head[0] === 0xd0 && head[1] === 0xcf) throw new ToolError('unsupported_format', `“${file.name}” is an old Word .doc file. Open it in Word, Google Docs or LibreOffice and save it as .docx first.`);
    throw new ToolError('damaged_file', `“${file.name}” is not a Word .docx document.`);
  }
  return buf;
}

export async function docxToText(file: File): Promise<string> {
  const r = await (await mammoth()).extractRawText({ arrayBuffer: await docxBuffer(file) });
  return r.value.replace(/\n{3,}/g, '\n\n').trim();
}

export async function docxToHtmlBody(file: File, images: boolean): Promise<string> {
  const m = await mammoth();
  const options = images ? {} : { convertImage: m.images.imgElement(() => Promise.resolve({ src: '' })) };
  const r = await m.convertToHtml({ arrayBuffer: await docxBuffer(file) }, options);
  return images ? r.value : r.value.replace(/<img src=""[^>]*>/g, '');
}

export function htmlPage(title: string, body: string): string {
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>
  body { max-width: 760px; margin: 2rem auto; padding: 0 1rem; font: 16px/1.6 system-ui, -apple-system, "Segoe UI", sans-serif; color: #222; }
  img { max-width: 100%; height: auto; }
  table { border-collapse: collapse; margin: 1rem 0; }
  td, th { border: 1px solid #ccc; padding: 4px 8px; vertical-align: top; }
  blockquote { margin-left: 0; padding-left: 1rem; border-left: 3px solid #ccc; color: #555; }
  pre, code { font-family: ui-monospace, Menlo, Consolas, monospace; background: #f4f3f6; }
</style>
</head>
<body>
${body}
</body>
</html>
`;
}

// ---------- writing .docx ----------

export interface DocxLayout { font: string; size: number }

export async function blocksToDocx(blocks: Block[], o: DocxLayout, title: string): Promise<Blob> {
  const d = await import('docx');
  const { Document, Packer, Paragraph, TextRun, HeadingLevel, Table, TableRow, TableCell, ExternalHyperlink, LevelFormat, AlignmentType, BorderStyle, WidthType, ShadingType } = d;
  const MONO = 'Consolas';
  const HEADINGS = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4, HeadingLevel.HEADING_5, HeadingLevel.HEADING_6];

  type ParaChild = InstanceType<typeof TextRun> | InstanceType<typeof ExternalHyperlink>;
  const runs = (list: Run[], extra: { bold?: boolean } = {}): ParaChild[] => list.flatMap((r): ParaChild[] => {
    const pieces = r.text.split('\n');
    const make = (text: string, i: number) => new TextRun({ text, bold: r.bold || extra.bold, italics: r.italic, strike: r.strike, font: r.code ? MONO : undefined, break: i > 0 ? 1 : undefined, style: r.link ? 'Hyperlink' : undefined });
    const out = pieces.map(make);
    return r.link && /^(https?:|mailto:)/i.test(r.link) ? [new ExternalHyperlink({ link: r.link, children: out })] : out;
  });

  type Child = InstanceType<typeof Paragraph> | InstanceType<typeof Table>;
  const render = (list: Block[], depth: number, quote = false): Child[] => {
    const out: Child[] = [];
    const indent = quote ? { left: 567 } : undefined;
    for (const b of list) {
      switch (b.type) {
        case 'heading': out.push(new Paragraph({ heading: HEADINGS[Math.min(6, b.level)], children: runs(b.runs) })); break;
        case 'paragraph': out.push(new Paragraph({ children: runs(b.runs), indent, border: quote ? { left: { style: BorderStyle.SINGLE, size: 12, color: 'BBBBBB', space: 8 } } : undefined })); break;
        case 'text':
          for (const line of b.text.split('\n')) out.push(new Paragraph({ children: [new TextRun({ text: line })] }));
          break;
        case 'code':
          out.push(new Paragraph({ shading: { type: ShadingType.CLEAR, fill: 'F4F3F6', color: 'auto' }, children: b.text.split('\n').map((line, i) => new TextRun({ text: line, font: MONO, size: Math.round(o.size * 1.8), break: i > 0 ? 1 : undefined })) }));
          break;
        case 'quote': out.push(...render(b.blocks, depth, true)); break;
        case 'hr': out.push(new Paragraph({ border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: 'BBBBBB', space: 1 } }, children: [] })); break;
        case 'list':
          b.items.forEach((item) => {
            item.forEach((blk, k) => {
              if (blk.type === 'list') { out.push(...render([blk], depth + 1)); return; }
              const content = blk.type === 'paragraph' || blk.type === 'heading' ? runs(blk.runs) : [new TextRun({ text: blk.type === 'text' || blk.type === 'code' ? blk.text : '' })];
              out.push(new Paragraph({ children: content, numbering: k === 0 ? { reference: b.ordered ? 'numbers' : 'bullets', level: Math.min(depth, 8) } : undefined, indent: k > 0 ? { left: 720 * (depth + 1) } : undefined }));
            });
          });
          break;
        case 'table': {
          const cols = Math.max(b.header.length, ...b.rows.map((r) => r.length));
          if (!cols) break;
          const row = (cells: Run[][], header: boolean) => new TableRow({
            tableHeader: header,
            children: Array.from({ length: cols }, (_, c) => new TableCell({ shading: header ? { type: ShadingType.CLEAR, fill: 'EEEDF1', color: 'auto' } : undefined, children: [new Paragraph({ children: runs(cells[c] ?? [], { bold: header }) })] })),
          });
          const rows = [...(b.header.some((h) => h.length) ? [row(b.header, true)] : []), ...b.rows.map((r) => row(r, false))];
          out.push(new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows }));
          out.push(new Paragraph({ children: [] }));
          break;
        }
      }
    }
    return out;
  };

  const levels = (format: (typeof LevelFormat)[keyof typeof LevelFormat], text: (l: number) => string) => Array.from({ length: 9 }, (_, l) => ({
    level: l, format, text: text(l), alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 720 * (l + 1), hanging: 360 } } },
  }));
  const doc = new Document({
    creator: 'Locraft', title, description: 'Made with Locraft',
    styles: { default: { document: { run: { font: o.font, size: o.size * 2 } } } },
    numbering: {
      config: [
        { reference: 'bullets', levels: levels(LevelFormat.BULLET, (l) => ['•', '◦', '▪'][l % 3]) },
        { reference: 'numbers', levels: levels(LevelFormat.DECIMAL, (l) => `%${l + 1}.`) },
      ],
    },
    sections: [{ children: render(blocks, 0) }],
  });
  return Packer.toBlob(doc);
}

// ---------- Office metadata (DOCX, XLSX, PPTX) ----------

const OFFICE = /\.(docx|xlsx|pptx|docm|xlsm|pptm)$/i;
export const isOffice = (file: File) => OFFICE.test(file.name);

async function unzipOffice(file: File) {
  const { unzipSync } = await import('fflate');
  try { return unzipSync(new Uint8Array(await file.arrayBuffer())); }
  catch { throw new ToolError('damaged_file', `“${file.name}” could not be opened. It may be damaged, or an older Office format (.doc, .xls, .ppt).`); }
}

const xmlText = (xml: string, tag: string) => {
  const m = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`).exec(xml);
  return m ? m[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&').trim() : '';
};

function niceDate(s: string) {
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? s : d.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
}

export async function officeMetadata(file: File): Promise<InspectResult> {
  const zip = await unzipOffice(file);
  const dec = new TextDecoder();
  const core = zip['docProps/core.xml'] ? dec.decode(zip['docProps/core.xml']) : '';
  const app = zip['docProps/app.xml'] ? dec.decode(zip['docProps/app.xml']) : '';
  const custom = zip['docProps/custom.xml'] ? dec.decode(zip['docProps/custom.xml']) : '';
  const rows: InfoRow[] = [];
  const add = (label: string, v: string) => { if (v) rows.push([label, v]); };
  add('Title', xmlText(core, 'dc:title'));
  add('Subject', xmlText(core, 'dc:subject'));
  add('Author', xmlText(core, 'dc:creator'));
  add('Last saved by', xmlText(core, 'cp:lastModifiedBy'));
  add('Created', niceDate(xmlText(core, 'dcterms:created')));
  add('Modified', niceDate(xmlText(core, 'dcterms:modified')));
  add('Revision', xmlText(core, 'cp:revision'));
  add('Keywords', xmlText(core, 'cp:keywords'));
  add('Description', xmlText(core, 'dc:description'));
  add('Category', xmlText(core, 'cp:category'));
  add('Company', xmlText(app, 'Company'));
  add('Manager', xmlText(app, 'Manager'));
  add('Application', [xmlText(app, 'Application'), xmlText(app, 'AppVersion')].filter(Boolean).join(' '));
  add('Template', xmlText(app, 'Template'));
  const minutes = Number(xmlText(app, 'TotalTime'));
  if (minutes) add('Total editing time', minutes >= 60 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min` : `${minutes} min`);
  add('Pages', xmlText(app, 'Pages'));
  add('Words', xmlText(app, 'Words'));
  add('Slides', xmlText(app, 'Slides'));
  const customCount = (custom.match(/<property /g) ?? []).length;
  if (customCount) add('Custom properties', String(customCount));
  const comments = Object.keys(zip).filter((n) => /comments\d*\.xml$/i.test(n)).length;
  if (comments) add('Comment files', String(comments));
  rows.push(['File size', formatBytes(file.size)]);
  const personal = ['Author', 'Last saved by', 'Company', 'Manager'].some((k) => rows.some((r) => r[0] === k));
  return { tone: personal ? 'warning' : 'success', note: personal ? 'This file names people or an organisation. Remove the metadata before sharing it publicly.' : 'No names found in this file\'s properties.', rows };
}

/** Removes authors, company, dates, editing time and custom properties from an Office file. */
export async function stripOfficeMetadata(file: File): Promise<Blob> {
  const zip = await unzipOffice(file);
  const { zipSync, strToU8 } = await import('fflate');
  const dec = new TextDecoder();
  const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  zip['docProps/core.xml'] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified></cp:coreProperties>`);
  if (zip['docProps/app.xml']) {
    let app = dec.decode(zip['docProps/app.xml']);
    for (const tag of ['Company', 'Manager', 'Template', 'TotalTime', 'HyperlinkBase']) app = app.replace(new RegExp(`<${tag}(?:\\s[^>]*)?>[\\s\\S]*?</${tag}>|<${tag}\\s*/>`, 'g'), '');
    zip['docProps/app.xml'] = strToU8(app);
  }
  if (zip['docProps/custom.xml']) {
    delete zip['docProps/custom.xml'];
    const rels = zip['_rels/.rels'] ? dec.decode(zip['_rels/.rels']) : '';
    zip['_rels/.rels'] = strToU8(rels.replace(/<Relationship[^>]*Target="\/?docProps\/custom\.xml"[^>]*\/>/g, ''));
    const types = dec.decode(zip['[Content_Types].xml']);
    zip['[Content_Types].xml'] = strToU8(types.replace(/<Override[^>]*PartName="\/docProps\/custom\.xml"[^>]*\/>/g, ''));
  }
  // Word keeps the names of everyone who edited in people.xml; tracked changes keep them too, so leave content alone.
  if (zip['word/people.xml']) zip['word/people.xml'] = strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w15:people xmlns:w15="http://schemas.microsoft.com/office/word/2012/wordml"/>');
  const ordered: Record<string, Uint8Array> = { '[Content_Types].xml': zip['[Content_Types].xml'] };
  for (const [k, v] of Object.entries(zip)) if (k !== '[Content_Types].xml') ordered[k] = v;
  return new Blob([zipSync(ordered, { level: 6 }) as BlobPart], { type: file.type || 'application/octet-stream' });
}

export async function officePageCount(file: File): Promise<{ count: number; unit: string } | null> {
  const zip = await unzipOffice(file);
  const app = zip['docProps/app.xml'] ? new TextDecoder().decode(zip['docProps/app.xml']) : '';
  const ext = extensionOf(file.name);
  if (ext.startsWith('ppt')) {
    const n = Number(xmlText(app, 'Slides')) || Object.keys(zip).filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k)).length;
    return { count: n, unit: 'slide' };
  }
  if (ext.startsWith('xls')) return { count: Object.keys(zip).filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).length, unit: 'sheet' };
  const pages = Number(xmlText(app, 'Pages'));
  return pages ? { count: pages, unit: 'page' } : null;
}

// ---------- text of any document, for counting ----------

export async function documentText(file: File): Promise<{ text: string; pages?: number }> {
  const ext = extensionOf(file.name);
  if (ext === 'pdf' || file.type === 'application/pdf') {
    const { pdfStats } = await import('./pdfjs');
    const s = await pdfStats(file);
    return { text: s.text, pages: s.pages };
  }
  if (ext === 'docx' || ext === 'docm') return { text: await docxToText(file) };
  const raw = await file.text();
  if (ext === 'html' || ext === 'htm') return { text: new DOMParser().parseFromString(raw, 'text/html').body.textContent ?? '' };
  if (ext === 'rtf') return { text: raw.replace(/\\par[d]?/g, '\n').replace(/\{\*?\\[^{}]+}|[{}]|\\\n?[A-Za-z]+\n?(?:-?\d+)?[ ]?/g, '') };
  return { text: raw };
}

export function documentCounts(text: string) {
  const words = (text.match(/[\p{L}\p{N}][\p{L}\p{N}'’_-]*/gu) ?? []).length;
  const chars = [...text].length;
  const noSpace = [...text.replace(/\s/g, '')].length;
  const sentences = (text.match(/[^.!?。！？]+[.!?。！？]+/g) ?? []).filter((s) => /\p{L}/u.test(s)).length;
  const paragraphs = text.split(/\n\s*\n/).filter((p) => p.trim()).length;
  return { words, chars, noSpace, sentences, paragraphs };
}

export const readingTime = (words: number, wpm: number) => {
  const m = words / wpm;
  return m < 1 ? `${Math.max(1, Math.round(m * 60))} sec` : `${Math.round(m)} min`;
};

export { baseName };
