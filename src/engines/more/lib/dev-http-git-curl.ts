// Batch dev-http-git: reads a curl command the way a POSIX shell and curl would, into the shared request
// model. Written by hand: quotes, $'…' strings, backslash line continuations and curl's own options.
import { decodeForm, encodeForm, findHeader, type Body, type Note, type Part, type Req } from './dev-http-git';

// ---------- shell words ----------

export interface Words {
  words: string[];
  /** Shell variables and command substitutions, kept as written ($TOKEN). */
  vars: string[];
  /** Where reading stopped early, and why (a pipe, a second command). */
  stopped?: string;
  /** An unquoted & inside a word, which a shell would treat as "run in the background". */
  looseAmp?: boolean;
  error?: string;
}

const ANSI: Record<string, string> = { n: '\n', t: '\t', r: '\r', a: '\x07', b: '\b', e: '\x1b', E: '\x1b', f: '\f', v: '\v', '\\': '\\', "'": "'", '"': '"', '?': '?' };
const UTF8 = new TextDecoder('utf-8', { fatal: true });

/**
 * Bytes written as \xHH or octal in $'…'. bash passes them on as bytes, so $'caf\xc3\xa9' is "café" in
 * UTF-8. Bytes that are not UTF-8 are read one by one as Latin-1: Firefox writes é as \xe9.
 */
function bytesText(bytes: number[]): string {
  try { return UTF8.decode(Uint8Array.from(bytes)); } catch {
    let out = '';
    for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.slice(i, i + 0x8000));
    return out;
  }
}

/** Splits a shell command line into words, as bash would before running it (without expanding anything). */
export function shellWords(src: string): Words {
  const s = src.replace(/\r\n?/g, '\n');
  const words: string[] = [];
  const vars: string[] = [];
  let looseAmp = false;
  let cur = '';
  let inWord = false;
  let i = 0;
  const end = () => { if (inWord) words.push(cur); cur = ''; inWord = false; };
  const variable = () => {
    // $NAME, ${…} and $(…) are kept as written; the person fills them in.
    const m = /^\$(\{[^}]*\}|\([^)]*\)|[A-Za-z_][A-Za-z0-9_]*|[0-9@*#?$!-])/.exec(s.slice(i));
    if (!m) { cur += '$'; i++; return; }
    cur += m[0]; vars.push(m[0]); i += m[0].length;
  };
  while (i < s.length) {
    const c = s[i];
    if (c === '\\') {
      if (s[i + 1] === '\n') { i += 2; continue; } // line continuation
      if (i + 1 >= s.length) { i++; continue; }
      cur += s[i + 1]; inWord = true; i += 2; continue;
    }
    if (c === ' ' || c === '\t') { end(); i++; continue; }
    if (c === '\n') {
      end(); i++;
      // A new line without a backslash ends the command. Commands copied from some sites drop the
      // backslashes, so a line that starts with an option or a quote is read as part of this one.
      const next = /^[ \t]*(\S)/.exec(s.slice(i));
      if (next && words.length && !/^[-'"$]/.test(next[1]) && !/^[ \t]*https?:/.test(s.slice(i))) {
        if (/^[ \t]*#/.test(s.slice(i))) continue;
        return { words, vars, looseAmp, stopped: 'a second command on a new line' };
      }
      continue;
    }
    if (c === '#' && !inWord) { while (i < s.length && s[i] !== '\n') i++; continue; }
    if (c === "'") {
      const close = s.indexOf("'", i + 1);
      if (close < 0) return { words, vars, looseAmp, error: 'A single quote is never closed.' };
      cur += s.slice(i + 1, close); inWord = true; i = close + 1; continue;
    }
    if (c === '$' && s[i + 1] === "'") {
      i += 2; inWord = true;
      let bytes: number[] = [];
      const flush = () => { if (bytes.length) { cur += bytesText(bytes); bytes = []; } };
      for (;;) {
        if (i >= s.length) return { words, vars, looseAmp, error: "A $'…' string is never closed." };
        const d = s[i];
        if (d === "'") { i++; flush(); break; }
        const e = s[i + 1];
        let m: RegExpExecArray | null;
        if (d === '\\' && e === 'x' && (m = /^[0-9a-fA-F]{1,2}/.exec(s.slice(i + 2, i + 4)))) { bytes.push(parseInt(m[0], 16)); i += 2 + m[0].length; continue; }
        if (d === '\\' && e !== undefined && (m = /^[0-7]{1,3}/.exec(s.slice(i + 1, i + 4)))) { bytes.push(parseInt(m[0], 8) & 0xff); i += 1 + m[0].length; continue; }
        flush();
        if (d !== '\\') { cur += d; i++; continue; }
        if (e === 'u' && (m = /^[0-9a-fA-F]{1,4}/.exec(s.slice(i + 2)))) { cur += String.fromCodePoint(parseInt(m[0], 16)); i += 2 + m[0].length; }
        else if (e === 'U' && (m = /^[0-9a-fA-F]{1,8}/.exec(s.slice(i + 2)))) { const n = parseInt(m[0], 16); cur += n <= 0x10ffff ? String.fromCodePoint(n) : ''; i += 2 + m[0].length; }
        else if (e === 'c' && s[i + 2]) { cur += String.fromCharCode(s.charCodeAt(i + 2) & 0x1f); i += 3; }
        else if (e !== undefined && e in ANSI) { cur += ANSI[e]; i += 2; }
        else { cur += `\\${e ?? ''}`; i += 2; }
      }
      continue;
    }
    if (c === '"') {
      i++; inWord = true;
      for (;;) {
        if (i >= s.length) return { words, vars, looseAmp, error: 'A double quote is never closed.' };
        const d = s[i];
        if (d === '"') { i++; break; }
        if (d === '\\') {
          const e = s[i + 1];
          if (e === '\n') { i += 2; continue; }
          if (e === '"' || e === '\\' || e === '$' || e === '`') { cur += e; i += 2; continue; }
          cur += '\\'; i++; continue;
        }
        if (d === '$') { variable(); continue; }
        cur += d; i++;
      }
      continue;
    }
    if (c === '$') { inWord = true; variable(); continue; }
    if (c === '|' || c === ';' || c === '>' || c === '<' || (c === '&' && (!inWord || s[i + 1] === '&' || /\s/.test(s[i + 1] ?? ' ')))) {
      end();
      const op = c === '&' && s[i + 1] === '&' ? '&&' : c === '|' && s[i + 1] === '|' ? '||' : c;
      return { words, vars, looseAmp, stopped: `"${op}"` };
    }
    if (c === '&') looseAmp = true;
    cur += c; inWord = true; i++;
  }
  end();
  return { words, vars, looseAmp };
}

// ---------- curl options ----------

/** Short options that take a value (curl 8). */
const SHORT_VALUE = new Set('AbcCdDeEFHKmoPQrtTuUwxXyYz'.split(''));
const SHORT_LONG: Record<string, string> = {
  A: 'user-agent', b: 'cookie', c: 'cookie-jar', C: 'continue-at', d: 'data', D: 'dump-header', e: 'referer', E: 'cert', F: 'form',
  H: 'header', K: 'config', m: 'max-time', o: 'output', P: 'ftp-port', Q: 'quote', r: 'range', t: 'telnet-option', T: 'upload-file',
  u: 'user', U: 'proxy-user', w: 'write-out', x: 'proxy', X: 'request', y: 'speed-time', Y: 'speed-limit', z: 'time-cond',
  G: 'get', I: 'head', i: 'include', k: 'insecure', L: 'location', s: 'silent', S: 'show-error', v: 'verbose', f: 'fail',
  O: 'remote-name', J: 'remote-header-name', R: 'remote-time', N: 'no-buffer', g: 'globoff', '#': 'progress-bar', '0': 'http1.0',
  '4': 'ipv4', '6': 'ipv6', '1': 'tlsv1', '2': 'sslv2', '3': 'sslv3', Z: 'parallel', q: 'disable', B: 'use-ascii', l: 'list-only',
  M: 'manual', n: 'netrc', p: 'proxytunnel', V: 'version', h: 'help', a: 'append', j: 'junk-session-cookies',
};
/** Long options that take a value. */
const LONG_VALUE = new Set([
  'data', 'data-ascii', 'data-binary', 'data-raw', 'data-urlencode', 'json', 'form', 'form-string', 'header', 'request', 'user', 'cookie',
  'user-agent', 'referer', 'max-time', 'connect-timeout', 'url', 'url-query', 'oauth2-bearer', 'output', 'cookie-jar', 'continue-at',
  'dump-header', 'cert', 'cert-type', 'key', 'key-type', 'pass', 'cacert', 'capath', 'config', 'ftp-port', 'quote', 'range', 'telnet-option',
  'upload-file', 'proxy-user', 'write-out', 'proxy', 'speed-time', 'speed-limit', 'time-cond', 'resolve', 'connect-to', 'retry',
  'retry-delay', 'retry-max-time', 'limit-rate', 'max-redirs', 'max-filesize', 'interface', 'local-port', 'dns-servers', 'unix-socket',
  'abstract-unix-socket', 'aws-sigv4', 'variable', 'ciphers', 'tls-max', 'proto', 'proto-redir', 'proto-default', 'request-target',
  'preproxy', 'socks4', 'socks4a', 'socks5', 'socks5-hostname', 'proxy-header', 'noproxy', 'netrc-file', 'output-dir', 'expect100-timeout',
  'happy-eyeballs-timeout-ms', 'keepalive-time', 'login-options', 'mail-from', 'mail-rcpt', 'mail-auth', 'trace', 'trace-ascii', 'stderr',
  'hostpubmd5', 'hostpubsha256', 'pinnedpubkey', 'crlfile', 'engine', 'egd-file', 'random-file', 'sasl-authzid', 'service-name',
  'dns-interface', 'dns-ipv4-addr', 'dns-ipv6-addr', 'alt-svc', 'hsts', 'etag-compare', 'etag-save', 'rate', 'parallel-max', 'create-file-mode',
  'ftp-account', 'ftp-alternative-to-user', 'ftp-method', 'ftp-ssl-ccc-mode', 'krb', 'delegation', 'tlsuser', 'tlspassword', 'tlsauthtype',
  'proxy-cacert', 'proxy-capath', 'proxy-cert', 'proxy-key', 'proxy-pass', 'proxy-ciphers', 'curves', 'ech', 'ipfs-gateway', 'json-file',
]);
/** Options that only change what curl prints or saves, not the request. Left out without fuss. */
const DISPLAY_ONLY = new Set([
  'silent', 'show-error', 'verbose', 'include', 'output', 'remote-name', 'remote-header-name', 'remote-time', 'progress-bar', 'no-progress-meter',
  'write-out', 'dump-header', 'fail', 'fail-with-body', 'fail-early', 'no-buffer', 'create-dirs', 'output-dir', 'trace', 'trace-ascii',
  'trace-time', 'stderr', 'styled-output', 'no-styled-output', 'show-headers', 'http1.1', 'http2', 'http2-prior-knowledge', 'http3', 'http3-only',
  'http1.0', 'ipv4', 'ipv6', 'tcp-nodelay', 'no-keepalive', 'keepalive-time', 'path-as-is', 'retry', 'retry-delay', 'retry-max-time',
  'retry-connrefused', 'retry-all-errors', 'max-redirs', 'connect-timeout', 'cookie-jar', 'tlsv1', 'tlsv1.0', 'tlsv1.1', 'tlsv1.2', 'tlsv1.3',
  'sslv2', 'sslv3', 'ssl-no-revoke', 'no-alpn', 'no-npn', 'no-sessionid', 'parallel', 'parallel-max', 'location-trusted', 'raw', 'suppress-connect-headers',
  'disable', 'xattr', 'clobber', 'no-clobber', 'remove-on-error', 'skip-existing', 'limit-rate', 'speed-time', 'speed-limit', 'rate', 'happy-eyeballs-timeout-ms',
  'alt-svc', 'hsts', 'expect100-timeout', 'disallow-username-in-url',
]);

export interface CurlRead { req?: Req; notes: Note[]; error?: string }

const shortName = (c: string) => `-${c}`;

/** Turns a curl command into a request, with notes for anything left out or changed. */
export function parseCurl(input: string): CurlRead {
  const notes: Note[] = [];
  let text = input.trim();
  if (!text) return { notes };
  // Windows cmd copies ("Copy as cURL (cmd)") escape with ^, which a POSIX reader cannot follow.
  if (/\^"/.test(text) || /\^\s*\n/.test(text)) return { notes, error: 'This looks like a Windows cmd command. In the browser, use "Copy as cURL (bash)" instead.' };
  text = text.replace(/^\$\s+/, '');
  const w = shellWords(text);
  if (w.error) return { notes, error: w.error };
  let words = w.words;
  // A prompt or sudo in front of curl.
  while (words.length && /^(sudo|time|command|exec|env)$/.test(words[0])) words = words.slice(1);
  if (!words.length) return { notes };
  if (!/(^|[\\/])curl(\.exe)?$/i.test(words[0])) {
    return { notes, error: /^https?:\/\//i.test(words[0]) ? 'Start the command with curl, for example: curl https://example.com' : `This does not start with curl. It starts with "${words[0].slice(0, 40)}".` };
  }
  if (w.stopped) notes.push({ tone: 'info', title: `Read up to ${w.stopped}`, text: 'Only the curl command itself is converted.' });
  if (w.vars.length) notes.push({ tone: 'info', title: `Kept ${[...new Set(w.vars)].slice(0, 4).join(', ')} as written`, text: 'Shell variables are not filled in: put the real values in the code.' });
  if (w.looseAmp) notes.push({ tone: 'warning', title: 'The URL has an & outside quotes', text: 'A shell would cut the command there. It is read as part of the URL here; put the URL in quotes when you run it.' });

  let method: string | undefined;
  const urls: string[] = [];
  const headers: [string, string][] = [];
  const data: string[] = [];
  let json = false;
  const parts: Part[] = [];
  let auth: Req['auth'];
  let get = false, head = false, follow = false, insecure = false, compressed = false;
  let timeout: number | undefined;
  const ignored: string[] = [];
  const unsupported: string[] = [];
  const query: string[] = [];
  let upload: string | undefined;
  let fileData = false;
  let authScheme: string | undefined;

  const take = (name: string, value: string, shown: string) => {
    switch (name) {
      case 'request': method = value; break;
      case 'header': {
        if (value.startsWith('@')) { unsupported.push(`${shown} @file (headers read from a file)`); break; }
        const colon = value.indexOf(':');
        const semi = value.indexOf(';');
        if (colon < 0 && semi > 0 && value.trim().endsWith(';')) { headers.push([value.trim().slice(0, -1).trim(), '']); break; }
        if (colon <= 0) { notes.push({ tone: 'warning', title: `Skipped the header "${value.slice(0, 40)}"`, text: 'A header needs a name, a colon and a value.' }); break; }
        const k = value.slice(0, colon).trim(), v = value.slice(colon + 1).trim();
        // "Name:" with nothing after it tells curl to drop a header it would add itself.
        if (!v) break;
        headers.push([k, v]);
        break;
      }
      case 'data': case 'data-ascii': case 'data-binary': case 'json':
        if (value.startsWith('@')) fileData = true;
        if (name === 'json') json = true;
        data.push(value);
        break;
      case 'data-raw': data.push(value); break;
      case 'data-urlencode': {
        const u = urlencodeArg(value);
        if (u.file) fileData = true;
        data.push(u.text);
        break;
      }
      case 'form': case 'form-string': {
        const eq = value.indexOf('=');
        if (eq <= 0) { notes.push({ tone: 'warning', title: `Skipped the form field "${value.slice(0, 40)}"`, text: 'A form field is written name=value.' }); break; }
        const pname = value.slice(0, eq);
        let v = value.slice(eq + 1);
        if (name === 'form-string') { parts.push({ name: pname, value: v, file: false }); break; }
        let type: string | undefined, filename: string | undefined;
        // ;type= and ;filename= after the value set the part's type and file name.
        // A quoted value may hold ; and escaped quotes: filename="a \"b\"; c".
        v = v.replace(/;(type|filename)=("(?:[^"\\]|\\.)*"|[^;]*)/g, (_m, k: string, val: string) => {
          const x = val.startsWith('"') ? val.slice(1, -1).replace(/\\(.)/g, '$1') : val;
          if (k === 'type') type = x; else filename = x;
          return '';
        });
        // A file path may be in double quotes: -F 'doc=@"my file.pdf"'.
        const path = (x: string) => (/^"(?:[^"\\]|\\.)*"$/.test(x) ? x.slice(1, -1).replace(/\\(.)/g, '$1') : x);
        if (v.startsWith('@')) parts.push({ name: pname, value: path(v.slice(1)), file: true, type, filename });
        else if (v.startsWith('<')) { parts.push({ name: pname, value: path(v.slice(1)), file: true, type, filename }); notes.push({ tone: 'info', title: `${pname}=<file is sent as a file`, text: 'curl would send the file\'s text as a plain field.' }); }
        else parts.push({ name: pname, value: v, file: false, type });
        break;
      }
      case 'user': {
        const colon = value.indexOf(':');
        auth = { kind: 'basic', user: colon < 0 ? value : value.slice(0, colon), pass: colon < 0 ? '' : value.slice(colon + 1) };
        if (colon < 0) notes.push({ tone: 'info', title: 'No password in -u', text: 'curl would ask for it. The code sends an empty password: add the real one.' });
        break;
      }
      case 'oauth2-bearer': auth = { kind: 'bearer', token: value }; break;
      case 'cookie':
        if (value.includes('=')) headers.push(['Cookie', value]);
        else unsupported.push(`${shown} ${value} (cookies read from a file)`);
        break;
      case 'user-agent': headers.push(['User-Agent', value]); break;
      case 'referer': headers.push(['Referer', value.replace(/;auto$/, '')]); break;
      case 'range': headers.push(['Range', `bytes=${value}`]); break;
      case 'max-time': { const n = Number(value); if (Number.isFinite(n) && n > 0) timeout = n; break; }
      case 'url': urls.push(value); break;
      case 'url-query': {
        // A leading + means "already encoded".
        if (value.startsWith('+')) { query.push(value.slice(1)); break; }
        const u = urlencodeArg(value);
        if (u.file) fileData = true;
        query.push(u.text);
        break;
      }
      case 'upload-file': upload = value; break;
      default:
        if (DISPLAY_ONLY.has(name)) ignored.push(shown);
        else unsupported.push(shown);
    }
  };
  const flag = (name: string, shown: string) => {
    switch (name) {
      case 'get': get = true; break;
      case 'head': head = true; break;
      case 'location': case 'location-trusted': follow = true; break;
      case 'insecure': insecure = true; break;
      case 'compressed': compressed = true; break;
      // The URL is read as written here, so curl's [ ] and { } patterns never apply.
      case 'globoff': break;
      case 'basic': authScheme = undefined; break;
      case 'digest': case 'ntlm': case 'negotiate': case 'anyauth': authScheme = shown; break;
      default:
        if (DISPLAY_ONLY.has(name) || name.startsWith('no-')) ignored.push(shown);
        else unsupported.push(shown);
    }
  };

  let rest = false;
  for (let i = 1; i < words.length; i++) {
    const a = words[i];
    if (rest || !a.startsWith('-') || a === '-') { urls.push(a); continue; }
    if (a === '--') { rest = true; continue; }
    if (a.startsWith('--')) {
      let name = a.slice(2), value: string | undefined;
      const eq = name.indexOf('=');
      if (eq > 0 && LONG_VALUE.has(name.slice(0, eq))) { value = name.slice(eq + 1); name = name.slice(0, eq); }
      if (LONG_VALUE.has(name)) {
        if (value === undefined) { value = words[++i]; if (value === undefined) { notes.push({ tone: 'warning', title: `${a} has no value`, text: 'It was skipped.' }); break; } }
        take(name, value, `--${name}`);
      } else flag(name, a);
      continue;
    }
    // A cluster of short options: -sSL, -XPOST, -H'Accept: x'.
    for (let j = 1; j < a.length; j++) {
      const c = a[j];
      const name = SHORT_LONG[c];
      if (!name) { unsupported.push(shortName(c)); continue; }
      if (SHORT_VALUE.has(c)) {
        let value = a.slice(j + 1);
        if (!value) { value = words[++i]; if (value === undefined) { notes.push({ tone: 'warning', title: `-${c} has no value`, text: 'It was skipped.' }); break; } }
        take(name, value, shortName(c));
        break;
      }
      flag(name, shortName(c));
    }
  }

  if (!urls.length) return { notes, error: 'No URL found. Add one after curl, for example: curl https://example.com' };
  if (urls.length > 1) notes.push({ tone: 'info', title: `Used the first of ${urls.length} URLs`, text: `${urls.slice(1, 3).join(', ')}${urls.length > 3 ? ' and more' : ''} ${urls.length === 2 ? 'was' : 'were'} left out.` });
  let url = urls[0];
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) {
    url = `http://${url}`;
    notes.push({ tone: 'info', title: 'Added http:// to the URL', text: 'curl assumes http:// when a URL has no scheme.' });
  }
  if (query.length) url += (url.includes('?') ? '&' : '?') + query.join('&');

  if (parts.length && data.length) return { notes, error: 'This command uses both -F and -d. curl refuses that too: a request has one kind of body.' };
  if (fileData) notes.push({ tone: 'warning', title: 'Data from a file is not read', text: 'A value starting with @ names a file on your computer, which this page cannot see. Replace it with the file\'s contents.' });
  if (upload) unsupported.push(`-T ${upload} (upload a file)`);
  if (authScheme && auth) notes.push({ tone: 'warning', title: `${authScheme} is not converted`, text: 'The code uses Basic authentication with the same user name and password.' });

  // The body, as curl would send it.
  let body: Body = { kind: 'none' };
  const joined = json ? data.join('') : data.join('&');
  if (get && data.length) {
    url += (url.includes('?') ? '&' : '?') + joined;
  } else if (parts.length) {
    body = { kind: 'multipart', parts };
  } else if (data.length) {
    if (json) {
      if (!findHeader(headers, 'content-type')) headers.push(['Content-Type', 'application/json']);
      if (!findHeader(headers, 'accept')) headers.push(['Accept', 'application/json']);
    }
    const type = findHeader(headers, 'content-type')?.[1] ?? '';
    if (/[/+]json\b/i.test(type)) body = { kind: 'json', text: joined };
    else if (!type || /x-www-form-urlencoded/i.test(type)) {
      const pairs = formPairs(joined);
      if (pairs) {
        body = { kind: 'form', pairs };
        // The form type is set by every library from the pairs; an explicit header would only repeat it.
        const at = headers.findIndex(([k]) => k.toLowerCase() === 'content-type');
        if (at >= 0) headers.splice(at, 1);
      } else {
        body = { kind: 'text', text: joined };
        if (!type) {
          headers.push(['Content-Type', 'application/x-www-form-urlencoded']);
          if (/^\s*[[{]/.test(joined)) notes.push({ tone: 'warning', title: 'JSON sent as a form', text: 'The data looks like JSON, but there is no Content-Type header, so curl labels it as a form. Add -H \'Content-Type: application/json\' if the server expects JSON.' });
        }
      }
    } else body = { kind: 'text', text: joined };
  }

  method = method?.toUpperCase() ?? (head ? 'HEAD' : body.kind !== 'none' ? 'POST' : upload ? 'PUT' : 'GET');
  if ((method === 'GET' || method === 'HEAD') && body.kind !== 'none') {
    notes.push({ tone: 'warning', title: `A ${method} request with a body`, text: 'fetch refuses this and many servers ignore the body. Use -G to send the data in the URL instead.' });
  }
  if (ignored.length) notes.push({ tone: 'info', title: `Left out ${[...new Set(ignored)].join(', ')}`, text: 'These only change what curl prints or saves, not the request.' });
  if (unsupported.length) notes.push({ tone: 'warning', title: `Not converted: ${[...new Set(unsupported)].slice(0, 6).join(', ')}${unsupported.length > 6 ? '…' : ''}`, text: 'These change the request in ways the code does not copy. Add them by hand if you need them.' });
  return { req: { method, url, headers, body, auth, follow, insecure, compressed, timeout }, notes };
}

/**
 * What curl sends for --data-urlencode and --url-query: "name=content" encodes the content only, "=content"
 * and "content" encode all of it, and "name@file" reads a file (kept as written). Like curl, the first "="
 * wins over an earlier "@", and spaces become "+".
 */
export function urlencodeArg(value: string): { text: string; file: boolean } {
  let at = value.indexOf('=');
  if (at < 0) at = value.indexOf('@');
  if (at >= 0 && value[at] === '@') return { text: value, file: true };
  if (at < 0) return { text: encodeForm(value), file: false };
  return { text: `${value.slice(0, at)}${at > 0 ? '=' : ''}${encodeForm(value.slice(at + 1))}`, file: false };
}

/** Reads form data (a=1&b=2) into pairs, or null when it is not form data (JSON, plain text, broken % codes). */
export function formPairs(s: string): [string, string][] | null {
  if (!s || /^\s*[[{"<]/.test(s)) return null;
  const pairs: [string, string][] = [];
  for (const piece of s.split('&')) {
    if (!piece) continue;
    const eq = piece.indexOf('=');
    if (eq <= 0) return null;
    const k = decodeForm(piece.slice(0, eq)), v = decodeForm(piece.slice(eq + 1));
    if (k === null || v === null || /[\n\r]/.test(piece)) return null;
    pairs.push([k, v]);
  }
  return pairs.length ? pairs : null;
}
