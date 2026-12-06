// RAR and 7Z extraction with libarchive.js (BSD). Its worker and WebAssembly build are served
// from Locraft itself (public/vendor/libarchive), so nothing is fetched from elsewhere.
import { ToolError } from './errors';
import type { Output } from './kit';
import { formatBytes } from '@/lib/format';

const MAX_EXPANDED = 1.5 * 1024 ** 3;

interface Entry { file: { name: string; size: number; extract(): Promise<File> }; path: string }

export async function extractArchive(file: File, password: string, progress: (f: number) => void): Promise<Output[]> {
  const { Archive } = await import('libarchive.js');
  Archive.init({ workerUrl: new URL('/vendor/libarchive/worker-bundle.js', location.origin).href });
  let archive;
  try { archive = await Archive.open(file); }
  catch { throw new ToolError('damaged_file', `“${file.name}” could not be opened. It may be damaged or not really a ${file.name.split('.').pop()?.toUpperCase()} archive.`); }
  try {
    if (await archive.hasEncryptedData()) {
      if (!password) throw new ToolError('password_protected', 'This archive is password-protected. Type the password in the settings, then try again.');
      await archive.usePassword(password);
    }
    const entries = (await archive.getFilesArray()) as Entry[];
    const total = entries.reduce((s, e) => s + (e.file.size || 0), 0);
    if (total > MAX_EXPANDED) throw new ToolError('too_large', `This archive would expand to ${formatBytes(total)}, which is too much for this device.`);
    if (!entries.length) throw new ToolError('invalid_input', 'This archive is empty.');
    const out: Output[] = [];
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      let data: File;
      try { data = await e.file.extract(); }
      catch { throw new ToolError(password ? 'password_protected' : 'damaged_file', password ? 'That password is not right for this archive, or the archive is damaged.' : `“${e.path}${e.file.name}” could not be extracted. The archive may be damaged.`); }
      out.push({ blob: data, name: `${e.path}${e.file.name}`.replace(/^\/+/, '') });
      progress((i + 1) / entries.length);
    }
    return out;
  } finally {
    await archive.close().catch(() => undefined);
  }
}
