// Engines for src/tools/more/media-video.ts. The editing tools are hands-on (src/components/custom/more/);
// Video Metadata is a file tool that reads each file's container and plays it briefly to measure it.
import { plural, type Engine } from '../kit';
import { VIDEO_ACCEPT, VIDEO_LABEL } from './lib/media-video';

export const FILE_ENGINES: Record<string, () => Engine> = {
  'video-metadata': () => ({
    mode: 'inspect', accept: VIDEO_ACCEPT, acceptLabel: VIDEO_LABEL, options: [],
    action: (n) => `Read ${plural(n, 'video')}`,
    note: 'Reads the file on this device. Large files are not loaded whole: only the headers are read.',
    run: async (file, _o, progress) => {
      const { parseContainer, fileReader } = await import('./lib/media-video-parse');
      const { metadataRows } = await import('./lib/media-video-meta');
      const { probe, measureFps } = await import('./lib/media-video-render');
      progress(0.1);
      const info = await parseContainer(fileReader(file), file.size).catch(() => null);
      progress(0.4);
      const url = URL.createObjectURL(file);
      let measured = null;
      try {
        const p = await probe(url).catch(() => null);
        const hasFps = info?.tracks.some((t) => t.kind === 'video' && t.fps);
        const fps = p && !hasFps ? await measureFps(url).catch(() => null) : null;
        measured = p ? { ...p, fps } : null;
      } finally { URL.revokeObjectURL(url); }
      progress(1);
      const rows = metadataRows(file.size, info, measured);
      if (!info && !measured) return { tone: 'danger', note: 'This does not look like a video this browser or Locraft can read. MP4, MOV, WebM and MKV files are read in detail.', rows };
      if (!info) return { tone: 'warning', note: 'The container could not be read in detail, so only what the browser measured is shown. MP4, MOV, WebM and MKV files are read in detail.', rows };
      if (!measured) return { tone: 'warning', note: 'This browser cannot play this video, so the details come from the file alone.', rows };
      return { rows };
    },
  }),
};
