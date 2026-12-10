// Batch media-video: hands-on video editors that play the file and record a new one, and Video Metadata.
// The test clip is made in the page: a canvas animation with a 440 Hz tone, recorded as WebM (VP8 and Opus).
// Every export is checked by loading the downloaded file in a <video>: its length and picture size.
export default async function mediaVideo(t) {
  const { test, assert, page, base, download, browser } = t;
  let clip = null;
  let trimmed = null;

  /** Records `seconds` of a moving 320×240 picture with a tone. Returns the WebM bytes. */
  async function makeClip(p, seconds = 2.4) {
    // A click first, so the page may start sound.
    await p.mouse.click(5, 5);
    const b64 = await p.evaluate(async (secs) => {
      const c = document.createElement('canvas');
      c.width = 320; c.height = 240;
      const g = c.getContext('2d');
      const ac = new AudioContext();
      await ac.resume();
      const osc = ac.createOscillator();
      osc.frequency.value = 440;
      const dest = ac.createMediaStreamDestination();
      osc.connect(dest); osc.start();
      const stream = c.captureStream(30);
      stream.addTrack(dest.stream.getAudioTracks()[0]);
      const rec = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8,opus', videoBitsPerSecond: 1_000_000 });
      const chunks = [];
      rec.ondataavailable = (e) => chunks.push(e.data);
      const done = new Promise((r) => { rec.onstop = r; });
      const t0 = performance.now();
      let raf = 0;
      const draw = () => {
        const k = (performance.now() - t0) / 1000;
        g.fillStyle = `hsl(${(k * 120) % 360} 70% 50%)`; g.fillRect(0, 0, 320, 240);
        g.fillStyle = '#fff'; g.fillRect(20 + (k * 100) % 260, 100, 40, 40);
        g.fillStyle = '#000'; g.font = '24px sans-serif'; g.fillText(k.toFixed(2), 10, 30);
        raf = requestAnimationFrame(draw);
      };
      draw();
      rec.start(250);
      await new Promise((r) => setTimeout(r, secs * 1000));
      rec.stop(); await done; cancelAnimationFrame(raf); osc.stop(); await ac.close();
      const buf = new Uint8Array(await new Blob(chunks).arrayBuffer());
      let s = '';
      for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      return btoa(s);
    }, seconds);
    return { name: 'clip.webm', mimeType: 'video/webm', buffer: Buffer.from(b64, 'base64') };
  }

  /** Length (as written in the file, and as found by seeking to the end) and picture size of a video. */
  async function facts(bytes, mime = 'video/webm') {
    return page.evaluate(async ([b64, type]) => {
      const bin = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bin], { type }));
      const v = document.createElement('video');
      v.muted = true; v.preload = 'auto'; v.src = url;
      await new Promise((r, j) => { v.onloadedmetadata = r; v.onerror = () => j(new Error('the file does not load')); });
      const header = v.duration;
      let d = header;
      if (!Number.isFinite(d)) { await new Promise((r) => { v.ondurationchange = r; v.currentTime = 1e9; }); d = v.duration; }
      URL.revokeObjectURL(url);
      return { header, duration: d, width: v.videoWidth, height: v.videoHeight };
    }, [bytes.toString('base64'), mime]);
  }
  /** Waits for a box (found by its label) to show a value: number boxes update just after a change. */
  async function valueIs(label, want) {
    const box = page.getByLabel(label, { exact: true });
    for (let i = 0; i < 60; i++) { if (await box.inputValue() === want) return; await page.waitForTimeout(50); }
    throw new Error(`${label}: ${await box.inputValue()} (wanted ${want})`);
  }
  const near = (a, b, tol, what) => assert(Math.abs(a - b) <= tol, `${what}: ${a} (wanted ${b} ± ${tol})`);
  // Opus sound shows up as its codec name: A_OPUS in WebM, an 'Opus' sample entry in MP4.
  const hasOpus = (bytes) => bytes.includes(Buffer.from('A_OPUS')) || bytes.includes(Buffer.from('Opus'));
  const mimeOf = (name) => (name.endsWith('.mp4') ? 'video/mp4' : 'video/webm');

  async function open(slug) {
    await page.goto(`${base}/tools/${slug}`);
    if (!clip) clip = await makeClip(page);
    await page.locator('[data-testid="file-input"]').setInputFiles([clip]);
    await page.locator('.mv-panel, .mv-empty').first().waitFor({ timeout: 20000 });
    assert(await page.locator('.mv-panel').count() === 1, 'the clip opened');
  }
  /** Presses the export button, waits for the result and downloads it. */
  async function exportAndSave(button, expectedName) {
    await page.getByRole('button', { name: button, exact: true }).click();
    await page.locator('.mv-result').waitFor({ timeout: 60000 });
    const out = await download(page, () => page.locator('.mv-result').getByRole('button', { name: 'Download', exact: true }).click());
    // MP4 when this browser records it, otherwise WebM.
    if (expectedName) assert(out.name === expectedName || out.name === expectedName.replace(/\.webm$/, '.mp4'), `saved as ${out.name}`);
    return { ...out, mime: mimeOf(out.name) };
  }

  await test('Video Trimmer keeps the chosen part, set by typing and by the handles', async () => {
    await open('video-trimmer');
    // The clip has no length in its header (as recorded); the tool still finds it.
    const meta = await page.locator('.bench__meta').textContent();
    assert(/^0:02, 320 × 240/.test(meta), `meta line: ${meta}`);
    await page.locator('.mv-thumbs img').first().waitFor({ timeout: 15000 });
    await page.getByLabel('Start', { exact: true }).fill('0:00.5');
    await page.getByLabel('Start', { exact: true }).press('Enter');
    const endHandle = page.getByRole('slider', { name: 'End of the part to keep' });
    await endHandle.focus();
    const endNow = Number(await endHandle.getAttribute('aria-valuenow'));
    for (let i = 0; i < Math.round((endNow - 1.5) * 10); i++) await endHandle.press('ArrowLeft');
    assert(await endHandle.getAttribute('aria-valuenow') === '1.5', `end ${await endHandle.getAttribute('aria-valuenow')}`);
    await valueIs('End', '0:01.5');
    await page.getByText('Keeps 0:01.0 of').waitFor();
    // Progress shows while it records, with a Cancel button.
    await page.getByRole('button', { name: 'Export the part', exact: true }).click();
    await page.getByRole('progressbar', { name: 'Exporting' }).waitFor({ timeout: 10000 });
    await page.locator('.mv-result').waitFor({ timeout: 60000 });
    const out = await download(page, () => page.locator('.mv-result').getByRole('button', { name: 'Download', exact: true }).click());
    assert(/^clip-trimmed\.(mp4|webm)$/.test(out.name), `saved as ${out.name}`);
    trimmed = out;
    const f = await facts(out.bytes, mimeOf(out.name));
    assert(Number.isFinite(f.header), 'the saved file has its length written in');
    near(f.duration, 1.0, 0.3, 'trimmed length');
    assert(f.width === 320 && f.height === 240, `size ${f.width}×${f.height}`);
    assert(hasOpus(out.bytes), 'the sound is kept');
  });

  await test('Export can be cancelled, and nothing is offered for download', async () => {
    await open('video-trimmer');
    await page.getByRole('button', { name: 'Export the part', exact: true }).click();
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await page.getByText('Export cancelled. Nothing was saved.').waitFor({ timeout: 10000 });
    assert(await page.locator('.mv-result').count() === 0, 'no result after cancelling');
  });

  await test('Video Cropper crops to a square and Video Rotator turns the picture', async () => {
    await open('video-cropper');
    await page.getByRole('radio', { name: '1:1' }).click();
    await valueIs('Width', '240');
    // The box moves with the arrow keys and stays inside the frame.
    const box = page.getByRole('group', { name: /^Crop box/ });
    await box.focus();
    await box.press('Shift+ArrowLeft');
    await valueIs('Left', '20');
    let out = await exportAndSave('Export video', 'clip-cropped.webm');
    let f = await facts(out.bytes, out.mime);
    assert(f.width === 240 && f.height === 240, `cropped size ${f.width}×${f.height}`);
    near(f.duration, 2.4, 0.35, 'cropped length');

    await open('video-rotator');
    await page.getByRole('radio', { name: '90° right' }).waitFor();
    out = await exportAndSave('Export video', 'clip-rotated-90.webm');
    f = await facts(out.bytes, out.mime);
    assert(f.width === 240 && f.height === 320, `turned size ${f.width}×${f.height}`);
  });

  await test('Video Resizer sets a width and keeps the shape', async () => {
    await open('video-resizer');
    await page.getByRole('radio', { name: 'Width' }).click();
    await page.getByLabel('Width', { exact: true }).fill('160');
    await page.getByText('0:02.4 at 160 × 120').waitFor();
    const out = await exportAndSave('Export video', 'clip-160x120.webm');
    const f = await facts(out.bytes, out.mime);
    assert(f.width === 160 && f.height === 120, `resized ${f.width}×${f.height}`);
  });

  await test('Video Speed Changer doubles the pace and halves the length', async () => {
    await open('video-speed-changer');
    await page.getByRole('button', { name: '2×', exact: true }).click();
    await page.getByText('0:01.2 (was 0:02.4)').waitFor();
    const out = await exportAndSave('Export video', 'clip-2x.webm');
    const f = await facts(out.bytes, out.mime);
    near(f.duration, 1.2, 0.3, 'length at 2×');
    assert(hasOpus(out.bytes), 'sound kept at the new speed');
  });

  await test('Mute Video leaves out the sound track', async () => {
    await open('mute-video');
    await page.getByText('The new file has no sound track at all').waitFor();
    const out = await exportAndSave('Export without sound', 'clip-muted.webm');
    const f = await facts(out.bytes, out.mime);
    assert(!hasOpus(out.bytes), 'no sound track in the file');
    near(f.duration, 2.4, 0.35, 'muted length');
    assert(f.width === 320, 'same picture');
  });

  await test('Video Compressor estimates the size and Video Converter says which formats work', async () => {
    await open('video-compressor');
    await page.getByRole('radio', { name: 'Smallest' }).click();
    const est = await page.locator('.mv-summary').textContent();
    assert(/Estimated sizeAbout \d/.test(est), `estimate: ${est}`);
    const out = await exportAndSave('Compress video', 'clip-compressed.webm');
    near((await facts(out.bytes, out.mime)).duration, 2.4, 0.35, 'compressed length');

    await open('video-converter');
    const mp4 = await page.evaluate(() => MediaRecorder.isTypeSupported('video/mp4;codecs=avc1,mp4a.40.2') || MediaRecorder.isTypeSupported('video/mp4'));
    if (!mp4) await page.getByText('MP4 output is not available in this browser.').waitFor();
    await page.getByRole('radio', { name: /^WebM/ }).click();
    const conv = await exportAndSave('Convert video', 'clip-converted.webm');
    const f = await facts(conv.bytes, conv.mime);
    assert(f.width === 320 && f.height === 240, `converted ${f.width}×${f.height}`);
    assert(Number.isFinite(f.header), 'the WebM recording has its length written in');
    near(f.header, 2.4, 0.35, 'converted length');
  });

  await test('Extract Audio from Video saves a WAV of the soundtrack', async () => {
    await open('extract-audio-from-video');
    await page.getByRole('radio', { name: 'Mono' }).click();
    const out = await exportAndSave('Save the sound', 'clip-audio.wav');
    const b = out.bytes;
    assert(b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WAVE', 'WAV header');
    const channels = b.readUInt16LE(22), rate = b.readUInt32LE(24), bits = b.readUInt16LE(34);
    assert(channels === 1 && bits === 16, `channels ${channels}, bits ${bits}`);
    assert(rate === 48000, `rate ${rate}`);
    near(b.readUInt32LE(40) / (rate * 2), 2.4, 0.35, 'sound length');
    // Real sound, not silence: the 440 Hz tone swings well away from zero.
    let peak = 0;
    for (let i = 44 + rate; i < 44 + rate + 4000; i += 2) peak = Math.max(peak, Math.abs(b.readInt16LE(i)));
    assert(peak > 3000, `peak ${peak}`);
    await page.getByText('Sample rate').waitFor();
  });

  await test('Video Metadata reads the container, codecs and size', async () => {
    await page.goto(`${base}/tools/video-metadata`);
    await page.locator('[data-testid="file-input"]').setInputFiles([clip ?? await makeClip(page)]);
    await page.getByRole('button', { name: /Read 1 video/ }).first().click();
    await page.locator('.inspect .kv').waitFor({ timeout: 20000 });
    const text = await page.locator('.inspect').textContent();
    for (const want of ['WebM', '320 × 240', '4:3', 'VP8', 'Opus', 'Track 1', 'Overall bitrate']) assert(text.includes(want), `missing ${want}: ${text.slice(0, 400)}`);
    assert(/Duration0:02\.[2-6]/.test(text), `duration: ${text.match(/Duration[^A-Z]*/)?.[0]}`);
    // A recorded MP4 (when this browser makes them): the box reader finds H.264 and the 1-second length.
    if (trimmed?.name.endsWith('.mp4')) {
      await page.goto(`${base}/tools/video-metadata`);
      await page.locator('[data-testid="file-input"]').setInputFiles([{ name: trimmed.name, mimeType: 'video/mp4', buffer: trimmed.bytes }]);
      await page.getByRole('button', { name: /Read 1 video/ }).first().click();
      await page.locator('.inspect .kv').waitFor({ timeout: 20000 });
      const mp4 = await page.locator('.inspect').textContent();
      for (const want of ['MP4 (brand isom)', 'H.264 (AVC)', 'Fragmented', '320 × 240']) assert(mp4.includes(want), `MP4 missing ${want}: ${mp4.slice(0, 400)}`);
      assert(/Duration0:0(0\.[89]|1\.[0-2])/.test(mp4), `MP4 duration: ${mp4.match(/Duration[^A-Z]*/)?.[0]}`);
    }
  });

  await test('Video tools fit a phone screen and say what they cannot do', async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    const phone = await ctx.newPage();
    const problems = [];
    phone.on('pageerror', (e) => problems.push(e.message));
    for (const slug of ['video-trimmer', 'video-cropper']) {
      await phone.goto(`${base}/tools/${slug}`);
      await phone.locator('[data-testid="file-input"]').setInputFiles([clip]);
      await phone.locator('.mv-panel').waitFor({ timeout: 20000 });
      const over = await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert(over <= 0, `${slug} scrolls sideways by ${over}px`);
    }
    await ctx.close();
    assert(problems.length === 0, problems.join(' | '));
  });
}
