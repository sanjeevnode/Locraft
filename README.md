# Locraft

**Every file tool, on your device.** Locraft is a free, local-first web app with file tools for images, PDFs, documents, archives, text and developer data. Every tool runs inside the browser, so files are never uploaded.

Built by [sanjeevnode](https://sanjeevnode.in) · [GitHub](https://github.com/sanjeevnode) · [LinkedIn](https://www.linkedin.com/in/sanjeevnode/)

## Status

- **158 tools planned**, each with its own page. **77 work today**, all in the browser:
  - **Image (31):** conversions between JPG, PNG, WebP, AVIF, BMP, GIF, ICO, SVG, HEIC and TIFF; Compressor, Resizer, Rotator, Flipper, Grayscale.
  - **PDF (10):** Image to PDF, PDF Merger, PDF Splitter, Page Extractor, Remover, Rotator and Reorderer; PDF to JPG, PNG and Text.
  - **Archive and file (14):** ZIP creator and extractor, TAR and GZIP extractors, File Compressor, Splitter, Merger, Renamer and Batch Renamer; Hash Generator, Checksum Verifier, Size Calculator, MIME Type and Format Detectors.
  - **Text and data (23)** and **Developer (7):**
    - **Text:** case, cleaning, sorting, counting.
    - **Data formats:** JSON, XML and YAML.
    - **Encoders:** Base64, URL and HTML entities.
    - **Conversion and testing:** Markdown and HTML conversion, a regex tester.
    - **Developer:** UUIDs, JWT, URLs, hashes, timestamps, colours.
- **File tools handle batches:** each result downloads on its own, or all together as one ZIP.
- **The other tools** show a "coming soon" page with a request link.

## Stack

| Part | Choice |
|---|---|
| Site | [Astro](https://astro.build) 7, static output: one pre-built page per tool, good for search engines |
| Interactive parts | React 19 components loaded only where needed (tool runner, tool browser, favourites) |
| Language | TypeScript (strict) |
| PDF | [pdf-lib](https://pdf-lib.js.org) (MIT) for editing, [pdf.js](https://mozilla.github.io/pdf.js/) (Apache-2.0) for rendering and text; loaded only on PDF tools |
| Archives and hashes | [fflate](https://github.com/101arrowz/fflate) (MIT), [hash-wasm](https://github.com/Daninet/hash-wasm) (MIT) |
| Other formats | [heic-to](https://github.com/hoppergee/heic-to) / libheif (LGPL-3.0) for HEIC, [UTIF](https://github.com/photopea/UTIF.js) (MIT) for TIFF, [js-yaml](https://github.com/nodeca/js-yaml), [marked](https://marked.js.org), [turndown](https://github.com/mixmark-io/turndown) (all MIT) |
| Images | The browser's own decoders and a canvas, so no extra downloads |
| Design | The Locraft design system: tokens in `design/tokens.json`, self-hosted fonts, 18 illustrated tiles |
| Hosting | Vercel Hobby (free), static |

## Privacy guarantees

- **Local processing:** files are read and processed in the browser tab, and results are saved straight to the device.
- **Locked-down network:** a strict Content Security Policy (`connect-src 'self'`) lets the page talk only to its own server, so it cannot upload files. The policy is set both in `vercel.json` and in a `<meta>` tag on every page.
- **WebAssembly only:** `'wasm-unsafe-eval'` lets WebAssembly decoders run (HEIC, hashing). JavaScript `eval` stays blocked.
- **Self-hosted helper files:** pdf.js's worker, fonts and decoders are copied into `public/vendor` at build time (`scripts/copy-vendor.mjs`), so even they come from Locraft's own domain.
- **Tested:** the end-to-end tests check that no page makes a request to any other site.
- **No accounts, no cookies, no analytics** (yet). See `src/pages/privacy.astro`.

## Project structure

```
design/tokens.json          design system tokens (source of truth)
scripts/build-tokens.mjs    tokens.json → src/styles/tokens.css
scripts/make-og.mjs         renders public/og.png (link preview image)
public/fonts/               self-hosted OFL fonts
public/illustrations/       18 illustrated tiles (SVG)
src/tools/registry.ts       all 158 tools: name, category, formats, tile, status
src/engines/                processing code: image, formats (HEIC/TIFF), pdf (pdf-lib), pdfjs, pages,
                            files (archives, hashes, type detection), text, zip; index.ts maps tools to engines
src/components/ui/          design system components (Button, ToolCard, Dropzone, FileItem…)
src/components/tool/        ToolRunner (files: each, combine, expand, inspect modes) and TextRunner (live text tools)
src/components/home/        tool browser (search, filters, favourites) and tool grids
src/pages/                  home, /tools/[slug], /category/[slug], about, privacy, 404
tests/unit/                 Vitest: registry, formats, text engines (known test vectors), page lists, archives
tests/e2e/run.mjs           real browser: converts real files and checks the outputs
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
- `npm run test:e2e`: browser tests against the built site. Run `npm run build` first. On a new machine, run `npx playwright install chromium` once.
- `npm run tokens`: regenerates `src/styles/tokens.css` after editing `design/tokens.json`.

## Adding a working tool

1. Find the tool in `src/tools/registry.ts` and add its slug to `FILE_TOOLS` or `TEXT_TOOLS`.
2. Add an engine for the slug:
   - **File tools:** in `src/engines/index.ts`. Choose the mode: `each` (one result per file), `combine` (many files into one), `expand` (one file into many results) or `inspect` (facts about each file).
   - **Text tools:** in `src/engines/text.ts`.
3. Add a test in `tests/e2e/run.mjs` that runs it on a real file and checks the output.

## Deploying to Vercel

1. In Vercel, choose **Add New → Project** and import `sanjeevnode/locraft`. The Astro framework is detected automatically.
2. Under **Settings → Environment Variables**, set `SITE_URL` to the real address (for example `https://locraft.vercel.app` or a custom domain). The sitemap, canonical links and link previews use it.
3. Vercel deploys a preview for every branch. Merging to the production branch (usually `main`) updates the live site.

## Roadmap

- **Next tools:**
  - Image: cropper, adjustments, watermark, background remover.
  - PDF: compressor, password, signer, editor, OCR.
  - Documents: DOCX conversions and spreadsheets.
  - Developer: the remaining formatters and minifiers.
- **Installable app and offline use** (PWA).
- **Anonymous usage counts and the admin dashboard** (`/admin`, email one-time code via Brevo). See the planning docs: [project-docs/Locraft](https://github.com/sanjeevnode/project-docs/tree/claude/laughing-turing-czl7m7/Locraft).
