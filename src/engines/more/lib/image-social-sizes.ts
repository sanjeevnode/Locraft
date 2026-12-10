// The one size table every image-social tool shares: the Social Image Maker's presets, the resizer's outputs and
// the Social Media Image Sizes reference. Platforms change their sizes, so the month it was checked is shown with it.

export interface SocialSize {
  /** Stable id, used in settings. */
  id: string;
  platform: string;
  use: string;
  width: number;
  height: number;
  notes: string;
}

export const SIZES_CHECKED = 'December 2026';
export const SIZES_NOTE = `Platforms change their sizes from time to time. This table was last checked in ${SIZES_CHECKED}.`;

export const SOCIAL_SIZES: SocialSize[] = [
  { id: 'ig-square', platform: 'Instagram', use: 'Post, square', width: 1080, height: 1080, notes: 'The classic feed post.' },
  { id: 'ig-portrait', platform: 'Instagram', use: 'Post, portrait', width: 1080, height: 1350, notes: 'Takes up the most room in the feed.' },
  { id: 'ig-landscape', platform: 'Instagram', use: 'Post, landscape', width: 1080, height: 566, notes: 'Shows smallest in the feed.' },
  { id: 'ig-story', platform: 'Instagram', use: 'Story', width: 1080, height: 1920, notes: 'Keep text out of the top and bottom 250 px.' },
  { id: 'ig-reel', platform: 'Instagram', use: 'Reel cover', width: 1080, height: 1920, notes: 'The profile grid shows a 3:4 crop from the middle.' },
  { id: 'fb-post', platform: 'Facebook', use: 'Post', width: 1080, height: 1350, notes: 'Square 1080 × 1080 also works well.' },
  { id: 'fb-cover', platform: 'Facebook', use: 'Page cover', width: 851, height: 315, notes: 'Phones crop the sides, so keep text near the middle.' },
  { id: 'fb-event', platform: 'Facebook', use: 'Event cover', width: 1920, height: 1005, notes: 'Shown smaller in lists, so use large text.' },
  { id: 'x-post', platform: 'X', use: 'Post', width: 1600, height: 900, notes: 'Square 1080 × 1080 also works.' },
  { id: 'x-header', platform: 'X', use: 'Header', width: 1500, height: 500, notes: 'The profile photo covers part of the lower left.' },
  { id: 'li-post', platform: 'LinkedIn', use: 'Post', width: 1200, height: 627, notes: 'Square 1080 × 1080 also works.' },
  { id: 'li-banner', platform: 'LinkedIn', use: 'Profile banner', width: 1584, height: 396, notes: 'The profile photo covers part of the left side.' },
  { id: 'li-company', platform: 'LinkedIn', use: 'Company cover', width: 1128, height: 191, notes: 'Very wide: keep text short.' },
  { id: 'yt-thumb', platform: 'YouTube', use: 'Video thumbnail', width: 1280, height: 720, notes: 'Must be under 2 MB.' },
  { id: 'yt-banner', platform: 'YouTube', use: 'Channel banner', width: 2560, height: 1440, notes: 'Keep text and logos in the middle 1546 × 423.' },
  { id: 'pin', platform: 'Pinterest', use: 'Pin', width: 1000, height: 1500, notes: 'Taller pins may be cut off in the feed.' },
  { id: 'tt-cover', platform: 'TikTok', use: 'Video cover', width: 1080, height: 1920, notes: 'The profile grid shows a 3:4 crop from the middle.' },
  { id: 'threads', platform: 'Threads', use: 'Post', width: 1080, height: 1350, notes: 'Square 1080 × 1080 also works.' },
  { id: 'wa-status', platform: 'WhatsApp', use: 'Status', width: 1080, height: 1920, notes: 'Shown full screen on phones.' },
  { id: 'og', platform: 'Web', use: 'Link preview (Open Graph)', width: 1200, height: 630, notes: 'Used by most apps when a link is shared.' },
];

export const PLATFORMS = [...new Set(SOCIAL_SIZES.map((s) => s.platform))];
export const sizeById = (id: string) => SOCIAL_SIZES.find((s) => s.id === id);
/** "Instagram post, square" */
export const sizeLabel = (s: SocialSize) => `${s.platform} ${s.use.charAt(0).toLowerCase()}${s.use.slice(1)}`;

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
/** The aspect ratio as people say it: 1:1, 4:5, 16:9, 3:1, or 1.91:1 when the whole numbers would be long. */
export function aspectText(w: number, h: number): string {
  if (!(w > 0 && h > 0)) return '';
  const g = gcd(Math.round(w), Math.round(h));
  const a = Math.round(w) / g, b = Math.round(h) / g;
  if (a <= 21 && b <= 21) return `${a}:${b}`;
  // Near a common ratio (1080 × 566 is 1.91:1, 851 × 315 is 2.7:1): show it with two decimals.
  const r = w / h;
  return r >= 1 ? `${trim(r)}:1` : `1:${trim(1 / r)}`;
}
const trim = (n: number) => n.toFixed(2).replace(/\.?0+$/, '');

export type Shape = 'square' | 'portrait' | 'landscape';
export const shapeOf = (s: Pick<SocialSize, 'width' | 'height'>): Shape => (s.width === s.height ? 'square' : s.width > s.height ? 'landscape' : 'portrait');

/** The sizes that match a platform ('all' for every one) and a search: words in any order, across every column. */
export function filterSizes(platform: string, query: string, shape = 'all'): SocialSize[] {
  const words = query.toLowerCase().split(/[\s,]+/).filter(Boolean);
  return SOCIAL_SIZES.filter((s) => {
    if (platform !== 'all' && s.platform !== platform) return false;
    if (shape !== 'all' && shapeOf(s) !== shape) return false;
    const hay = `${s.platform} ${s.use} ${s.width}x${s.height} ${s.width} × ${s.height} ${aspectText(s.width, s.height)} ${s.notes} ${shapeOf(s)}`.toLowerCase();
    return words.every((w) => hay.includes(w.replace('×', 'x')) || hay.includes(w));
  });
}

/** The table as TSV, first line the header. */
export function sizesTsv(list: SocialSize[]): string {
  const head = ['Platform', 'Use', 'Width (px)', 'Height (px)', 'Aspect ratio', 'Notes'];
  return [head, ...list.map((s) => [s.platform, s.use, String(s.width), String(s.height), aspectText(s.width, s.height), s.notes])].map((r) => r.join('\t')).join('\n');
}
