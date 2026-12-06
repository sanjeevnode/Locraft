import { useEffect, useState } from 'react';
import { setStatsSwitch, statsSwitchOn } from '@/lib/stats';

/** The Privacy page's switch for anonymous usage counts. */
export default function StatsSwitch() {
  const [on, setOn] = useState<boolean | null>(null);
  const [blocked, setBlocked] = useState(false);
  useEffect(() => {
    setOn(statsSwitchOn());
    const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
    setBlocked(nav.doNotTrack === '1' || Boolean(nav.globalPrivacyControl));
  }, []);
  if (on === null) return null;
  return (
    <div className="stats-switch">
      <div>
        <p className="stats-switch__title">Send anonymous usage counts</p>
        <p className="muted">{blocked ? 'Your browser asks sites not to track you, so nothing is sent, whatever this switch says.' : on ? 'On. Thank you: it shows which tools to improve.' : 'Off. Nothing is sent from this browser.'}</p>
      </div>
      <button type="button" role="switch" className="switch" aria-checked={on} aria-label="Send anonymous usage counts"
        onClick={() => { setStatsSwitch(!on); setOn(!on); }} />
    </div>
  );
}
