import type { ReactNode } from 'react';
import { Icon, type IconName } from './Icon';

const ALERT_ICON: Record<string, IconName> = { info: 'info', success: 'check-circle', warning: 'alert', danger: 'x-circle' };

export interface AlertProps {
  tone?: 'info' | 'success' | 'warning' | 'danger';
  title?: string;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}

export function Alert({ tone = 'info', title, children, action, className }: AlertProps) {
  return (
    <div className={['lc-alert', `lc-alert--${tone}`, className].filter(Boolean).join(' ')} role={tone === 'danger' ? 'alert' : 'status'}>
      <span className="lc-alert__icon"><Icon name={ALERT_ICON[tone]} size={20} /></span>
      <div>
        {title ? <p className="lc-alert__title">{title}</p> : null}
        {children ? <p className="lc-alert__text">{children}</p> : null}
      </div>
      {action ?? null}
    </div>
  );
}
