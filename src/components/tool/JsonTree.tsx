import type { ReactNode } from 'react';

const MAX_CHILDREN = 500;

function leaf(v: unknown): ReactNode {
  if (typeof v === 'string') return <span className="tree__str">"{v}"</span>;
  if (typeof v === 'number') return <span className="tree__num">{String(v)}</span>;
  if (typeof v === 'boolean' || v === null) return <span className="tree__lit">{String(v)}</span>;
  return <span>{String(v)}</span>;
}

function Node({ name, value, depth }: { name?: string; value: unknown; depth: number }) {
  const label = name !== undefined ? <><span className="tree__key">{name}</span>: </> : null;
  if (value === null || typeof value !== 'object') return <li className="tree__leaf">{label}{leaf(value)}</li>;
  const isArray = Array.isArray(value);
  const entries = isArray ? (value as unknown[]).map((v, i) => [String(i), v] as const) : Object.entries(value as Record<string, unknown>);
  const meta = isArray ? `[${entries.length}]` : `{${entries.length}}`;
  return (
    <li>
      <details open={depth < 2}>
        <summary>{label}<span className="tree__meta">{meta}</span></summary>
        <ul>
          {entries.slice(0, MAX_CHILDREN).map(([k, v]) => <Node key={k} name={k} value={v} depth={depth + 1} />)}
          {entries.length > MAX_CHILDREN ? <li className="tree__leaf tree__meta">…and {entries.length - MAX_CHILDREN} more</li> : null}
        </ul>
      </details>
    </li>
  );
}

/** Collapsible view of parsed JSON. The first two levels start open. */
export function JsonTree({ value }: { value: unknown }) {
  return <div className="tree" role="tree" aria-label="JSON tree"><ul><Node value={value} depth={0} /></ul></div>;
}
