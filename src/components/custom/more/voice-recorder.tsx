import { useEffect, useRef, useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { downloadBlob } from '@/lib/download';
import { formatBytes } from '@/lib/format';
import { clockText } from '@/engines/more/lib/media-audio-make';
import {
  Choice, LevelMeter, Select, Toggle, recorderType, recordingToWav, trackFacts, useAnalyser, useAudioOut, useKeys, useMic, useRecordOnce,
} from '@/engines/more/lib/media-audio-make-ui';
// Inlined, so these styles load only on this batch's pages, not on every tool page.
import css from './media-audio-make.css?inline';

type Status = 'idle' | 'recording' | 'paused';
interface Take { blob: Blob; url: string; seconds: number; ext: string; label: string; rate: number }
/** WAV files of long recordings get very large (about 5.8 MB a minute), so they are offered up to this length. */
const WAV_MAX = 30 * 60;

const stamp = () => {
  const d = new Date(), p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
};

export default function VoiceRecorder({ slug }: { slug: string; name: string }) {
  const mic = useMic();
  const [deviceId, setDeviceId] = useState('default');
  const [processing, setProcessing] = useState(true);
  const [status, setStatus] = useState<Status>('idle');
  const [take, setTake] = useState<Take | null>(null);
  const [format, setFormat] = useState<'original' | 'wav'>('original');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // Time recorded before the last pause, and when the current stretch started (performance.now()).
  const clk = useRef({ banked: 0, since: 0 });
  const [, tick] = useState(0);
  const [said, setSaid] = useState('');
  const getOut = useAudioOut();
  const analyser = useAnalyser(mic.stream, getOut);
  const record = useRecordOnce(slug);
  const rec = useRef<MediaRecorder | null>(null);
  const alive = useRef(true);
  const urlRef = useRef<string | null>(null);

  useEffect(() => () => {
    alive.current = false;
    const r = rec.current;
    rec.current = null;
    if (r && r.state !== 'inactive') { r.ondataavailable = null; r.onstop = null; r.stop(); }
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
  }, []);
  // The timer on screen, five times a second while recording.
  useEffect(() => {
    if (status !== 'recording') return;
    const iv = window.setInterval(() => tick((n) => n + 1), 200);
    return () => clearInterval(iv);
  }, [status]);
  const elapsed = (clk.current.banked + (status === 'recording' ? performance.now() - clk.current.since : 0)) / 1000;

  const begin = async () => {
    setProblem(null);
    const s = await mic.open({ deviceId, processing });
    if (!s || !alive.current) return;
    const type = recorderType();
    let r: MediaRecorder;
    try { r = new MediaRecorder(s, type.mime ? { mimeType: type.mime } : undefined); } catch {
      mic.close();
      setProblem('This browser cannot record sound. Try a current version of Chrome, Edge, Firefox or Safari.');
      return;
    }
    const chunks: Blob[] = [];
    const rate = trackFacts(s)?.sampleRate ?? 48000;
    const started = performance.now();
    r.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    r.onstop = () => {
      // The microphone is closed as soon as the recording ends.
      mic.close();
      if (!alive.current) return;
      const blob = new Blob(chunks, { type: r.mimeType || type.mime || 'audio/webm' });
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      const url = URL.createObjectURL(blob);
      urlRef.current = url;
      setTake({ blob, url, seconds: clk.current.banked / 1000, ext: type.ext, label: type.label, rate });
      setStatus('idle');
      setSaid('Recording stopped. You can play it back and save it.');
    };
    r.start(1000);
    rec.current = r;
    if (urlRef.current) { URL.revokeObjectURL(urlRef.current); urlRef.current = null; }
    setTake(null);
    clk.current = { banked: 0, since: started };
    setStatus('recording');
    setSaid('Recording.');
    record();
  };
  const pause = () => {
    const r = rec.current;
    if (!r || r.state !== 'recording') return;
    r.pause();
    clk.current = { banked: clk.current.banked + performance.now() - clk.current.since, since: 0 };
    setStatus('paused');
    setSaid('Paused.');
  };
  const resume = () => {
    const r = rec.current;
    if (!r || r.state !== 'paused') return;
    r.resume();
    clk.current = { ...clk.current, since: performance.now() };
    setStatus('recording');
    setSaid('Recording again.');
  };
  const end = () => {
    const r = rec.current;
    if (!r) return;
    rec.current = null;
    if (r.state === 'recording') clk.current = { banked: clk.current.banked + performance.now() - clk.current.since, since: 0 };
    r.stop();
  };
  const discard = () => {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = null;
    setTake(null);
    setSaid('Recording deleted.');
  };

  useKeys((key) => {
    if (key === 'space') {
      if (status === 'idle') { if (!mic.opening) void begin(); } else if (status === 'recording') pause(); else resume();
      return true;
    }
    if (key === 's' && status !== 'idle') { end(); return true; }
  });

  const download = async () => {
    if (!take) return;
    if (format === 'original') { downloadBlob(take.blob, `recording-${stamp()}.${take.ext}`); return; }
    setBusy(true);
    setProblem(null);
    try { downloadBlob(await recordingToWav(take.blob, take.rate), `recording-${stamp()}.wav`); } catch {
      setProblem('This browser could not turn the recording into WAV. Save the original instead.');
    } finally { setBusy(false); }
  };

  const devices: [string, string][] = mic.devices.length ? mic.devices.map((d) => [d.id, d.label]) : [['default', 'Default microphone']];
  const wavTooLong = !!take && take.seconds > WAV_MAX;
  const original = take?.label ?? recorderType().label;

  return (
    <div className="mam mam--side">
      <style>{css}</style>
      <section className="mam-card mam-stage" aria-label="Recorder">
        <p className={status === 'recording' ? 'mam-state mam-state--on' : 'mam-state'}>
          {status === 'recording' ? <><span className="mam-rec-dot mam-rec-dot--live" aria-hidden="true" />Recording</> : status === 'paused' ? 'Paused' : take ? 'Recorded' : 'Ready'}
        </p>
        <p className="mam-big" role="timer">{clockText(status === 'idle' && take ? take.seconds : elapsed)}</p>
        <div className="mam-meter-box"><LevelMeter analyser={status === 'idle' ? null : analyser} /></div>
        <div className="mam-controls">
          {status === 'idle' ? (
            <Button variant="primary" size="lg" onClick={() => void begin()} disabled={mic.opening}>{take ? 'Record again' : 'Record'}</Button>
          ) : (
            <>
              <Button variant="primary" size="lg" onClick={status === 'recording' ? pause : resume}>{status === 'recording' ? 'Pause' : 'Resume'}</Button>
              <Button variant="secondary" size="lg" onClick={end}>Stop</Button>
            </>
          )}
        </div>
        <p className="mam-keys">Keys: <kbd>Space</kbd> records, pauses and resumes, <kbd>S</kbd> stops.</p>
        {mic.error ? <Alert tone="danger" title={mic.error.title}>{mic.error.text}</Alert> : null}
        {problem ? <Alert tone="danger" title="Something went wrong">{problem}</Alert> : null}
      </section>

      <div className="mam-col">
        <section className="mam-card" aria-labelledby="mam-rec-mic">
          <h2 className="mam-card__title" id="mam-rec-mic">Microphone</h2>
          <Select label="Microphone" value={devices.some(([id]) => id === deviceId) ? deviceId : devices[0][0]} options={devices} onChange={setDeviceId} />
          <Toggle label="Voice clean-up" hint="Reduces echo and background noise" on={processing} onChange={setProcessing} />
          <p className="mam-privacy"><Icon name="shield" size={16} />Recordings stay in this tab and are never uploaded. The microphone turns off as soon as you stop.</p>
        </section>
        <section className="mam-card" aria-labelledby="mam-rec-take">
          <h2 className="mam-card__title" id="mam-rec-take">Your recording</h2>
          {take ? (
            <>
              <audio className="mam-audio" controls src={take.url} aria-label="Play the recording" />
              <p className="mam-note">{clockText(take.seconds)} long, {formatBytes(take.blob.size)} as {original}.</p>
              <Choice label="Save as" value={format} options={[['original', original], ['wav', 'WAV']]} onChange={setFormat} />
              <div className="mam-actions">
                <Button variant="primary" icon="download" onClick={() => void download()} disabled={busy || (format === 'wav' && wavTooLong)}>{busy ? 'Working…' : 'Download'}</Button>
                <Button variant="ghost" icon="trash" onClick={discard}>Delete</Button>
              </div>
              <p className="mam-note">{format === 'wav' ? (wavTooLong ? 'WAV is offered for recordings up to 30 minutes. Save the original instead.' : 'WAV is decoded from the recording on this device: larger, but opens anywhere.') : 'The original is small and keeps the full quality of the recording.'}</p>
            </>
          ) : <p className="mam-note">{status === 'idle' ? 'Press Record and allow the microphone. Your recording will appear here when you stop.' : 'Stop the recording to play it back and save it.'}</p>}
        </section>
      </div>
      <p className="lc-sr" role="status">{said}</p>
    </div>
  );
}
