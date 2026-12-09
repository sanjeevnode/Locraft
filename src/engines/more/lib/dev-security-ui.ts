// A small React helper shared by the dev-security hands-on tools (2FA code generator and the key generators).
import { useEffect } from 'react';

/**
 * Keeps text typed before the tool came to life. The tool's boxes are in the page's HTML from the start, so a fast
 * typist (or a pasted secret) can fill one while the script is still starting; React would then show its own empty
 * value at the next update and the text would be lost. Once, when the tool starts, any text already in the boxes
 * (found by the ids Field gives them, "opt-<id>") is taken into the tool's state.
 */
export function useEarlyTyping(ids: string[], take: (id: string, value: string) => void) {
  useEffect(() => {
    for (const id of ids) {
      const box = document.getElementById(`opt-${id}`);
      if (box instanceof HTMLInputElement || box instanceof HTMLTextAreaElement) {
        if (box.value) take(id, box.value);
      }
    }
    // Only once, at the start.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
