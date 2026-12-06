import { ToolCard } from '@/components/ui/ToolCard';
import { useFavorites } from '@/lib/favorites';
import { tileUrl, toolBySlug, toolUrl, type Tool } from '@/tools/registry';

/** Cards for a few tools, or with `list`, compact rows for scanning many. */
export function ToolCards({ tools, list }: { tools: Tool[]; list?: boolean }) {
  const { isFavorite, toggle } = useFavorites();
  return (
    <div className={list ? 'tool-list' : 'tool-grid'}>
      {tools.map((t) => (
        <ToolCard
          key={t.slug} category={t.category} name={t.name} description={t.description} formats={t.formats}
          image={tileUrl(t.tile)} href={toolUrl(t)} soon={t.status === 'soon'} compact={list}
          favorite={isFavorite(t.slug)} onFavoriteChange={(on) => toggle(t.slug, on)}
        />
      ))}
    </div>
  );
}

/** A grid of tool cards by slug, with favourites. Used on the home, category and tool pages. */
export default function ToolGrid({ slugs, list }: { slugs: string[]; list?: boolean }) {
  const tools = slugs.map((s) => toolBySlug.get(s)).filter((t): t is Tool => Boolean(t));
  return <ToolCards tools={tools} list={list} />;
}
