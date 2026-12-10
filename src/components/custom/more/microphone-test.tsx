import { useEffect, useRef, useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import {
  Facts, LevelMeter, Select, Toggle, recorderType, tokenColour, trackFacts, useAnalyser, useAudioOut, useMic, useRecordOnce, useReducedMotion, useWidth,
} from '@/engines/more/lib/media-audio-make-ui';
// Inlined, so these styles load only on this batch's pages, not on every tool page.
import css from './media-audio-make.css?inline';

const SAMPLE_SECONDS = 5;
type Verdict = 'wait' | 'ok' | 'quiet' | 'loud';
const VERDICT: Record<Verdict, [tone: 'ok' | 'warn' | 'wait', text: string]> = {
  wait: ['wait', 'Listening. Say something or tap the microphone.'],
  ok: ['ok', 'Sound is coming through. Your microphone works.'],
  quiet: ['warn', 'Very quiet. Move closer or raise the input level in your system settings.'],
  loud: ['warn', 'Too loud: the sound is clipping. Move back or lower the input level.'],
};

/** The live waveform of the microphone, drawn every frame from the analyser. */
function Scope({ analyser, reduce }: { analyser: AnalyserNode | null; reduce: boolean }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = canvas.current;
    if (!c || !width) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const h = c.clientHeight || 160;
    c.width = Math.round(width * dpr); c.height = Math.round(h * dpr);
    const g = c.getContext('2d')!;
    const line = tokenColour(c, '--brand-ink', '#584a76'), grid = tokenColour(c, '--line', '#dad6e0');
    const data = new Float32Array(analyser?.fftSize ?? 2048);
    let raf = 0, last = 0;
    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      if (reduce && now - last < 250) return;
      last = now;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, width, h);
      g.strokeStyle = grid; g.lineWidth = 1;
      g.beginPath(); g.moveTo(0, h / 2 + 0.5); g.lineTo(width, h / 2 + 0.5); g.stroke();
      if (!analyser) return;
      analyser.getFloatTimeDomainData(data);
      g.strokeStyle = line; g.lineWidth = 2; g.lineJoin = 'round';
      g.beginPath();
      const step = data.length / width;
      for (let x = 0; x < width; x++) {
        const v = data[Math.floor(x * step)] ?? 0;
        const y = h / 2 - Math.max(-1, Math.min(1, v * 2)) * (h / 2 - 4);
        if (x) g.lineTo(x, y); else g.moveTo(x, y);
      }
      g.stroke();
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [analyser, width, reduce]);
  return <div className="mam-canvas" ref={box} role="img" aria-label="Live waveform of the microphone"><canvas ref={canvas} className="mam-scope" /></div>;
}

export default function MicrophoneTest({ slug }: { slug: string; name: string }) {
  const mic = useMic();
  const [deviceId, setDeviceId] = useState('default');
  const [processing, setProcessing] = useState(false);
  const [verdict, setVerdict] = useState<Verdict>('wait');
  const [sample, setSample] = useState<{ url: string } | null>(null);
  const [left, setLeft] = useState<number | null>(null);
  const getOut = useAudioOut();
  const [rate, setRate] = useState<number | undefined>();
  const analyser = useAnalyser(mic.stream, getOut);
  const reduce = useReducedMotion();
  const record = useRecordOnce(slug);
  const heard = useRef({ max: -Infinity, at: 0, loudAt: 0, shown: 0 });
  const rec = useRef<MediaRecorder | null>(null);
  const urlRef = useRef<string | null>(null);
  const timers = useRef<number[]>([]);
  const audio = useRef<HTMLAudioElement>(null);

  useEffect(() => () => {
    timers.current.forEach(clearTimeout);
    const r = rec.current; rec.current = null;
    if (r && r.state !== 'inactive') { r.onstop = null; r.stop(); }
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
  }, []);

  const start = async (id = deviceId, proc = processing) => {
    heard.current = { max: -Infinity, at: 0, loudAt: 0, shown: 0 };
    setVerdict('wait');
    const s = await mic.open({ deviceId: id, processing: proc });
    if (s) { setRate(getOut().sampleRate); record(); }
  };
  const stopTest = () => {
    const r = rec.current; rec.current = null;
    if (r && r.state !== 'inactive') r.stop();
    timers.current.forEach(clearTimeout); timers.current = [];
    setLeft(null);
    mic.close();
  };
  // A new device or setting while testing opens the microphone again with it.
  const change = (id: string, proc: boolean) => { setDeviceId(id); setProcessing(proc); if (mic.stream) void start(id, proc); };

  const onLevel = (db: number) => {
    const h = heard.current, now = performance.now();
    if (db > -1) h.loudAt = now;
    if (db > h.max || now - h.at > 3000) { h.max = db; h.at = now; }
    if (now - h.shown < 400) return;
    h.shown = now;
    setVerdict(now - h.loudAt < 1500 ? 'loud' : h.max > -45 ? 'ok' : h.max > -70 && now - h.at < 3000 && Number.isFinite(h.max) ? 'quiet' : 'wait');
  };

  const recordSample = () => {
    const s = mic.stream;
    if (!s || rec.current) return;
    const type = recorderType();
    let r: MediaRecorder;
    try { r = new MediaRecorder(s, type.mime ? { mimeType: type.mime } : undefined); } catch { return; }
    const chunks: Blob[] = [];
    r.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    r.onstop = () => {
      rec.current = null;
      setLeft(null);
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      const url = URL.createObjectURL(new Blob(chunks, { type: r.mimeType || type.mime || 'audio/webm' }));
      urlRef.current = url;
      setSample({ url });
      // Play it straight away; the browser may wait for a click, so the controls stay visible.
      window.setTimeout(() => { void audio.current?.play().catch(() => undefined); }, 50);
    };
    r.start();
    rec.current = r;
    setLeft(SAMPLE_SECONDS);
    for (let i = 1; i <= SAMPLE_SECONDS; i++) timers.current.push(window.setTimeout(() => setLeft(SAMPLE_SECONDS - i), i * 1000));
    timers.current.push(window.setTimeout(() => { if (rec.current === r && r.state !== 'inactive') r.stop(); }, SAMPLE_SECONDS * 1000));
  };

  const facts = trackFacts(mic.stream, rate);
  const devices: [string, string][] = mic.devices.length ? mic.devices.map((d) => [d.id, d.label]) : [['default', 'Default microphone']];
  const [tone, text] = VERDICT[verdict];

  return (
    <div className="mam mam--side">
      <style>{css}</style>
      <section className="mam-card" aria-label="Microphone test">
        <div className="mam-card__head">
          <h2 className="mam-card__title">{mic.stream ? 'Testing your microphone' : 'Microphone test'}</h2>
          {mic.stream ? <Button variant="secondary" onClick={stopTest}>Stop test</Button> : null}
        </div>
        {mic.stream ? (
          <p className="mam-verdict" data-tone={tone} role="status"><Icon name={tone === 'ok' ? 'check-circle' : tone === 'warn' ? 'alert' : 'info'} size={20} />{text}</p>
        ) : (
          <div className="mam-actions">
            <Button variant="primary" size="lg" onClick={() => void start()} disabled={mic.opening}>{mic.opening ? 'Waiting for the browser…' : 'Start the test'}</Button>
          </div>
        )}
        <LevelMeter analyser={analyser} onLevel={onLevel} />
        <Scope analyser={analyser} reduce={reduce} />
        {mic.error ? <Alert tone="danger" title={mic.error.title}>{mic.error.text}</Alert> : null}
        <div className="mam-card__head">
          <p className="mam-note">{left !== null ? <>Recording a sample: <b>{left} s</b> left. Keep talking.</> : 'Record five seconds and hear how you sound.'}</p>
          <Button variant="secondary" onClick={recordSample} disabled={!mic.stream || left !== null}>{sample ? 'Record again' : 'Record 5 seconds'}</Button>
        </div>
        {sample ? <audio ref={audio} className="mam-audio" controls src={sample.url} aria-label="Play your sample" /> : null}
      </section>

      <div className="mam-col">
        <section className="mam-card" aria-labelledby="mam-mt-dev">
          <h2 className="mam-card__title" id="mam-mt-dev">Device</h2>
          <Select label="Microphone" value={devices.some(([id]) => id === deviceId) ? deviceId : devices[0][0]} options={devices} onChange={(v) => change(v, processing)} />
          <Toggle label="Voice clean-up" hint="Echo and noise reduction, as in video calls" on={processing} onChange={(v) => change(deviceId, v)} />
          <Facts rows={[
            ['Name', facts?.label ?? 'Not started'],
            ['Sample rate', facts?.sampleRate ? `${facts.sampleRate.toLocaleString('en-US')} Hz` : '–'],
            ['Channels', facts?.channels ? (facts.channels === 1 ? '1 (mono)' : facts.channels === 2 ? '2 (stereo)' : String(facts.channels)) : '–'],
            ['Clean-up', facts ? (facts.processing ? 'On' : 'Off') : '–'],
          ]} />
          <p className="mam-privacy"><Icon name="shield" size={16} />The sound stays in this tab and is never uploaded. The microphone turns off when you stop the test or leave the page.</p>
        </section>
      </div>
    </div>
  );
}
