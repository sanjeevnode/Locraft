// Batch: developer security. Keys and secrets: 2FA codes, HMACs, JWTs, key pairs, text encryption and random
// secrets, all made with Web Crypto on the device.
// Each row: name, one-line description, formats ('' for no file), tile code, runner, and own "How it works" steps.
import type { MoreSection } from '../registry';

export const sections: MoreSection[] = [
  { category: 'dev', group: 'Keys and secrets', rows: [
    ['2FA Code Generator', 'See the current and next two-factor codes for a TOTP secret or otpauth link.', 'TOTP', 'pr', 'custom', [
      ['Paste the secret', 'Use the Base32 key or the otpauth:// link a site gave you when you set up 2FA.'],
      ['Read the code', 'The current and next codes update every second, with the time left.'],
      ['Nothing is kept', 'The secret stays in this tab and is gone when you close it.'],
    ]],
    ['HMAC Generator', 'Sign a message with a secret key using HMAC-SHA-256 or another hash.', 'TXT', 'cat', 'text'],
    ['JWT Generator', 'Build and sign a JSON Web Token with a secret or a private key.', 'JWT', 'cat', 'text'],
    ['JWT Signature Verifier', 'Check that a JWT was signed with your key and has not expired.', 'JWT', 'cat', 'text'],
    ['Key Pair Generator', 'Create RSA, ECDSA or Ed25519 key pairs as PEM, JWK and OpenSSH.', 'PEM,JWK', 'pr', 'custom', [
      ['Choose the key type', 'ECDSA P-256 suits most uses. RSA works with older systems.'],
      ['Copy or download', 'Pick a format for each key, then copy it or save it as a file.'],
      ['Keep the private key safe', 'Keys are made in this tab with Web Crypto and are never sent or saved.'],
    ]],
    ['SSH Key Generator', 'Create an Ed25519 or RSA key for SSH, with its fingerprint.', 'SSH', 'pr', 'custom', [
      ['Choose the key type', 'Ed25519 is short, fast and supported by OpenSSH 6.5 and later.'],
      ['Add a comment', 'It ends the public key line, so you can tell your keys apart.'],
      ['Save both files', 'Put the private key in ~/.ssh and the public line on the server.'],
    ]],
    ['RSA Key Generator', 'Create an RSA key pair as PKCS#8, PKCS#1, SPKI and JWK.', 'PEM,JWK', 'pr', 'custom', [
      ['Choose the size', '2048 bits is the usual minimum. Choose 3072 or 4096 for keys that must last.'],
      ['Pick the formats', 'PKCS#8 and SPKI suit most software. PKCS#1 is for older tools.'],
      ['Copy or download', 'Keys are made in this tab with Web Crypto and are never sent or saved.'],
    ]],
    ['Encrypt Text', 'Lock text with a passphrase using AES-256-GCM, as one Base64 string.', 'TXT', 'pr', 'text'],
    ['Decrypt Text', 'Unlock text made by Encrypt Text, using the same passphrase.', 'TXT', 'pr', 'text'],
    ['Secret Key Generator', 'Make random keys as hex, Base64 and Base64URL for APIs and apps.', '', 'cat', 'text'],
    ['Random String Generator', 'Make random strings from letters, digits, symbols or your own characters.', '', 'cat', 'text'],
    ['Nano ID Generator', 'Make short, URL-safe unique IDs and see how likely a repeat is.', '', 'cat', 'text'],
    ['PIN Generator', 'Make random PINs that avoid common choices, dates and easy patterns.', '', 'pr', 'text'],
    ['Passphrase Generator', 'Make strong, easy-to-type passphrases from random everyday words.', '', 'pr', 'text'],
  ] },
];
