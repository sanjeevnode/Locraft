import { useEffect, useState } from 'react';
import { Icon } from '@/components/ui/Icon';
import { openWithFiles } from '@/lib/handoff';
import { acceptLists, fits } from '@/lib/match';
import { nextSteps } from '@/tools/recommend';
import { tileUrl, toolBySlug, toolUrl, type Tool } from '@/tools/registry';

type Result = { blob: Blob; name: string };

/**
 * Multi-step work without downloading in between: send this tool's results straight into the
 * next tool (remove background → crop → resize → compress…). Only tools that open the results show.
 */
export function ContinueWith({ slug, results }: { slug: string; results: Result[] }) {
  const [tools, setTools] = useState<Tool[]>([]);
  const [busy, setBusy] = useState(false);
  const key = results.map((r) => r.name).join('|');

  useEffect(() => {
    const tool = toolBySlug.get(slug);
    if (!tool || !results.length) { setTools([]); return; }
    let alive = true;
    acceptLists().then((lists) => {
      const sample = { name: results[0].name, type: results[0].blob.type };
      const ok = nextSteps(tool, 10).filter((t) => {
        const accept = lists.get(t.slug);
        return accept !== undefined && accept !== '' && fits(accept, sample) !== 'no';
      });
      if (alive) setTools(ok.slice(0, 4));
    });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, key]);

  if (!tools.length) return null;
  return (
    <div className="continue">
      <span className="continue__label"><Icon name="arrow-right" size={16} />Continue with</span>
      {tools.map((t) => (
        <button key={t.slug} type="button" className="recent__link" disabled={busy}
          onClick={() => { setBusy(true); openWithFiles(toolUrl(t), results); }}>
          <img src={tileUrl(t.tile)} alt="" width="20" height="20" />{t.name}
        </button>
      ))}
    </div>
  );
}
