// Batch media-gif-capture: GIF and frame tools on a WebM clip recorded from a canvas in the page, GIFs read back
// with the batch's own decoder (GIF Frame Extractor), and the camera and screen tools in a separate Chromium with
// fake devices (the shared browser has none).
import { unzipSync } from 'fflate';

export default async function mediaGifCapture(t) {
  const { test, assert, page, base, download, makePng, pngSize, ART } = t;
  const stat = (p, label) => p.locator('.mg-stat', { has: p.locator('dt', { hasText: label }) }).locator('dd');
  const statIs = async (p, label, want) => {
    await p.waitForFunction(([l, v]) => [...document.querySelectorAll('.mg-stat')].some((s) => s.querySelector('dt')?.textContent === l && s.querySelector('dd')?.textContent === v), [label, want], { timeout: 20000 })
      .catch(async () => { throw new Error(`${label}: ${await stat(p, label).first().textContent()} (wanted ${want})`); });
  };

  // A 3-second 320×180 WebM (VP8), recorded from a canvas whose colour changes every half second.
  await page.goto(`${base}/tools/video-to-gif`);
  const webm = Buffer.from(await page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = 320; c.height = 180;
    const ctx = c.getContext('2d');
    const stream = c.captureStream(30);
    const rec = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8' });
    const parts = [];
    rec.ondataavailable = (e) => parts.push(e.data);
    const colours = ['#e11d48', '#16a34a', '#2563eb', '#f59e0b', '#7c3aed', '#0891b2'];
    const t0 = performance.now();
    const draw = () => {
      const s = (performance.now() - t0) / 1000;
      ctx.fillStyle = colours[Math.min(5, Math.floor(s * 2))];
      ctx.fillRect(0, 0, 320, 180);
      ctx.fillStyle = '#fff';
      ctx.fillRect(10 + s * 80, 70, 40, 40);
    };
    draw();
    rec.start(100);
    await new Promise((r) => { const iv = setInterval(draw, 33); setTimeout(() => { clearInterval(iv); r(); }, 3000); });
    await new Promise((r) => { rec.onstop = r; rec.stop(); });
    return Array.from(new Uint8Array(await new Blob(parts).arrayBuffer()));
  }));
  const clip = { name: 'clip.webm', mimeType: 'video/webm', buffer: webm };

  await test('Video to GIF makes a GIF of the chosen part at the chosen width and rate', async () => {
    await page.goto(`${base}/tools/video-to-gif`);
    await page.locator('[data-testid="file-input"]').setInputFiles(clip);
    await page.getByLabel('Width in pixels', { exact: true }).waitFor();
    // Wait until the video's length is known (the clip has none written in, so the tool finds it).
    await page.locator(".mg-top__meta", { hasText: "320 × 180 px" }).waitFor({ timeout: 20000 });
    await page.getByLabel('Start', { exact: true }).fill('0.6');
    await page.getByLabel('End', { exact: true }).fill('1.6');
    await page.getByLabel('Width in pixels', { exact: true }).fill('160');
    await page.getByLabel(/^Frames per second/).fill('10');
    await statIs(page, 'Frames', '10');
    // The size estimate comes from one sample frame.
    await page.waitForFunction(() => /\d.*(B|KB|MB)$/.test([...document.querySelectorAll('.mg-stat')].find((x) => x.querySelector('dt')?.textContent === 'About')?.querySelector('dd')?.textContent ?? ''), null, { timeout: 30000 });
    await page.getByRole('button', { name: 'Make GIF' }).click();
    await page.getByRole('img', { name: 'The animated GIF' }).waitFor({ timeout: 30000 });
    // A new width after the GIF is made gets a fresh estimate (the estimate waits while a GIF is made, then runs).
    await page.getByLabel('Width in pixels', { exact: true }).fill('200');
    await page.waitForFunction(() => /\d.*(B|KB|MB)$/.test([...document.querySelectorAll('.mg-stat')].find((x) => x.querySelector('dt')?.textContent === 'About')?.querySelector('dd')?.textContent ?? ''), null, { timeout: 30000 });
    await page.getByLabel('Width in pixels', { exact: true }).fill('160');
    const out = await download(page, () => page.getByRole('button', { name: 'Download', exact: true }).click());
    assert(out.name === 'clip.gif', out.name);
    assert(out.bytes.subarray(0, 6).toString() === 'GIF89a', 'GIF signature');
    assert(out.bytes.readUInt16LE(6) === 160 && out.bytes.readUInt16LE(8) === 90, `size ${out.bytes.readUInt16LE(6)}×${out.bytes.readUInt16LE(8)}`);

    // Read it back with GIF Frame Extractor: 10 frames, a second long, looping forever.
    await page.goto(`${base}/tools/gif-frame-extractor`);
    await page.locator('[data-testid="file-input"]').setInputFiles({ name: 'clip.gif', mimeType: 'image/gif', buffer: out.bytes });
    await statIs(page, 'Frames', '10');
    await statIs(page, 'Length', '1.00 s');
    await statIs(page, 'Loop', 'Plays forever');
    await page.getByRole('img', { name: 'Frame 10' }).waitFor();
    // The first frame is the green part of the clip (0.5 s to 1 s), here from 0.6 s.
    const rgb = await page.evaluate(async () => {
      const img = document.querySelector('img[alt="Frame 1"]');
      await img.decode();
      const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
      const x = c.getContext('2d'); x.drawImage(img, 0, 0);
      return Array.from(x.getImageData(150, 5, 1, 1).data);
    });
    assert(rgb[1] > 120 && rgb[0] < 80 && rgb[2] < 80, `first frame is green: ${rgb}`);
  });

  await test('GIF Maker joins images with their own times and the chosen size', async () => {
    await page.goto(`${base}/tools/gif-maker`);
    await page.locator('[data-testid="file-input"]').setInputFiles([
      { name: 'a.png', mimeType: 'image/png', buffer: makePng(300, 200) },
      { name: 'b.png', mimeType: 'image/png', buffer: makePng(100, 100) },
      { name: 'c.png', mimeType: 'image/png', buffer: makePng(200, 300) },
    ]);
    await page.getByText('Frames (3)').waitFor();
    await page.getByRole('button', { name: 'Move frame 3 up' }).click();
    await page.getByLabel('Time per frame in ms', { exact: true }).fill('200');
    await page.getByLabel('Time for frame 1 in milliseconds', { exact: true }).fill('500');
    // Number boxes take typing key by key (they once clamped each key press, so "120" became "16120").
    const widthBox = page.getByLabel('Width', { exact: true });
    await widthBox.fill('');
    await widthBox.pressSequentially('120');
    assert(await widthBox.inputValue() === '120', `width box reads ${await widthBox.inputValue()}`);
    await page.getByLabel('Height', { exact: true }).fill('80');
    await page.getByRole('button', { name: 'Make GIF' }).click();
    await page.getByRole('img', { name: 'The animated GIF' }).waitFor({ timeout: 20000 });
    // Changing a setting afterwards does not change what is said about the GIF already made.
    await page.getByLabel('Height', { exact: true }).fill('90');
    await page.getByText('120 × 80 px, 3 frames, 0.90 s, plays forever.').waitFor();
    const out = await download(page, () => page.getByRole('button', { name: 'Download', exact: true }).click());
    assert(out.name === 'animation.gif' && out.bytes.readUInt16LE(6) === 120 && out.bytes.readUInt16LE(8) === 80, `${out.name} ${out.bytes.readUInt16LE(6)}×${out.bytes.readUInt16LE(8)}`);
    await page.goto(`${base}/tools/gif-frame-extractor`);
    await page.locator('[data-testid="file-input"]').setInputFiles({ name: 'anim.gif', mimeType: 'image/gif', buffer: out.bytes });
    await statIs(page, 'Frames', '3');
    await statIs(page, 'Length', '0.90 s');
    await page.getByText('1: 500 ms').waitFor();
    const zip = await download(page, () => page.getByRole('button', { name: 'Download all (ZIP)' }).click());
    const files = unzipSync(new Uint8Array(zip.bytes));
    const names = Object.keys(files).sort();
    assert(names.length === 3 && names[0] === 'anim frame 001.png', names.join(', '));
    const size = pngSize(Buffer.from(files[names[2]]));
    assert(size.width === 120 && size.height === 80, `frame ${size.width}×${size.height}`);
  });

  await test('GIF Frame Extractor turns away a file that is not a GIF', async () => {
    await page.goto(`${base}/tools/gif-frame-extractor`);
    await page.locator('[data-testid="file-input"]').setInputFiles({ name: 'fake.gif', mimeType: 'image/gif', buffer: Buffer.from('not a gif at all') });
    await page.getByText('This is not a GIF file.').waitFor();
  });

  await test('Video Frame Extractor takes frames every N seconds and zips them', async () => {
    await page.goto(`${base}/tools/video-frame-extractor`);
    await page.locator('[data-testid="file-input"]').setInputFiles(clip);
    await page.getByLabel('Seconds between frames', { exact: true }).fill('1');
    await page.getByText(/^\d+ frames at 320 × 180 px/).waitFor();
    await page.getByRole('button', { name: 'Take frames' }).click();
    await page.getByRole('button', { name: /^Download all \(ZIP/ }).waitFor({ timeout: 30000 });
    // Frames taken as PNG keep the .png name even after the format choice changes.
    await page.getByRole('radio', { name: 'JPG' }).click();
    const zip = await download(page, () => page.getByRole('button', { name: /^Download all \(ZIP/ }).click());
    const files = unzipSync(new Uint8Array(zip.bytes));
    const names = Object.keys(files).sort();
    assert(names.length >= 3 && names[0] === 'clip 00m00.000s.png' && names[1] === 'clip 00m01.000s.png', names.join(', '));
    const s = pngSize(Buffer.from(files[names[0]]));
    assert(s.width === 320 && s.height === 180, `${s.width}×${s.height}`);
    const one = await download(page, () => page.getByRole('button', { name: 'Save' }).nth(1).click());
    assert(one.name === 'clip 00m01.000s.png', one.name);
  });

  await test('Video Thumbnail Sheet lays out a grid at the chosen width', async () => {
    await page.goto(`${base}/tools/video-thumbnail-sheet`);
    await page.locator('[data-testid="file-input"]').setInputFiles(clip);
    await page.getByLabel('Columns', { exact: true }).fill('3');
    await page.getByLabel('Rows', { exact: true }).fill('2');
    await page.getByLabel('Sheet width in pixels', { exact: true }).fill('900');
    await page.getByRole('radio', { name: 'PNG' }).click();
    await page.waitForFunction(() => document.querySelector('video')?.readyState >= 1);
    await page.getByRole('button', { name: 'Make sheet' }).click();
    await page.getByRole('img', { name: 'The contact sheet' }).waitFor({ timeout: 30000 });
    // The video is hidden once the sheet shows, and the file keeps the format it was made in.
    assert(await page.locator('video').isHidden(), 'the video still shows under the sheet');
    await page.getByRole('radio', { name: 'JPG' }).click();
    const out = await download(page, () => page.getByRole('button', { name: 'Download', exact: true }).click());
    const s = pngSize(out.bytes);
    assert(out.name === 'clip sheet.png' && s.width >= 890 && s.width <= 900 && s.height > 300, `${out.name} ${s.width}×${s.height}`);
    // The note gives the sheet's real size and frame count.
    const tall = await page.getByText(/× \d+ px, 6 frames\./).textContent();
    assert(/^[\d.]+ (KB|B|MB), \d+ × \d+ px, 6 frames\.$/.test(tall.trim()), tall);
  });

  // Camera and screen: a Chromium of our own with fake devices.
  const { chromium } = await import('playwright');
  const cam = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--auto-select-desktop-capture-source=Entire screen', '--autoplay-policy=no-user-gesture-required'] });
  const ctx = await cam.newContext({ acceptDownloads: true, permissions: ['camera', 'microphone'] });
  const p = await ctx.newPage();
  const problems = [];
  p.on('pageerror', (e) => problems.push(e.message));
  const save = async (trigger) => {
    const [dl] = await Promise.all([p.waitForEvent('download'), trigger()]);
    const path = `${ART}${dl.suggestedFilename()}`;
    await dl.saveAs(path);
    const { readFileSync } = await import('node:fs');
    return { name: dl.suggestedFilename(), bytes: readFileSync(path) };
  };
  // A click before the island has hydrated is lost, so press until the page answers.
  const turnOn = async () => {
    for (let i = 0; i < 10; i++) {
      await p.getByRole('button', { name: 'Turn on camera' }).click().catch(() => {});
      if (await p.getByRole('button', { name: 'Turn on camera' }).waitFor({ state: 'detached', timeout: 1500 }).then(() => true, () => false)) return;
    }
    throw new Error('the camera button did nothing');
  };
  try {
    await test('Camera Test shows the real resolution and frame rate, takes a snapshot and stops the camera', async () => {
      await p.goto(`${base}/tools/camera-test`);
      await turnOn();
      await p.waitForFunction(() => /\d+ × \d+/.test([...document.querySelectorAll('.mg-stat')].find((s) => s.querySelector('dt')?.textContent === 'Resolution')?.querySelector('dd')?.textContent ?? ''), null, { timeout: 30000 }).catch(() => { throw new Error('no resolution shown'); });
      await p.waitForFunction(() => /^\d+ fps$/.test([...document.querySelectorAll('.mg-stat')].find((s) => s.querySelector('dt')?.textContent === 'Frame rate')?.querySelector('dd')?.textContent ?? ''), null, { timeout: 30000 }).catch(() => { throw new Error('no frame rate shown'); });
      await p.getByRole('button', { name: 'Take a snapshot' }).click();
      const shot = await save(() => p.getByRole('button', { name: 'Download', exact: true }).click());
      const s = pngSize(shot.bytes);
      assert(/^Snapshot .*\.png$/.test(shot.name) && s.width >= 320 && s.height >= 180, `${shot.name} ${s.width}×${s.height}`);
      await p.getByRole('button', { name: 'Turn off camera' }).click();
      await p.waitForFunction(() => !document.querySelector('video')?.srcObject).catch(() => { throw new Error('the camera did not stop'); });
    });

    await test('Webcam Recorder records, pauses and saves a video with sound', async () => {
      await p.goto(`${base}/tools/webcam-recorder`);
      await turnOn();
      await p.getByRole('radio', { name: '480p' }).click();
      const start = p.getByRole('button', { name: 'Start recording' });
      await p.waitForFunction(() => document.querySelector('video[aria-label="Camera preview"]')?.videoWidth > 0, null, { timeout: 15000 });
      await start.click();
      await p.waitForTimeout(1200);
      await p.getByRole('button', { name: 'Pause' }).click();
      await p.getByText('Paused').waitFor();
      await p.waitForTimeout(800);
      await p.getByRole('button', { name: 'Resume' }).click();
      await p.waitForTimeout(800);
      await p.getByRole('button', { name: 'Stop' }).click();
      await p.getByRole('button', { name: 'Download', exact: true }).waitFor({ timeout: 15000 });
      const out = await save(() => p.getByRole('button', { name: 'Download', exact: true }).click());
      assert(/^Webcam recording .*\.(webm|mp4)$/.test(out.name) && out.bytes.length > 5000, `${out.name} ${out.bytes.length}`);
      assert(!(await p.getByText(/, no sound\./).count()), 'the webcam recording says it has no sound');
      // The recording plays back for about two seconds (the paused time is left out).
      const dur = await p.evaluate(async () => {
        const v = document.querySelector('video[aria-label="Your recording"]');
        if (!Number.isFinite(v.duration) || v.readyState < 1) await new Promise((r) => v.addEventListener('loadedmetadata', r, { once: true }));
        return v.duration;
      });
      assert(dur > 1.4 && dur < 3.2, `duration ${dur}`);
    });

    await test('Screen Recorder records the shared screen and stops when sharing ends', async () => {
      await p.goto(`${base}/tools/screen-recorder`);
      await p.getByText('Nothing is uploaded.').first().waitFor();
      await p.waitForLoadState('networkidle');
      await p.getByRole('checkbox', { name: /Tab or system sound/ }).uncheck();
      await p.getByRole('button', { name: 'Start recording' }).click();
      await p.getByRole('button', { name: 'Pause' }).waitFor({ timeout: 15000 });
      await p.waitForTimeout(1500);
      // End the share the way the browser's own Stop sharing button does.
      await p.evaluate(() => { const v = document.querySelector('video[aria-label="Live preview"]'); v.srcObject.getVideoTracks()[0].stop(); v.srcObject.getVideoTracks()[0].dispatchEvent(new Event('ended')); });
      await p.getByRole('button', { name: 'Download', exact: true }).waitFor({ timeout: 15000 });
      const out = await save(() => p.getByRole('button', { name: 'Download', exact: true }).click());
      assert(/^Screen recording .*\.(webm|mp4)$/.test(out.name) && out.bytes.length > 1000, `${out.name} ${out.bytes.length}`);
      if (out.name.endsWith('.webm')) assert(out.bytes[0] === 0x1a && out.bytes[1] === 0x45, 'WebM header');
      // No microphone and no shared sound: the result says so.
      await p.getByText(/, no sound\./).waitFor();
      // Record again: the live preview shows the new share (it once stayed blank after the first recording).
      await p.getByRole('button', { name: 'Record again' }).click();
      await p.getByRole('button', { name: 'Pause' }).waitFor({ timeout: 15000 });
      await p.waitForFunction(() => { const v = document.querySelector('video[aria-label="Live preview"]'); return v && !v.hidden && v.srcObject && v.videoWidth > 0; }, null, { timeout: 15000 }).catch(() => { throw new Error('no live preview on the second recording'); });
      await p.getByRole('button', { name: 'Stop' }).click();
      await p.getByRole('button', { name: 'Download', exact: true }).waitFor({ timeout: 15000 });
    });

    await test('camera and screen pages have no script errors', async () => {
      assert(problems.length === 0, problems.join(' | '));
    });
  } finally {
    await cam.close();
  }
}
