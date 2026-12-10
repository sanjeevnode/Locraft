# Locraft

**Every file tool, on your device.** Locraft is a free, local-first web app with file tools for images, PDFs, documents, archives, text and developer data, plus everyday calculators, converters and timers. Every tool runs inside the browser, so files are never uploaded.

Built by [sanjeevnode](https://sanjeevnode.in) · [GitHub](https://github.com/sanjeevnode) · [LinkedIn](https://www.linkedin.com/in/sanjeevnode/)

## Status

**All 501 tools work**, each with its own page, and every one runs in the browser:

- **Image (87):**
  - Conversions between JPG, PNG, WebP, AVIF, BMP, GIF, ICO, SVG, HEIC and TIFF.
  - Editing: crop, redact (box, blur or pixelate), resize, compress (to any quality, or to a size limit such as 100 KB), rotate, flip, sharpen, blur, brightness, contrast, colour, auto-enhance, watermark, border, upscale, background remover and changer.
  - Utilities: Base64 both ways, text recognition (OCR), metadata viewer and remover, dimensions, colour picker, comparison, collage, joiner, splitter, passport and profile photos, favicons, QR code reader and generator, an image viewer and webcam photos.
  - Effects: invert, sepia, black and white threshold, posterize, solarize, duotone, edges, emboss, film grain, vignette, halftone, pencil sketch, pixelate, colour blindness simulation, ASCII art, and a hands-on effects picker.
  - Social media and mockups: social image and link preview makers, a resizer for every platform size, a size reference, memes, captions, Instagram grids and carousels; browser, phone, tablet and laptop mockups, macOS and Windows window frames, a screenshot beautifier and code to image.
- **PDF (45):**
  - Conversions: Image, HTML, Word and Excel to PDF; PDF to JPG, PNG, text, HTML and Word (text only).
  - Viewing and layout: a viewer with search, presentation mode, N-up pages per sheet, booklets; page size, font, colour space and size inspectors.
  - Editing: editor (text, whiteout, highlight, shapes, images), merge, split, extract, remove, reorder, rotate, crop, duplicate, page numbers, watermark, header and footer, metadata, bookmarks, comparison.
  - Security and optimisation: compress, password lock and unlock (AES-256), signer, form filler, OCR, redactor, repair, flatten, grayscale, image and attachment extraction, page size.
- **Documents (32):** TXT, Markdown and HTML to PDF or DOCX; DOCX to TXT, HTML and Markdown; Excel, CSV and JSON conversions; sheet merger and extractor; CSV merger and splitter; word and page counters; metadata viewer and remover. Business documents: invoices, quotes and estimates, proforma invoices, receipts, credit notes, purchase orders, packing slips, simple bills, expense reports and timesheet invoices, with GST and Indian number formats, saved as PDF.
- **Audio and video (40):** everything runs in the browser, with no ffmpeg download.
  - Edit audio: trim, join, convert to WAV, fades, volume, normalise, speed, tempo (keeps pitch), pitch shift (keeps length), reverse, remove silence, stereo and mono. Results are saved as WAV.
  - Audio tools: inspector (tags, levels, clipping), waveform viewer, spectrogram, tone, noise, DTMF and sweep generators, metronome, voice recorder and microphone test.
  - Edit video: trim, crop, resize, rotate, speed, mute, compress and convert (WebM, or MP4 where the browser can record it), extract audio, metadata. Editing runs at playback speed, which each tool says.
  - GIF, frames and recording: video to GIF and GIF maker (Locraft's own encoder), frame extractor, thumbnail sheet, GIF frame extractor, screen and webcam recorders, camera test.
- **Archive and file (19):** duplicate file finder, folder overview; ZIP (with password-protected ZIPs, AES-256 or ZipCrypto, made and opened), RAR, 7Z, TAR and GZIP; compress, split, merge, rename, hash, checksum, size, MIME and format detection.
- **Text and data (81):**
  - Text: case, cleaning, sorting, counting and comparison; line, sentence and paragraph counters with reading ease; smart quotes; fancy Unicode text back to plain; a redactor for emails, phones, cards and IBANs.
  - Find and extract: regex tester, escape, splitter and match extractor; find and replace; emails, URLs, numbers and phone numbers; duplicate words and repeated phrases.
  - JSON: formatter, validator, viewer, escape and unescape, flatten and unflatten, schema and TypeScript from samples, JSON to SQL and YAML, JSONPath tester, structural diff, mock data generators.
  - CSV: delimiter, format, validate, to SQL and TSV, merge and split columns, missing values, duplicate rows, mock CSV, and hands-on analyzer, charts, cleaner, and sort and filter for large files.
  - Markdown and text styles: table of contents, link extractor, formatter, an editor with a sanitised preview; Unicode bold, italic, cursive, bubble, small caps, strikethrough and upside-down text; a character counter for social platforms.
- **Developer (80):**
  - Encoding: Base32, hex, binary, octal, ASCII and code points, Unicode escapes and inspector, whitespace visualizer, ASCII table, Morse, ROT13, number bases, slugs, plus Base64, URL and HTML entities.
  - Web requests and git: cURL generator and converter (fetch, Axios, Python, Go, PHP, Node), fetch, Axios and HTTPie code, query strings, URL cleaner, status codes, headers and git references, .gitignore, conventional commits, branch names.
  - Network and inspect: IPv4 and IPv6 calculators, subnets, ranges to CIDR, chmod, cron, SemVer, user agents, browser info, a keyboard tester, MIME types, GitHub URLs.
  - Keys and secrets: 2FA codes, HMAC, JWT signing and verifying, key pairs, SSH and RSA keys, AES-256 text encryption, secret keys, random strings, Nano IDs, PINs and passphrases, all made with Web Crypto.
  - Formatters and playgrounds: HTML, CSS (minify and format), JavaScript, SQL, XML and YAML; minifiers; files to Base64 and back; a hex viewer; HTML and JavaScript playgrounds in sandboxed frames.
- **Design (32):**
  - CSS generators: gradients, mesh gradients, box and text shadows, border radius, blobs, buttons, glassmorphism, neumorphism, neo-brutalism, patterns and noise, each with a live preview and the CSS to copy.
  - Colour, sizes and type: contrast checker (WCAG), palettes in OKLCH, type and spacing scales, clamp(), px to rem, viewport units, 8pt grid, golden ratio, aspect ratio, DPI and print size.
  - Graphics, SVG and fonts: background, pattern, noise texture and placeholder image makers; SVG viewer, inspector, optimizer and data URIs; a font preview for local font files.
- **Everyday (85):**
  - Money: compound and simple interest, EMI, loans, mortgages, SIP, savings goals, inflation, CAGR, discounts, tips, bill splitting, unit price, VAT, salary, electricity and fuel costs, amounts in words.
  - Business: break-even, margin, markup, commission, freelance rate, revenue, ROI, ROAS, CPC, CPM, CTR, conversion rate and a UTM link builder.
  - Maths: a scientific calculator, percentages, fractions, averages, ratios, powers, logarithms, quadratics, primes, Roman numerals, statistics and number to words; random numbers, picks, names and colours.
  - Units and health: unit converters, screen resolution, BMI, calories and running pace.
  - Dates and time: age, date differences, working days, week numbers, durations, time zones, and live timers (world clock, countdown, timer, stopwatch, Pomodoro).
  - Codes: barcodes (Code 128, Code 39, EAN-13, EAN-8, UPC-A) and Wi-Fi QR codes.

Around the tools:
- **Find tools for any file:** drop or pick a file on the home page. Locraft reads its first bytes to tell what it really is (and warns when the name says otherwise), then lists the formats it can become and the tools that open it. Picking one opens that tool with the file already added.
- **Multi-step work:** "Continue with" under a result sends it straight into the next tool, so remove background → crop → compress needs no downloads in between. Tools refuse files they can't open and point to ones that can. Tool pages show "Often used next", and the home page "Recommended for you", from this browser's history.
- **Fast page changes:** pages are fetched (prerendered in Chrome) when you hover or touch a link, and change with a short cross-fade. While the next page loads, a thin bar shows and the page can't be clicked; a slow load shows a small paper-stack figure.
- **Installable and offline:** a web app manifest and a service worker. Pages and code you have opened stay available offline; files never pass through the service worker.
- **Recent tools and history:** kept only in this browser (the tool, the time, the number of files and the settings, never the files or their names), with "Use again", "Clear history" and "Clear all data on this device".
- **Anonymous counts and an admin area:** light daily counts (visitors, page views, tools used and whether they worked, device type, country, referring site, searches that found nothing), shown at `/admin` after an emailed sign-in code. The admin area can also switch a tool off while it is being fixed: visitors see a notice instead, within about a minute.

How tools work:
- **File tools handle batches:** each result downloads on its own, or all together as one ZIP. Images and text results can be previewed first.
- **Hands-on tools** (cropper, image redactor, colour picker, PDF editor, signer, redactor, form filler, scientific calculator, timers, CSV analyzer and charts, Markdown editor, playgrounds, hex viewer, key generators, 2FA codes, CSS generators, mockups, social images, business documents, PDF viewer, audio and video editors, recorders) have their own screens.
- **Calculators answer as you type:** headline figures, a breakdown with a copy button on each line, and tables (such as a loan schedule) that copy or download as TSV for a spreadsheet.
- **Honest notes:** tools that change how a file works (for example, the redactor turns redacted pages into images) say so next to the button.

## Stack

| Part | Choice |
|---|---|
| Site | [Astro](https://astro.build) 7, static output: one pre-built page per tool, good for search engines |
| Interactive parts | React 19 components loaded only where needed (tool runners, editors, tool browser, favourites). Each library loads only on the tools that use it. |
| Language | TypeScript (strict) |
| PDF | [pdf-lib](https://pdf-lib.js.org) (MIT) for editing, [@cantoo/pdf-lib](https://github.com/cantoo-scribe/pdf-lib) (MIT) for passwords, [pdf.js](https://mozilla.github.io/pdf.js/) (Apache-2.0) for rendering, text and images |
| Text recognition | [Tesseract.js](https://github.com/naptha/tesseract.js) (Apache-2.0) with the English model, self-hosted |
| Word and Excel | [mammoth](https://github.com/mwilliamson/mammoth.js) (BSD-2) to read DOCX, [docx](https://docx.js.org) (MIT) to write it, [ExcelJS](https://github.com/exceljs/exceljs) (MIT), [Papa Parse](https://www.papaparse.com) (MIT) |
| RAR and 7Z | [libarchive.js](https://github.com/nika-begiashvili/libarchivejs) (MIT, libarchive BSD), self-hosted WebAssembly |
| Images extra | [exifr](https://github.com/MikeKovarik/exifr) (MIT) for metadata, [jsQR](https://github.com/cozmo/jsQR) (Apache-2.0) and [qrcode](https://github.com/soldair/node-qrcode) (MIT) for QR codes |
| 404 figure | [Hairline](https://www.npmjs.com/package/@lucasmarkes/hairline) (MIT): an empty filing drawer that answers the pointer. The engine (`public/figures/hairline-kernel.js`, unchanged) and the figure (`public/figures/drawer.js`) are served from the site |
| Code tools | [jsdiff](https://github.com/kpdecker/jsdiff) (BSD-3), [js-beautify](https://github.com/beautifier/js-beautify) (MIT), [CSSO](https://github.com/css/csso) (MIT), [Terser](https://terser.org) (BSD-2), [sql-formatter](https://github.com/sql-formatter-org/sql-formatter) (MIT) |
| Archives and hashes | [fflate](https://github.com/101arrowz/fflate) (MIT), [zip.js](https://github.com/gildas-lormeau/zip.js) (BSD-3) for password-protected ZIPs, [hash-wasm](https://github.com/Daninet/hash-wasm) (MIT) |
| Other formats | [heic-to](https://github.com/hoppergee/heic-to) / libheif (LGPL-3.0) for HEIC, [UTIF](https://github.com/photopea/UTIF.js) (MIT) for TIFF, [js-yaml](https://github.com/nodeca/js-yaml), [marked](https://marked.js.org), [turndown](https://github.com/mixmark-io/turndown) (all MIT) |
| Images | The browser's own decoders and a canvas, so no extra downloads |
| Design | The Locraft design system: tokens in `design/tokens.json`, self-hosted fonts, 21 illustrated tiles |
| Hosting | Vercel Hobby (free), static |

## Privacy guarantees

- **Local processing:** files are read and processed in the browser tab, and results are saved straight to the device.
- **Locked-down network:** a strict Content Security Policy (`connect-src 'self'`) lets the page talk only to its own server, so it cannot upload files. The policy is set both in `vercel.json` and in a `<meta>` tag on every page.
- **WebAssembly only:** `'wasm-unsafe-eval'` lets WebAssembly decoders run (HEIC, hashing, OCR, RAR and 7Z). JavaScript `eval` stays blocked.
- **Self-hosted helper files:** pdf.js's worker, fonts and decoders, the Tesseract OCR engine and English model (about 6 MB, loaded only when OCR is used) and the libarchive worker are copied into `public/vendor` at build time (`scripts/copy-vendor.mjs`), so even they come from Locraft's own domain.
- **Tested:** the end-to-end tests check that no page makes a request to any other site.
- **Camera, microphone and screen:** allowed for Locraft's own pages only, never for other sites (`Permissions-Policy` in `vercel.json`). They start only when the user presses a button, recordings stay in the tab until downloaded, and the tools stop them when closed or hidden.
- **Anonymous counts only:** no third-party analytics script. The browser keeps a few counts and sends them to Locraft's own `/api/collect` in one request, usually once a visit. No file, file name, typed text, IP address, cookie or ID is ever sent or stored; only daily totals are kept (13 months). Counting stops when switched off on the Privacy page, or with Do Not Track or Global Privacy Control. The only cookie is the admin's sign-in cookie. See `src/pages/privacy.astro`.

## Project structure

```
design/tokens.json          design system tokens (source of truth)
scripts/build-tokens.mjs    tokens.json → src/styles/tokens.css
scripts/copy-vendor.mjs     copies pdf.js, Tesseract and libarchive runtime files into public/vendor
scripts/make-og.mjs         renders public/og.png (link preview image)
public/fonts/               self-hosted OFL fonts
public/illustrations/       21 illustrated tiles (SVG)
src/tools/registry.ts       the catalogue: name, category, formats, tile, and which runner shows each tool
src/tools/more/             tools added in batches (one file per batch, found automatically); 501 tools in all
src/engines/kit.ts          engine types, accepted file types, setting builders
src/engines/index.ts        maps each file tool to its engine (groups in src/engines/defs/)
src/engines/more/           batch engines, loaded only on their own tool pages (helpers in src/engines/more/lib/)
src/engines/                processing code:
                              image, pixels (adjust, blur, sharpen, background), imagetools (layout, favicons, metadata, QR),
                              formats (HEIC/TIFF), ocr (Tesseract), pdf and pdfedit (pdf-lib), pdfjs (rendering, OCR layer,
                              comparison, redaction), pdfwrite and docmodel (text, Markdown, HTML → PDF/DOCX), docs (Word,
                              Office metadata), sheets (Excel, CSV), archive (RAR, 7Z), files (ZIP, TAR, hashes), text
src/components/ui/          design system components (Button, ToolCard, Dropzone, FileItem…)
src/components/tool/        ToolRunner (each, combine, expand, inspect), TextRunner (live, two-text compare), previews, JSON tree
src/components/custom/      hands-on editors: CropStudio, ColorPicker, PdfStudio (+ SignaturePad), FormFiller; batch ones in more/
src/components/home/        tool browser (search, filters, favourites) and tool grids
src/components/admin/       /admin: sign-in, insights (small SVG charts), tool switches
src/lib/                    history, favourites, file handoff between tools, file matching, stats queue, tool switches
src/pages/                  home, /tools/[slug], /category/[slug], about, privacy, history, admin, offline, 404, sw.js
api/index.js                the only server code: one Vercel function for /api/* (counts, tool switches, admin sign-in)
api/_lib/                   Upstash REST client, counting, sessions and codes, Brevo email, generated tool list
scripts/serve.mjs           serves dist/ like Vercel (clean URLs, vercel.json headers) with the /api function
tests/unit/                 Vitest: registry, formats, text engines, page lists, archives, finder, api
tests/mocks/services.mjs    stand-ins for Upstash and Brevo, used by unit and browser tests
tests/e2e/run.mjs           real browser: real files in, outputs checked (suites in tests/e2e/suites/)
```

## Development

```bash
npm install
```

```bash
npm run dev
```

Other scripts:
- `npm run build`: builds the static site into `dist/`.
- `npm run serve`: serves the build the way Vercel does, with the `/api` function. For the admin area, copy `.env.example` to `.env` and fill it in (`npm run dev` reads it too).
- `npm test`: unit tests.
- `npm run test:e2e`: browser tests against the built site, with stand-ins for Upstash and Brevo. Run `npm run build` first. On a new machine, run `npx playwright install chromium` once. `SUITE=pdf npm run test:e2e` runs one suite (`image`, `pdf`, `docs`, `more`, `flow` or `admin`).
- After adding a tool, run `UPDATE_CATALOG=1 npx vitest run catalog` so the API accepts its name.
- `npm run tokens`: regenerates `src/styles/tokens.css` after editing `design/tokens.json`.

## Adding a tool

New tools are added in **batches**. A batch is a few files with the same name, found automatically, so batches built side by side never edit the same lines. `everyday-basics` is the worked example.

| File | What goes in it |
|---|---|
| `src/tools/more/<batch>.ts` | `export const sections: MoreSection[]`. Each row is `[name, description, formats, tile, runner, howTo?]`. The name gives the slug (`Age Calculator` → `age-calculator`). Formats are badges such as `'CSV,JSON'`, or `''` for tools that take no file. Tile is an action code (`cv`, `cp`, `pr`…) or `'cat'` for the category picture. Runner is `'file'`, `'text'` or `'custom'`. `howTo` is optional: three `[title, sentence]` steps for "How it works" when the usual ones for the tool's kind do not fit (timers, players). The order of groups on a category page is set in `GROUP_ORDER` in the registry. |
| `src/engines/more/<batch>.ts` | `export const FILE_ENGINES` (file tools: modes `each`, `combine`, `expand`, `inspect`) and/or `export const TEXT_ENGINES` (text tools, generators and calculators). It loads only on that batch's tool pages, so heavy libraries must be imported inside `run()`. |
| `src/components/custom/more/<slug>.tsx` | Hands-on tools only: a default-exported component taking `{ slug, name }`, usually built on `Workbench` from `src/components/custom/shared.tsx`. Import its CSS with `?inline` and render it in a `<style>` tag: a plain CSS import would be linked from every tool page (a unit test checks this). If it opens files and picks up files handed over from another tool (`useHandoff`), list it in `CUSTOM_ACCEPT` in `src/lib/match.ts`, so the file finder and "Continue with" offer it. |
| `tests/e2e/suites/<batch>.mjs` | Browser tests: a default-exported `async function (t)`; every file in `suites/` runs. `SUITE=<batch> PORT=<port> node tests/e2e/run.mjs` runs just one (after `npm run build`). |
| `tests/unit/<batch>.test.ts` | Optional unit tests for the pure maths. |

Kinds of text tools:
- **Calculators:** `input: 'none', live: true`. The result updates as people type, and there is no Generate button. Return `stats` (the headline figures), `rows` (a breakdown, each with a copy button) and, when useful, `output` (a table or schedule to copy or download). An `output` whose `outputName` ends in `.tsv` is shown as a table, with the first line as the header.
- **Generators:** `input: 'none'` with `action: 'Generate'`.
- **Text in, text out:** `input: 'text'`, or `'pair'` for two texts.

Option builders in `src/engines/kit.ts`:
- `seg` and `sel` for choices, `tog` for switches, `rng` for sliders.
- `num` for whole numbers, `dec` for decimals.
- `txt`, `area` and `secret` for text, `col` for colours.
- `day` (a date, default today) and `clock` (a time).

Shared helpers: `src/engines/calc.ts` (`fmt`, `money`, `pct`, `daysBetween`, `longDate`) and `src/engines/passwords.ts` (`randomBelow`, an unbiased secure random number).

Rules every tool follows:
- **Everything on the device:** no requests to other sites (the CSP blocks them), no server code, and no large downloads. Locraft runs on the Vercel Hobby plan. The camera, microphone and screen capture are allowed for Locraft's own pages only (`Permissions-Policy` in `vercel.json`), and only start when the user presses a button.
- **Clear, honest copy:** plain words, sentence case, no exclamation marks, and no middle-dot-joined strings. Say plainly what a tool cannot do.
- **One Download per result:** file names stay on one line with a middle "…".
- **After adding a batch:** run `UPDATE_CATALOG=1 npx vitest run catalog` so the admin area and the stats accept the new slugs. Then run `npx tsc --noEmit -p .`, `npx vitest run` and the batch's e2e suite.

## Deploying to Vercel

1. In Vercel, choose **Add New → Project** and import `sanjeevnode/locraft`. The Astro framework is detected automatically.
   - Live address: `https://locraft.sanjeevnode.in`. In **Settings → Domains**, add it, then add the DNS record Vercel shows (a `CNAME` for `locraft`) at the domain's registrar.
2. Under **Settings → Environment Variables**, set:
   - `SITE_URL`: the real address, with `https://` and no trailing slash (`https://locraft.sanjeevnode.in`). The sitemap, canonical links and link previews use it; builds without it fall back to that address.
   - For counts and `/admin`: `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` (or the `KV_REST_API_*` pair the Vercel Marketplace adds), `ADMIN_EMAILS`, `BREVO_API_KEY`, `MAIL_FROM` and `SESSION_SECRET` (32+ random characters). See `.env.example`. Without them the tools still work, nothing is counted, and `/admin` lists what is missing.
   - The free plans are enough: the counts cost one function call and a few database commands per visit, and the tool-switch list is cached by Vercel's CDN.
   - `vercel.json` sets the build command to `npm run build`, which also copies the pdf.js, OCR and archive engine files into `public/vendor`. Do not change it to `astro build`.
   - Node 22.23.4 or newer is needed (set in `package.json`).
3. Vercel deploys a preview for every branch. Merging to the production branch (usually `main`) updates the live site.

## Roadmap

Planning docs: [project-docs/Locraft](https://github.com/sanjeevnode/project-docs/tree/claude/laughing-turing-czl7m7/Locraft).

- **Later:** automatic background removal for complex photos and an HD upscaler (both need a downloadable AI model), more OCR languages, Unicode fonts for non-Latin text in generated PDFs.
