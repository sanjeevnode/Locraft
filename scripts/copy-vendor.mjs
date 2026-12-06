// Copies runtime assets that libraries fetch at run time into public/vendor (git-ignored).
// They are served from Locraft's own domain, so the Content Security Policy can stay strict.
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';

const root = new URL('../', import.meta.url).pathname;
const dest = `${root}public/vendor/pdfjs/`;
const src = `${root}node_modules/pdfjs-dist/`;
if (!existsSync(src)) { console.error('pdfjs-dist is not installed'); process.exit(1); }
rmSync(dest, { recursive: true, force: true });
mkdirSync(dest, { recursive: true });
for (const dir of ['standard_fonts', 'cmaps', 'wasm', 'iccs']) cpSync(`${src}${dir}`, `${dest}${dir}`, { recursive: true });
console.log('pdf.js assets copied to public/vendor/pdfjs');
