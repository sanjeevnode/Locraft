// Engines for src/tools/more/dev-playgrounds.ts: HTML Minifier and Base64 to File (text tools) and File to
// Base64 (a file tool). The playgrounds and the Hex Viewer are hands-on tools in src/components/custom/more/.
// Libraries (csso, terser, the file detector) load inside run(), only when a tool needs them.
import { plural, seg, tog, txt, type Engine, type InspectResult } from '../kit';
import type { TextEngine, TextResult } from '../text';
import { ToolError } from '../errors';
import { formatBytes } from '@/lib/format';
import { minifyHtml } from './lib/dev-playgrounds-html';
import { chooseType, encodeBase64, fileNameFor, hexBytes, looksLikeText, readBase64, wrapLines } from './lib/dev-playgrounds';

const bad = (title: string, text?: string): TextResult => ({ message: { tone: 'danger', title, text } });
const utf8Bytes = (s: string) => new TextEncoder().encode(s).length;
const grouped = (n: number) => n.toLocaleString('en-US');

/** Files up to this size are encoded; past it the text would be too big to copy or paste reliably. */
export const MAX_ENCODE = 50 * 1024 * 1024;
/** Past this size, File to Base64 warns that the text gets very large. */
export const WARN_ENCODE = 10 * 1024 * 1024;

const HTML_SAMPLE = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <!-- Page settings -->
    <title>  Locraft notes  </title>
    <style>
      .note   { color: #333333; padding: 16px 16px 16px 16px; }
      .note b { font-weight: bold; }
    </style>
  </head>
  <body>
    <main   class="  page   wide ">
      <h1>  Notes  </h1>
      <p class="note">
        Every tool runs <b>on your device</b>,
        and <a href="/about">nothing</a> is uploaded.
      </p>
      <pre>
  kept   exactly
      as   written</pre>
      <button type="button" disabled="">Save</button>
    </main>
    <script>
      // Greets the reader
      function greet(name) {
        const message = 'Hello, ' + name;
        console.log(message);
      }
      greet('reader');
    </script>
  </body>
</html>
`;

const PDF_SAMPLE = 'JVBERi0xLjQKMSAwIG9iaiA8PC9UeXBlIC9DYXRhbG9nIC9QYWdlcyAyIDAgUj4+IGVuZG9iagoyIDAgb2JqIDw8L1R5cGUgL1BhZ2VzIC9LaWRzIFszIDAgUl0gL0NvdW50IDE+PiBlbmRvYmoKMyAwIG9iaiA8PC9UeXBlIC9QYWdlIC9QYXJlbnQgMiAwIFIgL01lZGlhQm94IFswIDAgMjQwIDgwXSAvQ29udGVudHMgNCAwIFIgL1Jlc291cmNlcyA8PC9Gb250IDw8L0YxIDUgMCBSPj4+Pj4+IGVuZG9iago0IDAgb2JqIDw8L0xlbmd0aCA0OD4+IHN0cmVhbQpCVCAvRjEgMTggVGYgMjQgMzIgVGQgKEhlbGxvIGZyb20gTG9jcmFmdCkgVGogRVQKZW5kc3RyZWFtIGVuZG9iago1IDAgb2JqIDw8L1R5cGUgL0ZvbnQgL1N1YnR5cGUgL1R5cGUxIC9CYXNlRm9udCAvSGVsdmV0aWNhPj4gZW5kb2JqCnRyYWlsZXIgPDwvUm9vdCAxIDAgUj4+CiUlRU9GCg==';

/**
 * Remembers minified scripts and styles, so typing elsewhere in a big page does not minify them again.
 * Failures are not remembered, so a fixed script is tried again at once.
 */
function memo() {
  const map = new Map<string, string>();
  const keep = (key: string, v: string) => { if (map.size > 300) map.clear(); map.set(key, v); return v; };
  return {
    sync: (key: string, make: () => string) => map.get(key) ?? keep(key, make()),
    async: async (key: string, make: () => Promise<string>) => map.get(key) ?? keep(key, await make()),
  };
}

/** A long value cut for display; the copy button still copies all of it. */
const preview = (s: string, max = 96) => (s.length > max ? `${s.slice(0, max)}…` : s);

export const TEXT_ENGINES: Record<string, () => TextEngine> = {
  'html-minifier': () => {
    const seen = memo();
    return {
      input: 'text', placeholder: 'Paste HTML, or open an .html file…', accept: '.html,.htm,.xhtml,text/html,text/plain', sample: HTML_SAMPLE,
      options: [
        tog('collapse', 'Collapse white space', true),
        tog('comments', 'Remove comments', true),
        tog('conditional', 'Keep conditional comments', true, (o) => Boolean(o.comments)),
        tog('css', 'Minify CSS in style tags and attributes', true),
        tog('js', 'Minify JavaScript in script tags', true),
        tog('quotes', 'Remove optional quotes', false),
      ],
      run: async (s, o) => {
        if (!s.trim()) return {};
        const csso = o.css ? await import('csso') : null;
        const terser = o.js ? await import('terser') : null;
        const r = await minifyHtml(s, { collapse: Boolean(o.collapse), comments: Boolean(o.comments), conditional: Boolean(o.conditional), quotes: Boolean(o.quotes) }, {
          css: csso ? (c) => seen.sync(`s${c}`, () => csso.minify(c, { comments: 'exclamation' }).css) : undefined,
          cssBlock: csso ? (d) => seen.sync(`b${d}`, () => csso.minifyBlock(d).css) : undefined,
          js: terser
            ? (code, module) => seen.async(`${module ? 'm' : 'c'}${code}`, async () => (await terser.minify(code, { module, compress: {}, mangle: true, format: { comments: /^!|@license|@preserve/ } })).code ?? '')
            : undefined,
        });
        const a = utf8Bytes(s), b = utf8Bytes(r.html);
        return {
          output: r.html, outputName: 'minified.html',
          stats: [['Before', formatBytes(a)], ['After', formatBytes(b)], ['Saved', a ? `${Math.max(0, Math.round((1 - b / a) * 100))}%` : '0%']],
          message: r.notes.length
            ? { tone: 'warning', title: r.notes.length === 1 ? 'One part was left as it was' : `${r.notes.length} parts were left as they were`, text: r.notes.slice(0, 5).join(' ') + (r.notes.length > 5 ? ` And ${r.notes.length - 5} more.` : '') }
            : undefined,
        };
      },
    };
  },

  'base64-to-file': () => ({
    input: 'text', placeholder: 'Paste Base64 text or a data: URL…', accept: '.txt,.b64,.base64,.pem,text/plain', sample: PDF_SAMPLE,
    options: [txt('name', 'File name', '', 'Optional')],
    run: async (s, o) => {
      if (!s.trim()) return {};
      const r = readBase64(s);
      if (!r.ok) return bad(r.title, r.text);
      if (!r.bytes.length) return bad('The decoded file is empty', 'There is nothing to save.');
      const { detectFile } = await import('../files');
      const detected = await detectFile(new File([r.bytes as BlobPart], 'decoded'));
      const chosen = chooseType(detected, r.mime, looksLikeText(r.bytes), r.pem);
      const name = fileNameFor(String(o.name ?? '').trim() || r.name || '', chosen.ext);
      const notes: string[] = [];
      if (chosen.conflict) notes.push(`${chosen.conflict} It is saved as ${chosen.ext.toUpperCase()}.`);
      if (r.urlSafe) notes.push('This was URL-safe Base64 (with - and _), and it was read as such.');
      if (r.pem) notes.push(`This was a PEM block (${r.pem}). The file holds its binary DER form.`);
      return {
        file: { blob: new Blob([r.bytes as BlobPart], { type: chosen.mime }), name },
        stats: [['Format', chosen.ext ? chosen.ext.toUpperCase() : 'Unknown'], ['Size', formatBytes(r.bytes.length)]],
        rows: [
          ['Type', chosen.label],
          ['MIME type', chosen.mime],
          ['Found from', chosen.from === 'contents' ? 'The file’s contents' : chosen.from === 'data URL' ? 'The data URL' : chosen.from === 'PEM label' ? 'The PEM label' : 'A guess: the type could not be told'],
          ['Exact size', `${grouped(r.bytes.length)} bytes`],
          ['First bytes', hexBytes(r.bytes)],
        ],
        message: notes.length ? { tone: chosen.conflict ? 'warning' : 'info', title: chosen.conflict ? 'The type was corrected' : 'Decoded', text: notes.join(' ') } : undefined,
      };
    },
  }),
};

export const FILE_ENGINES: Record<string, () => Engine> = {
  'file-to-base64': () => ({
    mode: 'inspect', accept: '', acceptLabel: 'Any file, up to 50 MB',
    options: [
      seg('alphabet', 'Alphabet', 'standard', [['standard', 'Standard (+ /)'], ['url', 'URL-safe (- _)']]),
      tog('wrap', 'Break lines every 76 characters', false),
    ],
    note: 'Base64 is about a third bigger than the file. Data URLs always use the standard alphabet on one line.',
    action: (n) => `Encode ${plural(n, 'file')}`,
    run: async (file, o, progress): Promise<InspectResult> => {
      if (file.size > MAX_ENCODE) {
        throw new ToolError('too_large', `This file is ${formatBytes(file.size)}. Files up to 50 MB can be encoded here: its Base64 would be ${formatBytes(Math.ceil(file.size / 3) * 4)} of text, too much to copy or paste reliably.`);
      }
      progress(0.1);
      const bytes = new Uint8Array(await file.arrayBuffer());
      progress(0.4);
      let mime = file.type;
      if (!mime || mime === 'application/octet-stream') {
        const { detectFile, mimeForExtension } = await import('../files');
        const found = await detectFile(file);
        mime = (found && found.mime !== 'application/x-empty' ? found.mime : '') || mimeForExtension(file.name) || 'application/octet-stream';
      }
      const std = encodeBase64(bytes);
      progress(0.8);
      const url = o.alphabet === 'url';
      let b64 = url ? std.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : std;
      if (o.wrap) b64 = wrapLines(b64);
      const dataUrl = `data:${mime};base64,${std}`;
      const big = file.size > WARN_ENCODE;
      return {
        tone: big ? 'warning' : 'success',
        note: big
          ? `This file is ${formatBytes(file.size)}, so its Base64 is ${formatBytes(std.length)} of text. Text this long is slow to paste, and many editors and form fields will not take it.`
          : file.size === 0 ? 'This file is empty, so its Base64 is empty too.' : 'Encoded. Copy the Base64 text or the data URL.',
        rows: [
          ['MIME type', mime],
          ['File size', `${formatBytes(file.size)} (${grouped(file.size)} bytes)`],
          ['Base64 length', `${grouped(b64.length)} characters`],
          ['Base64', preview(b64) || '(empty)', b64],
          ['Data URL', preview(dataUrl), dataUrl],
        ],
      };
    },
  }),
};
