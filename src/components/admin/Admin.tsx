import { useCallback, useEffect, useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Loading } from '@/components/ui/PaperStack';
import { Button } from '@/components/ui/Button';
import { api, ApiError } from './api';
import { Insights } from './Insights';
import { SignIn } from './SignIn';
import { ToolSwitches } from './ToolSwitches';

type State = { kind: 'loading' } | { kind: 'out' } | { kind: 'offline' } | { kind: 'setup'; missing: string[] } | { kind: 'in'; email: string };
type Tab = 'insights' | 'tools';

/** /admin: sign in with an emailed code, then a light dashboard and the tool switches. */
export default function Admin() {
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [tab, setTab] = useState<Tab>('insights');

  useEffect(() => {
    if (location.hash === '#tools') setTab('tools');
    api<{ email: string }>('me')
      .then((r) => setState({ kind: 'in', email: r.email }))
      .catch((e) => {
        if (e instanceof ApiError && e.status === 503) setState({ kind: 'setup', missing: (e.data.missing as string[]) ?? [] });
        else if (e instanceof ApiError) setState({ kind: 'out' });
        else setState({ kind: 'offline' });
      });
  }, []);

  const signedOut = useCallback(() => setState({ kind: 'out' }), []);
  const choose = (t: Tab) => { setTab(t); history.replaceState(null, '', t === 'tools' ? '#tools' : location.pathname); };
  const signOut = async () => { await api('logout', {}).catch(() => {}); setState({ kind: 'out' }); };

  if (state.kind === 'loading') return <Loading page />;
  if (state.kind === 'offline') return <Alert tone="warning" title="Can’t reach Locraft">The admin area needs a connection. Check it, then reload this page.</Alert>;
  if (state.kind === 'setup') {
    return (
      <section className="admin-signin" aria-labelledby="setup-title">
        <h1 className="h-page" id="setup-title">Admin</h1>
        <Alert tone="warning" title="Admin sign-in isn’t set up yet">
          Add {state.missing.join(', ')} in Vercel → Project → Settings → Environment Variables, then redeploy.
        </Alert>
      </section>
    );
  }
  if (state.kind === 'out') return <SignIn onSignedIn={(email) => setState({ kind: 'in', email })} />;

  return (
    <div className="admin">
      <header className="admin__head">
        <div>
          <h1 className="h-page">Admin</h1>
          <p className="muted">Signed in as {state.email}</p>
        </div>
        <Button size="sm" variant="ghost" onClick={signOut}>Sign out</Button>
      </header>
      <div className="admin__tabs" role="tablist" aria-label="Admin sections">
        <button type="button" role="tab" id="tab-insights" aria-selected={tab === 'insights'} aria-controls="panel" onClick={() => choose('insights')}>Insights</button>
        <button type="button" role="tab" id="tab-tools" aria-selected={tab === 'tools'} aria-controls="panel" onClick={() => choose('tools')}>Tool switches</button>
      </div>
      <div id="panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
        {tab === 'insights' ? <Insights onSignedOut={signedOut} /> : <ToolSwitches onSignedOut={signedOut} />}
      </div>
    </div>
  );
}
