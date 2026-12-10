// Engines for src/tools/more/media-audio-make.ts. Every tool in this batch is hands-on (a live preview, playback
// or the microphone), so there are no file or text engines here. The components are in
// src/components/custom/more/, the sound maths in ./lib/media-audio-make.ts and the file header reader in
// ./lib/media-audio-make-tags.ts.
import type { MoreEngines } from '../more';

export const FILE_ENGINES: MoreEngines['FILE_ENGINES'] = {};
export const TEXT_ENGINES: MoreEngines['TEXT_ENGINES'] = {};
