import { useEffect, useMemo, useRef, useState } from 'react';
import { Chip } from '@/components/ui/Chip';
import { SearchField } from '@/components/ui/SearchField';
import { Button } from '@/components/ui/Button';
import { useFavorites } from '@/lib/favorites';
import { CATEGORIES, TOOLS, type Category } from '@/tools/registry';
import { readyFirst, searchTools } from '@/tools/search';
import { SITE } from '@/lib/site';
import { ToolCards } from './ToolGrid';

type Filter = 'all' | 'ready' | 'favourites' | Category;

/** The searchable list of all tools on the home page. Reads ?q= and ?show=favourites from the URL. */
export default function ToolBrowser() {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const { favorites } = useFavorites();
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const q = params.get('q');
    if (q) { setQuery(q); inputRef.current?.focus(); }
    if (params.get('show') === 'favourites') setFilter('favourites');
  }, []);

  const readyCount = useMemo(() => TOOLS.filter((t) => t.status === 'available').length, []);
  const filtered = useMemo(() => {
    let list = TOOLS;
    if (filter === 'ready') list = list.filter((t) => t.status === 'available');
    else if (filter === 'favourites') list = list.filter((t) => favorites.includes(t.slug));
    else if (filter !== 'all') list = list.filter((t) => t.category === filter);
    return query.trim() ? searchTools(list, query) : readyFirst(list);
  }, [query, filter, favorites]);

  const grouped = filter === 'all' && !query.trim();
  const select = (f: Filter) => {
    setFilter(f);
    const url = new URL(location.href);
    if (f === 'favourites') url.searchParams.set('show', 'favourites'); else url.searchParams.delete('show');
    history.replaceState(null, '', url);
  };

  return (
    <div>
      <div className="browser-bar">
        <SearchField
          id="tools-q" inputRef={inputRef} value={query} placeholder={`Search ${TOOLS.length} tools: "heic", "merge pdf", "json"…`}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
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
            <ToolCards tools={filtered.filter((t) => t.category === c.id)} />
          </section>
        ))
      ) : (
        <ToolCards tools={filtered} />
      )}
    </div>
  );
}
