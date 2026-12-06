// The wait figure: three sheets of paper in thin isometric lines (the 404 drawer's style), rising in
// turn. Plain SVG, animated with CSS (global.css, .nav-sheet), so it shows before any script runs.
// Used on the page-change cover and wherever a part of a page is still loading.

export function PaperStack({ size = 88, className }: { size?: number; className?: string }) {
  return (
    <svg className={className} viewBox="0 0 56 56" width={size} height={size} aria-hidden="true">
      <g className="nav-sheet nav-sheet--3"><path className="nav-sheet__body" d="M25.4 28.5L44.45 39.5V41.5L30.6 49.5L11.55 38.5V36.5Z" /><path className="nav-sheet__edge" d="M11.55 36.5V38.5L30.6 49.5L44.45 41.5V39.5M30.6 47.5V49.5" /><path className="nav-sheet__top" d="M25.4 28.5L44.45 39.5L30.6 47.5L11.55 36.5Z" /></g><g className="nav-sheet nav-sheet--2"><path className="nav-sheet__body" d="M25.4 21.0L44.45 32.0V34.0L30.6 42.0L11.55 31.0V29.0Z" /><path className="nav-sheet__edge" d="M11.55 29.0V31.0L30.6 42.0L44.45 34.0V32.0M30.6 40.0V42.0" /><path className="nav-sheet__top" d="M25.4 21.0L44.45 32.0L30.6 40.0L11.55 29.0Z" /></g><g className="nav-sheet nav-sheet--1"><path className="nav-sheet__body" d="M25.4 13.5L44.45 24.5V26.5L30.6 34.5L11.55 23.5V21.5Z" /><path className="nav-sheet__edge" d="M11.55 21.5V23.5L30.6 34.5L44.45 26.5V24.5M30.6 32.5V34.5" /><path className="nav-sheet__top" d="M25.4 13.5L44.45 24.5L30.6 32.5L11.55 21.5Z" /><path className="nav-sheet__ink" d="M24.54 18.0L34.06 23.5M21.07 20.0L27.13 23.5" /></g>
    </svg>
  );
}

/**
 * A loading state: the paper stack, with the words for screen readers. `page` fills the screen below
 * the header (when nothing else is on the page yet), so the figure sits in the middle of the screen.
 */
export function Loading({ label = 'Loading', page = false }: { label?: string; page?: boolean }) {
  return (
    <div className={page ? 'loading loading--page' : 'loading'} role="status">
      <PaperStack size={72} />
      <span className="lc-sr">{label}…</span>
    </div>
  );
}
