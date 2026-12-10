import { useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { clearAllData, clearHistory, timeAgo, useHistory } from '@/lib/history';
import { tileUrl, toolBySlug, toolUrl } from '@/tools/registry';
import type { OptionValue } from '@/engines/kit';

function summary(options?: Record<string, OptionValue>) {
  if (!options) return '';
  return Object.entries(options)
    .filter(([, v]) => v !== '' && v !== false)
    .slice(0, 4)
    .map(([k, v]) => `${k.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()} ${v === true ? 'on' : String(v).replace(/^image\/(.*)$/, (_m, f: string) => (f === 'jpeg' ? 'JPG' : f === 'webp' ? 'WebP' : f.toUpperCase()))}`)
    .join(' · ');
}

/** Everything done with Locraft in this browser: tool, when, how many files and the settings. */
export default function HistoryList() {
  const list = useHistory();
  const [cleared, setCleared] = useState<string | null>(null);
  const entries = list.filter((e) => toolBySlug.has(e.slug));

  return (
    <div className="history">
      <div className="history__actions">
        <Button variant="secondary" icon="trash" disabled={!entries.length} onClick={() => { clearHistory(); setCleared('History cleared'); }}>Clear history</Button>
        <Button variant="ghost" onClick={async () => {
          if (!confirm('Remove everything Locraft keeps in this browser: history, favourites, theme, tool settings and offline copies?')) return;
          await clearAllData();
          setCleared('Everything Locraft kept in this browser is removed');
        }}>Clear all data on this device</Button>
      </div>
      {cleared ? <Alert tone="success" title={cleared}>Nothing else was stored anywhere.</Alert> : null}
      {entries.length === 0 ? (
        <div className="empty"><p>No history yet.</p><p>Tools you use appear here. Only the tool, the time and the settings are kept, never your files.</p></div>
      ) : (
        <ol className="history__list">
          {entries.map((e) => {
            const t = toolBySlug.get(e.slug)!;
            const s = summary(e.options);
            return (
              <li key={e.id} className="history__row">
                <img src={tileUrl(t.tile)} alt="" width="40" height="40" />
                <div className="history__main">
                  <a className="history__name" href={toolUrl(t)}>{t.name}</a>
                  <span className="history__meta">
                    <time dateTime={new Date(e.at).toISOString()}>{timeAgo(e.at)}</time>
                    {e.files ? ` · ${e.files} file${e.files === 1 ? '' : 's'}` : ''}
                    {s ? ` · ${s}` : ''}
                  </span>
                </div>
                <Button size="sm" variant="secondary" href={`${toolUrl(t)}?repeat=${e.id}`} icon="refresh">Use again</Button>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
