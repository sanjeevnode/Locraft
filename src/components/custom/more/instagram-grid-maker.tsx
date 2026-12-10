import { useMemo, useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { seg } from '@/engines/kit';
import { messageFor } from '@/engines/errors';
import { downloadBlob } from '@/lib/download';
import { useHandoff } from '@/lib/handoff';
import { baseName, formatBytes } from '@/lib/format';
import { gridPlan, upscaleFactor } from '@/engines/more/lib/image-social';
import type { SaveType } from '@/engines/more/lib/image-social-draw';
import { FileBar, Group, Opt, Start, Studio, firstImage, useRecordOnce, useSource } from '@/engines/more/lib/image-social-ui';
import { CutView, TileCanvas, TileCards, renderTile, zipTiles, type Tile } from '@/engines/more/lib/image-social-split';
// Inlined, so these styles load only on this page, not on every tool page.
import css from './image-social.css?inline';

const S = {
  rows: seg('rows', 'Grid', '3', [['1', '3 × 1'], ['2', '3 × 2'], ['3', '3 × 3'], ['4', '3 × 4']]),
  tile: seg('tile', 'Tiles', 'square', [['square', 'Square'], ['portrait', 'Portrait 4:5']]),
  format: seg('format', 'Save as', 'jpg', [['jpg', 'JPG'], ['png', 'PNG']]),
};
const pad = (n: number) => String(n).padStart(2, '0');

export default function InstagramGridMaker({ slug, name }: { slug: string; name: string }) {
  const [file, setFile] = useState<File | null>(null);
  const { src, error, loading } = useSource(file);
  const [rows, setRows] = useState(3);
  const [tile, setTile] = useState<'square' | 'portrait'>('square');
  const [format, setFormat] = useState<SaveType>('jpg');
  const [focus, setFocus] = useState({ fx: 0.5, fy: 0.5 });
  const [busy, setBusy] = useState<number | null>(null);
  const [notice, setNotice] = useState<{ tone: 'danger' | 'success'; text: string } | null>(null);
  const record = useRecordOnce(slug);
  const cols = 3;

  const open = (f: File | null) => { setFile(f); setNotice(null); setFocus({ fx: 0.5, fy: 0.5 }); if (f) setFormat(/png|webp|gif/i.test(f.type) ? 'png' : 'jpg'); };
  useHandoff((files) => open(firstImage(files)));

  const plan = useMemo(() => (src ? gridPlan(src.full.width, src.full.height, rows, cols, tile, focus.fx, focus.fy) : null), [src, rows, tile, focus]);
  const base = file ? baseName(file.name) : 'image';
  const tiles: Tile[] = useMemo(() => (plan ? plan.cells.map((rect, i) => ({
    rect, w: plan.tileW, h: plan.tileH,
    name: `${base}-grid-post-${pad(plan.order[i])}.${format}`,
    label: `Post ${plan.order[i]}`,
    detail: `Row ${Math.floor(i / cols) + 1}, column ${(i % cols) + 1}`,
  })) : []), [plan, base, format]);
  // In posting order: the first to post is the bottom-right tile.
  const byPost = useMemo(() => plan ? [...tiles].sort((a, b) => plan.order[tiles.indexOf(a)] - plan.order[tiles.indexOf(b)]) : [], [tiles, plan]);
  const soft = plan ? upscaleFactor(plan.cells[0], plan.tileW) : 1;

  async function one(t: Tile) {
    if (!src) return;
    try { const out = await renderTile(src, t, format); downloadBlob(out.blob, out.name); record(); }
    catch (e) { setNotice({ tone: 'danger', text: messageFor(e).message }); }
  }
  async function all() {
    if (!src) return;
    setBusy(0); setNotice(null);
    try {
      const zip = await zipTiles(src, byPost, format, setBusy);
      downloadBlob(zip, `${base}-instagram-grid.zip`);
      record();
      setNotice({ tone: 'success', text: `${byPost.length} tiles, ${formatBytes(zip.size)}. File names start with the tile to post first.` });
    } catch (e) { setNotice({ tone: 'danger', text: messageFor(e).message }); }
    setBusy(null);
  }

  if (!file) return <><style>{css}</style><Start onFile={open} title="Drop an image to split into a grid" hint="Makes 3, 6, 9 or 12 tiles that join up on your profile." error={error} /></>;

  const stage = (
    <>
      {src && plan ? (
        <CutView src={src} crop={plan.crop} cells={plan.cells} numbers={plan.order} fx={focus.fx} fy={focus.fy} onMove={(fx, fy) => setFocus({ fx, fy })}
          label={`Your image cut into ${rows * cols} tiles, numbered in posting order.`} />
      ) : <div className="isx-view"><p className="isx-note">{loading ? 'Opening the image…' : ''}</p></div>}
      {error ? <Alert tone="danger" title="Could not open this file">{error}</Alert> : null}
      {src && plan ? (
        <>
          <p className="isx-caption"><span>Numbers show the posting order. Post <b>1</b> first and <b>{rows * cols}</b> last.</span>{soft > 1.05 ? <span>Enlarged {soft.toFixed(1)}×, so tiles may look soft.</span> : null}</p>
          <Group title="How it looks on your profile" id="grid-profile">
            <div className="isx-profile" role="img" aria-label="Profile preview: the tiles in three columns, above older posts">
              {tiles.map((t) => (
                <div key={t.name} className="isx-profile__cell" style={{ aspectRatio: `${t.w} / ${t.h}` }}><TileCanvas src={src} tile={t} width={160} label={t.label} /></div>
              ))}
              {[0, 1, 2].map((i) => <div key={`old${i}`} className="isx-profile__cell isx-profile__cell--old" style={{ aspectRatio: tile === 'square' ? '1' : '4 / 5' }} aria-hidden="true">Older post</div>)}
            </div>
            <p className="isx-note">Instagram may show a slightly narrower crop of each post on the profile page. Keep faces and text away from the left and right edges of each tile.</p>
          </Group>
        </>
      ) : null}
    </>
  );

  const below = src && plan ? (
    <section className="isx-below" aria-labelledby="grid-tiles">
      <h2 className="isx-group__title" id="grid-tiles">Tiles in posting order</h2>
      <TileCards src={src} tiles={byPost} onDownload={one} label="Tiles in posting order" />
    </section>
  ) : null;

  const panel = (
    <>
      <Group title="Shape" id="grid-shape">
        <Opt spec={S.rows} value={String(rows)} set={(v) => setRows(Number(v))} />
        <Opt spec={S.tile} value={tile} set={(v) => setTile(v as 'square' | 'portrait')} />
        <p className="isx-note">Each tile is {tile === 'square' ? '1080 × 1080' : '1080 × 1350'} px. Drag the picture to choose the part used.</p>
      </Group>
      <Group title="Download" id="grid-save">
        <Opt spec={S.format} value={format} set={(v) => setFormat(v as SaveType)} />
        <Button variant="primary" size="lg" block icon="download" onClick={all} disabled={!src || busy !== null} aria-busy={busy !== null || undefined}>{busy !== null ? 'Working…' : 'Download all (ZIP)'}</Button>
        {busy !== null ? <div className="isx-progress" role="progressbar" aria-label="Making the tiles" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(busy * 100)}><span style={{ width: `${Math.round(busy * 100)}%` }} /></div> : null}
        {notice ? <Alert tone={notice.tone} title={notice.tone === 'success' ? 'ZIP downloaded' : 'Could not finish'}>{notice.text}</Alert> : null}
        <p className="isx-note">Post the tiles one at a time, starting with post 1. Each tile also has its own Download.</p>
      </Group>
    </>
  );

  return (
    <>
      <style>{css}</style>
      <Studio label={name} head={<FileBar file={file} src={src} onFile={open} />} stage={stage} panel={panel} below={below} />
    </>
  );
}
