import { zipSync, type Zippable } from 'fflate';
import { uniqueNames } from '@/lib/download';

/** Bundles results into one ZIP. Files are stored without recompression: images and PDFs are already compressed. */
export async function zipFiles(files: { name: string; blob: Blob }[]): Promise<Blob> {
  const names = uniqueNames(files.map((f) => f.name));
  const entries: Zippable = {};
  for (let i = 0; i < files.length; i++) {
    entries[names[i]] = [new Uint8Array(await files[i].blob.arrayBuffer()), { level: 0 }];
  }
  return new Blob([zipSync(entries) as BlobPart], { type: 'application/zip' });
}
