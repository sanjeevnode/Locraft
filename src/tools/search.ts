import { CATEGORIES, type Tool } from './registry';

const catName = new Map(CATEGORIES.map((c) => [c.id, c.name.toLowerCase()]));
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Scores how well a tool matches a search. 0 means no match. Every word must match somewhere. */
export function scoreTool(tool: Tool, query: string): number {
  const q = norm(query);
  if (!q) return 1;
  const name = norm(tool.name);
  const hay = `${name} ${norm(tool.description)} ${tool.formats.join(' ').toLowerCase()} ${catName.get(tool.category)} ${norm(tool.group)}`;
  const words = q.split(' ');
  if (!words.every((w) => hay.includes(w))) return 0;
  let score = 1;
  if (name === q) score += 100;
  if (name.startsWith(q)) score += 50;
  if (name.includes(q)) score += 25;
  score += words.filter((w) => name.split(' ').includes(w)).length * 10;
  if (tool.status === 'available') score += 5;
  return score;
}

export function searchTools(tools: Tool[], query: string): Tool[] {
  return tools
    .map((t) => [t, scoreTool(t, query)] as const)
    .filter(([, s]) => s > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([t]) => t);
}

/** Available tools first, keeping the registry order otherwise. */
export const readyFirst = (tools: Tool[]) => [...tools].sort((a, b) => Number(b.status === 'available') - Number(a.status === 'available'));
