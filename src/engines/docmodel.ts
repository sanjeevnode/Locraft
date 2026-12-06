// A small document model shared by the PDF and Word writers: Markdown, HTML and plain text
// all become the same blocks, so every output format supports the same things.
import type { Token, Tokens } from 'marked';

export interface Run { text: string; bold?: boolean; italic?: boolean; code?: boolean; strike?: boolean; link?: string }
export type Block =
  | { type: 'heading'; level: number; runs: Run[] }
  | { type: 'paragraph'; runs: Run[] }
  | { type: 'list'; ordered: boolean; start: number; items: Block[][] }
  | { type: 'code'; text: string }
  | { type: 'quote'; blocks: Block[] }
  | { type: 'hr' }
  | { type: 'table'; header: Run[][]; rows: Run[][][] }
  | { type: 'text'; text: string };

function inline(tokens: Token[] | undefined, style: Omit<Run, 'text'> = {}): Run[] {
  const out: Run[] = [];
  for (const t of tokens ?? []) {
    switch (t.type) {
      case 'strong': out.push(...inline((t as Tokens.Strong).tokens, { ...style, bold: true })); break;
      case 'em': out.push(...inline((t as Tokens.Em).tokens, { ...style, italic: true })); break;
      case 'del': out.push(...inline((t as Tokens.Del).tokens, { ...style, strike: true })); break;
      case 'codespan': out.push({ ...style, code: true, text: decode((t as Tokens.Codespan).text) }); break;
      case 'link': out.push(...inline((t as Tokens.Link).tokens, { ...style, link: (t as Tokens.Link).href })); break;
      case 'image': out.push({ ...style, italic: true, text: `[${(t as Tokens.Image).text || 'image'}]` }); break;
      case 'br': out.push({ ...style, text: '\n' }); break;
      case 'html': out.push({ ...style, text: decode((t as Tokens.HTML).text.replace(/<[^>]*>/g, '')) }); break;
      case 'text': {
        const tt = t as Tokens.Text;
        if (tt.tokens?.length) out.push(...inline(tt.tokens, style));
        else out.push({ ...style, text: decode(tt.text) });
        break;
      }
      default: if ('text' in t && typeof t.text === 'string') out.push({ ...style, text: decode(t.text) });
    }
  }
  return out;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'", nbsp: ' ' };
function decode(s: string) {
  return s.replace(/&(#\d+|#x[0-9a-f]+|\w+);/gi, (m, e: string) => {
    if (e[0] === '#') { const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(code) ? String.fromCodePoint(code) : m; }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

function blocks(tokens: Token[]): Block[] {
  const out: Block[] = [];
  for (const t of tokens) {
    switch (t.type) {
      case 'heading': out.push({ type: 'heading', level: (t as Tokens.Heading).depth, runs: inline((t as Tokens.Heading).tokens) }); break;
      case 'paragraph': out.push({ type: 'paragraph', runs: inline((t as Tokens.Paragraph).tokens) }); break;
      case 'text': out.push({ type: 'paragraph', runs: inline((t as Tokens.Text).tokens ?? [{ type: 'text', raw: (t as Tokens.Text).text, text: (t as Tokens.Text).text } as Token]) }); break;
      case 'list': {
        const l = t as Tokens.List;
        out.push({ type: 'list', ordered: l.ordered, start: Number(l.start) || 1, items: l.items.map((it) => blocks(it.tokens)) });
        break;
      }
      case 'code': out.push({ type: 'code', text: (t as Tokens.Code).text }); break;
      case 'blockquote': out.push({ type: 'quote', blocks: blocks((t as Tokens.Blockquote).tokens) }); break;
      case 'hr': out.push({ type: 'hr' }); break;
      case 'table': {
        const tb = t as Tokens.Table;
        out.push({ type: 'table', header: tb.header.map((c) => inline(c.tokens)), rows: tb.rows.map((r) => r.map((c) => inline(c.tokens))) });
        break;
      }
      case 'html': {
        const text = decode((t as Tokens.HTML).text.replace(/<[^>]*>/g, '')).trim();
        if (text) out.push({ type: 'paragraph', runs: [{ text }] });
        break;
      }
      default: break;
    }
  }
  return out;
}

export async function markdownToBlocks(md: string): Promise<Block[]> {
  const { marked } = await import('marked');
  return blocks(marked.lexer(md.replace(/\r\n?/g, '\n'), { gfm: true }));
}

export async function htmlToMarkdown(html: string): Promise<string> {
  const TurndownService = (await import('turndown')).default;
  const td = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-', emDelimiter: '*' });
  td.remove(['script', 'style', 'noscript', 'iframe', 'object', 'embed', 'head']);
  // Simple GFM tables so they survive the trip.
  td.addRule('table', {
    filter: 'table',
    replacement: (_c, node) => {
      const rows = Array.from((node as HTMLTableElement).rows).map((r) => Array.from(r.cells).map((c) => (c.textContent ?? '').replace(/\s+/g, ' ').replace(/\|/g, '\\|').trim()));
      if (!rows.length) return '';
      const cols = Math.max(...rows.map((r) => r.length));
      const line = (r: string[]) => `| ${Array.from({ length: cols }, (_, i) => r[i] ?? '').join(' | ')} |`;
      return `\n\n${line(rows[0])}\n| ${Array(cols).fill('---').join(' | ')} |\n${rows.slice(1).map(line).join('\n')}\n\n`;
    },
  });
  return td.turndown(html);
}

export async function htmlToBlocks(html: string): Promise<Block[]> {
  return markdownToBlocks(await htmlToMarkdown(html));
}

export function textToBlocks(text: string): Block[] {
  return [{ type: 'text', text: text.replace(/\r\n?/g, '\n').replace(/\t/g, '    ') }];
}

/** The first heading (or first line), used as the document title. */
export function titleOf(list: Block[], fallback: string): string {
  for (const b of list) {
    if (b.type === 'heading' || b.type === 'paragraph') { const t = b.runs.map((r) => r.text).join('').trim(); if (t) return t.slice(0, 120); }
    if (b.type === 'text') { const t = b.text.trim().split('\n')[0]; if (t) return t.slice(0, 120); }
  }
  return fallback;
}
