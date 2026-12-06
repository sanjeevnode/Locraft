# Locraft

**Every file tool, on your device.** Locraft is a free, local-first web app with file tools for images, PDFs, documents, archives, text and developer data. Every tool runs inside the browser, so files are never uploaded.

Built by [sanjeevnode](https://sanjeevnode.in) · [GitHub](https://github.com/sanjeevnode) · [LinkedIn](https://www.linkedin.com/in/sanjeevnode/)

## Status

- **158 tools planned**, each with its own page. **21 work today:**
  - **Image conversions:** JPG, PNG, WebP, AVIF, BMP, GIF, ICO, SVG.
  - **Image tools:** Compressor, Resizer, Rotator, Flipper, Grayscale.
  - **PDF tools:** Image to PDF, PDF Merger.
- **Every working tool handles batches:** each file is processed and downloaded on its own, or all together as one ZIP.
- **The other tools** show a "coming soon" page with a request link.

## Stack

| Part | Choice |
|---|---|
| Site | [Astro](https://astro.build) 7, static output: one pre-built page per tool, good for search engines |
| Interactive parts | React 19 components loaded only where needed (tool runner, tool browser, favourites) |
| Language | TypeScript (strict) |
| PDF | [pdf-lib](https://pdf-lib.js.org) (MIT), loaded only on PDF tools |
| ZIP | [fflate](https://github.com/101arrowz/fflate) (MIT) |
| Images | The browser's own decoders and a canvas, so no extra downloads |
| Design | The Locraft design system: tokens in `design/tokens.json`, self-hosted fonts, 18 illustrated tiles |
| Hosting | Vercel Hobby (free), static |

## Privacy guarantees

- **Local processing:** files are read and processed in the browser tab, and results are saved straight to the device.
- **Locked-down network:** a strict Content Security Policy (`connect-src 'self'`) lets the page talk only to its own server, so it cannot upload files. The policy is set both in `vercel.json` and in a `<meta>` tag on every page.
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
src/engines/                processing code: image.ts, pdf.ts, zip.ts, index.ts (which engine runs which tool)
src/components/ui/          design system components (Button, ToolCard, Dropzone, FileItem…)
src/components/tool/        ToolRunner: dropzone, file list, settings, progress, downloads
src/components/home/        tool browser (search, filters, favourites) and tool grids
src/pages/                  home, /tools/[slug], /category/[slug], about, privacy, 404
tests/unit/                 Vitest: registry integrity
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

1. Find the tool in `src/tools/registry.ts` and add its slug to `AVAILABLE`.
2. Add an engine for the slug in `src/engines/index.ts`: what it accepts, its settings and its `run` function. Most image tools are a few lines with `convert()` or `edit()`.
3. Add a test in `tests/e2e/run.mjs` that runs it on a real file and checks the output.

## Deploying to Vercel

1. In Vercel, choose **Add New → Project** and import `sanjeevnode/locraft`. The Astro framework is detected automatically.
2. Under **Settings → Environment Variables**, set `SITE_URL` to the real address (for example `https://locraft.vercel.app` or a custom domain). The sitemap, canonical links and link previews use it.
3. Vercel deploys a preview for every branch. Merging to the production branch (usually `main`) updates the live site.

## Roadmap

- **Next tools:** HEIC and TIFF conversion, PDF to JPG/PNG, PDF split and page tools, text and developer tools.
- **Installable app and offline use** (PWA).
- **Anonymous usage counts and the admin dashboard** (`/admin`, email one-time code via Brevo). See the planning docs: [project-docs/Locraft](https://github.com/sanjeevnode/project-docs/tree/claude/laughing-turing-czl7m7/Locraft).
