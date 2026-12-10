// Hands-on tool of the media-audio-edit batch: open, adjust, listen, download a WAV.
import { AudioEffectTool } from '@/engines/more/lib/media-audio-edit-ui';
import { NORMALIZE } from '@/engines/more/lib/media-audio-edit-effects';

export default function AudioNormalizer({ slug, name }: { slug: string; name: string }) {
  return <AudioEffectTool slug={slug} name={name} spec={NORMALIZE} />;
}
