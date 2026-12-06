import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ReactNode } from 'react';
import { renderIcon, type IconName } from './Icon';

type Common = {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  icon?: IconName | ReactNode;
  iconRight?: IconName | ReactNode;
  block?: boolean;
  children?: ReactNode;
};
export type ButtonProps = Common & (
  | ({ href: string } & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'children'>)
  | ({ href?: undefined } & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'>)
);

/** Gold `primary` marks the one main action in a view. */
export function Button({ variant = 'secondary', size = 'md', icon, iconRight, block, className, children, ...rest }: ButtonProps) {
  const cls = ['lc-btn', `lc-btn--${variant}`, `lc-btn--${size}`, block && 'lc-btn--block', className].filter(Boolean).join(' ');
  const iconSize = size === 'sm' ? 16 : 20;
  const inner = (
    <>
      {renderIcon(icon, iconSize)}
      {children != null ? <span className="lc-btn__label">{children}</span> : null}
      {renderIcon(iconRight, iconSize)}
    </>
  );
  if ('href' in rest && rest.href) {
    return <a className={cls} {...(rest as AnchorHTMLAttributes<HTMLAnchorElement>)}>{inner}</a>;
  }
  const { type = 'button', ...btn } = rest as ButtonHTMLAttributes<HTMLButtonElement>;
  return <button className={cls} type={type} {...btn}>{inner}</button>;
}
