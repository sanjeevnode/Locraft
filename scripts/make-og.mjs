// Renders public/og.png (1200×630), the preview image shown when a Locraft link is shared.
// Run with `node scripts/make-og.mjs` (needs `npx playwright install chromium` the first time).
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';

const root = new URL('../', import.meta.url).pathname;
const font = (f) => `data:font/woff2;base64,${readFileSync(`${root}public/fonts/${f}`).toString('base64')}`;
const tile = (t) => `data:image/svg+xml;base64,${readFileSync(`${root}public/illustrations/${t}.svg`).toString('base64')}`;
const tiles = ['category-image', 'category-pdf', 'category-document', 'action-convert', 'action-merge', 'action-compress'];
const html = `<!doctype html><html><head><style>
@font-face { font-family: Bricolage; src: url(${font('BricolageGrotesque-Variable.woff2')}); font-weight: 200 800; }
@font-face { font-family: Sans; src: url(${font('InstrumentSans-Variable.woff2')}); font-weight: 400 700; }
@font-face { font-family: Serif; src: url(${font('InstrumentSerif-Italic.woff2')}); font-style: italic; }
body { margin: 0; width: 1200px; height: 630px; background: #222227; color: #f4f2ee; font-family: Sans; overflow: hidden; }
.wrap { position: absolute; inset: 72px 80px; display: flex; flex-direction: column; justify-content: space-between; }
.mark { font: italic 400 56px/1 Serif; color: #f2c14e; letter-spacing: -.01em; }
h1 { margin: 0; font: 600 84px/88px Bricolage; letter-spacing: -.035em; max-width: 760px; }
h1 em { font-family: Serif; font-weight: 400; color: #f2c14e; letter-spacing: -.01em; }
.foot { display: flex; align-items: center; justify-content: space-between; font: 600 24px/1 Sans; color: #b1acba; }
.tiles { position: absolute; right: 80px; top: 72px; display: grid; grid-template-columns: repeat(2, 120px); gap: 20px; }
.tiles img { width: 120px; height: 120px; border-radius: 20px; display: block; }
</style></head><body>
<div class="tiles">${tiles.map((t) => `<img src="${tile(t)}">`).join('')}</div>
<div class="wrap"><div class="mark">Locraft</div>
<h1>Every file tool, <em>on your device</em></h1>
<div class="foot"><span>Free · Private · No uploads</span><span>by sanjeevnode</span></div></div>
</body></html>`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.setContent(html);
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: `${root}public/og.png` });
await browser.close();
console.log('public/og.png written');
