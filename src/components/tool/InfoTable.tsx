import { useState } from 'react';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import type { InspectResult } from '@/engines/kit';

/** Facts about a file, each with a copy button. A row may copy a longer value than it shows. */
export function InfoTable({ info }: { info: InspectResult }) {
  const [copied, setCopied] = useState<number | null>(null);
  return (
    <div className={['inspect', info.tone ? `inspect--${info.tone}` : ''].join(' ')}>
      {info.note ? <p className="inspect__note"><Icon name={info.tone === 'success' ? 'check-circle' : info.tone === 'danger' ? 'x-circle' : info.tone === 'warning' ? 'alert' : 'info'} size={18} />{info.note}</p> : null}
      {info.rows.length > 0 && (
        <div className="kv">
          {info.rows.map(([k, v, full], r) => (
            <div key={`${k}-${r}`} className="kv__row">
              <span className="kv__key">{k}</span>
              <code className="kv__value">{v}</code>
              <IconButton size="sm" icon={copied === r ? 'check' : 'copy'} label={`Copy ${k}`} onClick={async () => {
                try { await navigator.clipboard.writeText(full ?? v); setCopied(r); setTimeout(() => setCopied(null), 1500); } catch { /* clipboard blocked */ }
              }} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
