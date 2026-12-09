// Batch dev-http-git: quoting and encodings against standard values, the shell and curl readers, the code
// generators, the URL tools, the git helpers against git's own rules, and every engine end to end.
import { runInNewContext, Script } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { defaultOptions, withoutSecrets, type Options } from '@/engines/kit';
import type { TextResult } from '@/engines/text';
import { TEXT_ENGINES, formRequest, readFormLines, readHeaderLines } from '@/engines/more/dev-http-git';
import {
  append, base64Utf8, decodeForm, encodeForm, encodeRfc3986, goq, goRaw, jsLiteral, jsonText, jsq, literalProblem, mergeNotes, phpq, pyLiteral, pyq, readJson, shq, shqLine,
  toAxios, toCurl, toFetch, toGo, toHttpie, toNodeHttp, toPhp, toPython, type JNode, type Req,
} from '@/engines/more/lib/dev-http-git';
import { formPairs, parseCurl, shellWords, urlencodeArg } from '@/engines/more/lib/dev-http-git-curl';
import { buildQuery, cleanLinks, cleanUrl, isTracking, readQuery, tidyParams, TRACKING } from '@/engines/more/lib/dev-http-git-url';
import { GIT_COMMANDS, GIT_TOPICS, HEADERS, isRisky, matches, STATUS_CODES } from '@/engines/more/lib/dev-http-git-refs';
import { branchName, buildCommit, buildGitignore, foldAccents, issueFooters, refProblems, TEMPLATES, wrapLine, type CommitInput } from '@/engines/more/lib/dev-http-git-git';

function run(slug: string, input = '', opts: Options = {}): TextResult {
  const engine = TEXT_ENGINES[slug]();
  return engine.run(input, { ...defaultOptions(engine), ...opts }) as TextResult;
}
const row = (r: TextResult, label: string) => r.rows?.find(([k]) => k === label)?.[1];
const stat = (r: TextResult, label: string) => r.stats?.find(([k]) => k === label)?.[1];
const req = (over: Partial<Req> = {}): Req => ({ method: 'GET', url: 'https://api.example.com/v1/users', headers: [], body: { kind: 'none' }, ...over });
/** Compiles generated JavaScript without running it (imports dropped; wrapped so top-level await is allowed). */
const compiles = (code: string) => new Script(`(async () => {\n${code.replace(/^import .*$/gm, '')}\n})`);
const node = (s: string) => { const j = readJson(s); if (!j.ok) throw new Error(j.reason); return j.node as JNode; };

// Awkward strings every quoting function must survive.
const NASTY = ['', 'plain', 'two words', "it's", 'say "hi"', 'back\\slash', 'line\nbreak', 'tab\there', 'dollar $HOME `cmd` $(x)', '!history', '*glob?', 'emoji 😀 and Zoë', 'ctrl\x01char', "''", '\\', '-starts-with-dash'];

describe('quoting', () => {
  it('quotes POSIX shell words only when needed, and round-trips through the shell reader', () => {
    expect(shq('https://example.com/a')).toBe('https://example.com/a');
    expect(shq('a b')).toBe("'a b'");
    expect(shq("it's")).toBe("'it'\\''s'");
    expect(shq('')).toBe("''");
    expect(shq('$HOME')).toBe("'$HOME'");
    for (const s of NASTY) {
      expect(shellWords(`curl ${shq(s)}`).words, s).toEqual(['curl', s]);
      expect(shellWords(`curl ${shqLine(s)}`).words, s).toEqual(['curl', s]);
    }
  });
  it("keeps one-line commands on one line with $'…'", () => {
    expect(shqLine('a\nb')).toBe("$'a\\nb'");
    expect(shqLine("it's\nok")).toBe("$'it\\'s\\nok'");
    expect(shqLine("it's\tok")).toBe("'it'\\''s\tok'");
    expect(shqLine('\x01')).toBe("$'\\x01'");
    expect(shqLine('no breaks')).toBe("'no breaks'");
  });
  it('writes string literals that each language reads back exactly', () => {
    expect(jsq("it's \\ \n  ")).toBe("'it\\'s \\\\ \\n \\u2028'");
    for (const s of NASTY) expect(runInNewContext(jsq(s)), s).toBe(s);
    expect(pyq("it's\n")).toBe("'it\\'s\\n'");
    expect(pyq('\x01')).toBe("'\\x01'");
    expect(goq('say "hi"\n')).toBe('"say \\"hi\\"\\n"');
    expect(goRaw('{"a":1}')).toBe('`{"a":1}`');
    expect(goRaw('has `tick`')).toBe('"has `tick`"');
    expect(phpq("it's \\n")).toBe("'it\\'s \\\\n'");
    // Go and JSON share their escapes, so a Go "…" string reads back as JSON.
    for (const s of NASTY) expect(JSON.parse(goq(s).replace(/\\x([0-9a-f]{2})/g, '\\u00$1')), s).toBe(s);
  });
});

describe('encodings', () => {
  it('percent-encodes as RFC 3986 and form encoding say', () => {
    expect(encodeRfc3986("hello world!*'()~-._")).toBe('hello%20world%21%2A%27%28%29~-._');
    expect(encodeRfc3986('Zoë & 😀')).toBe('Zo%C3%AB%20%26%20%F0%9F%98%80');
    expect(encodeForm('a b+c')).toBe('a+b%2Bc');
    expect(encodeForm('a b+c', false)).toBe('a%20b%2Bc');
    expect(decodeForm('a+b%2Bc')).toBe('a b+c');
    expect(decodeForm('a+b', false)).toBe('a+b');
    expect(decodeForm('100%')).toBeNull();
  });
  it('encodes Base64 like RFC 4648 and RFC 7617, including UTF-8', () => {
    const vectors: [string, string][] = [['', ''], ['f', 'Zg=='], ['fo', 'Zm8='], ['foo', 'Zm9v'], ['foob', 'Zm9vYg=='], ['fooba', 'Zm9vYmE='], ['foobar', 'Zm9vYmFy']];
    for (const [plain, b64] of vectors) expect(base64Utf8(plain)).toBe(b64);
    expect(base64Utf8('Aladdin:open sesame')).toBe('QWxhZGRpbjpvcGVuIHNlc2FtZQ==');
    expect(base64Utf8('Zoë')).toBe('Wm/Dqw==');
    expect(base64Utf8('x'.repeat(100_000)).length).toBe(133_336);
  });
});

describe('reading JSON', () => {
  it('keeps numbers exactly as written', () => {
    expect(jsonText(node('{"id": 12345678901234567890, "f": 1.50, "e": -1E+3}'))).toBe('{"id":12345678901234567890,"f":1.50,"e":-1E+3}');
  });
  it('matches JSON.parse on ordinary documents', () => {
    for (const s of ['{}', '[]', '"x"', '0', 'true', 'null', '{"a":[1,{"b":null}],"c":"Zoë 😀","d":"\\u00e9\\n"}', '  [ 1 , 2 ]  ']) {
      expect(JSON.parse(jsonText(node(s))), s).toEqual(JSON.parse(s));
    }
  });
  it('says where and why invalid JSON fails', () => {
    expect(readJson('{\n  "a": 1,\n}')).toMatchObject({ ok: false, line: 3, col: 1, reason: 'Trailing comma before "}"' });
    expect(readJson("{'a': 1}")).toMatchObject({ ok: false, line: 1, col: 2 });
    expect(readJson('[1, 2')).toMatchObject({ ok: false, reason: 'The JSON ends before "]"' });
    expect(readJson('"abc')).toMatchObject({ ok: false, reason: 'This string is never closed' });
    expect(readJson('01')).toMatchObject({ ok: false });
    expect(readJson('{"a":1} x')).toMatchObject({ ok: false, reason: 'Unexpected text after the JSON value' });
    expect(readJson('"\\x"')).toMatchObject({ ok: false });
    expect(readJson('')).toMatchObject({ ok: false, reason: 'The JSON ends too early' });
    expect(readJson('['.repeat(5000) + ']'.repeat(5000))).toMatchObject({ ok: false, reason: 'The JSON is nested too deeply' });
  });
  it('writes JavaScript and Python literals', () => {
    const n = node('{"name":"Ada","is-admin":true,"tags":["x"],"none":null,"n":1e3}');
    expect(jsLiteral(n)).toBe("{\n  name: 'Ada',\n  'is-admin': true,\n  tags: [\n    'x',\n  ],\n  none: null,\n  n: 1e3,\n}");
    expect(pyLiteral(n)).toBe("{\n    'name': 'Ada',\n    'is-admin': True,\n    'tags': [\n        'x',\n    ],\n    'none': None,\n    'n': 1e3,\n}");
    expect(JSON.parse(JSON.stringify(runInNewContext(`(${jsLiteral(n)})`)))).toEqual({ name: 'Ada', 'is-admin': true, tags: ['x'], none: null, n: 1000 });
  });
});

describe('notes', () => {
  it('merges several notes into one message with the most serious tone', () => {
    expect(mergeNotes([])).toBeUndefined();
    expect(mergeNotes([{ tone: 'info', title: 'One', text: 'A sentence.' }])).toEqual({ tone: 'info', title: 'One', text: 'A sentence.' });
    expect(mergeNotes([{ tone: 'info', title: 'One', text: 'First.' }, { tone: 'warning', title: 'Two' }])).toEqual({ tone: 'warning', title: '2 things to check', text: 'One. First. Two.' });
  });
});

const JSON_BODY = '{\n  "name": "Ada Lovelace",\n  "role": "admin"\n}';
const post = req({ method: 'POST', headers: [['Accept', 'application/json']], body: { kind: 'json', text: JSON_BODY } });

describe('curl commands', () => {
  it('writes the default request across lines, with the JSON kept as typed', () => {
    expect(toCurl({ ...post, follow: true }, { multiline: true }).code).toBe([
      'curl https://api.example.com/v1/users \\',
      "  -H 'Accept: application/json' \\",
      "  -H 'Content-Type: application/json' \\",
      `  --data-raw '${JSON_BODY}' \\`,
      '  -L',
    ].join('\n'));
  });
  it('writes one line with compact JSON, and the right method flags', () => {
    expect(toCurl(post, { multiline: false }).code).toBe(`curl https://api.example.com/v1/users -H 'Accept: application/json' -H 'Content-Type: application/json' --data-raw '{"name":"Ada Lovelace","role":"admin"}'`);
    expect(toCurl(req(), { multiline: false }).code).toBe('curl https://api.example.com/v1/users');
    expect(toCurl(req({ method: 'HEAD' }), { multiline: false }).code).toBe('curl -I https://api.example.com/v1/users');
    expect(toCurl(req({ method: 'DELETE' }), { multiline: false }).code).toBe('curl -X DELETE https://api.example.com/v1/users');
    expect(toCurl(req({ method: 'PUT', body: { kind: 'text', text: 'a\nb' } }), { multiline: false }).code).toBe("curl -X PUT https://api.example.com/v1/users -H 'Content-Type: text/plain' --data-raw $'a\\nb'");
  });
  it('encodes form names itself and leaves values to --data-urlencode', () => {
    expect(toCurl(req({ method: 'POST', body: { kind: 'form', pairs: [['first name', "O'Brien & co"]] } }), { multiline: false }).code)
      .toBe("curl https://api.example.com/v1/users --data-urlencode 'first+name=O'\\''Brien & co'");
  });
  it('sends empty headers and file names the way curl reads them', () => {
    expect(toCurl(req({ headers: [['X-Empty', '']] }), { multiline: false }).code).toBe("curl https://api.example.com/v1/users -H 'X-Empty;'");
    const parts = [{ name: 'a', value: 'up.txt', file: true, filename: 'other.txt' }, { name: 'b', value: 'x.bin', file: true, type: 'application/octet-stream', filename: 'my "best"; file.bin' }];
    const code = toCurl(req({ method: 'POST', body: { kind: 'multipart', parts } }), { multiline: false }).code;
    expect(code).toBe(`curl https://api.example.com/v1/users -F 'a=@up.txt;filename=other.txt' -F 'b=@x.bin;type=application/octet-stream;filename="my \\"best\\"; file.bin"'`);
    expect(parseCurl(code).req!.body).toEqual({ kind: 'multipart', parts: parts.map((p) => ({ type: undefined, ...p })) });
  });
  it('adds auth, options and a note when the password is missing', () => {
    const g = toCurl(req({ auth: { kind: 'basic', user: 'ada', pass: '' }, insecure: true, compressed: true, timeout: 30 }), { multiline: false, include: true, fail: true, silent: true });
    expect(g.code).toBe('curl https://api.example.com/v1/users -u ada -k --compressed -i --fail-with-body -sS --max-time 30');
    expect(g.notes[0].title).toBe('No password given');
    expect(toCurl(req({ auth: { kind: 'bearer', token: 'abc' } }), { multiline: false }).code).toBe("curl https://api.example.com/v1/users -H 'Authorization: Bearer abc'");
  });
  it('reads back what it writes', () => {
    const r = req({ method: 'PATCH', url: "https://x.test/a?q=it's here", headers: [['X-Note', 'say "hi" $HOME']], body: { kind: 'json', text: '{"a":"b\'c","n":[1,2]}' }, auth: { kind: 'basic', user: 'ada', pass: "p'w d" }, follow: true, insecure: true, timeout: 5 });
    for (const multiline of [true, false]) {
      const back = parseCurl(toCurl(r, { multiline }).code);
      expect(back.error).toBeUndefined();
      expect(back.req).toMatchObject({ method: 'PATCH', url: r.url, auth: r.auth, follow: true, insecure: true, timeout: 5, body: { kind: 'json' } });
      expect(back.req!.headers).toEqual([['X-Note', 'say "hi" $HOME'], ['Content-Type', 'application/json']]);
      expect(JSON.parse((back.req!.body as { text: string }).text)).toEqual({ a: "b'c", n: [1, 2] });
    }
    const form = parseCurl(toCurl(req({ method: 'POST', body: { kind: 'form', pairs: [['a b', 'c&d=e'], ['x', 'Zoë']] } }), { multiline: true }).code);
    expect(form.req!.body).toEqual({ kind: 'form', pairs: [['a b', 'c&d=e'], ['x', 'Zoë']] });
  });
});

describe('the shell reader', () => {
  it('handles quotes, escapes and line continuations as bash does', () => {
    expect(shellWords(`curl 'a b' "c \\"d\\" \\$e \\x" f\\ g`).words).toEqual(['curl', 'a b', 'c "d" $e \\x', 'f g']);
    expect(shellWords("curl $'tab\\there\\n\\x41\\u00e9\\'q\\\\' end").words).toEqual(['curl', "tab\there\nAé'q\\", 'end']);
    expect(shellWords('curl one \\\n  two \\\r\n  three').words).toEqual(['curl', 'one', 'two', 'three']);
    expect(shellWords('curl a # a comment\n').words).toEqual(['curl', 'a']);
    expect(shellWords('curl a#not-a-comment').words).toEqual(['curl', 'a#not-a-comment']);
    expect(shellWords('curl a "b"\'c\'d').words).toEqual(['curl', 'a', 'bcd']);
    expect(shellWords('curl ""').words).toEqual(['curl', '']);
  });
  it('stops at pipes and second commands, and keeps variables as written', () => {
    expect(shellWords('curl a | jq .')).toMatchObject({ words: ['curl', 'a'], stopped: '"|"' });
    expect(shellWords('curl a && echo done')).toMatchObject({ words: ['curl', 'a'], stopped: '"&&"' });
    expect(shellWords('curl a > out.txt')).toMatchObject({ words: ['curl', 'a'], stopped: '">"' });
    expect(shellWords('curl "$URL" ${X} $(date)')).toMatchObject({ words: ['curl', '$URL', '${X}', '$(date)'], vars: ['$URL', '${X}', '$(date)'] });
    expect(shellWords('curl x?a=1&b=2')).toMatchObject({ words: ['curl', 'x?a=1&b=2'], looseAmp: true });
  });
  it('reports quotes that never close', () => {
    expect(shellWords("curl 'a").error).toBe('A single quote is never closed.');
    expect(shellWords('curl "a').error).toBe('A double quote is never closed.');
    expect(shellWords("curl $'a").error).toBe("A $'…' string is never closed.");
  });
});

describe('reading curl commands', () => {
  it('reads the options that shape a request', () => {
    const p = parseCurl("$ curl -sSfL -XPOST https://x.test/f -H'X-A: 1' -d 'a=1&b=hello%20world' -d c=3 -u bob:pw -k -m 5 --compressed -A 'Bot/1.0' -e https://ref.test -b 'sid=1' -r 0-99");
    expect(p.error).toBeUndefined();
    expect(p.req).toEqual({
      method: 'POST', url: 'https://x.test/f', follow: true, insecure: true, compressed: true, timeout: 5,
      headers: [['X-A', '1'], ['User-Agent', 'Bot/1.0'], ['Referer', 'https://ref.test'], ['Cookie', 'sid=1'], ['Range', 'bytes=0-99']],
      body: { kind: 'form', pairs: [['a', '1'], ['b', 'hello world'], ['c', '3']] },
      auth: { kind: 'basic', user: 'bob', pass: 'pw' },
    });
    expect(p.notes.map((n) => n.title)).toEqual(['Left out -s, -S, -f']);
  });
  it('treats JSON, --json, -G, -I, -F and --data-urlencode as curl does', () => {
    expect(parseCurl(`curl --json '{"a":1}' https://x.test`).req).toMatchObject({ method: 'POST', headers: [['Content-Type', 'application/json'], ['Accept', 'application/json']], body: { kind: 'json', text: '{"a":1}' } });
    expect(parseCurl('curl -G -d q=1 -d r=2 https://x.test/s?x=0').req).toMatchObject({ method: 'GET', url: 'https://x.test/s?x=0&q=1&r=2', body: { kind: 'none' } });
    expect(parseCurl('curl -I https://x.test').req!.method).toBe('HEAD');
    expect(parseCurl("curl -F 'name=Ada' -F 'photo=@me.jpg;type=image/jpeg' --form-string 'raw=@x' https://x.test").req!.body).toEqual({ kind: 'multipart', parts: [
      { name: 'name', value: 'Ada', file: false, type: undefined },
      { name: 'photo', value: 'me.jpg', file: true, type: 'image/jpeg', filename: undefined },
      { name: 'raw', value: '@x', file: false },
    ] });
    // Values encoded as curl 8 does: spaces as +, everything but letters, digits and - . _ ~ as %XX.
    expect(parseCurl("curl --data-urlencode 'q=hello world' --data-urlencode '=a&b' --data-urlencode 'c d' https://x.test").req!.body)
      .toEqual({ kind: 'text', text: 'q=hello+world&a%26b&c+d' });
    expect(urlencodeArg('user@example.com=x y*')).toEqual({ text: 'user@example.com=x+y%2A', file: false });
    expect(urlencodeArg('name@data.txt')).toEqual({ text: 'name@data.txt', file: true });
    expect(urlencodeArg('Zoë ~ok')).toEqual({ text: 'Zo%C3%AB+~ok', file: false });
    expect(parseCurl("curl https://x.test/s --url-query 'q=a b&c' --url-query '+raw=a+b'").req!.url).toBe('https://x.test/s?q=a+b%26c&raw=a+b');
    const j = parseCurl(`curl -X POST https://x.test -d '{"a":1}'`);
    expect(j.req!.headers).toEqual([['Content-Type', 'application/x-www-form-urlencoded']]);
    expect(j.notes[0].title).toBe('JSON sent as a form');
  });
  it('explains what it cannot do', () => {
    expect(parseCurl('').req).toBeUndefined();
    expect(parseCurl('wget https://x.test').error).toBe('This does not start with curl. It starts with "wget".');
    expect(parseCurl('curl ^"https://x.test^"').error).toMatch(/Windows cmd/);
    expect(parseCurl('curl -s').error).toMatch(/No URL found/);
    expect(parseCurl("curl -F 'a=b' -d 'c=d' https://x.test").error).toMatch(/both -F and -d/);
    expect(parseCurl('curl example.com').req!.url).toBe('http://example.com');
    expect(parseCurl('curl -d @data.json https://x.test').notes.map((n) => n.title)).toContain('Data from a file is not read');
    expect(parseCurl('curl --proxy http://p:8080 https://x.test --retry 3 -o out.json').notes.map((n) => n.title)).toEqual(['Left out --retry, -o', 'Not converted: --proxy']);
    expect(parseCurl('curl -X GET -d a=1 https://x.test').notes.map((n) => n.title)).toContain('A GET request with a body');
    expect(parseCurl("curl -H 'Remove:' -H 'X-Empty;' https://x.test").req!.headers).toEqual([['X-Empty', '']]);
    expect(parseCurl('curl https://a.test https://b.test').notes[0]).toMatchObject({ title: 'Used the first of 2 URLs', text: 'https://b.test was left out.' });
  });
  it('reads a command copied from Chrome, with $\'…\' quoting', () => {
    const p = parseCurl(`curl 'https://api.example.com/graphql' \\\n  -H 'accept: */*' \\\n  -H 'content-type: application/json' \\\n  --data-raw $'{"q":"it\\'s 😀"}'`);
    expect(p.req).toMatchObject({ method: 'POST', body: { kind: 'json', text: '{"q":"it\'s 😀"}' } });
  });
  it('reads form data, and refuses what is not form data', () => {
    expect(formPairs('a=1&b=x+y&c=%C3%A9')).toEqual([['a', '1'], ['b', 'x y'], ['c', 'é']]);
    expect(formPairs('{"a":1}')).toBeNull();
    expect(formPairs('just text')).toBeNull();
    expect(formPairs('a=%E0%A4%A')).toBeNull();
  });
});

describe('code generators', () => {
  const full = req({ method: 'POST', url: 'https://x.test/u?a=1', headers: [['Accept', 'application/json'], ['Content-Length', '99']], body: { kind: 'json', text: '{"name":"Ada","n":12345678901234567890}' }, auth: { kind: 'basic', user: 'ada', pass: 'pw' }, timeout: 5, insecure: true });

  it('writes fetch code that runs as JavaScript and checks the status', () => {
    const top = toFetch(post, { style: 'await', read: 'json' }).code;
    expect(top).toContain("body: JSON.stringify({\n      name: 'Ada Lovelace',\n      role: 'admin',\n    }),");
    expect(top).toContain('if (!response.ok) {');
    expect(top).toContain('const data = response.status === 204 ? null : await response.json();');
    const fn = toFetch(full, { style: 'function', read: 'text', credentials: true });
    expect(fn.code).toContain("'Authorization': 'Basic ' + btoa('ada:pw'),");
    // JavaScript would round 12345678901234567890, so the JSON goes as the text that was typed.
    expect(fn.code).toContain(`body: '{"name":"Ada","n":12345678901234567890}',`);
    expect(fn.code).toContain('signal: AbortSignal.timeout(5000),');
    expect(fn.code).toContain("credentials: 'include',");
    expect(fn.code).not.toContain('Content-Length');
    expect(fn.notes.map((n) => n.title)).toEqual(['The JSON is sent as text', 'Certificate checks stay on']);
    // The code parses: wrap it so top-level await is allowed.
    for (const code of [top, fn.code]) expect(() => compiles(code)).not.toThrow();
    expect(toFetch(req({ auth: { kind: 'basic', user: 'zoë', pass: 'π' } }), { style: 'await', read: 'json' }).code).toContain(`'Authorization': '${'Basic ' + base64Utf8('zoë:π')}', // encoded here`);
    expect(toFetch(req({ headers: [['Cookie', 'a=1'], ['X-A', '1']] }), { style: 'await', read: 'json' }).notes[0].title).toBe('Browsers ignore Cookie');
  });
  it('writes Axios code in both module styles and call styles', () => {
    const esm = toAxios(post, { module: 'esm', call: 'method' }).code;
    expect(esm.startsWith("import axios from 'axios';\n\ntry {\n  const response = await axios.post('https://api.example.com/v1/users', {\n    name: 'Ada Lovelace',")).toBe(true);
    expect(esm).toContain('axios.isAxiosError(error) && error.response');
    const cjs = toAxios(full, { module: 'cjs', call: 'config' }).code;
    expect(cjs).toContain("const axios = require('axios');");
    expect(cjs).toContain("const https = require('node:https');");
    expect(cjs).toContain("method: 'post',");
    expect(cjs).toContain("auth: { username: 'ada', password: 'pw' },");
    expect(cjs).toContain('timeout: 5000,');
    expect(cjs).toContain('sendRequest();');
    for (const code of [esm, cjs]) expect(() => compiles(code)).not.toThrow();
    expect(toAxios(req({ method: 'GET' }), { module: 'esm', call: 'method' }).code).toContain("axios.get('https://api.example.com/v1/users')");
    // In browsers Axios encodes the user name with btoa(), so other letters are encoded here as UTF-8.
    const utf = toAxios(req({ auth: { kind: 'basic', user: 'zoë', pass: 'π' } }), { module: 'esm', call: 'method' }).code;
    expect(utf).toContain(`'Authorization': 'Basic ${base64Utf8('zoë:π')}', // UTF-8, encoded here`);
    expect(utf).not.toContain('auth: {');
    expect(() => compiles(utf)).not.toThrow();
    expect(toAxios(req({ method: 'DELETE', body: { kind: 'json', text: '{"id":1}' } }), { module: 'esm', call: 'method' }).code).toContain("axios.delete('https://api.example.com/v1/users', {\n    data: {\n      id: 1,\n    },");
  });
  it('writes HTTPie items for JSON fields and raw bodies', () => {
    const j = req({ method: 'POST', body: { kind: 'json', text: '{"name":"Ada L","age":36,"tags":["a"],"a:b":true}' }, auth: { kind: 'bearer', token: 't' }, follow: true });
    expect(toHttpie(j, { multiline: false }).code).toBe("http --follow -A bearer -a t POST https://api.example.com/v1/users 'name=Ada L' age:=36 'tags:=[\"a\"]' 'a\\:b:=true'");
    // Options go before the method, so older argparse versions read them.
    expect(toHttpie(req({ method: 'POST', body: { kind: 'json', text: '[1,2]' } }), { multiline: false }).code).toBe("http --raw '[1,2]' POST https://api.example.com/v1/users Content-Type:application/json");
    expect(toHttpie(req({ method: 'PUT', body: { kind: 'text', text: 'hi' }, follow: true }), { multiline: true }).code)
      .toBe("http --follow \\\n  --raw hi \\\n  PUT https://api.example.com/v1/users \\\n  Content-Type:text/plain");
    expect(toHttpie(req({ method: 'POST', body: { kind: 'form', pairs: [['a', 'b c']] } }), { multiline: false }).code).toBe("http --form POST https://api.example.com/v1/users 'a=b c'");
    expect(toHttpie(req({ headers: [['X-Empty', '']] }), { multiline: false }).code).toBe("http GET https://api.example.com/v1/users 'X-Empty;'");
  });
  it('escapes what HTTPie would read as a separator', () => {
    // A leading = or @ would make == (a query parameter) or =@ (read a file); names escape : = @ ; and, for JSON, [ ].
    const g = toHttpie(req({ method: 'POST', headers: [['X-Eq', '=v']], body: { kind: 'json', text: '{"a":"@b","c=d":"=e","f[0]":1}' } }), { multiline: false });
    expect(g.code).toBe("http POST https://api.example.com/v1/users 'X-Eq:\\=v' 'a=\\@b' 'c\\=d=\\=e' 'f\\[0\\]:=1'");
    expect(g.notes).toEqual([]);
    // A backslash before a separator cannot be written as an item: JSON goes raw, forms get a warning.
    expect(toHttpie(req({ method: 'POST', body: { kind: 'json', text: '{"path":"C:\\\\x\\\\=y"}' } }), { multiline: false }).code).toContain('--raw');
    const form = toHttpie(req({ method: 'POST', body: { kind: 'form', pairs: [['a;b', 'c\\=d']] } }), { multiline: false });
    expect(form.code).toBe("http --form POST https://api.example.com/v1/users 'a\\;b=c\\=d'");
    expect(form.notes[0].title).toBe('Check the backslashes');
  });
  it('writes Python requests code', () => {
    const py = toPython(full).code;
    expect(py).toContain("payload = {\n    'name': 'Ada',\n    'n': 12345678901234567890,\n}");
    expect(py).toContain("response = requests.post(\n    url,\n    headers=headers,\n    json=payload,\n    auth=('ada', 'pw'),\n    timeout=5,\n    verify=False,\n)");
    expect(py).toContain('print(response.json())');
    expect(toPython(req({ method: 'PROPFIND' })).code).toContain("requests.request('PROPFIND', ");
    expect(toPython(req({ method: 'POST', body: { kind: 'form', pairs: [['a', '1'], ['a', '2']] } })).code).toContain("data = [\n    ('a', '1'),\n    ('a', '2'),\n]");
    expect(toPython(req({ method: 'POST', body: { kind: 'text', text: 'Zoë' } })).code).toContain("data=data.encode('utf-8')");
    // requests would encode text credentials as Latin-1; curl sends UTF-8.
    expect(toPython(req({ auth: { kind: 'basic', user: 'zoë', pass: 'π' } })).code).toContain("auth=('zoë'.encode('utf-8'), 'π'.encode('utf-8')),");
  });
  it('writes Go code with sorted imports and its own names for each file', () => {
    const go = toGo(full).code;
    expect(go).toContain('import (\n\t"crypto/tls"\n\t"fmt"\n\t"io"\n\t"log"\n\t"net/http"\n\t"strings"\n\t"time"\n)');
    expect(go).toContain('http.NewRequest(http.MethodPost, "https://x.test/u?a=1", strings.NewReader(`{"name":"Ada","n":12345678901234567890}`))');
    expect(go).toContain('req.SetBasicAuth("ada", "pw")');
    expect(go).toContain('Timeout: 5 * time.Second,');
    expect(go).not.toContain('Content-Length');
    const multi = toGo(req({ method: 'POST', body: { kind: 'multipart', parts: [{ name: 'a', value: '1', file: false }, { name: 'f', value: 'x.jpg', file: true }, { name: 'g', value: 'y.pdf', file: true }] } })).code;
    expect(multi).toContain('file, err := os.Open("x.jpg")');
    expect(multi).toContain('file2, err := os.Open("y.pdf")');
    expect(multi).toContain('part2, err := writer.CreateFormFile("g", filepath.Base("y.pdf"))');
    expect(multi).toContain('req.Header.Set("Content-Type", writer.FormDataContentType())');
    expect(toGo(req({ headers: [['Accept-Encoding', 'gzip']] })).notes[0].title).toBe('Accept-Encoding was left out');
  });
  it('writes PHP cURL code', () => {
    const php = toPhp(full).code;
    expect(php.startsWith('<?php\n\n$ch = curl_init();')).toBe(true);
    expect(php).toContain("CURLOPT_POSTFIELDS => '{\"name\":\"Ada\",\"n\":12345678901234567890}',");
    expect(php).toContain("CURLOPT_USERPWD => 'ada:pw',");
    expect(php).toContain('CURLOPT_SSL_VERIFYPEER => false,');
    expect(php).not.toContain('curl_close');
    expect(toPhp(req({ method: 'HEAD' })).code).toContain('CURLOPT_NOBODY => true,');
    expect(toPhp(req({ headers: [['X-Empty', '']] })).code).toContain("    'X-Empty;',");
    expect(toPhp(req({ method: 'POST', body: { kind: 'form', pairs: [['a', 'b c'], ['a', 'd']] } })).code).toContain("CURLOPT_POSTFIELDS => 'a=b+c&a=d',");
  });
  it('writes Node.js http code, and says when it cannot', () => {
    const js = toNodeHttp(full).code;
    expect(js.startsWith("import https from 'node:https';")).toBe(true);
    expect(js).toContain("'Content-Length': Buffer.byteLength(body),");
    expect(js).toContain("auth: 'ada:pw',");
    expect(js).toContain('rejectUnauthorized: false');
    expect(() => compiles(js)).not.toThrow();
    expect(toNodeHttp(req({ url: 'http://x.test' })).code.startsWith("import http from 'node:http';")).toBe(true);
    const m = toNodeHttp(req({ method: 'POST', body: { kind: 'multipart', parts: [{ name: 'a', value: '1', file: false }] } }));
    expect(m.code).toBe('');
    expect(m.notes[0].title).toBe('Multipart forms are not written for Node.js http');
  });
});

describe('the request form', () => {
  it('reads header lines, also as pasted from curl', () => {
    expect(readHeaderLines("Accept: a\n-H 'X-B: 2'\n\nbad line\n: no name\n# note")).toEqual({ headers: [['Accept', 'a'], ['X-B', '2']], skipped: [4, 5] });
    expect(readFormLines('a=1\nb = two words\nflag')).toEqual([['a', '1'], ['b', 'two words'], ['flag', '']]);
    expect(readFormLines('a=1&b=x+y')).toEqual([['a', '1'], ['b', 'x y']]);
  });
  it('builds a request with notes for anything odd', () => {
    const f = formRequest({ method: 'POST', url: 'example.com', headers: 'Authorization: x', bodyType: 'json', body: '{"a":', auth: 'bearer', token: '' });
    expect(f.req).toMatchObject({ method: 'POST', url: 'example.com', auth: { kind: 'bearer', token: 'YOUR_TOKEN' } });
    expect(f.notes.map((n) => n.title)).toEqual(['Add https:// to the URL', 'The JSON body has an error', 'Add your token', 'Two Authorization headers']);
    expect(f.notes[1].text).toBe('Line 1, column 6: The JSON ends too early. It is sent exactly as written.');
    expect(formRequest({ method: 'GET', url: 'https://x.test', bodyType: 'json', body: '{}' }).req!.body).toEqual({ kind: 'none' });
    expect(formRequest({ url: ' ' }).result!.message!.title).toBe('Enter a URL');
  });
  it('keeps passwords and tokens out of saved settings', () => {
    for (const slug of ['curl-generator', 'fetch-code-generator', 'axios-code-generator', 'httpie-command-generator']) {
      const e = TEXT_ENGINES[slug]();
      const kept = withoutSecrets(e.options, { ...defaultOptions(e), password: 'hunter2', token: 'tok' });
      expect(kept, slug).not.toHaveProperty('password');
      expect(kept, slug).not.toHaveProperty('token');
    }
  });
});

describe('query strings', () => {
  it('tells URLs, query strings and key=value lines apart', () => {
    expect(readQuery('https://x.test/s?q=a+b&t=%26#top')).toEqual({ source: 'url', base: 'https://x.test/s', hash: '#top', params: [['q', 'a b'], ['t', '&']], broken: [] });
    expect(readQuery('x.test/s?a=1')).toMatchObject({ source: 'url', base: 'x.test/s' });
    expect(readQuery('?a=1&flag&b=')).toMatchObject({ source: 'query', params: [['a', '1'], ['flag', null], ['b', '']] });
    expect(readQuery('q=1+1\nname = Ada Lovelace\n# comment\nkey: value\nflag')).toMatchObject({ source: 'lines', params: [['q', '1+1'], ['name', 'Ada Lovelace'], ['key', 'value'], ['flag', null]] });
    expect(readQuery('?a=%E0%A4')).toMatchObject({ broken: ['a=%E0%A4'], params: [['a', '%E0%A4']] });
    expect(readQuery('')).toMatchObject({ params: [] });
  });
  it('encodes, sorts (stably) and drops empty values', () => {
    const p: [string, string | null][] = [['b', '2'], ['a', 'x y'], ['b', '1'], ['e', ''], ['f', null], ['é', '&=?']];
    expect(buildQuery(p, true)).toBe('b=2&a=x+y&b=1&e=&f&%C3%A9=%26%3D%3F');
    expect(buildQuery(p, false)).toBe('b=2&a=x%20y&b=1&e=&f&%C3%A9=%26%3D%3F');
    expect(tidyParams(p, { sort: true, dropEmpty: true })).toEqual([['a', 'x y'], ['b', '2'], ['b', '1'], ['f', null], ['é', '&=?']]);
  });
  it('reads back what it builds', () => {
    const p: [string, string | null][] = [['q', 'running shoes & socks'], ['emoji', '😀'], ['plus', 'a+b'], ['pct', '100%'], ['flag', null]];
    for (const plus of [true, false]) expect(readQuery(`?${buildQuery(p, plus)}`).params).toEqual(p);
  });
  it('builds a full URL or a table from the engine', () => {
    const r = run('query-string-builder', TEXT_ENGINES['query-string-builder']().sample!);
    expect(r.output).toBe('https://shop.example.com/search?q=running+shoes&size=10&color=blue+%26+white&sort=price&page=');
    expect(row(r, 'Query string')).toBe('q=running+shoes&size=10&color=blue+%26+white&sort=price&page=');
    expect(stat(r, 'Parameters')).toBe('5');
    const t = run('query-string-builder', 'https://x.test/?a=1&a=2&b=tab%09here', { mode: 'parse' });
    expect(t.outputName).toBe('parameters.tsv');
    expect(t.output).toBe('#\tKey\tValue\n1\ta\t1\n2\ta\t2\n3\tb\ttab\\there');
    expect(stat(t, 'Different keys')).toBe('2');
    expect(run('query-string-builder', '?a=1&b=', { dropEmpty: true, spaces: 'pct' }).output).toBe('https://shop.example.com/search?a=1');
    expect(run('query-string-builder', '?a=1&b=', { base: '' }).output).toBe('a=1&b=');
  });
});

describe('the URL cleaner', () => {
  const o = { keepUtm: false, all: false, hash: false, extra: [] as string[] };
  it('documents about forty tracking parameters', () => {
    expect(TRACKING.size).toBeGreaterThanOrEqual(40);
    for (const n of ['fbclid', 'gclid', 'msclkid', 'mc_eid', 'igshid', 'si', 'ref', 'ttclid', 'yclid', '_hsenc']) expect(TRACKING.has(n), n).toBe(true);
    expect(isTracking('UTM_Source', o)).toBe(true);
    expect(isTracking('utm_source', { ...o, keepUtm: true })).toBe(false);
    expect(isTracking('id', o)).toBe(false);
    expect(isTracking('session', { ...o, extra: ['session'] })).toBe(true);
  });
  it('removes tracking parameters and leaves the rest exactly as written', () => {
    expect(cleanUrl('https://x.test/p?a=1&utm_source=nl&b=x%20y+z&fbclid=1#frag', o)).toEqual({ url: 'https://x.test/p?a=1&b=x%20y+z#frag', removed: ['utm_source', 'fbclid'] });
    expect(cleanUrl('https://x.test/p?utm_source=nl&gclid=2', o).url).toBe('https://x.test/p');
    expect(cleanUrl('https://x.test/p?a=1&utm_medium=x', { ...o, keepUtm: true }).url).toBe('https://x.test/p?a=1&utm_medium=x');
    expect(cleanUrl('https://x.test/p?a=1&b=2#top', { ...o, all: true, hash: true })).toEqual({ url: 'https://x.test/p', removed: ['a', 'b'] });
    expect(cleanUrl('https://x.test/p', o).url).toBe('https://x.test/p');
  });
  it('finds links inside prose without taking the punctuation after them', () => {
    const r = cleanLinks('See https://x.test/a?utm_source=1. Or (https://y.test/b?fbclid=2&id=3), and www.z.test/?gclid=4!', o);
    expect(r.text).toBe('See https://x.test/a. Or (https://y.test/b?id=3), and www.z.test/!');
    expect([r.links, r.changed]).toEqual([3, 3]);
    expect([...r.removed]).toEqual([['utm_source', 1], ['fbclid', 1], ['gclid', 1]]);
    expect(cleanLinks('https://en.wikipedia.org/wiki/Foo_(bar)?utm_source=x', o).text).toBe('https://en.wikipedia.org/wiki/Foo_(bar)');
    // Links copied from HTML keep their &amp; separators.
    expect(cleanLinks('<a href="https://x.test/p?id=1&amp;utm_source=nl&amp;fbclid=z&amp;b=2">', o).text).toBe('<a href="https://x.test/p?id=1&amp;b=2">');
    expect(cleanLinks('Zoë → https://x.test/café?utm_campaign=été&q=😀 ok', o).text).toBe('Zoë → https://x.test/café?q=😀 ok');
  });
  it('reports what it removed from the engine', () => {
    const r = run('url-cleaner', TEXT_ENGINES['url-cleaner']().sample!);
    expect(r.output).toBe('https://shop.example.com/item/42?color=red\nRead this: https://news.example.org/story?id=7.');
    expect(r.stats).toEqual([['Links', '2'], ['Changed', '2'], ['Parameters removed', '5']]);
    expect(row(r, 'Removed')).toBe('utm_source, utm_medium, fbclid, gclid, mc_eid');
    expect(run('url-cleaner', 'https://x.test/?a=1').message!.title).toBe('No tracking parameters found');
    expect(run('url-cleaner', 'https://github.com/o/r?ref=main').message!.title).toBe('Check the links still work');
    expect(run('url-cleaner', 'no links here').message!.title).toBe('No links found');
  });
});

describe('references', () => {
  it('lists every RFC 9110 status code once, in order', () => {
    const codes = STATUS_CODES.map(([c]) => c);
    expect(new Set(codes).size).toBe(codes.length);
    expect(codes).toEqual([...codes].sort((a, b) => a - b));
    const rfc9110 = [100, 101, 200, 201, 202, 203, 204, 205, 206, 300, 301, 302, 303, 304, 305, 306, 307, 308, 400, 401, 402, 403, 404, 405, 406, 407, 408, 409, 410, 411, 412, 413, 414, 415, 416, 417, 418, 421, 422, 426, 500, 501, 502, 503, 504, 505];
    for (const c of rfc9110) expect(STATUS_CODES.find(([x]) => x === c)?.[4], String(c)).toBe('RFC 9110');
    for (const c of [103, 429, 451, 511]) expect(codes).toContain(c);
    for (const r of STATUS_CODES) for (const cell of r) expect(String(cell), String(r[0])).not.toMatch(/\t|\n/);
  });
  it('lists about eighty headers once each', () => {
    const names = HEADERS.map(([n]) => n.toLowerCase());
    expect(new Set(names).size).toBe(names.length);
    expect(HEADERS.length).toBeGreaterThanOrEqual(75);
    for (const [name, , , example] of HEADERS) expect(example.startsWith(`${name}: `), name).toBe(true);
  });
  it('covers every git topic and warns about every command that can lose work', () => {
    for (const [t] of GIT_TOPICS) expect(GIT_COMMANDS.some(([x]) => x === t), t).toBe(true);
    for (const [, cmd, , care] of GIT_COMMANDS) {
      if (/reset --hard|push --force|git rebase (?!--)|--amend|clean -f|stash (drop|clear)|branch -D|restore <file>|pull --rebase/.test(cmd)) expect(care, cmd).not.toBe('');
    }
    expect(new Set(GIT_COMMANDS.map(([, c]) => c)).size).toBe(GIT_COMMANDS.length);
  });
  it('searches by every word', () => {
    expect(matches(['git stash pop', 'Brings back'], 'STASH back')).toBe(true);
    expect(matches(['git stash pop'], 'stash tag')).toBe(false);
    expect(matches(['x'], '  ')).toBe(true);
  });
  it('filters the tables from the engines', () => {
    const s = run('http-status-codes', '', { search: '404' });
    expect(s.output).toBe('Code\tName\tMeaning\tWhen you see it\n404\tNot Found\tNothing is at this URL.\tTypos, deleted pages or a hidden resource.');
    expect(row(s, 'Defined in')).toBe('RFC 9110');
    expect(run('http-status-codes', '', { search: '499' }).output).toContain('499\tClient Closed Request (nginx)\t');
    expect(row(s, 'Code')).toBe('404 Not Found');
    expect(run('http-status-codes', '', { search: '5xx', unofficial: false }).output!.split('\n').length).toBe(1 + 11);
    expect(run('http-status-codes', '', { class: '1' }).output!.split('\n').length).toBe(5);
    expect(run('http-status-codes', '', { search: 'rate limited' }).output).toContain('429\tToo Many Requests');
    // Unofficial codes (nginx, Cloudflare, Laravel, cPanel) can be hidden.
    expect(run('http-status-codes', '', { search: '4' }).output).toContain('419\tPage Expired');
    expect(run('http-status-codes', '', { search: '4', unofficial: false }).output).not.toMatch(/\n(419|444|49\d)\t/);
    expect(run('http-status-codes', '', { search: 'zebra' }).message!.title).toBe('No status codes match "zebra"');
    expect(run('http-status-codes').output!.split('\n').length).toBe(STATUS_CODES.length + 1);
    const h = run('http-headers-reference', '', { search: 'etag' });
    expect(h.output!.split('\n')[0]).toBe('Header\tSent by\tWhat it is for\tExample');
    expect(row(h, 'Header')).toBe('ETag');
    expect(run('http-headers-reference', '', { by: 'Request' }).output).not.toContain('\tResponse\t');
    const g = run('git-command-reference', '', { topic: 'stash' });
    expect(g.output!.split('\n')[0]).toBe('Command\tWhat it does\tTake care');
    expect(run('git-command-reference', '', { search: 'force' }).output).toContain('Remote\tgit push --force-with-lease');
  });
});

describe('gitignore', () => {
  it('merges templates under headings and leaves out repeats', () => {
    const g = buildGitignore(['node', 'vite', 'macos'], '', true);
    const lines = g.text.split('\n');
    expect(lines[0]).toBe('# .gitignore for Node, Vite, macOS');
    expect(lines).toContain('### Node ###');
    expect(lines).toContain('### Vite ###');
    expect(lines.filter((l) => l === 'dist/').length).toBe(1);
    expect(lines.filter((l) => l && !l.startsWith('#')).length).toBe(g.patterns);
    expect(g.duplicates).toBe(1);
    // The Yarn negations stay right after the line they undo.
    expect(lines.indexOf('!.yarn/patches')).toBe(lines.indexOf('.yarn/*') + 1);
    expect(g.text.endsWith('\n') && !g.text.endsWith('\n\n')).toBe(true);
  });
  it('drops comments when asked, keeps notes, and says when a section has nothing new', () => {
    expect(buildGitignore(['node'], '', false).text).not.toMatch(/^# (?!\.gitignore)/m);
    expect(buildGitignore(['terraform'], '', true).text).toContain('# Keep .terraform.lock.hcl: it pins provider versions');
    expect(buildGitignore(['node'], 'node_modules/\n.env', true).text).toContain('### Your own ###\n# Covered by the sections above.');
    expect(buildGitignore([], 'secrets/', true).text).toBe('### Your own ###\nsecrets/\n');
  });
  it('has a template for every listed stack, system and editor', () => {
    const ids = TEMPLATES.map(([id]) => id);
    for (const id of ['node', 'python', 'java', 'go', 'rust', 'dotnet', 'ruby', 'php', 'android', 'ios', 'unity', 'flutter', 'terraform', 'jekyll', 'hugo', 'nextjs', 'vite', 'django', 'laravel', 'macos', 'windows', 'linux', 'vscode', 'jetbrains', 'vim']) expect(ids).toContain(id);
    for (const [id, , lines] of TEMPLATES) expect(new Set(lines).size, id).toBe(lines.length);
  });
  it('makes a .gitignore from the engine', () => {
    const r = run('gitignore-generator');
    expect(r.outputName).toBe('.gitignore');
    expect(r.output).toContain('node_modules/');
    expect(r.output).toContain('.DS_Store');
    expect(r.output).toContain('!.vscode/settings.json');
    const none = Object.fromEntries(TEMPLATES.map(([id]) => [id, false]));
    expect(run('gitignore-generator', '', none).message!.title).toBe('Choose at least one');
  });
});

const commit = (over: Partial<CommitInput> = {}) => buildCommit({ type: 'feat', scope: '', description: 'add search', body: '', breaking: false, bang: true, breakingNote: '', issues: '', keyword: 'Closes', footers: '', wrap: true, ...over });

describe('Conventional Commits', () => {
  it('builds the message and the git commit command', () => {
    const c = commit({ scope: 'api', body: 'First paragraph.\n\nSecond.', breaking: true, breakingNote: 'the v1 routes are gone', issues: '#12, 34, PROJ-9', footers: 'Reviewed-by: Sam' });
    expect(c.header).toBe('feat(api)!: add search');
    expect(c.message).toBe('feat(api)!: add search\n\nFirst paragraph.\n\nSecond.\n\nBREAKING CHANGE: the v1 routes are gone\nCloses #12\nCloses #34\nCloses: PROJ-9\nReviewed-by: Sam\n');
    // Line breaks inside a paragraph are written $'…\n…', so the command stays on one line.
    expect(c.command).toBe("git commit -m 'feat(api)!: add search' -m 'First paragraph.' -m Second. -m $'BREAKING CHANGE: the v1 routes are gone\\nCloses #12\\nCloses #34\\nCloses: PROJ-9\\nReviewed-by: Sam'");
    expect(c.command).not.toContain('\n');
    expect(c.notes).toEqual([]);
    // The shell gives git the same paragraphs back.
    const words = shellWords(c.command).words;
    expect(words.filter((_, i) => words[i - 1] === '-m').join('\n\n') + '\n').toBe(c.message);
  });
  it('flags a long header, a full stop, a capital and the past tense', () => {
    const titles = commit({ description: 'Added the new search filters to the results page and many other things too.' }).notes.map((n) => n.title);
    expect(titles).toEqual(['The header is 81 characters', 'Drop the full stop', 'Start with a lower-case letter', 'Use "add", not "Added"']);
    expect(commit({ description: 'x'.repeat(66) }).notes).toEqual([]);
    expect(commit({ description: 'x'.repeat(67) }).notes[0].title).toBe('The header is 73 characters');
    expect(commit({ description: 'API keys rotate' }).notes).toEqual([]);
    expect(commit({ scope: 'My Scope' }).notes[0].title).toBe('Use a simple lower-case scope');
    expect(commit({ breaking: true, bang: false }).notes[0].title).toBe('The breaking change is not marked');
    expect(commit({ footers: 'not a footer' }).notes[0].title).toBe('Check the footer "not a footer"');
    expect(commit({ description: "fix the user's quote" }).command).toBe("git commit -m 'feat: fix the user'\\''s quote'");
  });
  it('wraps the body at 72 with hanging indents for list items', () => {
    expect(wrapLine('- ' + 'word '.repeat(20).trim(), 30)).toEqual(['- word word word word word', '  word word word word word', '  word word word word word', '  word word word word word']);
    expect(wrapLine('short', 72)).toEqual(['short']);
    expect(wrapLine('x'.repeat(100), 72)).toEqual(['x'.repeat(100)]);
    const long = commit({ body: 'a '.repeat(60).trim() }).message.split('\n');
    expect(Math.max(...long.map((l) => l.length))).toBeLessThanOrEqual(72);
    expect(issueFooters('#1 2,owner/repo#3', 'Fixes')).toEqual(['Fixes #1', 'Fixes #2', 'Fixes: owner/repo#3']);
  });
  it('runs from the engine', () => {
    const r = run('conventional-commit-builder');
    expect(r.output).toBe('feat(search): add filters to the results page\n');
    expect(stat(r, 'Header length')).toBe('45 / 72');
    expect(r.message!.tone).toBe('success');
    expect(row(r, 'Command')).toBe("git commit -m 'feat(search): add filters to the results page'");
    expect(run('conventional-commit-builder', '', { description: ' ' }).message!.title).toBe('Write a short description');
  });
});

describe('branch names', () => {
  it("follows git check-ref-format's rules", () => {
    for (const ok of ['feature/x', 'fix/PROJ-1-a', 'a.b', 'release/1.2.0', 'x@y', 'ü']) expect(refProblems(ok), ok).toEqual([]);
    for (const bad of ['a..b', 'a b', 'a~b', 'a^b', 'a:b', 'a?b', 'a*b', 'a[b', 'a\\b', '/a', 'a/', 'a//b', 'a.', 'a@{b', '@', '-a', '.a', 'a/.b', 'a.lock', 'a/b.lock/c', 'a\x7fb', '', 'HEAD']) {
      expect(refProblems(bad).length, JSON.stringify(bad)).toBeGreaterThan(0);
    }
  });
  const b = (over: Partial<Parameters<typeof branchName>[0]> = {}) => branchName({ type: 'feature', ticket: 'PROJ-123', description: 'Add sign-in with magic links', max: 50, lower: false, dropSmall: false, sep: '-', ...over });
  it('slugs the description and keeps the ticket ID', () => {
    expect(b().name).toBe('feature/PROJ-123-add-sign-in-with-magic-links');
    expect(b({ lower: true }).name).toBe('feature/proj-123-add-sign-in-with-magic-links');
    expect(b({ dropSmall: true }).name).toBe('feature/PROJ-123-add-sign-magic-links');
    expect(b({ type: 'none', ticket: '' }).name).toBe('add-sign-in-with-magic-links');
    expect(b({ ticket: ' PROJ 123! ', description: "Café crème & don't panic" }).name).toBe('feature/PROJ-123-cafe-creme-and-dont-panic');
    expect(foldAccents('Ærø Straße Łódź')).toBe('AEro Strasse Lodz');
  });
  it('cuts at a word to fit, and never leaves a bare prefix', () => {
    expect(b({ max: 30 })).toMatchObject({ name: 'feature/PROJ-123-add-sign-in', cut: true, midWord: false });
    expect(b({ ticket: '', description: 'Internationalization', max: 20 })).toMatchObject({ name: 'feature/internationa', cut: true, midWord: true });
    expect(b({ ticket: 'A'.repeat(40), max: 20 }).name).toBe('feature/AAAAAAAAAAAA');
    expect(b({ ticket: '', description: '' }).empty).toBe(true);
    expect(b({ ticket: 'x.lock', description: '' }).name).toBe('feature/x');
  });
  it('always gives a name git accepts', () => {
    const inputs = ['..', 'a/b', '~^:?*[\\', '.hidden', 'end.', 'x.lock', '@{u}', '-dash', 'Ünïcödé', '日本語', '😀 emoji', '  spaced   out  '];
    for (const ticket of ['', ...inputs]) for (const description of inputs) for (const max of [20, 50]) {
      const r = b({ ticket, description, max });
      if (!r.empty) expect(refProblems(r.name), `${ticket} / ${description} → ${r.name}`).toEqual([]);
      expect(r.name.length).toBeLessThanOrEqual(max);
    }
  });
  it('runs from the engine', () => {
    const r = run('git-branch-name-generator');
    expect(row(r, 'Branch name')).toBe('feature/PROJ-123-add-sign-in-with-magic-links');
    expect(row(r, 'Create it')).toBe('git switch -c feature/PROJ-123-add-sign-in-with-magic-links');
    expect(stat(r, 'Length')).toBe('45 / 50');
    expect(r.message!.tone).toBe('success');
    expect(run('git-branch-name-generator', '', { ticket: '', description: '' }).message!.title).toBe('Add a ticket ID or a description');
    expect(run('git-branch-name-generator', '', { description: '日本語' }).message!.title).toBe('Only letters a to z and digits are used');
  });
});

describe('every engine', () => {
  it('gives a result with its defaults, and nothing for an empty box', () => {
    for (const [slug, make] of Object.entries(TEXT_ENGINES)) {
      const e = make();
      const r = run(slug, e.input === 'none' ? '' : e.sample ?? '');
      expect(r.output ?? r.rows, slug).toBeTruthy();
      expect(r.message?.tone, slug).not.toBe('danger');
      if (e.input !== 'none') expect(run(slug, '  \n '), slug).toEqual({});
      if (e.input !== 'none') expect(e.live, `${slug}: text tools update as you type without live`).toBeUndefined();
    }
  });
  it('converts the sample command to every language', () => {
    const sample = TEXT_ENGINES['curl-converter']().sample!;
    const names: Record<string, string> = { fetch: 'request.js', axios: 'request.js', python: 'request.py', go: 'main.go', php: 'request.php', node: 'request.mjs' };
    for (const [target, name] of Object.entries(names)) {
      const r = run('curl-converter', sample, { target });
      expect(r.outputName, target).toBe(name);
      expect(r.output, target).toContain('https://api.example.com/v1/users?team=core');
      expect(r.output, target).toContain('Ada Lovelace');
    }
    expect(run('curl-converter', sample).stats).toEqual([['Method', 'POST'], ['Headers', '3'], ['Body', 'JSON']]);
    expect(run('curl-converter', 'wget x').message).toMatchObject({ tone: 'danger', title: 'Could not read this command' });
  });
  it('stays quick with 5 MB of input', () => {
    const urls = 'https://x.test/p?id=1&utm_source=a&fbclid=b\n'.repeat(120_000);
    let t = performance.now();
    const clean = run('url-cleaner', urls);
    expect(stat(clean, 'Links')).toBe('120,000');
    const lines = 'key=some value here\n'.repeat(260_000);
    const table = run('query-string-builder', lines, { mode: 'parse' });
    expect(table.output!.split('\n').length).toBe(10_001);
    expect(table.message!.title).toBe('Listed the first 10,000 of 260,000');
    expect(run('query-string-builder', lines).rows!.length).toBe(0);
    const big = `curl https://x.test -H 'Content-Type: application/json' -d '${JSON.stringify({ items: Array.from({ length: 60_000 }, (_, i) => ({ id: i, name: `item ${i}` })) })}'`;
    expect(big.length).toBeGreaterThan(1_500_000);
    for (const target of ['fetch', 'python', 'go']) expect(run('curl-converter', big, { target }).output!.length).toBeGreaterThan(1_000_000);
    // A pasted log is not a command; a command split over 50,000 lines is still read.
    expect(run('curl-converter', 'not a command at all\n'.repeat(250_000)).message!.title).toBe('Could not read this command');
    const many = `curl https://x.test \\\n${Array.from({ length: 50_000 }, (_, i) => `  -H 'X-${i}: ${i}'`).join(' \\\n')}`;
    expect(parseCurl(many).req!.headers.length).toBe(50_000);
    const branch = run('git-branch-name-generator', '', { description: 'word '.repeat(1_000_000) });
    expect(stat(branch, 'Length')).toBe('46 / 50');
    expect(run('conventional-commit-builder', '', { body: 'lorem ipsum dolor '.repeat(250_000) }).output!.split('\n').every((l) => l.length <= 72)).toBe(true);
    t = performance.now() - t;
    expect(t).toBeLessThan(15_000);
  });
});

describe('edge cases found in review', () => {
  it("decodes \\x and octal bytes in $'…' as UTF-8, as bash does, and Firefox's Latin-1 escapes as letters", () => {
    // bash: printf '%s' $'caf\xc3\xa9' writes the UTF-8 bytes of "café".
    expect(shellWords("curl $'caf\\xc3\\xa9' $'\\303\\251t\\xc3\\xa9' $'na\\xefve' $'\\u2603 \\x41\\x42'").words).toEqual(['curl', 'café', 'été', 'naïve', '☃ AB']);
    const ff = parseCurl("curl 'https://x.test/p' -H 'Content-Type: text/plain' --data-raw $'caf\\xe9 \\u2603'");
    expect(ff.req!.body).toEqual({ kind: 'text', text: 'café ☃' });
    // A long run of bytes that is not UTF-8 is still read, one letter per byte.
    expect(shellWords(`curl $'${'\\xff'.repeat(100_000)}'`).words[1]).toBe('ÿ'.repeat(100_000));
  });

  it('finds JSON a JavaScript or Python literal would change', () => {
    const lp = (s: string, lang: 'js' | 'py') => literalProblem(node(s), lang);
    expect(lp('{"a":[1,2.5,-0.125,1.50e+3,1e21,9007199254740991,"x",true,null]}', 'js')).toBeNull();
    expect(lp('{"id":12345678901234567890}', 'js')).toBe('the number 12345678901234567890, which JavaScript would round');
    expect(lp('{"id":12345678901234567890}', 'py')).toBeNull();
    expect(lp('[9007199254740993]', 'js')).toMatch(/would round/);
    expect(lp('[1e400]', 'py')).toBe('the number 1e400, which Python would round');
    expect(lp('[0.1000000000000000055511151231257827]', 'py')).toMatch(/would round/);
    expect(lp('{"a":{"b":1,"b":2}}', 'py')).toBe('the key "b" twice, and an object literal keeps only the last');
    expect(lp('{"__proto__":{"admin":true}}', 'js')).toMatch(/prototype/);
    expect(lp('{"__proto__":{"admin":true}}', 'py')).toBeNull();
  });

  it('sends such JSON as the text that was typed, in every language', () => {
    const text = '{"id":12345678901234567890,"tags":["a"]}';
    const r = req({ method: 'POST', body: { kind: 'json', text } });
    const fetch = toFetch(r, { style: 'await', read: 'json' });
    expect(fetch.code).toContain(`body: '${text}',`);
    expect(fetch.code).toContain("'Content-Type': 'application/json',");
    expect(fetch.notes[0]).toMatchObject({ title: 'The JSON is sent as text' });
    const axios = toAxios(r, { module: 'esm', call: 'method' });
    expect(axios.code).toContain(`axios.post('https://api.example.com/v1/users', '${text}', {`);
    expect(axios.code).toContain("'Content-Type': 'application/json',");
    expect(toNodeHttp(r).code).toContain(`const body = '${text}';`);
    // Python keeps whole numbers exact, so the dict stays; 1e400 would become Infinity.
    expect(toPython(r).code).toContain("    'id': 12345678901234567890,");
    const inf = toPython(req({ method: 'POST', body: { kind: 'json', text: '{"x":1e400}' } }));
    expect(inf.code).toContain(`data = '{"x":1e400}'`);
    expect(inf.code).toContain("'Content-Type': 'application/json',");
    // The literal written for ordinary JSON evaluates to the same JSON text.
    const lit = jsLiteral(node('{"a":1.5,"b":[true,null],"c":"x\\u2028y"}'));
    expect(JSON.stringify(runInNewContext(`(${lit})`))).toBe('{"a":1.5,"b":[true,null],"c":"x\u2028y"}');
    // HTTPie reads its items with Python: a repeated key needs --raw.
    expect(toHttpie(req({ method: 'POST', body: { kind: 'json', text: '{"a":1,"a":2}' } }), { multiline: false }).code).toBe(`http --raw '{"a":1,"a":2}' POST https://api.example.com/v1/users Content-Type:application/json`);
  });

  it('stops Axios from quoting text it is told is JSON', () => {
    const bad = toAxios(req({ method: 'POST', body: { kind: 'json', text: '{bad json' } }), { module: 'esm', call: 'method' }).code;
    expect(bad).toContain('transformRequest: [(text) => text], // send the text exactly as written');
    expect(() => compiles(bad)).not.toThrow();
    expect(toAxios(post, { module: 'esm', call: 'method' }).code).not.toContain('transformRequest');
  });

  it('keeps zsh and curl from reading form fields and URLs differently', () => {
    expect(shq('=value')).toBe("'=value'");
    expect(shq('a=b')).toBe('a=b');
    // --data-urlencode '=v w' would send "v+w" with no "=": the field is written out encoded instead.
    expect(toCurl(req({ method: 'POST', body: { kind: 'form', pairs: [['', 'v w'], ['k', 'x']] } }), { multiline: false }).code)
      .toBe("curl https://api.example.com/v1/users --data-raw '=v+w' --data-urlencode k=x");
    // curl reads [ ] and { } as URL patterns ("bad range" for filter[status]); -g turns that off.
    expect(toCurl(req({ url: 'https://x.test/items?filter[status]=active' }), { multiline: false }).code).toBe("curl -g 'https://x.test/items?filter[status]=active'");
    expect(run('curl-generator', '', { url: 'https://x.test/a?q={x}', layout: 'single' }).output).toMatch(/^curl -g 'https:\/\/x\.test\/a\?q=\{x\}'/);
    expect(parseCurl("curl -g 'https://x.test/items?filter[status]=active'")).toMatchObject({ notes: [], req: { url: 'https://x.test/items?filter[status]=active' } });
  });

  it('reads -F file paths in quotes', () => {
    expect(parseCurl(`curl https://x.test -F 'doc=@"my \\"best\\" file.pdf";type=application/pdf'`).req!.body)
      .toEqual({ kind: 'multipart', parts: [{ name: 'doc', value: 'my "best" file.pdf', file: true, type: 'application/pdf', filename: undefined }] });
  });

  it('gives a Go file part the type curl would send', () => {
    const go = toGo(req({ method: 'POST', body: { kind: 'multipart', parts: [{ name: 'doc', value: 'docs/a "b".txt', file: true, type: 'text/plain' }, { name: 'raw', value: 'b.bin', file: true }] } })).code;
    expect(go).toContain('header := make(textproto.MIMEHeader)');
    expect(go).toContain(`header.Set("Content-Disposition", ${goq('form-data; name="doc"; filename="a \\"b\\".txt"')})`);
    expect(go).toContain('header.Set("Content-Type", "text/plain")');
    expect(go).toContain('part, err := writer.CreatePart(header)');
    expect(go).toContain('part2, err := writer.CreateFormFile("raw", filepath.Base("b.bin"))');
    expect(go).toContain('\t"net/textproto"\n\t"os"\n\t"path/filepath"\n)');
  });

  it('warns about a colon in a Basic auth username', () => {
    expect(run('curl-generator', '', { auth: 'basic', user: 'a:b', password: 'c' }).message!.text).toContain('The username has a colon in it.');
  });

  it('collapses dots in a ticket so git accepts the branch name', () => {
    const b = branchName({ type: 'feature', ticket: 'APP..9', description: 'fix it', max: 50, lower: false, dropSmall: false, sep: '-' });
    expect(b).toMatchObject({ name: 'feature/APP.9-fix-it', problems: [] });
  });

  it('counts every warning that can lose work or rewrite history', () => {
    for (const care of ['The changes are lost: they were never committed.', "Replaces the file's current changes.", 'Hard to get back.', 'Its unmerged commits are then only in git reflog.', 'Loses uncommitted changes.']) expect(isRisky(care), care).toBe(true);
    for (const care of ['', 'Safe for pushed commits: history is kept.', 'Run git bisect reset when you are done.']) expect(isRisky(care), care).toBe(false);
    expect(run('git-command-reference', '', { topic: 'undo' }).message!.title).toBe('10 commands here can lose work or rewrite history');
    expect(run('git-command-reference', '', { topic: 'stash' }).message!.title).toBe('2 commands here can lose work or rewrite history');
  });

  it('describes the Referer header and the RateLimit draft plainly', () => {
    expect(HEADERS.find(([n]) => n === 'Referer')![2]).toBe('The page that led here. The header keeps an old misspelling.');
    expect(HEADERS.find(([n]) => n === 'RateLimit')![3]).toBe('RateLimit: "default";r=42;t=30');
  });

  it('merges repeated notes and keeps long lists short', () => {
    const same = { tone: 'warning' as const, title: 'Same', text: 'Text.' };
    expect(mergeNotes([same, same])).toEqual({ tone: 'warning', title: 'Same', text: 'Text.' });
    const many = Array.from({ length: 20 }, (_, i) => ({ tone: 'info' as const, title: `Note ${i}` }));
    const m = mergeNotes(many)!;
    expect(m.title).toBe('20 things to check');
    expect(m.text).toBe(`${many.slice(0, 8).map((n) => `${n.title}.`).join(' ')} And 12 more like these.`);
    const commit = run('conventional-commit-builder', '', { footers: 'bad one\nReviewed-by: Sam\nworse' });
    expect(commit.message).toMatchObject({ tone: 'warning', title: 'Check 2 footers, starting with "bad one"' });
  });

  it('handles huge lists without running out of stack, and huge searches quickly', () => {
    expect(append(['a'], ['b', 'c'], 'd')).toEqual(['a', 'b', 'c', 'd']);
    const headers = `curl https://x.test ${"-H 'A: b' ".repeat(300_000)}`;
    for (const target of ['fetch', 'axios', 'python', 'go', 'php', 'node']) expect(run('curl-converter', headers, { target }).output!.length, target).toBeGreaterThan(1_000_000);
    const form = `curl https://x.test -d '${'a=1&'.repeat(300_000)}'`;
    for (const target of ['go', 'php', 'python']) expect(run('curl-converter', form, { target }).output!.length, target).toBeGreaterThan(1_000_000);
    const skipped = run('curl-generator', '', { headers: 'no colon\n'.repeat(100_000) }).message!;
    expect(skipped).toEqual({ tone: 'warning', title: 'Skipped header lines 1, 2, 3, 4, 5 and 99,995 more', text: 'Write each header as Name: value.' });
    const gi = run('gitignore-generator', '', { custom: Array.from({ length: 200_000 }, (_, i) => `file-${i}`).join('\n') });
    const usual = Number(stat(run('gitignore-generator'), 'Patterns')!.replace(/,/g, ''));
    expect(stat(gi, 'Patterns')).toBe((usual + 200_000).toLocaleString('en-US'));
    let t = performance.now();
    expect(cleanLinks(`see https://a.com/x${')'.repeat(1_000_000)}`, { keepUtm: false, all: false, hash: false, extra: [] }).text).toBe(`see https://a.com/x${')'.repeat(1_000_000)}`);
    expect(run('http-status-codes', '', { search: 'zebra '.repeat(800_000) }).message!.title).toBe(`No status codes match "${'zebra '.repeat(7).slice(0, 40)}…"`);
    expect(run('git-command-reference', '', { search: 'stash '.repeat(500_000) }).output).toContain('git stash pop');
    t = performance.now() - t;
    expect(t).toBeLessThan(3_000);
  });
});
