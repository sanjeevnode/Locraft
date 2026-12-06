# Locraft

**Every file tool, on your device.** Locraft is a free, local-first web app with file tools for images, PDFs, documents, archives, text and developer data. Every tool runs inside the browser, so files are never uploaded.

Built by [sanjeevnode](https://sanjeevnode.in) · [GitHub](https://github.com/sanjeevnode) · [LinkedIn](https://www.linkedin.com/in/sanjeevnode/)

## Status

**All 158 tools work**, each with its own page, and every one runs in the browser:

- **Image (51):**
  - Conversions between JPG, PNG, WebP, AVIF, BMP, GIF, ICO, SVG, HEIC and TIFF.
  - Editing: crop, resize, compress, rotate, flip, sharpen, blur, brightness, contrast, colour, auto-enhance, watermark, border, upscale, background remover and changer.
  - Utilities: Base64 both ways, text recognition (OCR), metadata viewer and remover, dimensions, colour picker, comparison, collage, joiner, splitter, passport and profile photos, favicons, QR code reader and generator.
- **PDF (33):**
  - Conversions: Image, HTML to PDF; PDF to JPG, PNG and text.
  - Editing: editor (text, whiteout, highlight, shapes, images), merge, split, extract, remove, reorder, rotate, crop, duplicate, page numbers, watermark, header and footer, metadata, bookmarks, comparison.
  - Security and optimisation: compress, password lock and unlock (AES-256), signer, form filler, OCR, redactor, repair, flatten, grayscale, image and attachment extraction, page size.
- **Documents (22):** TXT, Markdown and HTML to PDF or DOCX; DOCX to TXT, HTML and Markdown; Excel, CSV and JSON conversions; sheet merger and extractor; CSV merger and splitter; word and page counters; metadata viewer and remover.
- **Archive and file (16):** ZIP, RAR, 7Z, TAR and GZIP; compress, split, merge, rename, hash, checksum, size, MIME and format detection.
- **Text and data (24)** and **Developer (12):** case, cleaning, sorting, counting and comparison; JSON, XML, YAML, CSV; Base64, URL and HTML entities; Markdown and HTML; regex; UUIDs, JWT, URLs, hashes, timestamps, colours; HTML, CSS, JavaScript and SQL formatters; a JSON tree viewer.

Around the tools:
- **Fast page changes:** pages are fetched (prerendered in Chrome) when you hover or touch a link, and change with a short cross-fade.
- **Installable and offline:** a web app manifest and a service worker. Pages and code you have opened stay available offline; files never pass through the service worker.
- **Recent tools and history:** kept only in this browser (the tool, the time, the number of files and the settings, never the files or their names), with "Use again", "Clear history" and "Clear all data on this device".

How tools work:
- **File tools handle batches:** each result downloads on its own, or all together as one ZIP. Images and text results can be previewed first.
- **Hands-on tools** (cropper, colour picker, PDF editor, signer, redactor, form filler) have their own editors.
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
| Archives and hashes | [fflate](https://github.com/101arrowz/fflate) (MIT), [hash-wasm](https://github.com/Daninet/hash-wasm) (MIT) |
| Other formats | [heic-to](https://github.com/hoppergee/heic-to) / libheif (LGPL-3.0) for HEIC, [UTIF](https://github.com/photopea/UTIF.js) (MIT) for TIFF, [js-yaml](https://github.com/nodeca/js-yaml), [marked](https://marked.js.org), [turndown](https://github.com/mixmark-io/turndown) (all MIT) |
| Images | The browser's own decoders and a canvas, so no extra downloads |
| Design | The Locraft design system: tokens in `design/tokens.json`, self-hosted fonts, 18 illustrated tiles |
| Hosting | Vercel Hobby (free), static |

## Privacy guarantees

- **Local processing:** files are read and processed in the browser tab, and results are saved straight to the device.
- **Locked-down network:** a strict Content Security Policy (`connect-src 'self'`) lets the page talk only to its own server, so it cannot upload files. The policy is set both in `vercel.json` and in a `<meta>` tag on every page.
- **WebAssembly only:** `'wasm-unsafe-eval'` lets WebAssembly decoders run (HEIC, hashing, OCR, RAR and 7Z). JavaScript `eval` stays blocked.
- **Self-hosted helper files:** pdf.js's worker, fonts and decoders, the Tesseract OCR engine and English model (about 6 MB, loaded only when OCR is used) and the libarchive worker are copied into `public/vendor` at build time (`scripts/copy-vendor.mjs`), so even they come from Locraft's own domain.
- **Tested:** the end-to-end tests check that no page makes a request to any other site.
- **No accounts, no cookies, no analytics** (yet). See `src/pages/privacy.astro`.

## Project structure

```
design/tokens.json          design system tokens (source of truth)
scripts/build-tokens.mjs    tokens.json → src/styles/tokens.css
scripts/copy-vendor.mjs     copies pdf.js, Tesseract and libarchive runtime files into public/vendor
scripts/make-og.mjs         renders public/og.png (link preview image)
public/fonts/               self-hosted OFL fonts
public/illustrations/       18 illustrated tiles (SVG)
src/tools/registry.ts       all 158 tools: name, category, formats, tile, and which runner shows them
src/engines/kit.ts          engine types, accepted file types, setting builders
src/engines/index.ts        maps each file tool to its engine (groups in src/engines/defs/)
src/engines/                processing code:
                              image, pixels (adjust, blur, sharpen, background), imagetools (layout, favicons, metadata, QR),
                              formats (HEIC/TIFF), ocr (Tesseract), pdf and pdfedit (pdf-lib), pdfjs (rendering, OCR layer,
                              comparison, redaction), pdfwrite and docmodel (text, Markdown, HTML → PDF/DOCX), docs (Word,
                              Office metadata), sheets (Excel, CSV), archive (RAR, 7Z), files (ZIP, TAR, hashes), text
src/components/ui/          design system components (Button, ToolCard, Dropzone, FileItem…)
src/components/tool/        ToolRunner (each, combine, expand, inspect), TextRunner (live, two-text compare), previews, JSON tree
src/components/custom/      hands-on editors: CropStudio, ColorPicker, PdfStudio (+ SignaturePad), FormFiller
src/components/home/        tool browser (search, filters, favourites) and tool grids
src/pages/                  home, /tools/[slug], /category/[slug], about, privacy, 404
tests/unit/                 Vitest: registry, formats, text engines, page lists, archives, Milestone 3 helpers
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
- `npm test`: unit tests.
- `npm run test:e2e`: browser tests against the built site. Run `npm run build` first. On a new machine, run `npx playwright install chromium` once. `SUITE=pdf npm run test:e2e` runs one suite (`image`, `pdf`, `docs` or `more`).
- `npm run tokens`: regenerates `src/styles/tokens.css` after editing `design/tokens.json`.

## Adding a tool

1. Add the tool's row to `SECTIONS` in `src/tools/registry.ts`, and its slug to `FILE_TOOLS`, `TEXT_TOOLS` or `CUSTOM_TOOLS`.
2. Add its engine:
   - **File tools:** in the matching file in `src/engines/defs/`. Choose the mode: `each` (one result per file), `combine` (many files into one, or a comparison), `expand` (one file into many results) or `inspect` (facts about each file). `prefill` can fill settings from the first file.
   - **Text tools:** in `src/engines/text.ts` or `src/engines/defs/text-more.ts`. Set `input: 'pair'` for two texts.
   - **Hands-on tools:** a component in `src/components/custom/`, listed in `CustomTool.tsx`.
3. Add a test in `tests/e2e/suites/` that runs it on a real file and checks the output.

## Deploying to Vercel

1. In Vercel, choose **Add New → Project** and import `sanjeevnode/locraft`. The Astro framework is detected automatically.
   - Live address: `https://locraft.sanjeevnode.in`. In **Settings → Domains**, add it, then add the DNS record Vercel shows (a `CNAME` for `locraft`) at the domain's registrar.
2. Under **Settings → Environment Variables**, set `SITE_URL` to the real address, with `https://` and no trailing slash (`https://locraft.sanjeevnode.in`). The sitemap, canonical links and link previews use it, and builds without it fall back to that address. It is the only variable the site needs today.
   - `vercel.json` sets the build command to `npm run build`, which also copies the pdf.js, OCR and archive engine files into `public/vendor`. Do not change it to `astro build`.
   - Node 22.23.4 or newer is needed (set in `package.json`).
3. Vercel deploys a preview for every branch. Merging to the production branch (usually `main`) updates the live site.

## Roadmap

- **Anonymous usage counts and the admin dashboard** (`/admin`, email one-time code via Brevo). See the planning docs: [project-docs/Locraft](https://github.com/sanjeevnode/project-docs/tree/claude/laughing-turing-czl7m7/Locraft).
- **Later:** automatic background removal for complex photos and an HD upscaler (both need a downloadable AI model), more OCR languages, Unicode fonts for non-Latin text in generated PDFs.
