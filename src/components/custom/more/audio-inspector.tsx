import { useEffect, useRef, useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { formatBytes } from '@/lib/format';
import { clockText, dbText, toDb } from '@/engines/more/lib/media-audio-make';
import type { AudioInfo } from '@/engines/more/lib/media-audio-make-tags';
import {
  AudioDrop, Facts, FileBar, Progress, drawWave, tokenColour, useAudioFile, useRecordOnce, useWidth, type Decoded,
} from '@/engines/more/lib/media-audio-make-ui';
// Inlined, so these styles load only on this batch's pages, not on every tool page.
import css from './media-audio-make.css?inline';

const kbps = (bps?: number) => (bps ? `${Math.round(bps / 1000).toLocaleString('en-US')} kbps` : '–');
const rateText = (r?: number) => (r ? `${r.toLocaleString('en-US')} Hz` : '–');
const chText = (n?: number) => (!n ? '–' : n === 1 ? '1 (mono)' : n === 2 ? '2 (stereo)' : String(n));
const CH_NAMES = ['Left', 'Right', 'Centre', 'LFE', 'Rear left', 'Rear right'];

/** The whole file as a small waveform. */
function Overview({ data }: { data: Decoded }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = canvas.current;
    if (!c || !width) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1), h = c.clientHeight || 120;
    c.width = Math.round(width * dpr); c.height = Math.round(h * dpr);
    const g = c.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawWave(g, data.channels, data.summary, 0, data.summary.length, width, h, { wave: tokenColour(c, '--brand', '#6b5b8c'), centre: tokenColour(c, '--line', '#dad6e0') });
  }, [data, width]);
  return (
    <div className="mam-view">
      <div className="mam-canvas" ref={box} role="img" aria-label="Waveform of the whole file"><canvas ref={canvas} className="mam-overview" /></div>
      <div className="mam-ruler" aria-hidden="true"><span>0:00</span><span>{clockText(data.buffer.duration / 2)}</span><span>{clockText(data.buffer.duration)}</span></div>
    </div>
  );
}

function report(file: File, info: AudioInfo, data: Decoded | null): string {
  const lines = [`File: ${file.name}`, `Size: ${formatBytes(file.size)}`, `Format: ${info.container}`, `Codec: ${info.codec}`,
    `Duration: ${info.duration ? clockText(info.duration, true) : 'unknown'}`, `Sample rate: ${rateText(info.sampleRate)}`, `Channels: ${chText(info.channels)}`];
  if (info.bitDepth) lines.push(`Bit depth: ${info.bitDepth}-bit`);
  lines.push(`Bitrate: ${kbps(info.bitrate)}${info.bitrateMode ? `, ${info.bitrateMode}` : ''}`);
  for (const [k, v] of info.details) lines.push(`${k}: ${v}`);
  if (info.tags.length) { lines.push('', 'Tags'); for (const t of info.tags) lines.push(`${t.label}: ${t.value} (${t.from})`); }
  if (data) {
    lines.push('', 'Levels');
    data.levels.forEach((l, i) => lines.push(`${data.levels.length > 1 ? CH_NAMES[i] ?? `Channel ${i + 1}` : 'Mono'}: peak ${dbText(l.peak)}, RMS ${dbText(l.rms)}, ${l.clipped.toLocaleString('en-US')} clipped samples`));
  }
  return lines.join('\n');
}

export default function AudioInspector({ slug }: { slug: string; name: string }) {
  const [file, setFile] = useState<File | null>(null);
  const [copied, setCopied] = useState(false);
  const state = useAudioFile(file, true);
  const record = useRecordOnce(slug);
  useEffect(() => { if (state.status === 'ready') record(); }, [state.status, record]);

  if (!file) {
    return (
      <div className="mam">
        <style>{css}</style>
        <AudioDrop onFile={setFile} title="Drop an audio file here" hint="See its format, tags and levels. It is read on this device and never uploaded." />
      </div>
    );
  }

  const info = state.status === 'ready' ? state.data.info : state.status === 'error' ? state.info : undefined;
  const data = state.status === 'ready' ? state.data : null;
  const copy = async () => {
    if (!info) return;
    try { await navigator.clipboard.writeText(report(file, info, data)); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* blocked */ }
  };
  const allPeak = data ? Math.max(...data.levels.map((l) => l.peak)) : 0;
  const allRms = data ? Math.sqrt(data.levels.reduce((a, l) => a + l.rms * l.rms, 0) / Math.max(1, data.levels.length)) : 0;
  const clipped = data ? data.levels.reduce((a, l) => a + l.clipped, 0) : 0;

  return (
    <div className="mam">
      <style>{css}</style>
      <FileBar file={file} meta={`${formatBytes(file.size)}${info ? `, ${info.container}` : ''}`} onClear={() => setFile(null)}>
        <Button variant="secondary" size="sm" icon={copied ? 'check' : 'copy'} onClick={copy} disabled={!info}>{copied ? 'Copied' : 'Copy report'}</Button>
      </FileBar>
      {state.status === 'working' ? <Progress step={state.step} progress={state.progress} /> : null}
      {state.status === 'error' ? <Alert tone="danger" title="Could not read the sound">{state.message}{info ? ' The header details below were still read.' : ''}</Alert> : null}

      {info ? (
        <>
          <dl className="mam-stats">
            <div className="mam-stat"><dt>Duration</dt><dd>{info.duration ? clockText(info.duration, true) : '–'}</dd></div>
            <div className="mam-stat"><dt>Sample rate</dt><dd>{info.sampleRate ? `${(info.sampleRate / 1000).toLocaleString('en-US', { maximumFractionDigits: 3 })} kHz` : '–'}</dd></div>
            <div className="mam-stat"><dt>Channels</dt><dd>{chText(info.channels)}</dd></div>
            <div className="mam-stat"><dt>Bitrate</dt><dd>{kbps(info.bitrate)}</dd></div>
          </dl>
          <div className="mam mam--side">
            <div className="mam-col">
              {data ? (
                <section className="mam-card" aria-labelledby="mam-ai-wave">
                  <h2 className="mam-card__title" id="mam-ai-wave">Waveform</h2>
                  <Overview data={data} />
                </section>
              ) : null}
              {data ? (
                <section className="mam-card" aria-labelledby="mam-ai-levels">
                  <h2 className="mam-card__title" id="mam-ai-levels">Levels</h2>
                  <div className="mam-table-wrap">
                    <table className="mam-table">
                      <thead><tr><th scope="col">Channel</th><th scope="col">Peak</th><th scope="col">RMS</th><th scope="col">Clipped</th></tr></thead>
                      <tbody>
                        {data.levels.map((l, i) => (
                          <tr key={i}>
                            <td>{data.levels.length === 1 ? 'Mono' : CH_NAMES[i] ?? `Channel ${i + 1}`}</td>
                            <td>{dbText(l.peak)}</td><td>{dbText(l.rms)}</td>
                            <td className={l.clipped ? 'mam-bad' : undefined}>{l.clipped.toLocaleString('en-US')}</td>
                          </tr>
                        ))}
                        {data.levels.length > 1 ? <tr><td>All channels</td><td>{dbText(allPeak)}</td><td>{dbText(allRms)}</td><td className={clipped ? 'mam-bad' : undefined}>{clipped.toLocaleString('en-US')}</td></tr> : null}
                      </tbody>
                    </table>
                  </div>
                  <p className="mam-note">
                    {clipped ? <><b>{clipped.toLocaleString('en-US')} samples are at full scale</b>, which usually means the sound was clipped. </> : allPeak > 0 ? `The loudest sample is ${Math.abs(toDb(allPeak)).toFixed(1)} dB below full scale, with no clipping. ` : 'The file is silent. '}
                    Levels are measured on the decoded sound in dBFS, where 0 is the loudest a file can hold.
                    {data.reduced ? ` This long file was decoded at ${data.reduced.toLocaleString('en-US')} Hz to save memory, so very short peaks may read slightly low.` : ''}
                  </p>
                </section>
              ) : null}
              <section className="mam-card" aria-labelledby="mam-ai-tags">
                <h2 className="mam-card__title" id="mam-ai-tags">Tags</h2>
                {info.tags.length ? (
                  <div className="mam-table-wrap">
                    <table className="mam-table mam-table--tags">
                      <thead><tr><th scope="col">Tag</th><th scope="col">Value</th><th scope="col">From</th></tr></thead>
                      <tbody>{info.tags.map((t, i) => <tr key={i}><td>{t.label}</td><td>{t.value}</td><td>{t.from}</td></tr>)}</tbody>
                    </table>
                  </div>
                ) : <p className="mam-note">No tags were found in this file.</p>}
              </section>
            </div>
            <section className="mam-card" aria-labelledby="mam-ai-format">
              <h2 className="mam-card__title" id="mam-ai-format">Format</h2>
              <Facts rows={[
                ['Container', info.container],
                ['Codec', info.codec],
                ...(info.bitDepth ? [['Bit depth', `${info.bitDepth}-bit`] as [string, string]] : []),
                ['Bitrate', `${kbps(info.bitrate)}${info.bitrateMode ? `, ${info.bitrateMode.replace(/^\w/, (c) => c.toLowerCase())}` : ''}`],
                ['Duration', info.duration ? `${clockText(info.duration, true)} (${info.duration.toFixed(3)} s)` : '–'],
                ['Sample rate', rateText(info.sampleRate)],
                ['Channels', chText(info.channels)],
                ...info.details.map(([k, v]) => [k, v] as [string, string]),
                ['File size', `${formatBytes(file.size)} (${file.size.toLocaleString('en-US')} bytes)`],
              ]} />
              {info.notes.map((n) => <p key={n} className="mam-note">{n}</p>)}
              <p className="mam-note">The format details come from the file’s own header, read by this page. Nothing was uploaded.</p>
            </section>
          </div>
        </>
      ) : null}
    </div>
  );
}
