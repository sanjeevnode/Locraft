import type { ReactNode } from 'react';
import { renderIcon, type IconName } from './Icon';

export interface BadgeProps {
  tone?: 'neutral' | 'brand' | 'accent' | 'success' | 'warning' | 'danger';
  mono?: boolean;
  dot?: boolean;
  icon?: IconName | ReactNode;
  className?: string;
  children?: ReactNode;
}

export function Badge({ tone = 'neutral', mono, dot, icon, className, children }: BadgeProps) {
  const cls = ['lc-badge', `lc-badge--${tone}`, mono && 'lc-badge--mono', className].filter(Boolean).join(' ');
  return (
    <span className={cls}>
      {dot ? <span className="lc-badge__dot" aria-hidden="true" /> : null}
      {renderIcon(icon, 14)}
      {children != null ? <span className="lc-badge__label">{children}</span> : null}
    </span>
  );
}
