import type { ReactNode } from 'react';

type Shape = ['path', { d: string }] | ['circle', { cx: number; cy: number; r: number }] | ['rect', { x: number; y: number; width: number; height: number; rx?: number }];

const FILE = 'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z';

/** Lucide-style line icons on a 24px grid, drawn at a 1.75 stroke in the current text colour. */
const ICONS = {
  search: [['circle', { cx: 11, cy: 11, r: 7 }], ['path', { d: 'm20 20-4-4' }]],
  upload: [['path', { d: 'M12 15V4' }], ['path', { d: 'm7 9 5-5 5 5' }], ['path', { d: 'M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3' }]],
  download: [['path', { d: 'M12 4v11' }], ['path', { d: 'm7 10 5 5 5-5' }], ['path', { d: 'M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3' }]],
  x: [['path', { d: 'M18 6 6 18' }], ['path', { d: 'm6 6 12 12' }]],
  check: [['path', { d: 'M20 6 9 17l-5-5' }]],
  star: [['path', { d: 'M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z' }]],
  image: [['rect', { x: 3, y: 3, width: 18, height: 18, rx: 3 }], ['circle', { cx: 9, cy: 9, r: 2 }], ['path', { d: 'm21 15-4.5-4.5L6 21' }]],
  pdf: [['path', { d: 'M15 3H9a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V8z' }], ['path', { d: 'M15 3v5h5' }], ['path', { d: 'M4 8v11a2 2 0 0 0 2 2h9' }]],
  document: [['path', { d: FILE }], ['path', { d: 'M14 3v5h5' }], ['path', { d: 'M9 13h6' }], ['path', { d: 'M9 17h6' }], ['path', { d: 'M9 9h1' }]],
  file: [['path', { d: FILE }], ['path', { d: 'M14 3v5h5' }]],
  archive: [['rect', { x: 3, y: 3.5, width: 18, height: 5, rx: 1.5 }], ['path', { d: 'M5 8.5V19a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8.5' }], ['path', { d: 'M10 12.5h4' }]],
  text: [['path', { d: 'M5 7V5h14v2' }], ['path', { d: 'M12 5v14' }], ['path', { d: 'M9 19h6' }]],
  code: [['path', { d: 'm16 18 6-6-6-6' }], ['path', { d: 'm8 6-6 6 6 6' }]],
  shield: [['path', { d: 'M12 3 5 6v5c0 4.4 3 8.4 7 10 4-1.6 7-5.6 7-10V6z' }], ['path', { d: 'm9 12 2 2 4-4' }]],
  lock: [['rect', { x: 5, y: 11, width: 14, height: 10, rx: 2 }], ['path', { d: 'M8 11V7a4 4 0 0 1 8 0v4' }]],
  info: [['circle', { cx: 12, cy: 12, r: 9 }], ['path', { d: 'M12 16v-4' }], ['path', { d: 'M12 8h.01' }]],
  alert: [['path', { d: 'M10.3 4.2 2.6 18a2 2 0 0 0 1.7 3h15.4a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0z' }], ['path', { d: 'M12 9v4' }], ['path', { d: 'M12 17h.01' }]],
  'check-circle': [['circle', { cx: 12, cy: 12, r: 9 }], ['path', { d: 'm8.5 12 2.5 2.5 4.5-5' }]],
  'x-circle': [['circle', { cx: 12, cy: 12, r: 9 }], ['path', { d: 'm15 9-6 6' }], ['path', { d: 'm9 9 6 6' }]],
  refresh: [['path', { d: 'M20 11a8 8 0 0 0-14.9-4L3 9' }], ['path', { d: 'M3 4v5h5' }], ['path', { d: 'M4 13a8 8 0 0 0 14.9 4l2.1-2' }], ['path', { d: 'M21 20v-5h-5' }]],
  'arrow-right': [['path', { d: 'M5 12h14' }], ['path', { d: 'm13 6 6 6-6 6' }]],
  'arrow-left': [['path', { d: 'M19 12H5' }], ['path', { d: 'm11 6-6 6 6 6' }]],
  'arrow-up': [['path', { d: 'M12 19V5' }], ['path', { d: 'm6 11 6-6 6 6' }]],
  'arrow-down': [['path', { d: 'M12 5v14' }], ['path', { d: 'm6 13 6 6 6-6' }]],
  home: [['path', { d: 'm3 10.5 9-7 9 7V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z' }]],
  grid: [['rect', { x: 3, y: 3, width: 7.5, height: 7.5, rx: 2 }], ['rect', { x: 13.5, y: 3, width: 7.5, height: 7.5, rx: 2 }], ['rect', { x: 3, y: 13.5, width: 7.5, height: 7.5, rx: 2 }], ['rect', { x: 13.5, y: 13.5, width: 7.5, height: 7.5, rx: 2 }]],
  clock: [['circle', { cx: 12, cy: 12, r: 9 }], ['path', { d: 'M12 7v5l3 2' }]],
  sun: [['circle', { cx: 12, cy: 12, r: 4 }], ['path', { d: 'M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4' }]],
  moon: [['path', { d: 'M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z' }]],
  menu: [['path', { d: 'M4 6h16M4 12h16M4 18h16' }]],
  sliders: [['path', { d: 'M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12' }], ['circle', { cx: 16, cy: 6, r: 2 }], ['circle', { cx: 10, cy: 12, r: 2 }], ['circle', { cx: 18, cy: 18, r: 2 }]],
  github: [['path', { d: 'M9 19c-4.3 1.4-4.3-2.5-6-3m12 5v-3.5c0-1 .1-1.4-.5-2 2.8-.3 5.5-1.4 5.5-6a4.6 4.6 0 0 0-1.3-3.2 4.2 4.2 0 0 0-.1-3.2s-1.1-.3-3.5 1.3a12.3 12.3 0 0 0-6.2 0C6.5 2.8 5.4 3.1 5.4 3.1a4.2 4.2 0 0 0-.1 3.2A4.6 4.6 0 0 0 4 9.5c0 4.6 2.7 5.7 5.5 6-.6.6-.6 1.2-.5 2V21' }]],
  linkedin: [['rect', { x: 3, y: 3, width: 18, height: 18, rx: 3 }], ['path', { d: 'M8 10v7M8 7v.01M12 17v-4a2 2 0 0 1 4 0v4M12 10v7' }]],
  copy: [['rect', { x: 8, y: 8, width: 12, height: 12, rx: 2 }], ['path', { d: 'M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2' }]],
  sparkle: [['path', { d: 'M12 3v4M12 17v4M3 12h4M17 12h4M6.3 6.3l2.5 2.5M15.2 15.2l2.5 2.5M6.3 17.7l2.5-2.5M15.2 8.8l2.5-2.5' }]],
  globe: [['circle', { cx: 12, cy: 12, r: 9 }], ['path', { d: 'M3 12h18' }], ['path', { d: 'M12 3a14 14 0 0 1 0 18 14 14 0 0 1 0-18z' }]],
  'rotate-cw': [['path', { d: 'M20 12a8 8 0 1 1-2.3-5.7L20 8.5' }], ['path', { d: 'M20 3.5v5h-5' }]],
  plus: [['path', { d: 'M12 5v14M5 12h14' }]],
  minus: [['path', { d: 'M5 12h14' }]],
  trash: [['path', { d: 'M4 7h16' }], ['path', { d: 'M10 11v6M14 11v6' }], ['path', { d: 'M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12' }], ['path', { d: 'M9 7V4h6v3' }]],
  pen: [['path', { d: 'M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z' }], ['path', { d: 'm13.5 6.5 4 4' }]],
  type: [['path', { d: 'M5 7V5h14v2' }], ['path', { d: 'M12 5v14' }], ['path', { d: 'M9 19h6' }]],
  square: [['rect', { x: 4, y: 4, width: 16, height: 16, rx: 2 }]],
  ellipse: [['path', { d: 'M3 12a9 7 0 1 0 18 0a9 7 0 1 0-18 0' }]],
  eraser: [['path', { d: 'M7 21h13' }], ['path', { d: 'm5 15 9-9a2 2 0 0 1 2.8 0l2.2 2.2a2 2 0 0 1 0 2.8l-8 8H8l-3-3a1.4 1.4 0 0 1 0-2z' }]],
  undo: [['path', { d: 'M9 14 4 9l5-5' }], ['path', { d: 'M4 9h10.5a5.5 5.5 0 0 1 0 11H11' }]],
  redo: [['path', { d: 'm15 14 5-5-5-5' }], ['path', { d: 'M20 9H9.5a5.5 5.5 0 0 0 0 11H13' }]],
  crop: [['path', { d: 'M6 2v14a2 2 0 0 0 2 2h14' }], ['path', { d: 'M18 22V8a2 2 0 0 0-2-2H2' }]],
  pipette: [['path', { d: 'm2 22 1-1h3l9-9' }], ['path', { d: 'M3 21v-3l9-9' }], ['path', { d: 'm15 6 3.4-3.4a2.1 2.1 0 1 1 3 3L18 9l.4.4a2.1 2.1 0 1 1-3 3l-3.8-3.8a2.1 2.1 0 1 1 3-3z' }]],
  play: [['rect', { x: 3, y: 4, width: 18, height: 16, rx: 3 }], ['path', { d: 'M10 9v6l5-3z' }]],
  calculator: [['rect', { x: 5, y: 3, width: 14, height: 18, rx: 2 }], ['path', { d: 'M8 7h8M8.5 12h.01M12 12h.01M15.5 12h.01M8.5 15.5h.01M12 15.5h.01M15.5 15.5h.01M8.5 18.5h.01M12 18.5h.01M15.5 18.5h.01' }]],
  'zoom-in': [['circle', { cx: 11, cy: 11, r: 7 }], ['path', { d: 'm20 20-4-4M11 8v6M8 11h6' }]],
  monitor: [['rect', { x: 3, y: 4, width: 18, height: 12, rx: 2 }], ['path', { d: 'M8 20h8M12 16v4' }]],
  'zoom-out': [['circle', { cx: 11, cy: 11, r: 7 }], ['path', { d: 'm20 20-4-4M8 11h6' }]],
  eye: [['path', { d: 'M2.5 12S6 5 12 5s9.5 7 9.5 7-3.5 7-9.5 7-9.5-7-9.5-7z' }], ['circle', { cx: 12, cy: 12, r: 3 }]],
  'eye-off': [['path', { d: 'M10.7 5.1A9.7 9.7 0 0 1 12 5c6 0 9.5 7 9.5 7a17 17 0 0 1-2.2 3.2' }], ['path', { d: 'M6.6 6.6C3.9 8.4 2.5 12 2.5 12S6 19 12 19a9.4 9.4 0 0 0 5.4-1.6' }], ['path', { d: 'M9.9 9.9a3 3 0 0 0 4.2 4.2' }], ['path', { d: 'm3 3 18 18' }]],
  droplet: [['path', { d: 'M12 21.5a7 7 0 0 0 7-7c0-2-1-3.9-3-5.5s-3.5-4-4-6.5c-.5 2.5-2 4.9-4 6.5C6 10.6 5 12.5 5 14.5a7 7 0 0 0 7 7z' }]],
  'grid-3x3': [['rect', { x: 3, y: 3, width: 18, height: 18, rx: 2 }], ['path', { d: 'M3 9h18M3 15h18M9 3v18M15 3v18' }]],
} satisfies Record<string, Shape[]>;

export type IconName = keyof typeof ICONS;
export const iconNames = Object.keys(ICONS) as IconName[];

export interface IconProps { name: IconName; size?: number; filled?: boolean; title?: string; strokeWidth?: number; className?: string }

export function Icon({ name, size = 20, filled = false, title, strokeWidth = 1.75, className }: IconProps) {
  const parts = ICONS[name] as Shape[];
  return (
    <svg
      className={['lc-icon', className].filter(Boolean).join(' ')}
      width={size} height={size} viewBox="0 0 24 24"
      fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={strokeWidth}
      strokeLinecap="round" strokeLinejoin="round"
      aria-hidden={title ? undefined : true} role={title ? 'img' : undefined} focusable="false"
    >
      {title ? <title>{title}</title> : null}
      {parts.map(([tag, attrs], i) => {
        const Tag = tag as 'path';
        return <Tag key={i} {...(attrs as Record<string, unknown>)} />;
      })}
    </svg>
  );
}

export function renderIcon(icon: IconName | ReactNode | undefined, size: number) {
  if (!icon) return null;
  return typeof icon === 'string' ? <Icon name={icon as IconName} size={size} /> : icon;
}
