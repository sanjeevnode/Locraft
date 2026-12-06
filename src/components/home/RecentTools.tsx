import { recentSlugs, useHistory } from '@/lib/history';
import { tileUrl, toolBySlug, toolUrl } from '@/tools/registry';

/** The last few tools used in this browser, as quick links under the home search. */
export default function RecentTools() {
  const list = useHistory();
  const tools = recentSlugs(list, 6).map((s) => toolBySlug.get(s)).filter((t) => t !== undefined);
  if (!tools.length) return null;
  return (
    <nav className="recent" aria-label="Recently used tools">
      <span className="recent__label">Recent</span>
      {tools.map((t) => (
        <a key={t.slug} className="recent__link" href={toolUrl(t)}>
          <img src={tileUrl(t.tile)} alt="" width="20" height="20" />
          {t.name}
        </a>
      ))}
      <a className="recent__more" href="/history">History</a>
    </nav>
  );
}
