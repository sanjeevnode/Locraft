import { useId, type InputHTMLAttributes, type Ref } from 'react';
import { SITE } from '@/lib/site';
import { Icon } from './Icon';

export interface SearchFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> {
  size?: 'md' | 'lg';
  shortcut?: string | null;
  label?: string;
  inputRef?: Ref<HTMLInputElement>;
}

export function SearchField({ size = 'md', shortcut = '/', label = 'Search tools', placeholder = `Search ${SITE.toolCount} tools`, className, inputRef, id: idProp, ...rest }: SearchFieldProps) {
  const autoId = useId();
  const id = idProp ?? autoId;
  return (
    <div className={['lc-search', size === 'lg' && 'lc-search--lg', className].filter(Boolean).join(' ')}>
      <label className="lc-sr" htmlFor={id}>{label}</label>
      <span className="lc-search__icon"><Icon name="search" size={20} /></span>
      <input ref={inputRef} id={id} className="lc-search__input" type="search" autoComplete="off" placeholder={placeholder} {...rest} />
      {shortcut ? <kbd className="lc-search__kbd" aria-hidden="true">{shortcut}</kbd> : null}
    </div>
  );
}
