// Browser Info: reads what this browser says about itself and what it supports. Browser only, and nothing here
// makes a request: every value comes from navigator, screen, matchMedia or a feature check.
import { parseUA, major } from './dev-network-ua';

export type Row = [label: string, value: string];
export interface Feature { name: string; ok: boolean; note?: string }

type Nav = Navigator & {
  deviceMemory?: number;
  connection?: { effectiveType?: string; downlink?: number; rtt?: number; saveData?: boolean };
  userAgentData?: { brands?: { brand: string; version: string }[]; mobile?: boolean; platform?: string };
  globalPrivacyControl?: boolean;
  gpu?: unknown;
  pdfViewerEnabled?: boolean;
};

const yes = (b: boolean) => (b ? 'Yes' : 'No');
const mq = (q: string) => typeof matchMedia === 'function' && matchMedia(q).matches;

function utcOffset(): string {
  const m = -new Date().getTimezoneOffset();
  const sign = m >= 0 ? '+' : '−';
  const a = Math.abs(m);
  return `UTC${sign}${String(Math.floor(a / 60)).padStart(2, '0')}:${String(a % 60).padStart(2, '0')}`;
}

/** The browser name and version: from client hints where the browser offers them, else from the user agent. */
export function browserName(nav: Nav = navigator as Nav): { name: string; version: string; os: string; device: string } {
  const ua = parseUA(nav.userAgent);
  const brands = nav.userAgentData?.brands?.filter((b) => !/Not.?A.?Brand|Chromium/i.test(b.brand));
  const hint = brands?.[0];
  return {
    name: hint ? hint.brand.replace(/^(Google|Microsoft) /, '').replace(/^HeadlessChrome$/, 'Headless Chrome') : ua.browser || 'Unknown',
    version: hint ? hint.version : major(ua.version),
    os: ua.os || nav.userAgentData?.platform || 'Unknown',
    device: nav.userAgentData?.mobile ? 'Mobile' : ua.device,
  };
}

/** Details of this browser, device and display, as labelled rows. */
export function deviceRows(): Row[] {
  const nav = navigator as Nav;
  const b = browserName(nav);
  const ua = parseUA(nav.userAgent);
  const rows: Row[] = [
    ['Browser', `${b.name}${b.version ? ` ${b.version}` : ''}`],
    ['Engine', ua.engine ? `${ua.engine}${ua.engineVersion ? ` ${ua.engineVersion}` : ''}` : 'Unknown'],
    ['Operating system', `${ua.os || b.os}${ua.osVersion ? ` ${ua.osVersion}` : ''}`],
    ['Device type', b.device],
    ['User agent', nav.userAgent],
  ];
  if (nav.userAgentData?.brands?.length) rows.push(['Client hint brands', nav.userAgentData.brands.map((x) => `${x.brand} ${x.version}`).join(', ')]);
  const tz = Intl.DateTimeFormat().resolvedOptions();
  rows.push(
    ['Languages', (nav.languages?.length ? nav.languages : [nav.language]).join(', ')],
    ['Time zone', `${tz.timeZone} (${utcOffset()})`],
    ['Locale for dates and numbers', `${tz.locale}: ${new Date(2026, 11, 31).toLocaleDateString()}, ${(1234567.89).toLocaleString()}`],
    ['Screen size', `${screen.width} × ${screen.height} (CSS pixels)`],
    ['Screen size in device pixels', `${Math.round(screen.width * devicePixelRatio)} × ${Math.round(screen.height * devicePixelRatio)}`],
    ['Available screen area', `${screen.availWidth} × ${screen.availHeight}`],
    ['Window (viewport) size', `${innerWidth} × ${innerHeight}`],
    ['Device pixel ratio', String(Number(devicePixelRatio.toFixed(3)))],
    ['Colour depth', `${screen.colorDepth} bits`],
  );
  const orient = (screen as Screen & { orientation?: { type?: string } }).orientation?.type;
  if (orient) rows.push(['Orientation', orient.replace('-primary', '').replace('-secondary', ' (upside down)')]);
  rows.push(
    ['Colour scheme', mq('(prefers-color-scheme: dark)') ? 'Dark' : 'Light'],
    ['Wide colour (gamut)', mq('(color-gamut: rec2020)') ? 'Rec. 2020' : mq('(color-gamut: p3)') ? 'Display P3' : 'sRGB'],
    ['HDR display', yes(mq('(dynamic-range: high)'))],
    ['Reduced motion', yes(mq('(prefers-reduced-motion: reduce)'))],
    ['More contrast', yes(mq('(prefers-contrast: more)'))],
    ['Forced colours (high contrast mode)', yes(mq('(forced-colors: active)'))],
    ['Main pointer', mq('(pointer: coarse)') ? 'Touch (coarse)' : mq('(pointer: fine)') ? 'Mouse or trackpad (fine)' : 'None'],
    ['Can hover', yes(mq('(hover: hover)'))],
    ['Touch screen', nav.maxTouchPoints > 0 ? `Yes, up to ${nav.maxTouchPoints} touch points` : 'No'],
    ['Cookies enabled', yes(nav.cookieEnabled)],
    ['Online', nav.onLine ? 'Yes' : 'No (this page still works offline)'],
    ['Logical processors', nav.hardwareConcurrency ? String(nav.hardwareConcurrency) : 'Not shared by this browser'],
    ['Device memory', nav.deviceMemory ? `About ${nav.deviceMemory} GB (rounded by the browser, for privacy)` : 'Not shared by this browser'],
  );
  const c = nav.connection;
  if (c?.effectiveType) rows.push(['Connection (browser estimate)', `${c.effectiveType.toUpperCase()}${c.downlink ? `, about ${c.downlink} Mbit/s` : ''}${c.saveData ? ', Data Saver on' : ''}`]);
  rows.push(
    ['Do Not Track', nav.doNotTrack === '1' ? 'On' : nav.doNotTrack === '0' ? 'Off' : 'Not set'],
    ['Global Privacy Control', nav.globalPrivacyControl ? 'On' : 'Not set'],
    ['Built-in PDF viewer', nav.pdfViewerEnabled === undefined ? 'Unknown' : yes(nav.pdfViewerEnabled)],
  );
  return rows;
}

function webgl(): { v1: boolean; v2: boolean; renderer?: string } {
  try {
    const c = document.createElement('canvas');
    const g2 = c.getContext('webgl2');
    const g1 = (g2 as WebGLRenderingContext | null) ?? (c.getContext('webgl') as WebGLRenderingContext | null);
    let renderer: string | undefined;
    if (g1) {
      const dbg = g1.getExtension('WEBGL_debug_renderer_info');
      renderer = String(g1.getParameter(dbg ? dbg.UNMASKED_RENDERER_WEBGL : g1.RENDERER) ?? '') || undefined;
      g1.getExtension('WEBGL_lose_context')?.loseContext();
    }
    return { v1: !!g1, v2: !!g2, renderer };
  } catch { return { v1: false, v2: false }; }
}

const css = (q: string) => { try { return typeof CSS !== 'undefined' && CSS.supports(q); } catch { return false; } };
const storageWorks = (s: () => Storage) => { try { const k = '__lc_probe'; s().setItem(k, '1'); s().removeItem(k); return true; } catch { return false; } };

/** Feature support, checked without asking for any permission. */
export function features(): Feature[] {
  const nav = navigator as Nav & Record<string, unknown>;
  const w = window as unknown as Record<string, unknown>;
  const gl = webgl();
  const video = document.createElement('video');
  const audio = document.createElement('audio');
  const can = (el: HTMLMediaElement, t: string) => el.canPlayType(t) !== '';
  const list: Feature[] = [
    { name: 'WebGL', ok: gl.v1, note: gl.renderer ? `Graphics: ${gl.renderer}` : undefined },
    { name: 'WebGL 2', ok: gl.v2 },
    { name: 'WebGPU', ok: 'gpu' in nav, note: 'The API is present; a graphics adapter may still be unavailable.' },
    { name: 'WebAssembly', ok: typeof WebAssembly === 'object' },
    { name: 'Web Workers', ok: typeof Worker === 'function' },
    { name: 'Service workers', ok: 'serviceWorker' in nav, note: window.isSecureContext ? 'Let sites work offline.' : 'Let sites work offline. Only on HTTPS pages.' },
    { name: 'Clipboard: copy', ok: typeof nav.clipboard?.writeText === 'function' },
    { name: 'Clipboard: paste', ok: typeof nav.clipboard?.readText === 'function', note: 'Asks for permission when used.' },
    { name: 'Web Share', ok: typeof nav.share === 'function' },
    { name: 'Notifications', ok: 'Notification' in w, note: 'Notification' in w ? `Permission: ${(w.Notification as { permission: string }).permission}` : undefined },
    { name: 'Geolocation', ok: 'geolocation' in nav, note: 'Not used here.' },
    { name: 'Camera and microphone', ok: typeof nav.mediaDevices?.getUserMedia === 'function', note: 'Not used here.' },
    { name: 'WebRTC', ok: 'RTCPeerConnection' in w },
    { name: 'WebSockets', ok: 'WebSocket' in w },
    { name: 'WebAuthn (passkeys)', ok: 'PublicKeyCredential' in w },
    { name: 'IndexedDB', ok: 'indexedDB' in w },
    { name: 'Local storage', ok: storageWorks(() => localStorage) },
    { name: 'Session storage', ok: storageWorks(() => sessionStorage) },
    { name: 'Cross-origin isolation', ok: !!(w.crossOriginIsolated && typeof SharedArrayBuffer === 'function'), note: 'Needed for SharedArrayBuffer. Each site turns it on for itself.' },
    { name: 'File System Access', ok: 'showOpenFilePicker' in w },
    { name: 'WebCodecs', ok: 'VideoEncoder' in w },
    { name: 'Web Bluetooth', ok: 'bluetooth' in nav },
    { name: 'WebUSB', ok: 'usb' in nav },
    { name: 'Web Serial', ok: 'serial' in nav },
    { name: 'Gamepads', ok: typeof nav.getGamepads === 'function' },
    { name: 'Vibration', ok: typeof nav.vibrate === 'function' },
    { name: 'Screen Wake Lock', ok: 'wakeLock' in nav },
    { name: 'Speech synthesis', ok: 'speechSynthesis' in w },
    { name: 'Payment Request', ok: 'PaymentRequest' in w },
    { name: 'View transitions', ok: typeof (document as unknown as Record<string, unknown>).startViewTransition === 'function' },
    { name: 'Popover', ok: typeof HTMLElement !== 'undefined' && 'popover' in HTMLElement.prototype },
    { name: 'CSS :has()', ok: css('selector(:has(a))') },
    { name: 'CSS container queries', ok: css('container-type: inline-size') },
    { name: 'CSS nesting', ok: css('selector(&)') },
    { name: 'Video: H.264 (MP4)', ok: can(video, 'video/mp4; codecs="avc1.42E01E"') },
    { name: 'Video: HEVC (H.265)', ok: can(video, 'video/mp4; codecs="hvc1.1.6.L93.B0"') },
    { name: 'Video: VP9 (WebM)', ok: can(video, 'video/webm; codecs="vp9"') },
    { name: 'Video: AV1', ok: can(video, 'video/mp4; codecs="av01.0.05M.08"') },
    { name: 'Audio: AAC', ok: can(audio, 'audio/mp4; codecs="mp4a.40.2"') },
    { name: 'Audio: Opus', ok: can(audio, 'audio/ogg; codecs="opus"') || can(audio, 'audio/webm; codecs="opus"') },
    { name: 'Audio: FLAC', ok: can(audio, 'audio/flac') },
  ];
  return list;
}
