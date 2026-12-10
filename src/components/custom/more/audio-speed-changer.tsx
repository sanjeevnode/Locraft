// Hands-on tool of the media-audio-edit batch: open, adjust, listen, download a WAV.
import { AudioEffectTool } from '@/engines/more/lib/media-audio-edit-ui';
import { SPEED } from '@/engines/more/lib/media-audio-edit-effects';

export default function AudioSpeedChanger({ slug, name }: { slug: string; name: string }) {
  return <AudioEffectTool slug={slug} name={name} spec={SPEED} />;
}
