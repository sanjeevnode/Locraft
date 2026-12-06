// Renders Locraft's app icons into public/icons: the gold cursive "L" of the wordmark on charcoal.
// Run with `node scripts/make-icons.mjs` (needs Playwright's Chromium). The outputs are committed.
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const root = new URL('../', import.meta.url).pathname;
const serif = `data:font/woff2;base64,${readFileSync(`${root}public/fonts/InstrumentSerif-Italic.woff2`).toString('base64')}`;
const page = (size, { radius, glyph, dx }) => `<!doctype html><html><head><style>
@font-face { font-family: Serif; src: url(${serif}); font-style: italic; }
html, body { margin: 0; background: transparent; }
.i { width: ${size}px; height: ${size}px; border-radius: ${radius * size}px; background: #24222a; display: grid; place-items: center; overflow: hidden; }
.i span { font: italic 400 ${glyph * size}px/1 Serif; color: #f2c14e; transform: translate(${dx * size}px, ${-0.035 * size}px); }
</style></head><body><div class="i"><span>L</span></div></body></html>`;

const browser = await chromium.launch();
const shot = async (size, opts) => {
  const p = await browser.newPage({ viewport: { width: size, height: size } });
  await p.setContent(page(size, opts));
  await p.evaluate(() => document.fonts.ready);
  const png = await p.screenshot({ omitBackground: true });
  await p.close();
  return png;
};
const normal = { radius: 0.22, glyph: 0.8, dx: -0.02 };
const out = {
  'icon-192.png': await shot(192, normal),
  'icon-512.png': await shot(512, normal),
  // Maskable: full bleed, the letter inside the safe circle (80%) the system may crop to.
  'icon-maskable-512.png': await shot(512, { radius: 0, glyph: 0.6, dx: -0.015 }),
  'apple-touch-icon.png': await shot(180, { radius: 0, glyph: 0.74, dx: -0.02 }),
  'favicon-32.png': await shot(32, { radius: 0.2, glyph: 0.92, dx: -0.02 }),
  'favicon-48.png': await shot(48, { radius: 0.2, glyph: 0.9, dx: -0.02 }),
};
await browser.close();
for (const [name, png] of Object.entries(out)) writeFileSync(`${root}public/icons/${name}`, png);

// favicon.ico with 32 and 48 px PNG entries (supported since Windows Vista).
const entries = [[32, out['favicon-32.png']], [48, out['favicon-48.png']]];
const head = Buffer.alloc(6 + 16 * entries.length);
head.writeUInt16LE(1, 2); head.writeUInt16LE(entries.length, 4);
let offset = head.length;
entries.forEach(([s, png], i) => {
  const e = 6 + i * 16;
  head[e] = s; head[e + 1] = s; head.writeUInt16LE(1, e + 4); head.writeUInt16LE(32, e + 6);
  head.writeUInt32LE(png.length, e + 8); head.writeUInt32LE(offset, e + 12);
  offset += png.length;
});
writeFileSync(`${root}public/favicon.ico`, Buffer.concat([head, ...entries.map(([, png]) => png)]));
console.log('public/icons and public/favicon.ico written');
