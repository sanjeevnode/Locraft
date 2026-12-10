// Batch media-audio-make: hands-on audio tools. Generators are checked by decoding the WAV they save (length, rate,
// channels and the frequency in the samples); file tools open WAV files made here; the recorder and microphone
// test run in their own Chromium with a fake microphone.
export default async function mediaAudioMake(t) {
  const { test, assert, page, base, download, pngSize } = t;
  const field = (label, p = page) => p.getByLabel(label, { exact: true });

  // ---------- WAV in and out ----------
  /** A 16-bit PCM WAV with optional LIST INFO tags. */
  function makeWav(channels, rate, tags = {}) {
    const frames = channels[0].length, ch = channels.length, data = Buffer.alloc(frames * ch * 2);
    for (let i = 0; i < frames; i++) for (let c = 0; c < ch; c++) data.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(channels[c][i] * 32767))), (i * ch + c) * 2);
    const fmt = Buffer.alloc(24);
    fmt.write('fmt ', 0, 'latin1'); fmt.writeUInt32LE(16, 4); fmt.writeUInt16LE(1, 8); fmt.writeUInt16LE(ch, 10);
    fmt.writeUInt32LE(rate, 12); fmt.writeUInt32LE(rate * ch * 2, 16); fmt.writeUInt16LE(ch * 2, 20); fmt.writeUInt16LE(16, 22);
    const head = Buffer.alloc(8); head.write('data', 0, 'latin1'); head.writeUInt32LE(data.length, 4);
    const items = Object.entries(tags).map(([id, v]) => { const s = Buffer.from(`${v}\0`, 'latin1'); const pad = s.length % 2 ? Buffer.alloc(1) : Buffer.alloc(0); const h = Buffer.alloc(8); h.write(id, 0, 'latin1'); h.writeUInt32LE(s.length, 4); return Buffer.concat([h, s, pad]); });
    const list = items.length ? (() => { const body = Buffer.concat([Buffer.from('INFO', 'latin1'), ...items]); const h = Buffer.alloc(8); h.write('LIST', 0, 'latin1'); h.writeUInt32LE(body.length, 4); return Buffer.concat([h, body]); })() : Buffer.alloc(0);
    const body = Buffer.concat([Buffer.from('WAVE', 'latin1'), fmt, list, head, data]);
    const riff = Buffer.alloc(8); riff.write('RIFF', 0, 'latin1'); riff.writeUInt32LE(body.length, 4);
    return Buffer.concat([riff, body]);
  }
  /** Reads a 16-bit PCM WAV back: rate, channels, frames and the samples of each channel. */
  function readWav(buf) {
    assert(buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WAVE', 'not a WAV file');
    let p = 12, fmt = null;
    while (p + 8 <= buf.length) {
      const id = buf.toString('latin1', p, p + 4), size = buf.readUInt32LE(p + 4);
      if (id === 'fmt ') fmt = { ch: buf.readUInt16LE(p + 10), rate: buf.readUInt32LE(p + 12), bits: buf.readUInt16LE(p + 22) };
      if (id === 'data') {
        const frames = size / (fmt.ch * 2);
        const chans = Array.from({ length: fmt.ch }, (_, c) => Float32Array.from({ length: frames }, (_, i) => buf.readInt16LE(p + 8 + (i * fmt.ch + c) * 2) / 32768));
        return { ...fmt, frames, seconds: frames / fmt.rate, chans };
      }
      p += 8 + size + (size % 2);
    }
    throw new Error('no data chunk');
  }
  /** Upward zero crossings per second between two times: the frequency of a plain tone. */
  const freqOf = (x, rate, from, to) => { let n = 0; const a = Math.round(from * rate), b = Math.round(to * rate); for (let i = a + 1; i < b; i++) if (x[i - 1] < 0 && x[i] >= 0) n++; return n / (to - from); };
  const goertzel = (x, f, rate) => { const w = (2 * Math.PI * f) / rate, c = 2 * Math.cos(w); let s1 = 0, s2 = 0; for (const v of x) { const s = v + c * s1 - s2; s2 = s1; s1 = s; } return s1 * s1 + s2 * s2 - c * s1 * s2; };
  const sine = (f, n, a, rate) => Float32Array.from({ length: n }, (_, i) => a * Math.sin((2 * Math.PI * f * i) / rate));
  const near = (a, b, tol) => Math.abs(a - b) <= tol;
  const downloadButton = (name, p = page) => p.getByRole('button', { name, exact: true });
  /** Opens a tool page and waits until its script has loaded, so the first click is not lost. */
  const open = async (slug, p = page) => { await p.goto(`${base}/tools/${slug}`); await p.waitForLoadState('networkidle'); };

  // ---------- generators ----------

  await test('Tone Generator plays a tone and saves a WAV at the chosen frequency and length', async () => {
    await open('tone-generator');
    await field('Frequency').fill('1000');
    await field('Frequency').blur();
    await page.getByText('Nearest note B5, +21 cents').waitFor();
    await page.getByRole('radio', { name: 'Square' }).click();
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await page.locator('.mam-state', { hasText: 'Playing' }).waitFor();
    await page.keyboard.press('ArrowUp'); // a semitone up from 1000 Hz rounds to the next note, C6
    await page.getByText('Nearest note C6, in tune').waitFor();
    await page.getByRole('button', { name: 'Stop', exact: true }).click();
    await page.locator('.mam-state', { hasText: 'Stopped' }).waitFor();
    await field('Frequency').fill('1000');
    await page.getByRole('radio', { name: 'Sine' }).click();
    await field('Length').fill('2');
    await field('Length').blur();
    const out = await download(page, () => downloadButton('Download WAV').click());
    assert(/^tone-1000hz-sine\.wav$/.test(out.name), out.name);
    const w = readWav(out.bytes);
    assert(w.rate === 44100 && w.ch === 1 && w.bits === 16 && w.frames === 88200, `${w.rate} Hz, ${w.ch} ch, ${w.frames} frames`);
    assert(near(freqOf(w.chans[0], w.rate, 0.2, 1.8), 1000, 3), `frequency ${freqOf(w.chans[0], w.rate, 0.2, 1.8)}`);
    await page.getByRole('radio', { name: '48 kHz' }).click();
    const w48 = readWav((await download(page, () => downloadButton('Download WAV').click())).bytes);
    assert(w48.rate === 48000 && w48.frames === 96000, `48k: ${w48.rate} ${w48.frames}`);
  });

  await test('Noise Generator plays with a sleep timer and saves stereo brown noise', async () => {
    await open('noise-generator');
    await page.getByRole('radio', { name: 'Brown' }).click();
    await page.getByText('A deep, low rumble').waitFor();
    await field('Sleep timer').selectOption('15');
    await page.evaluate(() => document.activeElement?.blur()); // Space in a select box opens it, so leave the box first
    await page.keyboard.press('Space');
    await page.locator('.mam-state', { hasText: 'Playing' }).waitFor();
    await page.getByText(/Sleep timer: 1[45]:\d\d left/).waitFor();
    await page.getByRole('radio', { name: 'Pink' }).click(); // cross-fades while playing
    await page.getByRole('button', { name: 'Stop', exact: true }).click();
    await page.locator('.mam-state', { hasText: 'Stopped' }).waitFor();
    await page.getByRole('radio', { name: 'Brown' }).click();
    await field('Length').selectOption('10');
    const out = await download(page, () => downloadButton('Download WAV').click());
    assert(out.name === 'brown-noise-10s.wav', out.name);
    const w = readWav(out.bytes);
    assert(w.rate === 44100 && w.ch === 2 && w.frames === 441000, `${w.rate} Hz, ${w.ch} ch, ${w.frames} frames`);
    // Brown noise: far more energy at 100 Hz than at 5 kHz, and the two ears differ.
    const part = w.chans[0].subarray(44100, 44100 + 8192);
    assert(goertzel(part, 100, 44100) > 20 * goertzel(part, 5000, 44100), 'brown noise leans to the low end');
    assert(w.chans[0][50000] !== w.chans[1][50000], 'stereo channels differ');
  });

  await test('DTMF Tone Generator plays keys and saves a dialled sequence', async () => {
    await open('dtmf-tone-generator');
    await page.getByRole('button', { name: 'Clear', exact: true }).click();
    await page.getByRole('button', { name: /^5 JKL/ }).click();
    await page.getByText('770 Hz and 1336 Hz').waitFor();
    assert(await field('Number to dial').inputValue() === '5', 'pressed keys are added');
    await field('Number to dial').fill('1x 2-3#');
    await page.getByText('Skipped:').waitFor();
    await page.getByText('4 steps').waitFor();
    await field('Tone length').fill('100');
    await field('Gap').fill('50');
    await field('Gap').blur();
    await page.getByRole('button', { name: 'Play sequence' }).click();
    await page.getByRole('button', { name: 'Stop', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Play sequence' }).waitFor({ timeout: 5000 });
    const out = await download(page, () => downloadButton('Download WAV').click());
    const w = readWav(out.bytes);
    assert(near(w.seconds, 0.55, 0.002), `length ${w.seconds}`);
    const first = w.chans[0].subarray(400, 4000), last = w.chans[0].subarray(w.frames - 4000, w.frames - 400);
    assert(goertzel(first, 697, w.rate) > 20 * goertzel(first, 770, w.rate) && goertzel(first, 1209, w.rate) > 20 * goertzel(first, 1336, w.rate), 'first key is 1');
    assert(goertzel(last, 941, w.rate) > 20 * goertzel(last, 852, w.rate) && goertzel(last, 1477, w.rate) > 20 * goertzel(last, 1336, w.rate), 'last key is #');
  });

  await test('Frequency Sweep Generator warns, plays and saves a linear sweep', async () => {
    await open('frequency-sweep-generator');
    await page.getByText('Start at a low volume', { exact: true }).waitFor();
    await field('Start frequency').fill('100');
    await field('End frequency').fill('1000');
    await page.getByRole('radio', { name: 'Linear' }).click();
    await field('Length').fill('2');
    await field('Length').blur();
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await page.locator('.mam-state', { hasText: 'Sweeping' }).waitFor();
    await page.locator('.mam-state', { hasText: 'Stopped' }).waitFor({ timeout: 6000 }); // stops by itself at the end
    const w = readWav((await download(page, () => downloadButton('Download WAV').click())).bytes);
    assert(w.rate === 44100 && w.frames === 88200, `${w.rate} ${w.frames}`);
    assert(near(freqOf(w.chans[0], w.rate, 0.05, 0.25), 100 + 900 * 0.075, 12), `start ${freqOf(w.chans[0], w.rate, 0.05, 0.25)}`);
    assert(near(freqOf(w.chans[0], w.rate, 1.75, 1.95), 100 + 900 * 0.925, 12), `end ${freqOf(w.chans[0], w.rate, 1.75, 1.95)}`);
  });

  await test('Metronome keeps time on the audio clock and finds a tapped tempo', async () => {
    await open('metronome');
    await field('Tempo').fill('240');
    await field('Tempo').blur();
    await page.getByText('Prestissimo, 4/4').waitFor();
    await page.getByRole('button', { name: 'Start', exact: true }).click();
    await page.locator('.mam-beat[data-on="true"]').first().waitFor();
    await page.locator('.mam-state', { hasText: /Bar [2-9]/ }).waitFor({ timeout: 4000 });
    await field('Time signature').selectOption('6/8');
    assert(await page.locator('.mam-beat').count() === 6, 'six beats in 6/8');
    await page.getByRole('button', { name: 'Stop', exact: true }).click();
    await page.locator('.mam-state', { hasText: 'Stopped' }).waitFor();
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    for (let i = 0; i < 5; i++) { await page.keyboard.press('t'); await page.waitForTimeout(500); }
    const bpm = Number(await field('Tempo').inputValue());
    assert(bpm >= 110 && bpm <= 122, `tapped tempo ${bpm}`);
    await page.keyboard.press('ArrowUp');
    assert(Number(await field('Tempo').inputValue()) === bpm + 1, 'arrow up adds one');
  });

  // ---------- files ----------
  const rate = 48000, n = rate * 2;
  const left = sine(440, n, 0.5, rate), right = sine(440, n, 0.25, rate);
  for (let i = 20000; i < 20100; i++) right[i] = 1; // a clipped stretch
  const stereo = { name: 'tone.wav', mimeType: 'audio/wav', buffer: makeWav([left, right], rate, { INAM: 'Test tone', IART: 'Locraft' }) };
  const kHz = { name: 'one-khz.wav', mimeType: 'audio/wav', buffer: makeWav([sine(1000, 44100 * 3, 0.5, 44100)], 44100) };

  await test('Audio Inspector reads the header, tags and levels of a WAV', async () => {
    await open('audio-inspector');
    await page.locator('[data-testid="file-input"]').setInputFiles([stereo]);
    await page.getByRole('heading', { name: 'Levels' }).waitFor({ timeout: 15000 });
    const stat = async (label) => page.locator('.mam-stat', { has: page.locator('dt', { hasText: label }) }).locator('dd').textContent();
    assert(await stat('Duration') === '0:02.0', `duration ${await stat('Duration')}`);
    assert(await stat('Sample rate') === '48 kHz', `rate ${await stat('Sample rate')}`);
    assert(await stat('Channels') === '2 (stereo)', 'channels');
    assert(await stat('Bitrate') === '1,536 kbps', `bitrate ${await stat('Bitrate')}`);
    await page.getByRole('cell', { name: 'Test tone' }).waitFor();
    await page.getByRole('cell', { name: 'RIFF INFO' }).first().waitFor();
    const rows = await page.locator('.mam-table').first().locator('tbody tr').allTextContents();
    assert(rows[0].startsWith('Left-6.0 dBFS-9.0 dBFS0'), `left: ${rows[0]}`);
    assert(/^Right0\.0 dBFS.*100$/.test(rows[1]), `right: ${rows[1]}`);
    await page.getByText('PCM 16-bit').waitFor();
    // The waveform is drawn: some pixels are not the background.
    const inked = await page.locator('.mam-overview').evaluate((c) => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++; return n; });
    assert(inked > 1000, `waveform pixels ${inked}`);
    await page.getByRole('button', { name: 'Choose another' }).click();
    await page.locator('[data-testid="file-input"]').setInputFiles([{ name: 'broken.mp3', mimeType: 'audio/mpeg', buffer: Buffer.from('this is not sound at all, only words') }]);
    await page.getByText('Could not read the sound').waitFor({ timeout: 15000 });
  });

  await test('Waveform Viewer zooms, plays and saves PNG and SVG pictures', async () => {
    await open('waveform-viewer');
    await page.locator('[data-testid="file-input"]').setInputFiles([stereo]);
    await page.locator('canvas.mam-wave').waitFor({ timeout: 15000 });
    await page.getByRole('button', { name: 'Zoom in' }).click();
    await page.getByText(/zoomed 2\.0×/).waitFor();
    await page.getByRole('button', { name: 'Show all' }).click();
    const box = await page.locator('.mam-canvas--click').boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await page.locator('.mam-readout b', { hasText: /^0:01\.0$/ }).waitFor();
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await page.getByText(/, playing/).waitFor();
    await page.getByRole('button', { name: 'Pause', exact: true }).click();
    await field('Picture width').fill('800');
    await field('Picture height').fill('200');
    await field('Picture height').blur();
    const png = await download(page, () => page.getByRole('button', { name: 'Download', exact: true }).click());
    assert(png.name === 'tone-waveform.png', png.name);
    const size = pngSize(png.bytes);
    assert(size.width === 800 && size.height === 200, `${size.width}×${size.height}`);
    await page.getByRole('radio', { name: 'SVG' }).click();
    await field('Wave colour').fill('#123456');
    const svg = (await download(page, () => page.getByRole('button', { name: 'Download', exact: true }).click())).bytes.toString('utf8');
    assert(svg.startsWith('<svg') && svg.includes('width="800"') && svg.includes('fill="#123456"'), svg.slice(0, 160));
  });

  await test('Audio Spectrogram finds the pitch of a tone and saves a PNG', async () => {
    await open('audio-spectrogram');
    await page.locator('[data-testid="file-input"]').setInputFiles([kHz]);
    await page.getByText('Point at the spectrogram to read').waitFor({ timeout: 30000 });
    const box = await page.locator('.mam-canvas--cross').boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.getByText(/main pitch 1 kHz \(B5\)/).waitFor();
    // At the tone's own height the level is near the top of the scale.
    const ph = box.height - 32, y = 8 + (1 - Math.log(1000 / 20) / Math.log(20000 / 20)) * ph;
    await page.mouse.move(box.x + box.width / 2, box.y + y);
    const text = await page.locator('.mam-readout').last().textContent();
    const db = Number(/(-?\d+) dB/.exec(text)?.[1]);
    assert(db > -20, `level at 1 kHz: ${text}`);
    await page.getByRole('radio', { name: 'Linear' }).click();
    await field('FFT size').selectOption('512');
    await page.getByText('Point at the spectrogram to read').waitFor({ timeout: 30000 });
    const out = await download(page, () => page.getByRole('button', { name: 'Download', exact: true }).click());
    assert(out.name === 'one-khz-spectrogram.png', out.name);
    const size = pngSize(out.bytes);
    assert(size.width === 1800 && size.height === 720, `${size.width}×${size.height}`);
  });

  // ---------- microphone ----------

  await test('Voice Recorder explains when the site blocks the microphone', async () => {
    await open('voice-recorder');
    await page.getByRole('button', { name: 'Record', exact: true }).click();
    await page.getByText(/The microphone (is turned off for this site|was blocked)|No microphone found/).first().waitFor();
  });

  /** Our own Chromium with a fake microphone. The site's permissions policy is lifted for these pages only. */
  async function micBrowser() {
    const { chromium } = await import('playwright');
    const b = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
    const ctx = await b.newContext({ acceptDownloads: true });
    await ctx.route(/\/tools\/(voice-recorder|microphone-test)$/, async (route) => {
      const res = await route.fetch();
      const headers = { ...res.headers() };
      delete headers['permissions-policy'];
      await route.fulfill({ response: res, headers });
    });
    const p = await ctx.newPage();
    const problems = [];
    p.on('pageerror', (e) => problems.push(e.message));
    p.on('console', (m) => { if (m.type() === 'error' && !/Transition was aborted|ViewTransition/.test(m.text())) problems.push(m.text()); });
    return { b, p, problems };
  }

  await test('Voice Recorder records, pauses, plays back and saves WebM and WAV', async () => {
    const { b, p, problems } = await micBrowser();
    try {
      await open('voice-recorder', p);
      await p.getByRole('button', { name: 'Record', exact: true }).click();
      await p.locator('.mam-state', { hasText: 'Recording' }).waitFor();
      await p.waitForFunction(() => /dB peak/.test(document.querySelector('.mam-meter__value')?.textContent ?? ''), null, { timeout: 5000 });
      await p.waitForTimeout(1500);
      await p.getByRole('button', { name: 'Pause', exact: true }).click();
      await p.locator('.mam-state', { hasText: 'Paused' }).waitFor();
      await p.waitForTimeout(1000); // paused time is not counted
      await p.getByRole('button', { name: 'Resume', exact: true }).click();
      await p.waitForTimeout(1500);
      await p.getByRole('button', { name: 'Stop', exact: true }).click();
      await p.locator('audio.mam-audio').waitFor();
      await p.locator('.mam-state', { hasText: 'Recorded' }).waitFor();
      assert(await p.locator('.mam-meter__value').textContent() === 'Off', 'the meter stops with the microphone');
      const label = await p.getByRole('radio').first().textContent();
      const webm = await download(p, () => p.getByRole('button', { name: 'Download', exact: true }).click());
      assert(/^recording-\d{4}-\d\d-\d\d-\d{4}\.webm$/.test(webm.name), webm.name);
      assert(webm.bytes.readUInt32BE(0) === 0x1a45dfa3, `WebM signature, saved as ${label}`);
      await p.getByRole('radio', { name: 'WAV' }).click();
      const wav = await download(p, () => p.getByRole('button', { name: 'Download', exact: true }).click());
      const w = readWav(wav.bytes);
      assert(w.seconds > 2.2 && w.seconds < 4.2, `WAV length ${w.seconds}`);
      assert(w.rate >= 8000 && w.ch >= 1, `${w.rate} Hz ${w.ch} ch`);
      assert(problems.length === 0, problems.join(' | '));
    } finally { await b.close(); }
  });

  await test('Microphone Test shows the level, device details and plays a 5-second sample', async () => {
    const { b, p, problems } = await micBrowser();
    try {
      await open('microphone-test', p);
      await p.getByRole('button', { name: 'Start the test' }).click();
      await p.getByRole('heading', { name: 'Testing your microphone' }).waitFor();
      await p.waitForFunction(() => /dB peak|Silent/.test(document.querySelector('.mam-meter__value')?.textContent ?? ''), null, { timeout: 5000 });
      await p.getByText(/^\d{1,3}(,\d{3})* Hz$/).first().waitFor();
      const name = await p.locator('.mam-facts__row', { hasText: 'Name' }).locator('dd').textContent();
      assert(name && name !== 'Not started', `device name ${name}`);
      await p.getByRole('button', { name: 'Record 5 seconds' }).click();
      await p.getByText(/Recording a sample: [1-5] s left/).waitFor();
      await p.locator('audio.mam-audio').waitFor({ timeout: 9000 });
      const dur = await p.locator('audio.mam-audio').evaluate((a) => new Promise((r) => { if (a.readyState >= 1 && Number.isFinite(a.duration)) r(a.duration); else a.addEventListener('loadedmetadata', () => r(a.duration), { once: true }); setTimeout(() => r(a.duration), 3000); }));
      assert(!(dur < 3), `sample length ${dur}`);
      await p.getByRole('button', { name: 'Stop test' }).click();
      await p.getByRole('button', { name: 'Start the test' }).waitFor();
      assert(await p.locator('.mam-facts__row', { hasText: 'Name' }).locator('dd').textContent() === 'Not started', 'microphone closed');
      assert(problems.length === 0, problems.join(' | '));
    } finally { await b.close(); }
  });
}
