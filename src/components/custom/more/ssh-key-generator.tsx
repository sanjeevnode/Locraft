import { seg, txt, type Options, type OptionSpec } from '@/engines/kit';
import { opensshPrivate, randomart, sshFingerprint, sshKeygenLine, sshPublicLine, sshTypeName, type KeySet, type KeySpec } from '@/engines/more/lib/dev-security-keys';
import { KeyStudio, type KeyOutput } from './key-pair-generator';

const SPECS: OptionSpec[] = [
  seg('alg', 'Key type', 'Ed25519', [['Ed25519', 'Ed25519'], ['RSA', 'RSA']]),
  seg('bits', 'RSA size', '4096', [['3072', '3072'], ['4096', '4096']], (o) => o.alg === 'RSA'),
];
const EXTRA: OptionSpec[] = [txt('comment', 'Comment', '', 'For example, you@laptop')];
const keySpec = (o: Options): KeySpec => (o.alg === 'RSA' ? { alg: 'RSA', bits: Number(o.bits) } : { alg: 'Ed25519' });

async function buildSsh(k: KeySet, o: Options): Promise<KeyOutput> {
  // A comment is one line of plain text at the end of the public key line.
  const comment = String(o.comment ?? '').replace(/[\r\n]+/g, ' ').trim();
  const file = k.spec.alg === 'RSA' ? 'id_rsa' : 'id_ed25519';
  const fp = await sshFingerprint(k.sshBlob);
  return {
    panels: [
      { id: 'public', title: 'Public key', formats: [{ id: 'ssh', label: 'OpenSSH', text: `${sshPublicLine(k, comment)}\n`, file: `${file}.pub` }], note: 'Add this line to ~/.ssh/authorized_keys on the server, or paste it into GitHub or GitLab.' },
      { id: 'private', title: 'Private key', formats: [{ id: 'openssh', label: 'OpenSSH', text: opensshPrivate(k, comment), file }], note: <>Save it as ~/.ssh/{file} and run <code className="ds-cmd">chmod 600 ~/.ssh/{file}</code>.</> },
    ],
    facts: [
      ['Fingerprint', sshKeygenLine(k, fp.text, comment)],
      ['Key type', k.spec.alg === 'RSA' ? `RSA, ${k.bits} bits` : 'Ed25519, 256 bits'],
    ],
    art: randomart(fp.digest, `${sshTypeName(k)} ${k.bits}`),
    zipName: `${file}.zip`,
    notice: { tone: 'warning', title: 'This private key has no passphrase', text: <>Anyone who gets the file can use it. To add a passphrase after saving it, run <code className="ds-cmd">ssh-keygen -p -f ~/.ssh/{file}</code>. Locraft keeps no copy of either key.</> },
  };
}

/** SSH Key Generator: an Ed25519 or RSA key in OpenSSH's own formats, with the fingerprint ssh-keygen shows. */
export default function SshKeyGenerator({ slug, name }: { slug: string; name: string }) {
  return <KeyStudio slug={slug} name={name} specs={SPECS} extra={EXTRA} keySpec={keySpec} build={buildSsh} />;
}
