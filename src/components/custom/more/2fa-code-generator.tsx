import { useEffect, useMemo, useRef, useState } from 'react';
import type { QRCode } from 'qrcode';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { Field } from '@/components/tool/Field';
import { secret, seg, txt } from '@/engines/kit';
import { recordUse } from '@/lib/history';
import { groupCode, hmacKey, hotp, InputError, otpauthUri, readOtpInput, type OtpHash, type OtpSettings } from '@/engines/more/lib/dev-security';
import { useEarlyTyping } from '@/engines/more/lib/dev-security-ui';
// Inlined, so these styles load only on this batch's pages, not on every tool page.
import css from './dev-security.css?inline';

const SPEC = {
  secret: secret('totpSecret', 'Secret key or otpauth:// link', 'JBSWY3DPEHPK3PXP or otpauth://totp/…'),
  digits: seg('digits', 'Digits', '6', [['6', '6'], ['8', '8']]),
  period: seg('period', 'New code every', '30', [['30', '30 s'], ['60', '60 s']]),
  hash: seg('hash', 'Algorithm', 'SHA-1', [['SHA-1', 'SHA-1'], ['SHA-256', 'SHA-256'], ['SHA-512', 'SHA-512']]),
  issuer: txt('issuer', 'Issuer', '', 'For example, GitHub'),
  account: txt('account', 'Account', '', 'For example, you@example.com'),
};
const EXAMPLE = 'JBSWY3DPEHPK3PXP';

type Parsed = { ok: true; s: OtpSettings } | { ok: false; title: string; text?: string } | null;

/** The wall clock in milliseconds, refreshed just after each new second. Null until the page has started. */
function useNow(): number | null {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    let t = 0;
    const tick = () => {
      const n = Date.now();
      setNow(n);
      clearTimeout(t);
      t = window.setTimeout(tick, 1000 - (n % 1000) + 10);
    };
    tick();
    const onShow = () => { if (!document.hidden) tick(); };
    document.addEventListener('visibilitychange', onShow);
    return () => { clearTimeout(t); document.removeEventListener('visibilitychange', onShow); };
  }, []);
  return now;
}

/** True when the person asked their device for less motion. */
function useReducedMotion(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    const q = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!q) return;
    const update = () => setReduce(q.matches);
    update();
    q.addEventListener('change', update);
    return () => q.removeEventListener('change', update);
  }, []);
  return reduce;
}

/** A QR code drawn as one SVG path, one square per dark module, with a 4-module quiet zone. */
function QrSvg({ qr, label }: { qr: QRCode; label: string }) {
  const { size } = qr.modules;
  const d = useMemo(() => {
    let p = '';
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size;) {
        if (!qr.modules.get(y, x)) { x++; continue; }
        let run = 1;
        while (x + run < size && qr.modules.get(y, x + run)) run++;
        p += `M${x + 4} ${y + 4}h${run}v1h-${run}z`;
        x += run;
      }
    }
    return p;
  }, [qr, size]);
  return (
    <svg className="tfa-qr" viewBox={`0 0 ${size + 8} ${size + 8}`} role="img" aria-label={label} shapeRendering="crispEdges">
      <rect className="tfa-qr__bg" width={size + 8} height={size + 8} />
      <path className="tfa-qr__fg" d={d} />
    </svg>
  );
}

async function copy(text: string) {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

/** Time-based one-time codes (RFC 6238) from a secret, worked out in this tab every second. */
export default function TwoFactorCodes({ slug, name }: { slug: string; name: string }) {
  const [secretText, setSecretText] = useState('');
  const [digits, setDigits] = useState(6);
  const [period, setPeriod] = useState(30);
  const [hash, setHash] = useState<OtpHash>('SHA-1');
  const [issuer, setIssuer] = useState('');
  const [account, setAccount] = useState('');
  const [showQr, setShowQr] = useState(false);
  const [qr, setQr] = useState<QRCode | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [codes, setCodes] = useState<{ id: string; now: string; next: string } | null>(null);
  const recorded = useRef(false);
  const keyRef = useRef<{ id: string; key: Promise<CryptoKey> } | null>(null);
  const now = useNow();
  const reduce = useReducedMotion();
  // A secret pasted while the page was still starting is kept.
  useEarlyTyping(['totpSecret', 'issuer', 'account'], (id, v) => (id === 'totpSecret' ? setSecretText(v) : id === 'issuer' ? setIssuer(v) : setAccount(v)));

  const parsed: Parsed = useMemo(() => {
    if (!secretText.trim()) return null;
    try { return { ok: true, s: readOtpInput(secretText) }; } catch (e) {
      if (e instanceof InputError) return { ok: false, title: e.title, text: e.detail };
      return { ok: false, title: 'This secret cannot be read' };
    }
  }, [secretText]);

  // A pasted otpauth:// link brings its own settings.
  const fromLink = parsed?.ok && /^\s*otpauth:/i.test(secretText) ? parsed.s : null;
  useEffect(() => {
    if (!fromLink) return;
    setDigits(fromLink.digits ?? 6);
    setPeriod(fromLink.period ?? 30);
    setHash(fromLink.hash ?? 'SHA-1');
    setIssuer(fromLink.issuer ?? '');
    setAccount(fromLink.account ?? '');
  }, [fromLink]);

  const settings = parsed?.ok ? parsed.s : null;
  const counter = now === null ? null : Math.floor(now / 1000 / period);
  const id = settings && counter !== null ? `${settings.base32}|${hash}|${digits}|${period}|${counter}` : '';

  useEffect(() => {
    if (!settings || counter === null) return;
    let alive = true;
    const keyId = `${settings.base32}|${hash}`;
    if (keyRef.current?.id !== keyId) keyRef.current = { id: keyId, key: hmacKey(settings.secret, hash) };
    const thisId = id;
    keyRef.current.key
      .then((k) => Promise.all([hotp(k, counter, digits), hotp(k, counter + 1, digits)]))
      .then(([a, b]) => {
        if (!alive) return;
        setCodes({ id: thisId, now: a, next: b });
        // Count a use once, when the first real code appears. The secret itself is never recorded.
        if (!recorded.current) { recorded.current = true; recordUse(slug, 0); }
      })
      .catch(() => { if (alive) setCodes(null); });
    return () => { alive = false; };
  }, [settings, hash, digits, period, counter, id, slug]);

  const uri = settings ? otpauthUri({ base32: settings.base32, issuer, account, hash, digits, period }) : '';
  useEffect(() => {
    if (!showQr || !uri) { setQr(null); return; }
    let alive = true;
    import('qrcode').then((m) => { if (alive) setQr(m.default.create(uri, { errorCorrectionLevel: 'M' })); }).catch(() => { if (alive) setQr(null); });
    return () => { alive = false; };
  }, [showQr, uri]);

  const shown = codes && codes.id === id ? codes : null;
  const sec = now === null ? 0 : Math.floor(now / 1000);
  const left = period - (sec % period);
  const flash = (key: string) => { setCopied(key); setTimeout(() => setCopied((c) => (c === key ? null : c)), 1500); };
  const copyCode = async (code: string, key: string) => { if (await copy(code)) flash(key); };

  // C copies the current code when no text box has focus.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented || e.key.toLowerCase() !== 'c') return;
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, select, [contenteditable="true"]')) return;
      if (shown) { e.preventDefault(); copyCode(shown.now, 'now'); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const short = settings && settings.secret.length < 10;
  const periodNote = period !== 30 && period !== 60 ? `The link sets a new code every ${period} seconds.` : null;

  return (
    <div className="tfa" aria-label={name} role="region">
      <style>{css}</style>
      <section className="ds-card tfa-setup" aria-labelledby="tfa-setup-title">
        <div className="ds-card__head">
          <h2 className="ds-card__title" id="tfa-setup-title">Your secret</h2>
          {!secretText ? <Button size="sm" variant="ghost" onClick={() => setSecretText(EXAMPLE)}>Try an example</Button> : <Button size="sm" variant="ghost" onClick={() => { setSecretText(''); setShowQr(false); }}>Clear</Button>}
        </div>
        <Field spec={SPEC.secret} value={secretText} onChange={(v) => setSecretText(String(v))} />
        {parsed && !parsed.ok ? <Alert tone="danger" title={parsed.title}>{parsed.text}</Alert> : null}
        {short ? <Alert tone="warning" title="This key is short">It has {settings!.secret.length * 8} bits. Most sites use 80 to 160 bits, so check that you copied all of it.</Alert> : null}
        <div className="tfa-settings">
          <Field spec={SPEC.digits} value={String(digits)} onChange={(v) => setDigits(Number(v))} />
          <Field spec={SPEC.period} value={String(period)} onChange={(v) => setPeriod(Number(v))} />
          <Field spec={SPEC.hash} value={hash} onChange={(v) => setHash(v as OtpHash)} />
        </div>
        {fromLink ? <p className="ds-note"><Icon name="info" size={16} />Settings taken from the link. {periodNote}</p> : null}
        <p className="ds-note"><Icon name="lock" size={16} />Keep this secret private: anyone who has it can make your codes. It is not saved anywhere and is gone when you close this tab.</p>
      </section>

      <section className="ds-card tfa-stage" aria-labelledby="tfa-code-title" aria-busy={Boolean(settings) && !shown}>
        <h2 className="tfa-label" id="tfa-code-title">Current code</h2>
        <p className={['tfa-code', shown ? '' : 'tfa-code--empty'].join(' ')} aria-live="polite" aria-atomic="true">
          {shown ? groupCode(shown.now) : settings ? 'Working…' : 'No secret yet'}
        </p>
        <Button variant="primary" size="lg" icon={copied === 'now' ? 'check' : 'copy'} disabled={!shown} onClick={() => shown && copyCode(shown.now, 'now')}>
          {copied === 'now' ? 'Copied' : 'Copy code'}
        </Button>
        <div className="tfa-time" aria-hidden={!shown}>
          {/* The bar glides through each second towards where it will be at the next tick; with reduced motion it steps once a second. */}
          <div className="tfa-bar"><span key={counter ?? 0} style={{ transform: `scaleX(${shown ? (reduce ? left : left - 1) / period : 0})` }} /></div>
          <p className="tfa-left">{shown ? <>Changes in <b>{left} s</b></> : `A new code every ${period} seconds`}</p>
        </div>
        <div className="tfa-next">
          <span>Next code</span>
          <b>{shown ? groupCode(shown.next) : '—'}</b>
          <Button size="sm" variant="ghost" icon={copied === 'next' ? 'check' : 'copy'} disabled={!shown} onClick={() => shown && copyCode(shown.next, 'next')}>{copied === 'next' ? 'Copied' : 'Copy'}</Button>
        </div>
        <p className="ds-note tfa-keys"><span><span className="tfa-kbd">Press <kbd>C</kbd> to copy the code. </span>Codes use this device's clock: if they are refused, check that it is set automatically.</span></p>
      </section>

      <section className="ds-card tfa-app" aria-labelledby="tfa-app-title">
        <div className="ds-card__head">
          <h2 className="ds-card__title" id="tfa-app-title">Add to an authenticator app</h2>
          <Button size="sm" variant="secondary" icon={showQr ? 'eye-off' : 'eye'} aria-expanded={showQr} aria-controls="tfa-qr-area" disabled={!settings} onClick={() => setShowQr((s) => !s)}>
            {showQr ? 'Hide QR code' : 'Show QR code'}
          </Button>
        </div>
        <div className="tfa-names">
          <Field spec={SPEC.issuer} value={issuer} onChange={(v) => setIssuer(String(v))} />
          <Field spec={SPEC.account} value={account} onChange={(v) => setAccount(String(v))} />
        </div>
        <div id="tfa-qr-area" className="tfa-qr-area" hidden={!showQr || !settings}>
          {qr ? <QrSvg qr={qr} label={`QR code for ${issuer || 'this'} account ${account}`.trim()} /> : null}
          <div className="tfa-link">
            <Alert tone="warning" title="This QR code holds your secret">Anyone who scans it can make your codes. Show it only to set up your own app, then hide it.</Alert>
            <label className="field__label" htmlFor="tfa-uri">otpauth:// link</label>
            <div className="tfa-uri">
              <input id="tfa-uri" className="textfield textfield--mono" readOnly value={showQr ? uri : ''} spellCheck={false} />
              <Button size="md" variant="secondary" icon={copied === 'uri' ? 'check' : 'copy'} onClick={() => copyCode(uri, 'uri')}>{copied === 'uri' ? 'Copied' : 'Copy'}</Button>
            </div>
          </div>
        </div>
        {!settings ? <p className="ds-note">Paste a secret first. The QR code and link are made from it with the settings above.</p> : null}
      </section>
    </div>
  );
}
