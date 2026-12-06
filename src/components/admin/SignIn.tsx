import { useRef, useState, type FormEvent } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { api, ApiError } from './api';

const MESSAGES: Record<string, string> = {
  bad_email: 'That doesn’t look like an email address.',
  too_many: 'Too many tries. Wait a few minutes, then try again.',
  wrong_code: 'That code isn’t right.',
  expired: 'That code has expired or was used up. Ask for a new one.',
  server_error: 'Something went wrong on the server. Try again in a moment.',
};

/** Email, then the 6-digit code that was emailed. Only addresses in ADMIN_EMAILS get one. */
export function SignIn({ onSignedIn }: { onSignedIn: (email: string) => void }) {
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const codeRef = useRef<HTMLInputElement>(null);

  const message = (e: unknown) => {
    if (e instanceof ApiError) {
      if (e.code === 'wrong_code' && typeof e.data.triesLeft === 'number') return `That code isn’t right. ${e.data.triesLeft} ${e.data.triesLeft === 1 ? 'try' : 'tries'} left.`;
      return MESSAGES[e.code] ?? MESSAGES.server_error;
    }
    return 'Can’t reach Locraft. Check your connection.';
  };

  async function sendCode(e?: FormEvent) {
    e?.preventDefault();
    setBusy(true); setError(null);
    try {
      await api('code', { email });
      setStep('code'); setCode('');
      requestAnimationFrame(() => codeRef.current?.focus());
    } catch (err) { setError(message(err)); }
    setBusy(false);
  }

  async function signIn(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      const r = await api<{ email: string }>('login', { email, code });
      onSignedIn(r.email);
    } catch (err) { setError(message(err)); setBusy(false); }
  }

  return (
    <section className="admin-signin" aria-labelledby="signin-title">
      <h1 className="h-page" id="signin-title">Admin</h1>
      {step === 'email' ? (
        <form className="admin-form" onSubmit={sendCode}>
          <p className="muted">Sign in with a one-time code sent to your email.</p>
          <label className="field">
            <span className="field__label">Email</span>
            <input className="text-input" type="email" name="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          {error ? <Alert tone="danger">{error}</Alert> : null}
          <Button variant="primary" block type="submit" disabled={busy}>{busy ? 'Sending…' : 'Email me a code'}</Button>
        </form>
      ) : (
        <form className="admin-form" onSubmit={signIn}>
          <p className="muted">If <b>{email}</b> has admin access, a 6-digit code is on its way. It works for 10 minutes.</p>
          <label className="field">
            <span className="field__label">Code</span>
            <input ref={codeRef} className="text-input text-input--code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required
              value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
          </label>
          {error ? <Alert tone="danger">{error}</Alert> : null}
          <Button variant="primary" block type="submit" disabled={busy || code.length !== 6}>{busy ? 'Checking…' : 'Sign in'}</Button>
          <div className="admin-form__links">
            <button type="button" className="link-button" onClick={() => sendCode()} disabled={busy}>Send a new code</button>
            <button type="button" className="link-button" onClick={() => { setStep('email'); setError(null); }}>Use another email</button>
          </div>
        </form>
      )}
    </section>
  );
}
