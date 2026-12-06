import { recentSlugs, useHistory } from '@/lib/history';
import { forYou } from '@/tools/recommend';
import { ToolCards } from './ToolGrid';

/** "Recommended for you": next steps for the tools used recently in this browser. Hidden without history. */
export default function ForYou() {
  const list = useHistory();
  const tools = forYou(recentSlugs(list, 6), 4);
  if (!tools.length) return null;
  return (
    <section className="section" aria-labelledby="for-you">
      <div className="section-head"><h2 className="h-section" id="for-you">Recommended for you</h2><a href="/history">From your history</a></div>
      <ToolCards list tools={tools} />
    </section>
  );
}
