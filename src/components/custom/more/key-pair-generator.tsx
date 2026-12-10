import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { Field } from '@/components/tool/Field';
import { defaultOptions, seg, type Options, type OptionSpec } from '@/engines/kit';
import { downloadBlob } from '@/lib/download';
import { recordUse } from '@/lib/history';
import {
  generateKeySet, jwkText, pkcs8Pem, spkiPem, sshFingerprint, sshPublicLine, Unsupported, zipKeys, type KeySet, type KeySpec,
} from '@/engines/more/lib/dev-security-keys';
import { useEarlyTyping } from '@/engines/more/lib/dev-security-ui';
// Inlined, so these styles load only on this batch's pages, not on every tool page.
import css from './dev-security.css?inline';

export interface KeyFormat { id: string; label: string; text: string; file: string }
export interface KeyPanel { id: 'public' | 'private'; title: string; formats: KeyFormat[]; note?: ReactNode }
export interface KeyOutput {
  panels: KeyPanel[];
  facts: [label: string, value: string][];
  /** ssh-keygen's randomart picture, for SSH keys. */
  art?: string;
  zipName: string;
  notice: { tone: 'info' | 'warning'; title: string; text: ReactNode };
}

export interface KeyStudioProps {
  slug: string;
  name: string;
  /** Settings that need a new key (type, size). */
  specs: OptionSpec[];
  /** Settings that only change how the key is written (a comment). */
  extra?: OptionSpec[];
  keySpec: (o: Options) => KeySpec;
  build: (k: KeySet, o: Options) => Promise<KeyOutput>;
}

async function copy(text: string) {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}
// OpenSSH files (id_ed25519, id_ed25519.pub) are saved as plain bytes: given a text type, browsers add ".txt" to
// a name with no extension, and ssh would not find the file.
const typeOf = (file: string) => (file.endsWith('.json') ? 'application/json' : file.endsWith('.pem') ? 'application/x-pem-file' : 'application/octet-stream');
/** PEM keeps its 64-character lines whole (the box scrolls sideways when narrow); other forms wrap. */
const isPem = (text: string) => text.startsWith('-----BEGIN');
/** Rows for a key box where it cannot size itself: every line, wrapped at about 40 characters (a phone), 3 to 20 rows. */
const rowsFor = (text: string) => Math.min(20, Math.max(3, text.trimEnd().split('\n').reduce((n, l) => n + (isPem(text) ? 1 : Math.max(1, Math.ceil(l.length / 40))), 0) + 1));
const waitText = (s: KeySpec) => (s.alg === 'RSA' ? `Making a ${s.bits}-bit RSA key. Large RSA keys can take a few seconds.` : 'Making the key…');

/**
 * The shared screen of the key generators: settings and a button on top, then the public and private keys, each
 * in the format chosen, with Copy and Download, then facts (fingerprints) and one ZIP with every file.
 */
export function KeyStudio({ slug, name, specs, extra = [], keySpec, build }: KeyStudioProps) {
  const [options, setOptions] = useState<Options>(() => defaultOptions({ options: [...specs, ...extra] }));
  const [nonce, setNonce] = useState(0);
  const [keys, setKeys] = useState<{ id: string; set: KeySet } | null>(null);
  const [out, setOut] = useState<{ id: string; value: KeyOutput } | null>(null);
  const [error, setError] = useState<{ title: string; text: string } | null>(null);
  const [choice, setChoice] = useState<Record<string, string>>({});
  const [copied, setCopied] = useState<string | null>(null);
  const [said, setSaid] = useState('');
  const recorded = useRef(false);
  const titleId = useId();
  // A comment typed while the page was still starting is kept.
  useEarlyTyping([...specs, ...extra].filter((s) => s.kind === 'text').map((s) => s.id), (id, v) => setOptions((o) => ({ ...o, [id]: v })));

  const spec = keySpec(options);
  const genId = `${JSON.stringify(spec)}#${nonce}`;
  const extraKey = JSON.stringify(extra.map((e) => options[e.id]));

  useEffect(() => {
    let alive = true;
    setError(null);
    generateKeySet(spec)
      .then((set) => { if (alive) { setKeys({ id: genId, set }); setSaid(`New ${set.label} keys are ready.`); } })
      .catch((e) => {
        if (!alive) return;
        setKeys(null);
        setError(e instanceof Unsupported ? { title: 'Not available in this browser', text: e.message } : { title: 'The keys could not be made', text: String((e as Error)?.message || e) });
      });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [genId]);

  useEffect(() => {
    if (!keys) return;
    let alive = true;
    const id = `${keys.id}|${extraKey}`;
    build(keys.set, options).then((value) => { if (alive) setOut({ id, value }); }).catch((e) => { if (alive) setError({ title: 'The keys could not be written out', text: String((e as Error)?.message || e) }); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keys, extraKey]);

  const ready = keys && keys.id === genId && out && out.id === `${keys.id}|${extraKey}` ? out.value : null;
  const used = () => { if (!recorded.current) { recorded.current = true; recordUse(slug, 0); } };
  const flash = (key: string) => { setCopied(key); setTimeout(() => setCopied((c) => (c === key ? null : c)), 1500); };
  const fmtOf = (p: KeyPanel) => p.formats.find((f) => f.id === choice[p.id]) ?? p.formats[0];

  return (
    <div className="ds-keys" role="region" aria-label={name}>
      <style>{css}</style>
      <div className="text-options" aria-label={`${name} settings`}>
        {[...specs, ...extra].filter((o) => !o.when || o.when(options)).map((s) => (
          <Field key={s.id} spec={s} value={options[s.id]} onChange={(v) => setOptions((o) => ({ ...o, [s.id]: v }))} />
        ))}
        <div className="text-options__action">
          <Button variant="primary" icon="refresh" onClick={() => { used(); setNonce((x) => x + 1); }}>Make new keys</Button>
        </div>
      </div>

      {error ? <Alert tone={error.title.startsWith('Not available') ? 'warning' : 'danger'} title={error.title}>{error.text}</Alert> : null}
      {ready ? <Alert tone={ready.notice.tone} title={ready.notice.title}>{ready.notice.text}</Alert> : null}

      <div className="ds-keys__panels" aria-busy={!ready && !error}>
        {ready ? ready.panels.map((p) => {
          const f = fmtOf(p);
          const boxId = `${titleId}-${p.id}`;
          return (
            <section key={p.id} className={['ds-panel', p.id === 'private' ? 'ds-panel--private' : ''].join(' ')} aria-labelledby={`${boxId}-title`}>
              <div className="panel__head">
                <h2 className="ds-panel__title" id={`${boxId}-title`}>{p.title}</h2>
                <div className="panel__actions">
                  <Button size="sm" variant="secondary" icon={copied === p.id ? 'check' : 'copy'} onClick={async () => { used(); if (await copy(f.text)) flash(p.id); }}>{copied === p.id ? 'Copied' : 'Copy'}</Button>
                  <Button size="sm" variant="ghost" icon="download" onClick={() => { used(); downloadBlob(new Blob([f.text], { type: typeOf(f.file) }), f.file); }}>Download</Button>
                </div>
              </div>
              {p.formats.length > 1 ? (
                <div className="ds-panel__formats">
                  <Field spec={seg(`${p.id}Format`, `${p.title} format`, p.formats[0].id, p.formats.map((x) => [x.id, x.label]))} value={f.id} onChange={(v) => setChoice((c) => ({ ...c, [p.id]: String(v) }))} />
                </div>
              ) : null}
              <textarea className="textarea textarea--mono ds-key" readOnly value={f.text} spellCheck={false} aria-label={`${p.title}, ${f.label}`}
                wrap={isPem(f.text) ? 'off' : 'soft'} rows={rowsFor(f.text)} />
              <p className="ds-file">Saves as <code>{f.file}</code>{p.note ? <>. {p.note}</> : null}</p>
            </section>
          );
        }) : !error ? (
          <p className="ds-wait"><Icon name="clock" size={16} />{waitText(spec)}</p>
        ) : null}
      </div>

      {ready ? (
        <div className={['ds-facts', ready.art ? 'ds-facts--art' : ''].join(' ')}>
          <div className="kv">
            {ready.facts.map(([k, v], i) => (
              <div key={k} className="kv__row">
                <span className="kv__key">{k}</span>
                <code className="kv__value">{v}</code>
                <IconButton size="sm" icon={copied === `f${i}` ? 'check' : 'copy'} label={`Copy ${k}`} onClick={async () => { if (await copy(v)) flash(`f${i}`); }} />
              </div>
            ))}
          </div>
          {ready.art ? <pre className="ds-art" aria-label="Randomart picture of the key's fingerprint" tabIndex={0}>{ready.art}</pre> : null}
        </div>
      ) : null}

      {ready ? (
        <div className="ds-all">
          <Button variant="secondary" icon="download" onClick={async () => {
            used();
            const files = ready.panels.flatMap((p) => p.formats.map((f) => ({ name: f.file, text: f.text })));
            downloadBlob(await zipKeys(files), ready.zipName);
          }}>Download all as ZIP</Button>
          <p className="ds-note"><Icon name="shield" size={16} />Made in this tab with Web Crypto. Locraft never sees or keeps these keys.</p>
        </div>
      ) : null}
      <p className="lc-sr" role="status">{said}</p>
    </div>
  );
}

// ---------- Key Pair Generator ----------

const SPECS: OptionSpec[] = [
  seg('alg', 'Key type', 'ECDSA', [['ECDSA', 'ECDSA'], ['RSA', 'RSA'], ['Ed25519', 'Ed25519']]),
  seg('curve', 'Curve', 'P-256', [['P-256', 'P-256'], ['P-384', 'P-384']], (o) => o.alg === 'ECDSA'),
  seg('bits', 'RSA size', '3072', [['2048', '2048'], ['3072', '3072'], ['4096', '4096']], (o) => o.alg === 'RSA'),
];
const keySpec = (o: Options): KeySpec => (o.alg === 'RSA' ? { alg: 'RSA', bits: Number(o.bits) } : o.alg === 'Ed25519' ? { alg: 'Ed25519' } : { alg: 'ECDSA', curve: o.curve === 'P-384' ? 'P-384' : 'P-256' });
const SSH_FILE: Record<KeySpec['alg'], string> = { RSA: 'id_rsa.pub', ECDSA: 'id_ecdsa.pub', Ed25519: 'id_ed25519.pub' };

async function buildPair(k: KeySet): Promise<KeyOutput> {
  const base = k.label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-bit$/, '');
  const fp = await sshFingerprint(k.sshBlob);
  return {
    panels: [
      { id: 'public', title: 'Public key', formats: [
        { id: 'pem', label: 'PEM', text: spkiPem(k), file: 'public-key.pem' },
        { id: 'jwk', label: 'JWK', text: jwkText(k.publicJwk), file: 'public-key.jwk.json' },
        { id: 'ssh', label: 'OpenSSH', text: `${sshPublicLine(k)}\n`, file: SSH_FILE[k.spec.alg] },
      ], note: 'Share this one freely.' },
      { id: 'private', title: 'Private key', formats: [
        { id: 'pem', label: 'PEM (PKCS#8)', text: pkcs8Pem(k), file: 'private-key.pem' },
        { id: 'jwk', label: 'JWK', text: jwkText(k.privateJwk), file: 'private-key.jwk.json' },
      ], note: 'Keep it secret.' },
    ],
    facts: [
      ['Key type', k.label],
      ['JWK thumbprint (kid)', k.thumbprint],
      ['SSH fingerprint', fp.text],
    ],
    zipName: `${base}-key-pair.zip`,
    notice: { tone: 'info', title: 'Save the private key now', text: 'It exists only in this tab. Locraft keeps no copy, so a key that is not saved is gone when you leave the page.' },
  };
}

/** Key Pair Generator: RSA, ECDSA or Ed25519 keys as PEM, JWK and OpenSSH. */
export default function KeyPairGenerator({ slug, name }: { slug: string; name: string }) {
  return <KeyStudio slug={slug} name={name} specs={SPECS} keySpec={keySpec} build={buildPair} />;
}
