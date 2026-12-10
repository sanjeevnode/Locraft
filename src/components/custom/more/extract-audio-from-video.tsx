import { useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/tool/Field';
import { aboutText, clockText, outName } from '@/engines/more/lib/media-video';
import { decodeToWav, isAbort, recordAudio } from '@/engines/more/lib/media-video-render';
import { Preview, ProgressBlock, ResultCard, useStudio, VideoBench } from '@/engines/more/lib/media-video-studio';

/** Save a video's soundtrack as a WAV file. Decoding is fast; if the browser cannot decode it, the sound is recorded instead. */
export default function ExtractAudioFromVideo({ slug, name }: { slug: string; name: string }) {
  const { v, player, exporter } = useStudio(slug);
  const src = v.src;
  const [mono, setMono] = useState(false);
  const [note, setNote] = useState('');
  if (!src) return <VideoBench label={name} v={v} hint="The soundtrack is saved as a WAV file you can open anywhere." />;

  const track = src.info?.tracks.find((t) => t.kind === 'audio');
  const run = () => {
    setNote('');
    exporter.run(async (signal, progress) => {
      const t0 = performance.now();
      let out;
      // Decoding holds the whole soundtrack in memory as 32-bit samples. Past about a gigabyte (some 45 minutes
      // of stereo) the tab could run out of memory, so long soundtracks are recorded instead.
      const decoded = src.duration * (track?.sampleRate ?? 48000) * Math.min(8, track?.channels ?? 2) * 4;
      const tooBig = src.file.size > 1.5 * 1024 ** 3 || decoded > 1.2e9;
      try {
        if (tooBig) throw new Error('too large to decode');
        out = await decodeToWav(src.file, track?.sampleRate, mono, (f) => progress({ fraction: f, elapsed: (performance.now() - t0) / 1000, left: NaN }), signal);
      } catch (e) {
        if (isAbort(e)) throw e;
        setNote(tooBig
          ? `This soundtrack is too long to decode in one go here, so it is being recorded as WebM while the video plays. This takes ${aboutText(src.duration)}.`
          : 'This browser could not decode the sound directly, so it is being recorded while the video plays. This takes as long as the video.');
        out = await recordAudio(src.url, progress, signal, src.duration);
      }
      const rows: [string, string][] = [];
      if (out.sampleRate) rows.push(['Sample rate', `${out.sampleRate.toLocaleString('en')} Hz`]);
      if (out.channels) rows.push(['Channels', out.channels === 1 ? 'Mono' : out.channels === 2 ? 'Stereo' : String(out.channels)]);
      return { blob: out.blob, name: outName(src.file.name, 'audio', out.ext), duration: out.duration, size: { w: 0, h: 0 }, label: out.ext === 'wav' ? 'WAV (16-bit PCM)' : out.ext === 'webm' ? 'WebM (Opus)' : 'M4A (AAC)', kind: 'audio', rows };
    });
  };
  const running = exporter.state.status === 'running';
  return (
    <VideoBench label={name} v={v} hint="The soundtrack is saved as a WAV file you can open anywhere." below={<ResultCard exporter={exporter} />}>
      <Preview src={src} player={player} />
      <section className="mv-panel" aria-label="Settings and export">
        {src.hasAudio ? (
          <>
            <Field spec={{ kind: 'segmented', id: 'channels', label: 'Channels', default: 'keep', choices: [{ value: 'keep', label: 'As recorded' }, { value: 'mono', label: 'Mono' }] }}
              value={mono ? 'mono' : 'keep'} onChange={(x) => setMono(x === 'mono')} />
            <dl className="mv-summary">
              <div><dt>Sound</dt><dd>{track ? `${track.codec}${track.sampleRate ? `, ${Math.round(track.sampleRate / 100) / 10} kHz` : ''}` : 'Found'}</dd></div>
              <div><dt>Length</dt><dd>{clockText(src.duration, true)}</dd></div>
              <div><dt>WAV size</dt><dd>About {Math.max(1, Math.round((src.duration * (track?.sampleRate ?? 48000) * (mono ? 1 : Math.min(2, track?.channels ?? 2)) * 2) / 1e6))} MB</dd></div>
            </dl>
            {running && exporter.state.status === 'running'
              ? <ProgressBlock progress={exporter.state.progress} onCancel={exporter.cancel} label="Saving the sound" />
              : <Button variant="primary" size="lg" block onClick={run}>Save the sound</Button>}
            <p className="mv-note">Saves as WAV, which every player and editor opens. It is larger than the original sound. MP3 output is not available. Decoding usually takes seconds; if the browser cannot decode this file, the sound is recorded as WebM instead, which takes {aboutText(src.duration)}.</p>
            {note ? <Alert tone="info">{note}</Alert> : null}
          </>
        ) : <Alert tone="warning" title="This video has no sound track">There is nothing to save. Try another video.</Alert>}
        {exporter.state.status === 'error' ? <Alert tone="danger" title="The sound could not be saved">{exporter.state.message}</Alert> : null}
        {exporter.state.status === 'cancelled' ? <Alert tone="info">Cancelled. Nothing was saved.</Alert> : null}
      </section>
    </VideoBench>
  );
}
