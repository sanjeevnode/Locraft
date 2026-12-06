import { useEffect, useMemo, useRef, useState } from 'react';
import { Chip } from '@/components/ui/Chip';
import { SearchField } from '@/components/ui/SearchField';
import { Button } from '@/components/ui/Button';
import { useFavorites } from '@/lib/favorites';
import { countEmptySearch } from '@/lib/stats';
import { CATEGORIES, TOOLS, type Category } from '@/tools/registry';
import { readyFirst, searchTools } from '@/tools/search';
import { SITE } from '@/lib/site';
import { ToolCards } from './ToolGrid';

type Filter = 'all' | 'ready' | 'favourites' | Category;

/**
 * The searchable list of all tools on the home page. Reads ?q= and ?show=favourites from the URL.
 * With `inputId`, it follows a search box elsewhere on the page (the hero) instead of showing its own.
 */
export default function ToolBrowser({ inputId }: { inputId?: string }) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const { favorites } = useFavorites();
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const q = params.get('q');
    const outside = inputId ? document.getElementById(inputId) as HTMLInputElement | null : null;
    if (q) { setQuery(q); if (outside) outside.value = q; else inputRef.current?.focus(); }
    if (params.get('show') === 'favourites') setFilter('favourites');
    if (!outside) return;
    // Someone may have typed before this script started: pick up what is already there.
    if (!q && outside.value.trim()) setQuery(outside.value);
    const onInput = () => setQuery(outside.value);
    const form = outside.form;
    // With scripts on, searching filters the list in place instead of reloading the page.
    const onSubmit = (e: Event) => { e.preventDefault(); document.getElementById('tools')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
    outside.addEventListener('input', onInput);
    form?.addEventListener('submit', onSubmit);
    return () => { outside.removeEventListener('input', onInput); form?.removeEventListener('submit', onSubmit); };
  }, [inputId]);

  // While searching, the results take the place of the popular tools, right under the search box.
  useEffect(() => { if (inputId) document.body.classList.toggle('is-searching', Boolean(query.trim())); }, [query, inputId]);

  const readyCount = useMemo(() => TOOLS.filter((t) => t.status === 'available').length, []);
  const filtered = useMemo(() => {
    let list = TOOLS;
    if (filter === 'ready') list = list.filter((t) => t.status === 'available');
    else if (filter === 'favourites') list = list.filter((t) => favorites.includes(t.slug));
    else if (filter !== 'all') list = list.filter((t) => t.category === filter);
    return query.trim() ? searchTools(list, query) : readyFirst(list);
  }, [query, filter, favorites]);

  // A search that finds nothing, once the typing stops: it tells which tools people want next.
  useEffect(() => {
    if (!query.trim() || filtered.length || filter !== 'all') return;
    const t = setTimeout(() => countEmptySearch(query), 1500);
    return () => clearTimeout(t);
  }, [query, filtered.length, filter]);

  const grouped = filter === 'all' && !query.trim();
  const select = (f: Filter) => {
    setFilter(f);
    const url = new URL(location.href);
    if (f === 'favourites') url.searchParams.set('show', 'favourites'); else url.searchParams.delete('show');
    history.replaceState(null, '', url);
  };

  return (
    <div>
      {!inputId ? (
        <div className="browser-bar">
          <SearchField
            id="tools-q" inputRef={inputRef} value={query} placeholder={`Search ${TOOLS.length} tools, like "heic" or "merge pdf"`}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      ) : null}
      <div className="chips" role="group" aria-label="Filter tools">
        <Chip selected={filter === 'all'} count={TOOLS.length} onClick={() => select('all')}>All tools</Chip>
        {readyCount < TOOLS.length ? <Chip selected={filter === 'ready'} count={readyCount} onClick={() => select('ready')}>Ready now</Chip> : null}
        {CATEGORIES.map((c) => (
          <Chip key={c.id} selected={filter === c.id} count={TOOLS.filter((t) => t.category === c.id).length} onClick={() => select(c.id)}>{c.name}</Chip>
        ))}
        <Chip selected={filter === 'favourites'} count={favorites.length} icon="star" onClick={() => select('favourites')}>Favourites</Chip>
      </div>

      <p className="lc-sr" aria-live="polite">{filtered.length} tools shown</p>

      {filtered.length === 0 ? (
        <div className="empty">
          {filter === 'favourites' && !query
            ? <><p>No favourites yet.</p><p>Tap the star on any tool to keep it here. Favourites stay on this device.</p></>
            : <>
                <p>No tool matches “{query}” yet.</p>
                <p><Button variant="secondary" href={SITE.requestToolUrl + encodeURIComponent(query)} icon="github">Request this tool</Button></p>
              </>}
        </div>
      ) : grouped ? (
        CATEGORIES.map((c) => (
          <section key={c.id} aria-labelledby={`group-${c.id}`}>
            <div className="section-head group-title">
              <h3 className="h-section" id={`group-${c.id}`}>{c.title}</h3>
              <a href={`/category/${c.slug}`}>See all {TOOLS.filter((t) => t.category === c.id).length}</a>
            </div>
            <ToolCards list tools={filtered.filter((t) => t.category === c.id)} />
          </section>
        ))
      ) : (
        <ToolCards list tools={filtered} />
      )}
    </div>
  );
}
