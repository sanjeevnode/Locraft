import { useMemo, useRef, useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { area, col, seg, sel, txt } from '@/engines/kit';
import { messageFor } from '@/engines/errors';
import { downloadBlob } from '@/lib/download';
import { useHandoff } from '@/lib/handoff';
import { metaTags, slugName } from '@/engines/more/lib/image-social';
import { aspectText } from '@/engines/more/lib/image-social-sizes';
import { FONT_CHOICES, canvasOf, encode, nextFrame } from '@/engines/more/lib/image-social-draw';
import { OG_H, OG_TEMPLATES, OG_W, drawOg, type OgDesign } from '@/engines/more/lib/image-social-compose';
import { Group, ImagePick, Opt, Studio, copyText, firstImage, useDraw, useFonts, useRecordOnce, useSource } from '@/engines/more/lib/image-social-ui';
// Inlined, so these styles load only on this page, not on every tool page.
import css from './image-social.css?inline';

const START: OgDesign = {
  template: 'classic', theme: 'light', accent: '#c2603a', font: 'display',
  title: 'How we cut our build time in half',
  description: 'Five small changes that took our builds from ten minutes to under five, and what we would do differently.',
  site: 'example.com',
};

const S = {
  title: area('title', 'Title', START.title, 'The page title', 2),
  description: area('description', 'Description', START.description, 'One or two sentences', 3),
  site: txt('site', 'Site name', START.site, 'example.com'),
  pageUrl: txt('pageUrl', 'Page address', 'https://example.com/blog/faster-builds', 'https://…', undefined, true),
  imageUrl: txt('imageUrl', 'Image address', 'https://example.com/images/faster-builds.png', 'https://…', undefined, true),
  template: seg('template', 'Template', 'classic', OG_TEMPLATES),
  theme: seg('theme', 'Theme', 'light', [['light', 'Light'], ['dark', 'Dark']]),
  accent: col('accent', 'Accent colour', START.accent),
  font: sel('font', 'Title font', 'display', FONT_CHOICES),
};

export default function OgImageMaker({ slug, name }: { slug: string; name: string }) {
  const [d, setD] = useState<OgDesign>(START);
  const [pageUrl, setPageUrl] = useState(String(S.pageUrl.default));
  const [imageUrl, setImageUrl] = useState(String(S.imageUrl.default));
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const logo = useSource(logoFile);
  const fonts = useFonts();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string>('');
  const view = useRef<HTMLCanvasElement>(null);
  const record = useRecordOnce(slug);
  const set = <K extends keyof OgDesign>(k: K) => (v: OgDesign[K]) => setD((cur) => ({ ...cur, [k]: v }));
  useHandoff((files) => { const f = firstImage(files); if (f) setLogoFile(f); });

  useDraw(view, (c) => {
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    drawOg(ctx, d, logo.src?.preview ?? null);
  }, [d, logo.src, fonts]);

  const tags = useMemo(() => metaTags({ title: d.title, description: d.description, siteName: d.site, pageUrl, imageUrl, imageAlt: d.title, width: OG_W, height: OG_H }), [d.title, d.description, d.site, pageUrl, imageUrl]);
  const badUrl = [pageUrl, imageUrl].some((u) => u.trim() && !/^https?:\/\/[^\s/]+\.[^\s]+/i.test(u.trim()));

  async function download() {
    setBusy(true); setError(null);
    try {
      await nextFrame();
      const { canvas, ctx } = canvasOf(OG_W, OG_H);
      drawOg(ctx, d, logo.src?.full ?? null);
      downloadBlob(await encode(canvas, 'png'), `${slugName(d.title, 'og-image')}-og.png`);
      record();
    } catch (e) { setError(messageFor(e).message); }
    setBusy(false);
  }
  async function copy() {
    const ok = await copyText(tags);
    setCopied(ok ? 'Meta tags copied.' : 'Copying was blocked. Select the text and copy it instead.');
    if (ok) record();
  }

  const stage = (
    <>
      <div className="isx-view">
        <div className="isx-frame" style={{ width: '100%' }}>
          <canvas ref={view} className="isx-canvas" width={OG_W} height={OG_H} role="img" aria-label={`Link preview: ${d.title}`} />
        </div>
      </div>
      <p className="isx-caption"><span><b>Link preview</b>, {OG_W} × {OG_H} px, {aspectText(OG_W, OG_H)}</span><span>Apps may crop the edges a little.</span></p>
    </>
  );

  const below = (
    <Group title="Meta tags" id="og-tags">
      <div className="isx-code-head">
        <p className="isx-note">Paste these into your page’s <b>head</b>. Put the PNG at the image address first.</p>
        <Button size="sm" icon="copy" onClick={copy}>Copy</Button>
      </div>
      <pre className="isx-code" tabIndex={0} aria-label="Meta tags to copy">{tags}</pre>
      <p className="isx-status" role="status">{copied}</p>
    </Group>
  );

  const panel = (
    <>
      <Group title="Page" id="og-page">
        <Opt spec={S.title} value={d.title} set={set('title')} />
        <Opt spec={S.description} value={d.description} set={set('description')} />
        <Opt spec={S.site} value={d.site} set={set('site')} />
        <Opt spec={S.pageUrl} value={pageUrl} set={setPageUrl} />
        <Opt spec={S.imageUrl} value={imageUrl} set={setImageUrl} />
        {badUrl ? <p className="isx-note">Use full addresses that start with https://, as link previews need them.</p> : null}
      </Group>
      <Group title="Look" id="og-look">
        <Opt spec={S.template} value={d.template} set={(v) => set('template')(v as OgDesign['template'])} />
        <Opt spec={S.theme} value={d.theme} set={(v) => set('theme')(v as OgDesign['theme'])} />
        <Opt spec={S.accent} value={d.accent} set={set('accent')} />
        <Opt spec={S.font} value={d.font} set={(v) => set('font')(v as OgDesign['font'])} />
        <ImagePick label="Logo" id="og-logo" file={logoFile} onFile={setLogoFile} />
        {logo.error ? <Alert tone="danger" title="Could not open the logo">{logo.error}</Alert> : null}
      </Group>
      <Group title="Download" id="og-save">
        <Button variant="primary" size="lg" block icon="download" onClick={download} disabled={busy} aria-busy={busy || undefined}>{busy ? 'Working…' : 'Download'}</Button>
        {error ? <Alert tone="danger" title="Could not save the image">{error}</Alert> : null}
        <p className="isx-note">Saves a 1200 × 630 PNG, made on this device.</p>
      </Group>
    </>
  );

  return (
    <>
      <style>{css}</style>
      <Studio label={name} stage={stage} panel={panel} below={below} />
    </>
  );
}
