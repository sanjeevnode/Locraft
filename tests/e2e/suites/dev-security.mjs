// Batch dev-security: HMACs, JWTs, text encryption, random secrets, the 2FA code generator and the key generators,
// checked in a real browser against known answers, and with openssl and Node's crypto for the keys it makes.
import { execFileSync } from 'node:child_process';
import { createHash, createPublicKey, createPrivateKey, generateKeyPairSync, verify as verifySignature } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export default async function devSecurity(t) {
  const { test, assert, page, base, download, browser } = t;

  const input = (p = page) => p.locator('.text-panels textarea').first();
  const output = (p = page) => p.locator('.text-panels textarea[readonly]');
  const field = (label, p = page) => p.getByLabel(label, { exact: true });
  const radio = (group, name, p = page) => p.getByRole('radiogroup', { name: group, exact: true }).getByRole('radio', { name, exact: true });
  /**
   * Waits until the result box holds a value that passes the check, and says what it held when it does not.
   * The check runs here in Node: the page's CSP rightly blocks code built from strings.
   */
  async function expectOutput(check, what, p = page) {
    const end = Date.now() + 15000;
    let v = '';
    for (;;) {
      v = (await output(p).count()) ? await output(p).inputValue() : '';
      try { if (check(v)) return v; } catch { /* not there yet */ }
      if (Date.now() > end) throw new Error(`${what}; the result was: ${v.slice(0, 200) || '(none)'}`);
      await p.waitForTimeout(100);
    }
  }
  async function expectStat(label, value, p = page) {
    try {
      await p.waitForFunction(([l, v]) => [...document.querySelectorAll('.stat')].some((s) => s.querySelector('dt')?.textContent === l && s.querySelector('dd')?.textContent === v), [label, value], { timeout: 15000 });
    } catch {
      const now = await p.evaluate(() => [...document.querySelectorAll('.stat')].map((s) => `${s.querySelector('dt')?.textContent}=${s.querySelector('dd')?.textContent}`).join(' | '));
      throw new Error(`"${label}" should be "${value}"; shown: ${now || 'nothing'}`);
    }
  }
  const stored = (p = page) => p.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }) + location.href);
  const kv = (label, p = page) => p.locator('.kv__row').filter({ has: p.locator('.kv__key', { hasText: new RegExp(`^${label.replace(/[()]/g, '\\$&')}$`) }) }).locator('.kv__value');

  await test('HMAC Generator matches RFC 4231 and keeps the key out of storage', async () => {
    await page.goto(`${base}/tools/hmac-generator`);
    await input().fill('what do ya want for nothing?');
    await page.getByText('Enter the secret key').waitFor();
    await field('Secret key').fill('Jefe');
    await expectOutput((v) => v === '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843', 'HMAC-SHA-256 of RFC 4231 test 2');
    await page.getByLabel('Algorithm', { exact: true }).selectOption('SHA-512');
    await expectOutput((v) => v.startsWith('164b7a7bfcf819e2e395fbe73b56e0a3'), 'HMAC-SHA-512');
    await expectStat('HMAC', '512 bits');
    await radio('Output', 'Base64').click();
    await expectOutput((v) => v.startsWith('Fkt6e/z4GeLjlfvnO1bgo4e9ZCIug'), 'Base64 output');
    // A key typed as hex: RFC 4231 test 1, twenty 0x0b bytes.
    await page.getByLabel('Algorithm', { exact: true }).selectOption('SHA-256');
    await radio('Output', 'Hex').click();
    await radio('Key is', 'Hex').click();
    await field('Secret key').fill('0b'.repeat(20));
    await input().fill('Hi There');
    const mac = await expectOutput((v) => v === 'b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7', 'RFC 4231 test 1');
    const file = await download(page, () => page.getByRole('button', { name: 'Download' }).click());
    assert(file.name === 'hmac-sha-256.txt' && file.bytes.toString() === mac, `${file.name}: ${file.bytes}`);
    await field('Secret key').fill('0b0');
    await page.getByText('This is not valid hex key').waitFor();
    const kept = await stored();
    assert(!kept.includes('Jefe') && !kept.includes('0b0b0b0b'), 'the key is in storage');
  });

  let token = '';
  await test('JWT Generator validates the payload and signs a token the verifier accepts', async () => {
    await page.goto(`${base}/tools/jwt-generator`);
    await input().fill('{\n  "sub": "42",\n  "name": \n}');
    await page.getByText('The payload is not valid JSON').waitFor();
    await page.getByText(/^Line 4, column 1/).waitFor();
    await page.getByRole('button', { name: 'Clear' }).click();
    await page.getByRole('button', { name: 'Try an example' }).click();
    await page.getByText('Enter the secret to sign the token').waitFor();
    await field('Secret').fill('a-long-random-secret-for-the-test-1234');
    await field('Key ID (kid)').fill('test-key');
    token = await expectOutput((v) => /^eyJ[\w-]+\.eyJ[\w-]+\.[\w-]{43}$/.test(v), 'an HS256 token');
    const [h, p] = token.split('.').slice(0, 2).map((s) => JSON.parse(Buffer.from(s, 'base64url').toString()));
    assert(h.alg === 'HS256' && h.typ === 'JWT' && h.kid === 'test-key', JSON.stringify(h));
    assert(p.name === 'Ada Lovelace' && p.exp - p.iat === 3600 && Math.abs(p.iat - Date.now() / 1000) < 120, JSON.stringify(p));
    // Thirty minutes instead of an hour.
    await field('Expires in').fill('30');
    await expectOutput((v) => { const q = JSON.parse(atob(v.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); return q.exp - q.iat === 1800; }, 'exp 30 minutes after iat');
    token = await output().inputValue();
    assert(!(await stored()).includes('a-long-random-secret'), 'the secret is in storage');
    // ES256 with a PKCS#8 key pasted into the hidden key box (which drops line breaks); Node checks the signature.
    const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    await field('Algorithm').selectOption('ES256');
    await page.getByText('Paste the private key to sign the token').waitFor();
    await field('Private key (PKCS#8 PEM)').fill(privateKey.export({ type: 'pkcs8', format: 'pem' }));
    const es = await expectOutput((v) => /^eyJ[\w-]+\.eyJ[\w-]+\.[\w-]{86}$/.test(v), 'an ES256 token');
    const [eh, ep, esig] = es.split('.');
    assert(JSON.parse(Buffer.from(eh, 'base64url').toString()).alg === 'ES256', 'ES256 header');
    assert(verifySignature('sha256', Buffer.from(`${eh}.${ep}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(esig, 'base64url')), 'Node accepts the ES256 signature');
    const kept = await stored();
    assert(!kept.includes(privateKey.export({ type: 'pkcs8', format: 'pem' }).split('\n')[1]), 'the private key is in storage');
  });

  await test('JWT Signature Verifier says valid, invalid, wrong algorithm, and refuses alg none', async () => {
    await page.goto(`${base}/tools/jwt-signature-verifier`);
    await input().fill(token);
    await expectStat('Signature', 'Not checked');
    await field('Secret').fill('a-long-random-secret-for-the-test-1234');
    await page.getByText('Valid signature', { exact: true }).waitFor();
    await expectStat('Signature', 'Valid');
    assert((await output().inputValue()).includes('"name": "Ada Lovelace"'), 'decoded payload shown');
    await field('Secret').fill('a-long-random-secret-for-the-test-1235');
    await page.getByText('Invalid signature', { exact: true }).waitFor();
    // ES256 from another implementation, checked with its public key; an HS256 token with a public key is refused.
    const es = 'eyJhbGciOiJFUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjMiLCJuYW1lIjoiQWRhIiwiaWF0IjoxNzAwMDAwMDAwfQ.2lpPonktNcaC990bec8MOq1MLvkZ41oA1NgXApqwvV6fk5J30iX-SdB1F1ABueHqjxbtP0r8c5r-q7tcMmgyAw';
    const pub = '-----BEGIN PUBLIC KEY-----\nMFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE+k4iskdEde9ChFAcLVmzUPlWlcST\nQayMLoypL40lm5EuFkDgUGtb4Exu5tbRSBa1aAyJXv/+joQFOJAPIZ3SFg==\n-----END PUBLIC KEY-----\n';
    await radio('Check with', 'Public key').click();
    await field('Public key (PEM, certificate or JWK)').fill(pub);
    await page.getByText('Wrong algorithm', { exact: true }).waitFor();
    await input().fill(es);
    await page.getByText('Valid signature', { exact: true }).waitFor();
    await expectStat('Algorithm', 'ES256');
    await input().fill(`${Buffer.from('{"alg":"none"}').toString('base64url')}.${Buffer.from('{"sub":"x"}').toString('base64url')}.`);
    await page.getByText('Unsigned token refused').waitFor();
  });

  await test('Encrypt Text and Decrypt Text round-trip, and a wrong passphrase is explained', async () => {
    const secretText = 'Meet at the north gate at 7. Ünïcödé 🔐';
    await page.goto(`${base}/tools/encrypt-text`);
    await input().fill(secretText);
    await page.getByText('Enter a passphrase').waitFor();
    await field('Passphrase').fill('orbit maple quiet lantern');
    const sealed = await expectOutput((v) => /^A[Q-Za-f][A-Za-z0-9+/]+={0,2}$/.test(v) && v.length > 60, 'a Base64 string starting with version 1');
    await page.getByText('Encrypted on this device').waitFor();
    const file = await download(page, () => page.getByRole('button', { name: 'Download' }).click());
    assert(file.name === 'encrypted.txt' && file.bytes.toString() === sealed, file.name);

    await page.goto(`${base}/tools/decrypt-text`);
    await input().fill(sealed);
    await page.getByText('Enter the passphrase', { exact: true }).waitFor();
    await field('Passphrase').fill('orbit maple quiet lanterns');
    await page.getByText('Wrong passphrase, or the text was changed').waitFor({ timeout: 15000 });
    await field('Passphrase').fill('orbit maple quiet lantern');
    await expectOutput((v) => v === 'Meet at the north gate at 7. Ünïcödé 🔐', 'the original text');
    await input().fill(`${sealed.slice(0, 30)}`);
    await page.getByText('The encrypted text is too short').waitFor();
    // The example decrypts with the passphrase the page gives.
    await page.getByRole('button', { name: 'Clear' }).click();
    await field('Passphrase').fill('');
    await page.getByRole('button', { name: 'Try an example' }).click();
    await page.getByText('The example\'s passphrase is "locraft example".').waitFor();
    await field('Passphrase').fill('locraft example');
    await expectOutput((v) => v.startsWith('Meet at the north gate'), 'the example text');
    const kept = await stored();
    assert(!kept.includes('orbit maple') && !kept.includes('locraft example'), 'a passphrase is in storage');
  });

  await test('Secret Key, Random String and Nano ID generators make what they promise', async () => {
    await page.goto(`${base}/tools/secret-key-generator`);
    await kv('Hex').filter({ hasText: /^[0-9a-f]{64}$/ }).waitFor();
    await expectStat('Strength', '256 bits');
    await radio('Length in bytes', '64').click();
    await kv('Hex').filter({ hasText: /^[0-9a-f]{128}$/ }).waitFor();
    const b64 = await kv('Base64').textContent();
    assert(Buffer.from(b64, 'base64').length === 64, b64);
    await field('How many').fill('4');
    await field('List as').selectOption('base64url');
    await expectOutput((v) => v.split('\n').length === 4 && v.split('\n').every((k) => /^[A-Za-z0-9_-]{86}$/.test(k)), '4 Base64URL keys of 64 bytes');

    await page.goto(`${base}/tools/random-string-generator`);
    await field('Length').fill('16');
    await field('How many').fill('25');
    await page.getByLabel('Characters', { exact: true }).selectOption('hex');
    await expectOutput((v) => v.split('\n').length === 25 && v.split('\n').every((s) => /^[0-9a-f]{16}$/.test(s)), '25 hex strings');
    await expectStat('Entropy', '64 bits');
    await page.getByLabel('Characters', { exact: true }).selectOption('custom');
    await field('Your characters').fill('xyz');
    await expectOutput((v) => v.split('\n').every((s) => /^[xyz]{16}$/.test(s)), 'strings from x, y and z');
    await page.getByRole('button', { name: 'Generate' }).click();
    const list = await download(page, () => page.getByRole('button', { name: 'Download' }).click());
    assert(list.name === 'random-strings.txt' && list.bytes.toString().split('\n').length === 25, list.name);
    // Flags and family emoji stay whole: the browser splits the list into the characters a reader sees.
    await field('Your characters').fill('🇺🇸🇬🇧👨‍👩‍👧');
    await expectStat('Alphabet', '3 chars');
    await expectOutput((v) => v.split('\n').every((s) => /^(🇺🇸|🇬🇧|👨‍👩‍👧){16}$/u.test(s)), 'strings of whole flags and family emoji');

    await page.goto(`${base}/tools/nano-id-generator`);
    await expectOutput((v) => v.split('\n').length === 10 && v.split('\n').every((s) => /^[A-Za-z0-9_-]{21}$/.test(s)), '10 Nano IDs');
    await page.getByText('About a 1% chance of at least one repeat after 1.3 × 10¹⁸ IDs. At 1,000 IDs an hour, that takes about 149 billion years.').waitFor();
    await field('Size').fill('6');
    await page.getByText('Repeats are likely within a year').waitFor();
  });

  await test('PIN and Passphrase generators follow their options', async () => {
    await page.goto(`${base}/tools/pin-generator`);
    await field('Digits').fill('6');
    await field('How many').fill('30');
    const pins = await expectOutput((v) => v.split('\n').length === 30 && v.split('\n').every((p) => /^\d{6}$/.test(p)), '30 six-digit PINs');
    for (const p of pins.split('\n')) assert(!/(\d)\1/.test(p) && !['123456', '654321', '111111'].includes(p), `rule broken by ${p}`);
    await page.getByText(/^The options cost \d+\.\d\d bits of strength$/).waitFor();
    for (const name of ['No digit twice in a row (like 1123)', 'No runs (like 123 or 987)', 'No common PINs, years or dates']) await page.getByRole('switch', { name }).click();
    await expectStat('Possible PINs', '1 million');
    await page.getByText('All 1 million PINs are possible').waitFor();

    await page.goto(`${base}/tools/passphrase-generator`);
    await field('Words').fill('4');
    await page.getByLabel('Separator', { exact: true }).selectOption('space');
    await page.getByRole('switch', { name: 'Capitalise each word' }).click();
    await page.getByRole('switch', { name: 'Add a digit' }).click();
    const phrases = await expectOutput((v) => v.split('\n').length === 5 && v.split('\n').every((p) => /^([A-Z][a-z]{2,6}\d? ){3}[A-Z][a-z]{2,6}\d?$/.test(p) && (p.match(/\d/g) || []).length === 1), '5 phrases of 4 capitalised words and one digit');
    assert(new Set(phrases.split('\n')).size === 5, 'all different');
    const strength = await page.locator('.stat', { hasText: 'Strength' }).locator('dd').textContent();
    assert(/^\d+\.\d bits$/.test(strength), strength);
    await page.getByText(/^4 words from a list of \d,\d{3} give \d+\.\d bits \(10\.\d bits a word\), plus 5\.3 bits for the digit/).waitFor();
  });

  await test('2FA Code Generator shows RFC 6238 codes, follows an otpauth link and shows its QR code', async () => {
    // A page whose clock reads 59 seconds after 1970 (RFC 6238's first test time); timers still run.
    const p = await browser.newPage();
    const failures = [];
    p.on('pageerror', (e) => failures.push(e.message));
    await p.clock.setFixedTime(new Date(59_000));
    await p.goto(`${base}/tools/2fa-code-generator`);
    // The ASCII secret "12345678901234567890" in Base32.
    await field('Secret key or otpauth:// link', p).fill('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    await p.locator('.tfa-code', { hasText: '287 082' }).waitFor();
    await p.locator('.tfa-next b', { hasText: '359 152' }).waitFor();
    await p.getByText('Changes in 1 s').waitFor();
    await radio('Digits', '8', p).click();
    await p.locator('.tfa-code', { hasText: '9428 7082' }).waitFor();
    // A link brings its own settings: SHA-256, 8 digits, 30 seconds, with the 32-byte RFC seed.
    await field('Secret key or otpauth:// link', p).fill('otpauth://totp/Locraft:ada@example.com?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZA&issuer=Locraft&algorithm=SHA256&digits=8&period=30');
    await p.locator('.tfa-code', { hasText: '4611 9246' }).waitFor();
    await p.getByText('Settings taken from the link.').waitFor();
    assert(await radio('Algorithm', 'SHA-256', p).getAttribute('aria-checked') === 'true', 'SHA-256 chosen from the link');
    assert(await field('Account', p).inputValue() === 'ada@example.com', 'account from the link');
    // C copies the code when no box has focus.
    await p.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await p.locator('h1').click();
    await p.keyboard.press('c');
    await p.getByRole('button', { name: 'Copied' }).waitFor();
    assert(await p.evaluate(() => navigator.clipboard.readText()) === '46119246', 'copied code');
    // The QR code stays hidden until asked for, then holds the link.
    assert(!(await p.locator('.tfa-qr').isVisible()), 'QR hidden at first');
    await p.getByRole('button', { name: 'Show QR code' }).click();
    await p.locator('svg.tfa-qr path').waitFor();
    const link = await field('otpauth:// link', p).inputValue();
    assert(link === 'otpauth://totp/Locraft:ada%40example.com?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZA&issuer=Locraft&algorithm=SHA256&digits=8&period=30', link);
    await field('Secret key or otpauth:// link', p).fill('JBSWY3DP0');
    await p.getByText('This is not a valid Base32 key').waitFor();
    const kept = await stored(p);
    assert(!kept.includes('GEZDGNBV'), 'the secret is in storage');
    assert(failures.length === 0, failures.join(' | '));
    await p.close();
  });

  const dir = mkdtempSync(join(tmpdir(), 'locraft-e2e-keys-'));
  const hasOpenssl = existsSync('/usr/bin/openssl');
  const openssl = (...args) => execFileSync('openssl', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const region = (name) => page.getByRole('region', { name, exact: true });

  await test('Key Pair Generator makes an ECDSA pair that Node can read, in PEM, JWK and OpenSSH', async () => {
    await page.goto(`${base}/tools/key-pair-generator`);
    const pubBox = page.getByLabel('Public key, PEM', { exact: true });
    await pubBox.waitFor({ timeout: 15000 });
    const pubPem = await pubBox.inputValue();
    const privPem = await page.getByLabel('Private key, PEM (PKCS#8)', { exact: true }).inputValue();
    const pub = createPublicKey(pubPem), priv = createPrivateKey(privPem);
    assert(pub.asymmetricKeyType === 'ec' && pub.asymmetricKeyDetails.namedCurve === 'prime256v1', 'P-256 public key');
    assert(createPublicKey(priv).export({ type: 'spki', format: 'pem' }) === pubPem, 'the private key matches the public one');
    await radio('Public key format', 'OpenSSH').click();
    const line = await page.getByLabel('Public key, OpenSSH', { exact: true }).inputValue();
    assert(/^ecdsa-sha2-nistp256 AAAAE2VjZHNhLXNoYTItbmlzdHAyNTY[A-Za-z0-9+/=]+\n$/.test(line), line);
    const fp = `SHA256:${createHash('sha256').update(Buffer.from(line.split(' ')[1], 'base64')).digest('base64').replace(/=+$/, '')}`;
    assert(await kv('SSH fingerprint').textContent() === fp, 'fingerprint');
    await radio('Private key format', 'JWK').click();
    const jwk = JSON.parse(await page.getByLabel('Private key, JWK', { exact: true }).inputValue());
    assert(jwk.kty === 'EC' && jwk.crv === 'P-256' && jwk.d && jwk.kid === await kv('JWK thumbprint (kid)').textContent(), JSON.stringify(Object.keys(jwk)));
    const saved = await download(page, () => region('Private key').getByRole('button', { name: 'Download' }).click());
    assert(saved.name === 'private-key.jwk.json' && JSON.parse(saved.bytes.toString()).d === jwk.d, saved.name);
    const zip = await download(page, () => page.getByRole('button', { name: 'Download all as ZIP' }).click());
    assert(zip.bytes[0] === 0x50 && zip.bytes[1] === 0x4b, 'ZIP signature');
    // New keys on request; Ed25519 works where the browser supports it, and says so where it does not.
    await page.getByRole('button', { name: 'Make new keys' }).click();
    await page.waitForFunction((old) => document.querySelector('textarea[aria-label="Public key, OpenSSH"]')?.value !== old, line);
    await radio('Key type', 'Ed25519').click();
    await page.waitForFunction(() => /^ssh-ed25519 /.test(document.querySelector('textarea[aria-label="Public key, OpenSSH"]')?.value || '') || document.body.textContent.includes('Not available in this browser'), null, { timeout: 15000 });
    assert(!(await stored()).includes(jwk.d), 'the private key is in storage');
  });

  await test('SSH Key Generator writes an Ed25519 key with its comment and ssh-keygen fingerprint', async () => {
    await page.goto(`${base}/tools/ssh-key-generator`);
    const pubBox = page.getByLabel('Public key, OpenSSH', { exact: true });
    // Typed at once, while the page may still be starting: the comment must not be lost.
    await field('Comment').fill('ada@laptop');
    try {
      await page.waitForFunction(() => /ada@laptop\n$/.test(document.querySelector('textarea[aria-label="Public key, OpenSSH"]')?.value || ''), null, { timeout: 15000 });
    } catch {
      throw new Error(`the comment is missing; comment box "${await field('Comment').inputValue()}", public key "${await pubBox.inputValue()}"`);
    }
    const line = (await pubBox.inputValue()).trim();
    assert(/^ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAI[A-Za-z0-9+/]{43} ada@laptop$/.test(line), line);
    const fp = `SHA256:${createHash('sha256').update(Buffer.from(line.split(' ')[1], 'base64')).digest('base64').replace(/=+$/, '')}`;
    assert(await kv('Fingerprint').textContent() === `256 ${fp} ada@laptop (ED25519)`, await kv('Fingerprint').textContent());
    await page.getByText('This private key has no passphrase').waitFor();
    const priv = await download(page, () => region('Private key').getByRole('button', { name: 'Download' }).click());
    const body = priv.bytes.toString();
    assert(priv.name === 'id_ed25519' && body.startsWith('-----BEGIN OPENSSH PRIVATE KEY-----\n'), priv.name);
    const raw = Buffer.from(body.replace(/-----[^-]+-----|\s/g, ''), 'base64');
    assert(raw.subarray(0, 15).toString() === 'openssh-key-v1\0' && raw.includes(Buffer.from('ada@laptop')), 'openssh-key-v1 with the comment');
    const pub = await download(page, () => region('Public key').getByRole('button', { name: 'Download' }).click());
    assert(pub.name === 'id_ed25519.pub' && pub.bytes.toString().trim() === line, pub.name);
    await page.locator('.ds-art').waitFor();
    assert((await page.locator('.ds-art').textContent()).split('\n')[0] === '+--[ED25519 256]--+', 'randomart title');
  });

  await test('RSA Key Generator writes PKCS#8, PKCS#1, SPKI and JWK that openssl accepts', async () => {
    await page.goto(`${base}/tools/rsa-key-generator`);
    await page.getByLabel('Public key, SPKI', { exact: true }).waitFor({ timeout: 20000 });
    const pkcs8 = await page.getByLabel('Private key, PKCS#8', { exact: true }).inputValue();
    await radio('Private key format', 'PKCS#1').click();
    const pkcs1 = await page.getByLabel('Private key, PKCS#1', { exact: true }).inputValue();
    assert(pkcs1.startsWith('-----BEGIN RSA PRIVATE KEY-----\n'), 'PKCS#1 label');
    const saved = await download(page, () => region('Private key').getByRole('button', { name: 'Download' }).click());
    assert(saved.name === 'private-key-pkcs1.pem' && saved.bytes.toString() === pkcs1, saved.name);
    const a = createPrivateKey(pkcs8), b = createPrivateKey(pkcs1);
    assert(a.asymmetricKeyDetails.modulusLength === 2048 && a.asymmetricKeyDetails.publicExponent === 65537n, 'RSA 2048, e = 65537');
    assert(a.export({ type: 'pkcs8', format: 'der' }).equals(b.export({ type: 'pkcs8', format: 'der' })), 'PKCS#1 and PKCS#8 hold the same key');
    if (hasOpenssl) {
      writeFileSync(join(dir, 'pkcs1.pem'), pkcs1);
      writeFileSync(join(dir, 'pkcs8.pem'), pkcs8);
      assert(openssl('rsa', '-in', join(dir, 'pkcs1.pem'), '-check', '-noout').includes('RSA key ok'), 'openssl -check');
      assert(openssl('rsa', '-in', join(dir, 'pkcs8.pem'), '-traditional') === pkcs1, 'openssl writes the same PKCS#1');
    }
    await radio('Public key format', 'JWK').click();
    const jwk = JSON.parse(await page.getByLabel('Public key, JWK', { exact: true }).inputValue());
    assert(jwk.kty === 'RSA' && jwk.e === 'AQAB' && !jwk.d, 'public JWK');
    await radio('Key size', '3072 bits').click();
    await page.waitForFunction((n) => {
      const v = document.querySelector('textarea[aria-label="Public key, JWK"]')?.value;
      try { return v && JSON.parse(v).n !== n && JSON.parse(v).n.length === 512; } catch { return false; }
    }, jwk.n, { timeout: 30000 });
  });
  rmSync(dir, { recursive: true, force: true });
}
