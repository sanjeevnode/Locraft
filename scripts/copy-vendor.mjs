// Copies runtime assets that libraries fetch at run time into public/vendor (git-ignored).
// They are served from Locraft's own domain, so the Content Security Policy can stay strict
// and nothing is ever fetched from another site.
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';

const root = new URL('../', import.meta.url).pathname;
const nm = `${root}node_modules/`;
const vendor = `${root}public/vendor/`;

function need(path) {
  if (!existsSync(path)) { console.error(`Missing ${path}. Run npm install.`); process.exit(1); }
  return path;
}
function fresh(dir) {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  return dir;
}

// pdf.js: fonts, character maps, image decoders and colour profiles.
const pdfjs = fresh(`${vendor}pdfjs/`);
for (const dir of ['standard_fonts', 'cmaps', 'wasm', 'iccs']) cpSync(need(`${nm}pdfjs-dist/${dir}`), `${pdfjs}${dir}`, { recursive: true });

// Tesseract.js (OCR): the worker, the LSTM engine builds it chooses between, and English.
const ocr = fresh(`${vendor}tesseract/`);
cpSync(need(`${nm}tesseract.js/dist/worker.min.js`), `${ocr}worker.min.js`);
for (const build of ['lstm', 'simd-lstm', 'relaxedsimd-lstm']) {
  cpSync(need(`${nm}tesseract.js-core/tesseract-core-${build}.wasm.js`), `${ocr}tesseract-core-${build}.wasm.js`);
}
cpSync(need(`${nm}@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz`), `${ocr}eng.traineddata.gz`);

// libarchive.js (RAR, 7Z): a module worker that loads libarchive.wasm next to itself.
const archive = fresh(`${vendor}libarchive/`);
for (const f of ['worker-bundle.js', 'libarchive.wasm']) cpSync(need(`${nm}libarchive.js/dist/${f}`), `${archive}${f}`);

console.log('Runtime assets copied to public/vendor (pdf.js, tesseract, libarchive)');
