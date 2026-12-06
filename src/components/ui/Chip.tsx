import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { renderIcon, type IconName } from './Icon';

export interface ChipProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  selected?: boolean;
  count?: number;
  icon?: IconName | ReactNode;
}

export function Chip({ selected, count, icon, className, children, type = 'button', ...rest }: ChipProps) {
  return (
    <button type={type} className={['lc-chip', className].filter(Boolean).join(' ')} aria-pressed={selected ? 'true' : 'false'} {...rest}>
      {renderIcon(icon, 18)}
      <span>{children}</span>
      {count != null ? <span className="lc-chip__count">{count}</span> : null}
    </button>
  );
}
