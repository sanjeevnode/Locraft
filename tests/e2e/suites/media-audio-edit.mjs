// Batch media-audio-edit: generated WAV files go in, and the downloaded WAV's sample rate, channels, length and
// samples are checked. File-runner tools (converter, reverse, stereo to mono, joiner) and the hands-on waveform
// tools (trimmer, fades, volume, normaliser, speed, tempo, pitch, silence) are both covered.

/** A 16-bit PCM WAV from per-channel sample functions. */
function makeWav({ rate = 44100, seconds = 1, channels = 1, sample = (t) => 0.5 * Math.sin(2 * Math.PI * 440 * t) } = {}) {
  const n = Math.round(rate * seconds);
  const data = Buffer.alloc(n * channels * 2);
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < channels; c++) {
      const v = Math.max(-1, Math.min(1, sample(i / rate, c, i)));
      data.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(v * 32768))), (i * channels + c) * 2);
    }
  }
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVE', 8); h.write('fmt ', 12);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(channels, 22); h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * channels * 2, 28); h.writeUInt16LE(channels * 2, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

/** Reads a WAV's format and (for 16-bit) its samples. */
function readWav(buf) {
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') throw new Error('not a WAV file');
  let at = 12, fmt = null;
  while (at + 8 <= buf.length) {
    const id = buf.toString('ascii', at, at + 4), size = buf.readUInt32LE(at + 4);
    if (id === 'fmt ') fmt = { format: buf.readUInt16LE(at + 8), channels: buf.readUInt16LE(at + 10), rate: buf.readUInt32LE(at + 12), bits: buf.readUInt16LE(at + 22) };
    if (id === 'data') {
      const block = fmt.channels * (fmt.bits / 8);
      const frames = Math.floor(size / block);
      const ch = Array.from({ length: fmt.channels }, () => new Float32Array(frames));
      if (fmt.bits === 16) for (let i = 0; i < frames; i++) for (let c = 0; c < fmt.channels; c++) ch[c][i] = buf.readInt16LE(at + 8 + i * block + c * 2) / 32768;
      return { ...fmt, frames, seconds: frames / fmt.rate, ch };
    }
    at += 8 + size + (size % 2);
  }
  throw new Error('no data chunk');
}
const peakOf = (w) => Math.max(...w.ch.map((c) => c.reduce((m, v) => Math.max(m, Math.abs(v)), 0)));
const db = (g) => 20 * Math.log10(g);
const near = (a, b, tol) => Math.abs(a - b) <= tol;

export default async function mediaAudioEdit(t) {
  const { test, assert, page, base, download, uploadAndRun } = t;
  const wavFile = (name, opts) => ({ name, mimeType: 'audio/wav', buffer: makeWav(opts) });
  const tone = wavFile('tone.wav', { rate: 44100, seconds: 2, channels: 2 });
  const save = async (expected) => {
    const out = await download(page, () => page.getByRole('button', { name: 'Download', exact: true }).first().click());
    assert(out.name === expected, `saved as ${out.name}`);
    return readWav(out.bytes);
  };
  /** Opens a hands-on tool with a file and waits until its result can be downloaded. */
  const openTool = async (slug, file) => {
    await page.goto(`${base}/tools/${slug}`);
    await page.locator('[data-testid="file-input"]').setInputFiles([file]);
    await page.locator('.mae-wave canvas').first().waitFor({ timeout: 15000 });
  };
  const resultReady = () => page.waitForFunction(() => {
    const b = [...document.querySelectorAll('button')].find((x) => x.textContent?.trim() === 'Download');
    return b && !b.disabled && !document.querySelector('.mae-wave__busy');
  }, null, { timeout: 30000 });
  const stat = (label) => page.locator('.mae-stats > div', { has: page.locator('dt', { hasText: label }) }).locator('dd').first();

  await test('Audio to WAV Converter changes sample rate, channels and bit depth', async () => {
    await page.goto(`${base}/tools/audio-to-wav-converter`);
    await page.locator('[data-testid="file-input"]').setInputFiles([tone]);
    await page.getByLabel('Sample rate', { exact: true }).selectOption('22050');
    await page.getByRole('radio', { name: 'Mono' }).click();
    await page.getByLabel('Save as', { exact: true }).selectOption('24');
    await page.getByRole('button', { name: 'Convert 1 file' }).first().click();
    await page.locator('[data-status="done"]').waitFor({ timeout: 20000 });
    const w = await save('tone.wav');
    assert(w.rate === 22050 && w.channels === 1 && w.bits === 24, `${w.rate} Hz, ${w.channels} ch, ${w.bits}-bit`);
    assert(w.frames === 44100, `frames ${w.frames}`);
  });

  await test('Reverse Audio and Stereo to Mono Converter give the right samples', async () => {
    // A rising ramp in the left channel, a constant in the right.
    const ramp = wavFile('ramp.wav', { rate: 8000, seconds: 0.5, channels: 2, sample: (_t, c, i) => (c === 0 ? i / 4000 - 0.5 : 0.25) });
    await uploadAndRun(page, 'reverse-audio', [ramp], 'Reverse');
    await page.locator('[data-status="done"]').waitFor({ timeout: 15000 });
    const r = await save('ramp-reversed.wav');
    assert(r.frames === 4000 && r.rate === 8000 && r.channels === 2, `${r.frames} frames`);
    assert(near(r.ch[0][0], 3999 / 4000 - 0.5, 1e-4) && near(r.ch[0][3999], -0.5, 1e-4), `reversed ${r.ch[0][0]} … ${r.ch[0][3999]}`);
    await uploadAndRun(page, 'stereo-to-mono-converter', [ramp], 'Convert 1 file');
    await page.locator('[data-status="done"]').waitFor({ timeout: 15000 });
    const m = await save('ramp-mono.wav');
    assert(m.channels === 1 && m.frames === 4000, `${m.channels} ch`);
    assert(near(m.ch[0][0], (-0.5 + 0.25) / 2, 1e-4), `mix ${m.ch[0][0]}`);
    // Left only of a mono file is refused with a plain reason.
    await page.goto(`${base}/tools/stereo-to-mono-converter`);
    await page.locator('[data-testid="file-input"]').setInputFiles([wavFile('mono.wav', { rate: 8000, seconds: 0.2 })]);
    await page.getByLabel('Change', { exact: true }).selectOption('left');
    await page.getByRole('button', { name: 'Convert 1 file' }).first().click();
    await page.getByText('This file is already mono').first().waitFor({ timeout: 15000 });
  });

  await test('Audio Joiner joins files in order at one rate, with a gap', async () => {
    await page.goto(`${base}/tools/audio-joiner`);
    await page.locator('[data-testid="file-input"]').setInputFiles([
      wavFile('first.wav', { rate: 22050, seconds: 1 }),
      wavFile('second.wav', { rate: 44100, seconds: 0.5, channels: 2 }),
    ]);
    await page.getByRole('radio', { name: 'Silence' }).click();
    await page.getByLabel('Silence (seconds)', { exact: true }).fill('0.5');
    await page.getByRole('button', { name: 'Join 2 files' }).first().click();
    await page.getByText('first-joined.wav is ready').waitFor({ timeout: 20000 });
    const w = await save('first-joined.wav');
    assert(w.rate === 44100 && w.channels === 2, `${w.rate} Hz, ${w.channels} ch`);
    assert(near(w.seconds, 2, 0.001), `length ${w.seconds}`);
    // The gap is silent.
    assert(Math.abs(w.ch[0][Math.round(1.25 * 44100)]) < 1e-3, 'silent gap');
    // A crossfade overlaps the files, so the result is shorter than both together; 32-bit float is kept exactly.
    await page.goto(`${base}/tools/audio-joiner`);
    await page.locator('[data-testid="file-input"]').setInputFiles([
      wavFile('one.wav', { rate: 16000, seconds: 1, sample: () => 0.5 }),
      wavFile('two.wav', { rate: 16000, seconds: 1, sample: () => 0.5 }),
    ]);
    await page.getByRole('radio', { name: 'Crossfade' }).click();
    await page.getByLabel('Crossfade (seconds)', { exact: true }).fill('0.25');
    await page.getByLabel('Save as', { exact: true }).selectOption('32');
    await page.getByRole('button', { name: 'Join 2 files' }).first().click();
    await page.getByText('one-joined.wav is ready').waitFor({ timeout: 20000 });
    const x = await save('one-joined.wav');
    assert(x.format === 3 && x.bits === 32 && x.rate === 16000 && x.channels === 1, `format ${x.format}, ${x.bits}-bit`);
    assert(x.frames === 28000, `crossfaded frames ${x.frames}`);
  });

  await test('Audio Trimmer keeps the chosen part, by typing and by keyboard', async () => {
    await openTool('audio-trimmer', wavFile('voice.wav', { rate: 48000, seconds: 3 }));
    await page.getByLabel('Start', { exact: true }).fill('0.5');
    await page.getByLabel('End', { exact: true }).fill('2');
    await page.getByLabel('End', { exact: true }).blur();
    assert((await stat('Length').textContent()) === '0:01.5', `length ${await stat('Length').textContent()}`);
    // Arrow keys on the end handle move it by a tenth of a second.
    const handle = page.getByRole('slider', { name: 'End of the selection' });
    await handle.focus();
    for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowLeft');
    assert((await stat('Length').textContent()) === '0:01.0', `after keys ${await stat('Length').textContent()}`);
    assert((await handle.getAttribute('aria-valuenow')) === '1.5', 'handle value');
    // Dragging the start handle to the middle of the waveform.
    const box = await page.locator('.mae-wave').first().boundingBox();
    const start = await page.getByRole('slider', { name: 'Start of the selection' }).boundingBox();
    await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * (1 / 3), box.y + box.height / 2, { steps: 5 });
    await page.mouse.up();
    const s = Number(await page.getByRole('slider', { name: 'Start of the selection' }).getAttribute('aria-valuenow'));
    assert(near(s, 1, 0.05), `dragged start ${s}`);
    await page.getByRole('switch', { name: 'Short fades at the edges' }).click();
    const w = await save('voice-trimmed.wav');
    assert(w.rate === 48000 && w.channels === 1, `${w.rate}`);
    assert(near(w.seconds, 1.5 - s, 0.011), `trimmed length ${w.seconds}`);
    assert(w.ch[0][0] === 0, 'faded in from silence');
    // Play the selection, then stop it.
    await page.getByRole('button', { name: 'Play selection' }).click();
    await page.getByRole('button', { name: 'Stop' }).first().click();
    await page.getByRole('button', { name: 'Play selection' }).waitFor();
  });

  await test('Audio Volume Changer warns about clipping and its limiter prevents it', async () => {
    await openTool('audio-volume-changer', tone);
    await page.getByLabel('Gain', { exact: true }).fill('12');
    await page.getByText('Some of the sound will clip').waitFor({ timeout: 15000 });
    await page.getByRole('switch', { name: 'Limit peaks to stop clipping' }).click();
    await page.getByText('The limiter held back the loudest peaks').waitFor({ timeout: 15000 });
    await resultReady();
    const w = await save('tone-volume.wav');
    assert(w.channels === 2 && w.rate === 44100 && w.frames === 88200, `${w.channels} ${w.rate} ${w.frames}`);
    assert(db(peakOf(w)) <= -0.29, `peak ${db(peakOf(w))}`);
  });

  await test('Audio Normalizer brings the peak to the target', async () => {
    await openTool('audio-normalizer', wavFile('quiet.wav', { rate: 44100, seconds: 1, sample: (x) => 0.1 * Math.sin(2 * Math.PI * 300 * x) }));
    await page.getByLabel('Peak level', { exact: true }).fill('-3');
    await page.waitForFunction(() => [...document.querySelectorAll('.mae-stats dd')].some((d) => d.textContent?.includes('−3.0 dBFS')), null, { timeout: 15000 });
    await resultReady();
    const w = await save('quiet-normalized.wav');
    assert(near(db(peakOf(w)), -3, 0.05), `peak ${db(peakOf(w))}`);
    await page.getByRole('radio', { name: 'Loudness', exact: true }).click();
    await page.getByText('Loudness here is an estimate', { exact: false }).waitFor();
  });

  await test('Audio Fade In and Out fades from and to silence and keeps the length', async () => {
    await openTool('audio-fade-in-and-out', wavFile('song.wav', { rate: 22050, seconds: 4, sample: () => 0.5 }));
    await page.getByLabel('Fade-in (seconds)', { exact: true }).fill('1');
    await page.getByLabel('Fade-out (seconds)', { exact: true }).fill('1');
    await page.getByRole('radio', { name: 'Equal power' }).click();
    await resultReady();
    const w = await save('song-faded.wav');
    assert(w.frames === 88200, `frames ${w.frames}`);
    assert(w.ch[0][0] === 0 && Math.abs(w.ch[0][w.frames - 1]) < 1e-3, 'starts and ends silent');
    assert(near(w.ch[0][Math.round(0.5 * 22050)], 0.5 * Math.SQRT1_2, 0.01), `half-way ${w.ch[0][Math.round(0.5 * 22050)]}`);
    assert(near(w.ch[0][2 * 22050], 0.5, 1e-3), 'middle untouched');
  });

  await test('Speed, tempo and pitch tools change length and pitch as they should', async () => {
    const src = wavFile('beat.wav', { rate: 44100, seconds: 2, sample: (x) => 0.5 * Math.sin(2 * Math.PI * 440 * x) });
    await openTool('audio-speed-changer', src);
    await page.getByLabel('Speed', { exact: true }).fill('2');
    await stat('New length').waitFor();
    await page.waitForFunction(() => [...document.querySelectorAll('.mae-stats dd')].some((d) => d.textContent === '0:01.0'), null, { timeout: 15000 });
    await resultReady();
    const fast = await save('beat-speed.wav');
    assert(fast.frames === 44100 && fast.rate === 44100, `speed frames ${fast.frames}`);
    await openTool('audio-tempo-changer', src);
    await resultReady();
    const tempo = await save('beat-tempo.wav');
    assert(tempo.frames === Math.round(88200 / 1.25), `tempo frames ${tempo.frames}`);
    await openTool('audio-pitch-shifter', src);
    await resultReady();
    const pitch = await save('beat-pitch.wav');
    assert(pitch.frames === 88200, `pitch frames ${pitch.frames}`);
    // Two semitones up: count rising zero crossings in the middle second.
    let crossings = 0;
    for (let i = 22050; i < 66150; i++) if (pitch.ch[0][i - 1] < 0 && pitch.ch[0][i] >= 0) crossings++;
    const f = crossings, want = 440 * 2 ** (2 / 12);
    assert(Math.abs(f - want) < 6, `pitch ${f} Hz, wanted ${want.toFixed(1)}`);
  });

  await test('Remove Silence cuts the gap and says how much went', async () => {
    const gapped = wavFile('talk.wav', { rate: 16000, seconds: 4, sample: (x) => (x < 1 || x >= 3 ? 0.4 * Math.sin(2 * Math.PI * 200 * x) : 0) });
    await openTool('remove-silence', gapped);
    await page.waitForFunction(() => [...document.querySelectorAll('.mae-stats dt')].some((d) => d.textContent === 'Gaps cut'), null, { timeout: 15000 });
    assert((await stat('Gaps cut').textContent()) === '1', 'one gap');
    assert((await stat('Removed').textContent()).startsWith('0:01.8'), `removed ${await stat('Removed').textContent()}`);
    await resultReady();
    const w = await save('talk-no-silence.wav');
    assert(near(w.seconds, 2.2, 0.02), `length ${w.seconds}`);
    // Result playback starts and stops with Space.
    await page.locator('body').click({ position: { x: 4, y: 4 } });
    await page.keyboard.press('Space');
    await page.getByRole('button', { name: 'Stop' }).first().waitFor({ timeout: 5000 });
    await page.keyboard.press('Space');
    await page.getByRole('button', { name: 'Play result' }).waitFor({ timeout: 5000 });
  });

  await test('audio tools explain files they cannot read and fit a phone screen', async () => {
    await page.goto(`${base}/tools/audio-volume-changer`);
    await page.locator('[data-testid="file-input"]').setInputFiles([{ name: 'broken.mp3', mimeType: 'audio/mpeg', buffer: Buffer.from('this is not audio at all, just text') }]);
    await page.getByText('This browser cannot decode this file').waitFor({ timeout: 15000 });
    const ctx = await t.browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    const phone = await ctx.newPage();
    try {
      for (const slug of ['audio-trimmer', 'audio-volume-changer']) {
        await phone.goto(`${base}/tools/${slug}`);
        await phone.locator('[data-testid="file-input"]').setInputFiles([tone]);
        await phone.locator('.mae-wave canvas').first().waitFor({ timeout: 15000 });
        const over = await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        assert(over <= 0, `${slug} overflows by ${over}px`);
      }
    } finally { await ctx.close(); }
  });
}
