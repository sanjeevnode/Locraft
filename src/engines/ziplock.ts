// Locked ZIPs with zip.js (BSD): lock files with a password (AES-256 or ZipCrypto) and open
// locked ZIPs. This module is only imported from an engine's run(), so zip.js downloads only on
// the pages that need it. The "native" build compresses with the browser's own CompressionStream
// (or zip.js's embedded JavaScript fallback): no WebAssembly file and no worker to fetch.
import { ToolError } from './errors';
import type { Output, Progress } from './kit';
import { formatBytes } from '@/lib/format';
import { uniqueNames } from '@/lib/download';

/** Refuse archives that would expand past this, to protect the device from "zip bombs". */
const MAX_EXPANDED = 1.5 * 1024 ** 3;

export type LockMethod = 'aes' | 'zipcrypto';

type ZipJs = typeof import('@zip.js/zip.js/lib/zip-core-native.js');
let ready: Promise<ZipJs> | undefined;
/** Loads zip.js once and keeps it on the main thread: no workers to start under the page's security policy. */
function zipjs() {
  ready ??= import('@zip.js/zip.js/lib/zip-core-native.js').then((z) => {
    z.configure({ useWebWorkers: false });
    return z;
  });
  return ready;
}

/** The path inside the ZIP: the folder path when the file came from a picked folder, else its name. */
function entryName(f: File): string {
  const path = (f.webkitRelativePath || f.name).replace(/\\/g, '/').replace(/^(\.?\/)+/, '');
  return path || f.name || 'file';
}

/** Puts the files in one ZIP, each one encrypted with the password. */
export async function lockFiles(files: File[], password: string, method: LockMethod, progress: Progress): Promise<Blob> {
  const { ZipWriter, BlobReader, BlobWriter } = await zipjs();
  const names = uniqueNames(files.map(entryName));
  const total = files.reduce((s, f) => s + f.size, 0) || 1;
  const writer = new ZipWriter(new BlobWriter('application/zip'), {
    password,
    zipCrypto: method === 'zipcrypto',
    encryptionStrength: 3,
    level: 6,
    useWebWorkers: false,
  });
  let done = 0;
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    await writer.add(names[i], new BlobReader(f), {
      lastModDate: f.lastModified ? new Date(f.lastModified) : undefined,
      onprogress: (n) => { progress(Math.min(0.99, (done + n) / total)); },
    });
    done += f.size;
    progress(Math.min(0.99, done / total));
  }
  const blob = await writer.close();
  progress(1);
  return blob;
}

/** Opens a ZIP that has locked entries. Folder paths and names stay as they are in the archive. */
export async function unlockZip(file: File, password: string, progress: Progress): Promise<Output[]> {
  const z = await zipjs();
  // Names are kept exactly as stored, the same as for unlocked ZIPs.
  const reader = new z.ZipReader(new z.BlobReader(file), { useWebWorkers: false, filenameValidation: 'tolerant' });
  try {
    let entries;
    try { entries = await reader.getEntries(); }
    catch { throw new ToolError('damaged_file', `“${file.name}” could not be opened as a ZIP archive. It may be damaged.`); }
    const files = entries.filter((e) => !e.directory);
    if (!files.length) throw new ToolError('invalid_input', 'This archive is empty.');
    const total = files.reduce((s, e) => s + e.uncompressedSize, 0);
    if (total > MAX_EXPANDED) throw new ToolError('too_large', `This archive would expand to ${formatBytes(total)}, which is too much for this device.`);
    const out: Output[] = [];
    let done = 0;
    for (const e of files) {
      let blob: Blob;
      try {
        blob = await e.getData(new z.BlobWriter('application/octet-stream'), {
          password: e.encrypted ? password : undefined,
          onprogress: (n) => { progress(Math.min(0.99, (done + n) / (total || 1))); },
        });
      } catch (err) {
        throw explain(err, e.encrypted, z);
      }
      out.push({ blob, name: e.filename });
      done += e.uncompressedSize;
    }
    progress(1);
    return out;
  } finally {
    await reader.close().catch(() => undefined);
  }
}

function explain(err: unknown, encrypted: boolean, z: ZipJs): ToolError {
  const msg = (err as Error)?.message;
  if (msg === z.ERR_INVALID_PASSWORD) return new ToolError('password_protected', 'The password is wrong.');
  if (msg === z.ERR_ENCRYPTED) return new ToolError('password_protected', 'This ZIP is locked. Type its password, then try again.');
  if (msg === z.ERR_UNSUPPORTED_ENCRYPTION) return new ToolError('unsupported_format', 'This ZIP uses a kind of lock that cannot be opened here. Try 7-Zip.');
  if (msg === z.ERR_UNSUPPORTED_COMPRESSION) return new ToolError('unsupported_format', 'This ZIP uses a kind of compression that cannot be opened here. Try 7-Zip.');
  // A locked entry that unpacks into nonsense: almost always a wrong password that passed the quick check.
  if (encrypted) return new ToolError('password_protected', 'The password is wrong, or the ZIP is damaged.');
  return new ToolError('damaged_file', 'Part of this ZIP could not be unpacked. It may be damaged.');
}
