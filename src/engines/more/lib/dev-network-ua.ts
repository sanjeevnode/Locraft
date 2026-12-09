// A small user-agent parser for the dev-network batch: browser, engine, operating system and device type from
// ordered regex rules. User agents are easy to fake and many parts are frozen, so results are a best guess.

export interface UA {
  browser: string; version: string;
  engine: string; engineVersion: string;
  os: string; osVersion: string;
  device: 'Desktop' | 'Mobile' | 'Tablet' | 'TV' | 'Console' | 'Wearable' | 'Bot' | 'Unknown';
  model: string;
  bot: string;
  notes: string[];
}

type Finder = { exec(s: string): RegExpExecArray | null };
type Rule = [re: Finder, name: string];

// Patterns like /a.*?b/ get slow on long text that repeats "a" without "b" (every "a" scans to the end). These
// helpers find the same thing in one pass: the first "a", then "b" after it.
/** b's match after the first a: what /a.*?b/ finds when the group is in b. */
const then = (a: RegExp, b: RegExp): Finder => ({ exec: (s) => { const m = a.exec(s); return m ? b.exec(s.slice(m.index + m[0].length)) : null; } });
/** a's match when b comes after it: what /a.*?b/ finds when the group is in a. */
const before = (a: RegExp, b: RegExp): Finder => ({ exec: (s) => { const m = a.exec(s); return m && b.test(s.slice(m.index + m[0].length)) ? m : null; } });
/** f's match, only when c is somewhere in the text. */
const when = (c: RegExp, f: Finder): Finder => ({ exec: (s) => (c.test(s) ? f.exec(s) : null) });
/** Up to 400 characters from the first match of `start`, for patterns that only need what follows it. */
const near = (s: string, start: RegExp) => { const i = s.search(start); return i < 0 ? '' : s.slice(i, i + 400); };

// Order matters: browsers built on Chrome also say "Chrome", and nearly everyone says "Safari" and "Mozilla".
const BROWSERS: Rule[] = [
  [/\bEdg(?:e|A|iOS)?\/([\d.]+)/, 'Microsoft Edge'],
  [/\bOPR\/([\d.]+)/, 'Opera'],
  [/\bOPT\/([\d.]+)/, 'Opera Touch'],
  [/\bOpera Mini\/([\d.]+)/, 'Opera Mini'],
  [then(/\bOpera\//, /Version\/([\d.]+)/), 'Opera'],
  [/\bSamsungBrowser\/([\d.]+)/, 'Samsung Internet'],
  [/\bUCBrowser\/([\d.]+)/, 'UC Browser'],
  [/\bYaBrowser\/([\d.]+)/, 'Yandex Browser'],
  [/\bVivaldi\/([\d.]+)/, 'Vivaldi'],
  [/\bDuckDuckGo\/([\d.]+)/, 'DuckDuckGo'],
  [/\bMiuiBrowser\/([\d.]+)/, 'MIUI Browser'],
  [/\bHuaweiBrowser\/([\d.]+)/, 'Huawei Browser'],
  [/\bQQBrowser\/([\d.]+)/, 'QQ Browser'],
  [/\bMicroMessenger\/([\d.]+)/, 'WeChat'],
  [/\bFBAV\/([\d.]+)/, 'Facebook app'],
  [/\bInstagram ([\d.]+)/, 'Instagram app'],
  [/\bElectron\/([\d.]+)/, 'Electron'],
  [/\bSilk\/([\d.]+)/, 'Amazon Silk'],
  [/\bFxiOS\/([\d.]+)/, 'Firefox'],
  [/\bFocus\/([\d.]+)/, 'Firefox Focus'],
  [/\bFirefox\/([\d.]+)/, 'Firefox'],
  [/\bCriOS\/([\d.]+)/, 'Chrome'],
  [/\bHeadlessChrome\/([\d.]+)/, 'Headless Chrome'],
  [/\bChromium\/([\d.]+)/, 'Chromium'],
  [when(/; wv\)/, /\bChrome\/([\d.]+)/), 'Android WebView'],
  [/\bChrome\/([\d.]+)/, 'Chrome'],
  // The old Android browser: "Version/4.0 … Safari" on Android (Chrome-based agents matched above).
  [when(/\bAndroid\b/, before(/\bVersion\/([\d.]+)/, /Safari\//)), 'Android Browser'],
  [/\bMSIE ([\d.]+)/, 'Internet Explorer'],
  [then(/\bTrident\//, /rv:([\d.]+)/), 'Internet Explorer'],
  [before(/\bVersion\/([\d.]+)/, /Safari\//), 'Safari'],
  [before(/\bVersion\/([\d.]+)/, /Mobile\//), 'Safari'],
  [then(/iPhone|iPad|iPod/, /AppleWebKit\/[\d.]+ \(KHTML, like Gecko\)(?! Version)/), 'iOS app web view'],
  [/\bcurl\/([\d.]+)/, 'curl'],
  [/\bWget\/([\d.]+)/, 'Wget'],
  [/\bPostmanRuntime\/([\d.]+)/, 'Postman'],
  [/\bpython-requests\/([\d.]+)/, 'Python Requests'],
  [/\bokhttp\/([\d.]+)/, 'OkHttp'],
  [/\bGo-http-client\/([\d.]+)/, 'Go HTTP client'],
  [/\baxios\/([\d.]+)/, 'axios'],
  [/\bnode-fetch\/([\d.]+)/, 'node-fetch'],
  [/\bundici\b/, 'Node.js fetch'],
];

const BOTS: Rule[] = [
  [/Googlebot(?:-[\w]+)?/, 'Googlebot'], [/bingbot/i, 'Bingbot'], [/DuckDuckBot/, 'DuckDuckBot'], [/Baiduspider/, 'Baiduspider'],
  [/YandexBot/, 'YandexBot'], [/Applebot/, 'Applebot'], [/facebookexternalhit/, 'Facebook link preview'], [/Twitterbot/, 'Twitter (X) link preview'],
  [/Slackbot/, 'Slack link preview'], [/Discordbot/, 'Discord link preview'], [/LinkedInBot/, 'LinkedIn link preview'], [/WhatsApp\//, 'WhatsApp link preview'],
  [/GPTBot/, 'GPTBot (OpenAI)'], [/ChatGPT-User/, 'ChatGPT user agent'], [/ClaudeBot|Claude-User|Claude-SearchBot/, 'Claude (Anthropic)'], [/PerplexityBot/, 'PerplexityBot'],
  [/AhrefsBot/, 'AhrefsBot'], [/SemrushBot/, 'SemrushBot'], [/MJ12bot/, 'Majestic bot'], [/Lighthouse|Chrome-Lighthouse/, 'Lighthouse'],
  [/\b(?:bot|crawler|spider|crawling)\b/i, 'Unnamed crawler'],
];

const WINDOWS: Record<string, string> = { '10.0': '10 or 11', '6.3': '8.1', '6.2': '8', '6.1': '7', '6.0': 'Vista', '5.2': 'XP (64-bit)', '5.1': 'XP', '5.0': '2000' };

const version = (s: string | undefined) => (s ?? '').replace(/_/g, '.');
export const major = (v: string) => v.split('.')[0] ?? '';

export function parseUA(ua: string): UA {
  const s = ua.trim();
  const r: UA = { browser: '', version: '', engine: '', engineVersion: '', os: '', osVersion: '', device: 'Unknown', model: '', bot: '', notes: [] };
  if (!s) return r;

  for (const [re, name] of BOTS) {
    const m = re.exec(s);
    if (m) { r.bot = name; break; }
  }

  for (const [re, name] of BROWSERS) {
    const m = re.exec(s);
    if (!m) continue;
    r.browser = name;
    r.version = m.slice(1).find(Boolean) ?? '';
    break;
  }

  // Engines. Every browser on iPhone and iPad uses Apple's WebKit, whatever its name.
  const ios = /\b(iPhone|iPad|iPod)\b/.test(s);
  let m: RegExpExecArray | null;
  if (/\bTrident\/([\d.]+)/.test(s) || /\bMSIE /.test(s)) { r.engine = 'Trident'; r.engineVersion = /\bTrident\/([\d.]+)/.exec(s)?.[1] ?? ''; }
  else if ((m = /\bEdge\/([\d.]+)/.exec(s))) { r.engine = 'EdgeHTML'; r.engineVersion = m[1]; }
  else if (/\bPresto\/([\d.]+)/.test(s)) { r.engine = 'Presto'; r.engineVersion = /\bPresto\/([\d.]+)/.exec(s)![1]; }
  else if (ios && /AppleWebKit\/([\d.]+)/i.test(s)) { r.engine = 'WebKit'; r.engineVersion = /AppleWebKit\/([\d.]+)/i.exec(s)![1]; }
  else if ((m = /(?:HeadlessChrome|Chromium|Chrome)\/([\d.]+)/.exec(s)) && Number(major(m[1])) >= 28) { r.engine = 'Blink'; r.engineVersion = m[1]; }
  else if ((m = then(/\bGecko\/[\d.]+/, /\brv:([\d.]+)/).exec(s) ?? before(/\brv:([\d.]+)\)/, /\bGecko\//).exec(s))) { r.engine = 'Gecko'; r.engineVersion = m[1]; }
  else if ((m = /AppleWebKit\/([\d.]+)/i.exec(s))) { r.engine = 'WebKit'; r.engineVersion = m[1]; }

  // Operating systems.
  if ((m = /Windows Phone(?: OS)? ([\d.]+)/.exec(s))) { r.os = 'Windows Phone'; r.osVersion = m[1]; }
  else if ((m = /Windows NT ([\d.]+)/.exec(s))) {
    r.os = 'Windows'; r.osVersion = WINDOWS[m[1]] ?? `NT ${m[1]}`;
    if (m[1] === '10.0') r.notes.push('Windows 11 still reports itself as Windows NT 10.0, so a user agent cannot tell Windows 10 and 11 apart.');
  }
  else if (/Windows/.test(s)) r.os = 'Windows';
  else if ((m = then(/iPhone|iPad|iPod/, / OS (\d+[_.]\d+(?:[_.]\d+)?)/).exec(s))) { r.os = /iPad/.test(s) ? 'iPadOS' : 'iOS'; r.osVersion = version(m[1]); }
  else if (ios) r.os = /iPad/.test(s) ? 'iPadOS' : 'iOS';
  else if ((m = /\bCrOS \S+ ([\d.]+)/.exec(s))) { r.os = 'ChromeOS'; r.osVersion = m[1]; }
  else if ((m = /HarmonyOS(?:[ /]([\d.]+))?/.exec(s))) { r.os = 'HarmonyOS'; r.osVersion = m[1] ?? ''; }
  else if ((m = /\bAndroid(?:[ /]([\d.]+))?/.exec(s))) { r.os = 'Android'; r.osVersion = m[1] ?? ''; }
  else if ((m = /\bKAIOS\/([\d.]+)/i.exec(s))) { r.os = 'KaiOS'; r.osVersion = m[1]; }
  else if ((m = /\bTizen[ /]([\d.]+)/.exec(s))) { r.os = 'Tizen'; r.osVersion = m[1]; }
  else if ((m = /\bweb[0O]S|\bWebOS/.exec(s))) r.os = 'webOS';
  else if ((m = /Mac OS X (\d+[_.]\d+(?:[_.]\d+)?)/.exec(s))) {
    r.os = 'macOS'; r.osVersion = version(m[1]);
    if (/^10\.15(\.7)?$/.test(r.osVersion)) r.notes.push('Browsers on macOS 11 and later still report 10.15.7, so the real macOS version cannot be read from here.');
  }
  else if (/Macintosh|Mac OS/.test(s)) r.os = 'macOS';
  else if (/PlayStation (\d|Vita|Portable)/.test(s)) { r.os = 'PlayStation'; r.osVersion = /PlayStation (\w+)/.exec(s)![1]; }
  else if (/Xbox/.test(s)) r.os = 'Xbox';
  else if (/Nintendo (\w+)/.test(s)) { r.os = 'Nintendo'; r.osVersion = /Nintendo (\w+)/.exec(s)![1]; }
  else if ((m = /\b(Ubuntu|Fedora|Debian|Arch|Mint|SUSE|Red Hat|CentOS)\b/.exec(s))) r.os = `Linux (${m[1]})`;
  else if (/FreeBSD/.test(s)) r.os = 'FreeBSD';
  else if (/OpenBSD/.test(s)) r.os = 'OpenBSD';
  else if (/Linux|X11/.test(s)) r.os = 'Linux';
  if (r.os === 'Android' && /^10(\.0)?$/.test(r.osVersion) && /; K\)/.test(s)) {
    r.notes.push('Chrome now sends "Android 10; K" for every Android phone, so the real Android version and model are hidden.');
  }

  // Device type.
  const tablet = /iPad|Tablet|PlayBook|Silk\/|Kindle|Nexus (7|9|10)\b|SM-T\d|; Tab\b/.test(s) || (/Android/.test(s) && !/Mobile/.test(s) && !/; wv\)/.test(s) && r.os === 'Android');
  if (r.bot) r.device = 'Bot';
  else if (/SmartTV|SMART-TV|Smart-TV|AppleTV|GoogleTV|HbbTV|\bTV\b|Roku|CrKey|BRAVIA|AFT[A-Z]|NetCast|Web0S|webOS.TV/i.test(s)) r.device = 'TV';
  else if (/PlayStation|Xbox|Nintendo/.test(s)) r.device = 'Console';
  else if (/Watch|wearable|Wear OS/i.test(s)) r.device = 'Wearable';
  else if (tablet) r.device = 'Tablet';
  else if (/Mobi|iPhone|iPod|Windows Phone|IEMobile|Opera Mini|BlackBerry|KAIOS/i.test(s)) r.device = 'Mobile';
  else if (r.os && !/^(curl|Wget|Postman|Python Requests|OkHttp|Go HTTP client|axios|node-fetch|Node.js fetch)$/.test(r.browser)) r.device = 'Desktop';
  if (/Macintosh/.test(s) && r.browser === 'Safari') r.notes.push('iPads ask for desktop sites by default and then send a Mac user agent, so this could also be an iPad.');

  // Model, from the Android part: "Android 14; Pixel 8 Build/…" or "Android 14; SM-S918B)".
  if (r.os === 'Windows Phone') { if ((m = /Windows Phone[^;)]*;(?:\s*Android [^;)]*;)?\s*([^;)]+);\s*([^;)]+)\)/.exec(near(s, /Windows Phone/)))) r.model = `${m[1].trim()} ${m[2].trim()}`; }
  else if ((m = /Android[^;)]*;\s*(?:[a-z]{2}[-_][a-z]{2};\s*)?([^;)]+?)(?:\s+Build\/[^;)]*)?(?:;|\))/i.exec(near(s, /Android/i))) && m[1] !== 'K' && !/^(wv|U|Linux|Mobile)$/.test(m[1])) r.model = m[1].trim();
  else if ((m = /\b(iPhone|iPad|iPod)\b/.exec(s))) r.model = m[1];

  if (!r.browser && r.bot) r.browser = r.bot;
  if (r.browser === 'Chrome' && r.engine === 'Blink' && !ios) {
    r.notes.push('Brave, Arc and some other browsers send exactly the same user agent as Chrome, so they show as Chrome here.');
  }
  if (/\bChrome\/\d+\.0\.0\.0\b/.test(s)) r.notes.push('Chrome sends only its major version (the rest is 0.0.0) to make users harder to tell apart.');
  return r;
}
