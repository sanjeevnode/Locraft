import { useEffect, useMemo, useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Loading } from '@/components/ui/PaperStack';
import { Button } from '@/components/ui/Button';
import { SearchField } from '@/components/ui/SearchField';
import { CATEGORIES, TOOLS, tileUrl, toolUrl } from '@/tools/registry';
import { api, ApiError } from './api';

/**
 * The control center: switch a tool off while it is being fixed. Visitors then see a notice in its
 * place, and its cards say "Paused". The list reaches every visitor within about a minute.
 */
export function ToolSwitches({ onSignedOut }: { onSignedOut: () => void }) {
  const [off, setOff] = useState<string[] | null>(null);
  const [query, setQuery] = useState('');
  const [onlyOff, setOnlyOff] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fail = (e: unknown) => {
    if (e instanceof ApiError && e.status === 401) onSignedOut();
    else setError('That change was not saved. Try again.');
  };
  useEffect(() => { api<{ off: string[] }>('tools').then((r) => setOff(r.off)).catch(fail); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function save(slugs: string[], on: boolean) {
    if (!off) return;
    const before = off;
    setOff(on ? off.filter((s) => !slugs.includes(s)) : [...new Set([...off, ...slugs])]);
    setSaving(true); setError(null);
    try { setOff((await api<{ off: string[] }>('tools', { slugs, on })).off); } catch (e) { setOff(before); fail(e); }
    setSaving(false);
  }

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    return CATEGORIES.map((c) => ({
      c,
      tools: TOOLS.filter((t) => t.category === c.id && (!q || t.name.toLowerCase().includes(q)) && (!onlyOff || off?.includes(t.slug))),
    })).filter((g) => g.tools.length);
  }, [query, onlyOff, off]);

  if (!off) return error ? <Alert tone="danger">{error}</Alert> : <Loading label="Loading the tools" />;

  return (
    <div className="switches">
      <p className="muted">Switch a tool off while you fix it. Visitors see a notice in its place, and its cards say “Paused”. Changes reach everyone within about a minute.</p>
      <div className="admin-filters">
        <SearchField value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a tool" label="Find a tool" shortcut={null} />
        <div className="seg" role="group" aria-label="Show">
          <button type="button" className={!onlyOff ? 'on' : ''} aria-pressed={!onlyOff} onClick={() => setOnlyOff(false)}>All {TOOLS.length}</button>
          <button type="button" className={onlyOff ? 'on' : ''} aria-pressed={onlyOff} onClick={() => setOnlyOff(true)}>Off {off.length}</button>
        </div>
        {off.length ? <Button size="sm" onClick={() => save(off, true)} disabled={saving}>Turn all back on</Button> : null}
      </div>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {!groups.length ? <p className="muted admin-empty">{onlyOff ? 'Every tool is on.' : 'No tool matches that.'}</p> : null}
      {groups.map(({ c, tools }) => (
        <section key={c.id} className="switches__group" aria-label={c.title}>
          <h2 className="h-card">{c.title}</h2>
          <ul className="switches__list">
            {tools.map((t) => {
              const on = !off.includes(t.slug);
              return (
                <li key={t.slug} className={['switches__row', on ? '' : 'is-off'].join(' ')}>
                  <img src={tileUrl(t.tile)} alt="" width="32" height="32" loading="lazy" />
                  <a href={toolUrl(t)} className="switches__name">{t.name}</a>
                  <span className="switches__state">{on ? 'On' : 'Off'}</span>
                  <button type="button" role="switch" className="switch" aria-checked={on} aria-label={`${t.name} on`} disabled={saving} onClick={() => save([t.slug], !on)} />
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
