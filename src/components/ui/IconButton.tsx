import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { renderIcon, type IconName } from './Icon';

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon: IconName | ReactNode;
  label: string;
  size?: 'sm' | 'md';
  variant?: 'ghost' | 'secondary';
}

export function IconButton({ icon, label, size = 'md', variant = 'ghost', className, type = 'button', ...rest }: IconButtonProps) {
  const cls = ['lc-icon-btn', size === 'sm' && 'lc-icon-btn--sm', variant === 'secondary' && 'lc-icon-btn--secondary', className].filter(Boolean).join(' ');
  return (
    <button type={type} className={cls} aria-label={label} title={label} {...rest}>
      {renderIcon(icon, size === 'sm' ? 18 : 20)}
    </button>
  );
}
