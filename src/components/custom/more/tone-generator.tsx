import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { formatBytes } from '@/lib/format';
import { PIANO_NOTES, gainOf, midiToFreq, nearestNote, synthTone, wavBytes, type Wave } from '@/engines/more/lib/media-audio-make';
import { Choice, FreqField, NumberBox, Select, Slider, saveWav, useAudioOut, useKeys, useRecordOnce } from '@/engines/more/lib/media-audio-make-ui';
// Inlined, so these styles load only on this batch's pages, not on every tool page.
import css from './media-audio-make.css?inline';

const WAVES: [Wave, string][] = [['sine', 'Sine'], ['square', 'Square'], ['sawtooth', 'Sawtooth'], ['triangle', 'Triangle']];
const RATES: ['44100' | '48000', string][] = [['44100', '44.1 kHz'], ['48000', '48 kHz']];

/** Two cycles of the wave in a 360 × 72 box, as a picture of its shape. */
function shapePath(wave: Wave): string {
  const top = 8, bottom = 64, mid = 36;
  if (wave === 'square') return `M0,${top}H90V${bottom}H180V${top}H270V${bottom}H360`;
  if (wave === 'sawtooth') return `M0,${mid}L90,${top}V${bottom}L270,${top}V${bottom}L360,${mid}`;
  if (wave === 'triangle') return `M0,${mid}L45,${top}L135,${bottom}L225,${top}L315,${bottom}L360,${mid}`;
  const pts: string[] = [];
  for (let i = 0; i <= 120; i++) pts.push(`${(i * 3).toFixed(1)},${(mid - Math.sin((i / 60) * 2 * Math.PI) * (mid - top)).toFixed(1)}`);
  return `M${pts.join('L')}`;
}

export default function ToneGenerator({ slug }: { slug: string; name: string }) {
  const [wave, setWave] = useState<Wave>('sine');
  const [freq, setFreq] = useState(440);
  const [volume, setVolume] = useState(25);
  const [seconds, setSeconds] = useState(5);
  const [rate, setRate] = useState<'44100' | '48000'>('44100');
  const [playing, setPlaying] = useState(false);
  const [said, setSaid] = useState('');
  const getOut = useAudioOut();
  const record = useRecordOnce(slug);
  const nodes = useRef<{ osc: OscillatorNode; gain: GainNode } | null>(null);

  const stop = () => {
    const n = nodes.current;
    nodes.current = null;
    if (n) {
      const t = n.gain.context.currentTime;
      n.gain.gain.cancelScheduledValues(t);
      n.gain.gain.setValueAtTime(n.gain.gain.value, t);
      n.gain.gain.linearRampToValueAtTime(0, t + 0.03);
      n.osc.stop(t + 0.05);
      n.osc.onended = () => { n.osc.disconnect(); n.gain.disconnect(); };
    }
    setPlaying(false);
    setSaid('Stopped.');
  };
  const start = () => {
    const ctx = getOut();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = wave;
    osc.frequency.value = freq;
    const t = ctx.currentTime;
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(gainOf(volume), t + 0.02);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    nodes.current = { osc, gain };
    setPlaying(true);
    setSaid('Playing.');
    record();
  };
  const toggle = () => (nodes.current ? stop() : start());

  // Changes are heard while the tone plays, with a short glide so there is no click.
  useEffect(() => { const n = nodes.current; if (n) n.osc.frequency.setTargetAtTime(freq, n.osc.context.currentTime, 0.01); }, [freq]);
  useEffect(() => { const n = nodes.current; if (n) n.osc.type = wave; }, [wave]);
  useEffect(() => { const n = nodes.current; if (n) n.gain.gain.setTargetAtTime(gainOf(volume), n.gain.context.currentTime, 0.02); }, [volume]);
  useEffect(() => () => { nodes.current?.osc.stop(); nodes.current = null; }, []);

  const note = nearestNote(freq);
  const semitone = (dir: number) => {
    const m = note ? note.midi + (note.cents === 0 ? dir : dir > 0 ? (note.cents > 0 ? 1 : 0) : (note.cents < 0 ? -1 : 0)) : 69;
    setFreq(Math.min(20000, Math.max(1, Math.round(midiToFreq(m) * 100) / 100)));
  };
  useKeys((key) => {
    if (key === 'space') { toggle(); return true; }
    if (key === 'arrowup') { semitone(1); return true; }
    if (key === 'arrowdown') { semitone(-1); return true; }
  });

  const download = () => {
    const sr = Number(rate);
    saveWav([synthTone({ wave, freq, seconds, sampleRate: sr, gain: gainOf(volume) })], sr, `tone-${String(Math.round(freq * 100) / 100).replace('.', '_')}hz-${wave}.wav`);
    record();
  };
  const noteValue = note && note.cents === 0 && note.midi >= 21 && note.midi <= 108 ? String(note.midi) : '';

  return (
    <div className="mam mam--side">
      <style>{css}</style>
      <section className="mam-card mam-stage" aria-label="Tone">
        <p className={playing ? 'mam-state mam-state--on' : 'mam-state'}>{playing ? 'Playing' : 'Stopped'}</p>
        <p className="mam-big">{freq.toLocaleString('en-US', { maximumFractionDigits: 2 })}<small>Hz</small></p>
        <p className="mam-sub">{note ? <>Nearest note <b>{note.name}</b>{note.cents ? `, ${note.cents > 0 ? '+' : ''}${note.cents} cents` : ', in tune'}</> : ' '}</p>
        <svg className="mam-shape" viewBox="0 0 360 72" preserveAspectRatio="none" aria-hidden="true"><path d={shapePath(wave)} fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" /></svg>
        <div className="mam-controls">
          <Button variant="primary" size="lg" onClick={toggle}>{playing ? 'Stop' : 'Play'}</Button>
        </div>
        <p className="mam-keys">Keys: <kbd>Space</kbd> plays or stops, <kbd>↑</kbd> <kbd>↓</kbd> move a semitone.</p>
      </section>

      <div className="mam-col">
        <section className="mam-card" aria-labelledby="mam-tone-set">
          <h2 className="mam-card__title" id="mam-tone-set">Tone</h2>
          <Choice label="Wave" value={wave} options={WAVES} onChange={setWave} />
          <FreqField label="Frequency" value={freq} onChange={setFreq} min={1} max={20000} />
          <Select label="Jump to a note" value={noteValue} onChange={(v) => { if (v) setFreq(Math.round(midiToFreq(Number(v)) * 100) / 100); }}
              options={[['', note && note.cents === 0 ? note.name : 'Choose a note'], ...PIANO_NOTES.map((n) => [String(n.midi), `${n.name}  ${n.freq < 100 ? n.freq.toFixed(2) : n.freq.toFixed(1)} Hz`] as [string, string])]} />
          <div className="mam-steps">
            <Button variant="secondary" onClick={() => setFreq((f) => Math.max(1, Math.round((f / 2) * 100) / 100))}>Octave down</Button>
            <Button variant="secondary" onClick={() => setFreq((f) => Math.min(20000, Math.round(f * 2 * 100) / 100))}>Octave up</Button>
          </div>
          <Slider label="Volume" value={volume} min={0} max={100} suffix="%" onChange={setVolume} />
          <p className="mam-note">Start at a low volume, especially with headphones. High tones can sound louder than they look on the slider.</p>
        </section>

        <section className="mam-card" aria-labelledby="mam-tone-save">
          <h2 className="mam-card__title" id="mam-tone-save">Save as WAV</h2>
          <div className="mam-fields">
            <NumberBox label="Length" value={seconds} min={1} max={600} suffix="s" onChange={setSeconds} />
            <Choice label="Sample rate" value={rate} options={RATES} onChange={setRate} />
          </div>
          <Button variant="secondary" icon="download" onClick={download}>Download WAV</Button>
          <p className="mam-note">Mono, 16-bit, about {formatBytes(wavBytes(seconds, Number(rate), 1))}. Made on this device. Only WAV can be saved here.</p>
        </section>
      </div>
      <p className="lc-sr" role="status">{said}</p>
    </div>
  );
}
