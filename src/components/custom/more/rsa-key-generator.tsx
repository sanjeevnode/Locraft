import { seg, type Options, type OptionSpec } from '@/engines/kit';
import { jwkText, pkcs1PrivatePem, pkcs1PublicPem, pkcs8Pem, spkiPem, type KeySet, type KeySpec } from '@/engines/more/lib/dev-security-keys';
import { KeyStudio, type KeyOutput } from './key-pair-generator';

const SPECS: OptionSpec[] = [seg('bits', 'Key size', '2048', [['2048', '2048 bits'], ['3072', '3072 bits'], ['4096', '4096 bits']])];
const keySpec = (o: Options): KeySpec => ({ alg: 'RSA', bits: Number(o.bits) });

async function buildRsa(k: KeySet): Promise<KeyOutput> {
  return {
    panels: [
      { id: 'public', title: 'Public key', formats: [
        { id: 'spki', label: 'SPKI', text: spkiPem(k), file: 'public-key.pem' },
        { id: 'pkcs1', label: 'PKCS#1', text: pkcs1PublicPem(k), file: 'public-key-pkcs1.pem' },
        { id: 'jwk', label: 'JWK', text: jwkText(k.publicJwk), file: 'public-key.jwk.json' },
      ], note: 'Share this one freely.' },
      { id: 'private', title: 'Private key', formats: [
        { id: 'pkcs8', label: 'PKCS#8', text: pkcs8Pem(k), file: 'private-key.pem' },
        { id: 'pkcs1', label: 'PKCS#1', text: pkcs1PrivatePem(k), file: 'private-key-pkcs1.pem' },
        { id: 'jwk', label: 'JWK', text: jwkText(k.privateJwk), file: 'private-key.jwk.json' },
      ], note: 'Keep it secret.' },
    ],
    facts: [
      ['Size', `${k.bits} bits`],
      ['Public exponent', '65537 (AQAB)'],
      ['JWK thumbprint (kid)', k.thumbprint],
    ],
    zipName: `rsa-${k.bits}-keys.zip`,
    notice: { tone: 'info', title: 'Save the private key now', text: 'It exists only in this tab. PKCS#8 ("BEGIN PRIVATE KEY") suits most software; PKCS#1 ("BEGIN RSA PRIVATE KEY") is for older tools. Both hold the same key.' },
  };
}

/** RSA Key Generator: one RSA key pair, exponent 65537, as PKCS#8, PKCS#1, SPKI and JWK. */
export default function RsaKeyGenerator({ slug, name }: { slug: string; name: string }) {
  return <KeyStudio slug={slug} name={name} specs={SPECS} keySpec={keySpec} build={buildRsa} />;
}
