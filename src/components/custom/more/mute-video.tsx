import { basePlan, ExportPanel, liveCanvas, Preview, ResultCard, useFormats, useStudio, VideoBench } from '@/engines/more/lib/media-video-studio';

/** The same video without its sound. */
export default function MuteVideo({ slug, name }: { slug: string; name: string }) {
  const { v, player, exporter } = useStudio(slug);
  const src = v.src;
  const formats = useFormats(false);
  return (
    <VideoBench label={name} v={v} hint="The picture is kept and the sound is left out." below={<ResultCard exporter={exporter} />}>
      {src ? (
        <>
          <Preview src={src} player={player} muted live={liveCanvas(exporter)} />
          <ExportPanel src={src} plan={{ ...basePlan(src), sound: 'mute', suffix: 'muted' }} exporter={exporter} formats={formats} action="Export without sound">
            <p className="mv-note">{src.hasAudio ? 'The new file has no sound track at all, not just silence.' : 'This video has no sound track already. Exporting makes a new copy anyway.'} The picture is encoded again, so it can differ slightly from the original.</p>
          </ExportPanel>
        </>
      ) : null}
    </VideoBench>
  );
}
