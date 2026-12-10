// Image to ASCII art: each character cell takes the average brightness (and colour) of the pixels under it.
import type { Img } from './image-effects';

/** Character ramps, densest first. */
export const CHARSETS: Record<string, [label: string, chars: string]> = {
  standard: ['Standard', '@%#*+=-:. '],
  detailed: ['Detailed', '$@B%8&WM#*oahkbdpqwmZO0QLCJUYXzcvunxrjft/\\|()1{}[]?-_+~<>i!lI;:,"^`\'. '],
  blocks: ['Blocks', '█▓▒░ '],
};

export interface AsciiOptions {
  columns: number;
  charset: string;
  /** Your own characters, densest first (used when charset is 'custom'). */
  custom?: string;
  /** Light characters on a dark background. */
  invert: boolean;
  /** Character width ÷ line height: about 0.5 for most monospaced fonts. */
  aspect?: number;
}
export interface AsciiArt { lines: string[]; columns: number; rows: number; colours: Uint8Array; ramp: string }

export function rampFor(o: Pick<AsciiOptions, 'charset' | 'custom'>): string {
  if (o.charset === 'custom') {
    const chars = [...(o.custom ?? '').replace(/[\r\n\t]/g, '')];
    return chars.length >= 2 ? chars.join('') : '';
  }
  return (CHARSETS[o.charset] ?? CHARSETS.standard)[1];
}

/** Rows that keep the picture's shape for a given number of columns. */
export const rowsFor = (img: Pick<Img, 'width' | 'height'>, columns: number, aspect = 0.5) => Math.max(1, Math.round((columns * img.height * aspect) / img.width));

export function toAscii(img: Img, o: AsciiOptions): AsciiArt {
  const ramp = [...(rampFor(o) || CHARSETS.standard[1])];
  const { data: d, width: w, height: h } = img;
  const columns = Math.max(1, Math.min(w, Math.round(o.columns)));
  const rows = Math.min(h, rowsFor(img, columns, o.aspect ?? 0.5));
  const bg = o.invert ? 0 : 255;
  const colours = new Uint8Array(columns * rows * 3);
  const lines: string[] = [];
  const last = ramp.length - 1;
  for (let r = 0; r < rows; r++) {
    const y0 = Math.floor((r * h) / rows), y1 = Math.max(y0 + 1, Math.floor(((r + 1) * h) / rows));
    let line = '';
    for (let c = 0; c < columns; c++) {
      const x0 = Math.floor((c * w) / columns), x1 = Math.max(x0 + 1, Math.floor(((c + 1) * w) / columns));
      let R = 0, G = 0, B = 0, n = 0;
      for (let y = y0; y < y1; y++) for (let x = x0, i = (y * w + x0) * 4; x < x1; x++, i += 4) {
        const a = d[i + 3] / 255;
        // See-through pixels show the background, so they become blank.
        R += d[i] * a + bg * (1 - a); G += d[i + 1] * a + bg * (1 - a); B += d[i + 2] * a + bg * (1 - a); n++;
      }
      R /= n; G /= n; B /= n;
      const k = (r * columns + c) * 3;
      colours[k] = Math.round(R); colours[k + 1] = Math.round(G); colours[k + 2] = Math.round(B);
      const l = (0.2126 * R + 0.7152 * G + 0.0722 * B) / 255;
      // Dark areas get dense characters on paper; bright areas do on a dark screen.
      const t = o.invert ? 1 - l : l;
      line += ramp[Math.min(last, Math.floor(t * ramp.length))];
    }
    lines.push(line.replace(/\s+$/, ''));
  }
  return { lines, columns, rows, colours, ramp: ramp.join('') };
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export interface AsciiRun { text: string; colour: string }

/** Each line as runs of characters that share one colour (spaces join the run before them). */
export function asciiRuns(art: AsciiArt): AsciiRun[][] {
  const q = (v: number) => Math.min(255, Math.round(v / 8) * 8);
  return art.lines.map((line, r) => {
    const chars = [...line];
    const runs: AsciiRun[] = [];
    let run = '', colour = '';
    const flush = () => { if (run) runs.push({ text: run, colour }); run = ''; };
    for (let c = 0; c < chars.length; c++) {
      const ch = chars[c];
      if (ch === ' ') { run += ch; continue; }
      const k = (r * art.columns + c) * 3;
      const hex = `#${[art.colours[k], art.colours[k + 1], art.colours[k + 2]].map((v) => q(v).toString(16).padStart(2, '0')).join('')}`;
      if (hex !== colour) { flush(); colour = hex; }
      run += ch;
    }
    flush();
    return runs;
  });
}

/** A web page that keeps each character's colour. Runs of similar colour share one span. */
export function asciiHtml(art: AsciiArt, invert: boolean, title = 'ASCII art'): string {
  const out: string[] = [];
  for (const line of asciiRuns(art)) {
    for (const { text, colour } of line) out.push(colour ? `<span style="color:${colour}">${esc(text)}</span>` : esc(text));
    out.push('\n');
  }
  const bg = invert ? '#000000' : '#ffffff';
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>
  body { margin: 0; background: ${bg}; }
  pre { margin: 0; padding: 16px; font: 10px/12px ui-monospace, "JetBrains Mono", Menlo, Consolas, "Courier New", monospace; letter-spacing: 0; white-space: pre; }
</style>
</head>
<body>
<pre>${out.join('')}</pre>
</body>
</html>
`;
}
