import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { apiPost } from '../../lib/api';
import { ErrorNote, Field, Input, SuccessNote } from '../../components/ui';

export function Forgot() {
  const navigate = useNavigate();
  const [stage, setStage] = useState<'request' | 'verify' | 'reset'>('request');
  const [identifier, setIdentifier] = useState('');
  const [code, setCode] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [message, setMessage] = useState('');
  const [countdown, setCountdown] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (countdown <= 0) return;
    const timer = window.setInterval(() => setCountdown((value) => (value > 0 ? value - 1 : 0)), 1000);
    return () => window.clearInterval(timer);
  }, [countdown]);

  async function sendCode(event?: React.FormEvent) {
    event?.preventDefault();
    setError('');
    setBusy(true);
    try {
      const data = await apiPost<{ message: string; resendAfterSeconds: number }>('/auth/otp/request', { identifier });
      setMessage(data.message);
      setCountdown(data.resendAfterSeconds ?? 30);
      setCode('');
      setStage('verify');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not send a code.');
    } finally {
      setBusy(false);
    }
  }

  async function verify(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      const data = await apiPost<{ resetToken: string }>('/auth/otp/verify', { identifier, code });
      setResetToken(data.resetToken);
      setStage('reset');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The code is not correct.');
    } finally {
      setBusy(false);
    }
  }

  async function reset(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      await apiPost('/auth/password/reset', { resetToken, newPassword });
      navigate('/login', { replace: true });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not change the password.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-5 py-10">
      <div className="card w-full max-w-md p-6">
        <Link to="/login" className="text-sm font-semibold text-pitch-700">
          ← Back to sign in
        </Link>
        <h1 className="mt-3 text-2xl font-bold tracking-tight">Reset your password</h1>

        {stage === 'request' ? (
          <form className="mt-5 space-y-4" onSubmit={sendCode}>
            <Field label="Email or mobile number">
              <Input value={identifier} onChange={(event) => setIdentifier(event.target.value)} required />
            </Field>
            {error ? <ErrorNote message={error} /> : null}
            <button className="btn-primary w-full" disabled={busy}>
              {busy ? 'Sending OTP...' : 'Send OTP'}
            </button>
          </form>
        ) : null}

        {stage === 'verify' ? (
          <form className="mt-5 space-y-4" onSubmit={verify}>
            <SuccessNote message={message} />
            <Field label="6 digit OTP" hint="The code expires in 5 minutes.">
              <Input
                value={code}
                onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="Enter 6 digit code"
                maxLength={6}
                required
              />
            </Field>
            {error ? <ErrorNote message={error} /> : null}
            <button className="btn-primary w-full" disabled={busy || code.length !== 6}>
              {busy ? 'Checking...' : 'Verify OTP'}
            </button>
            <button
              type="button"
              className="btn-ghost w-full disabled:cursor-not-allowed disabled:opacity-50"
              disabled={busy || countdown > 0}
              onClick={() => void sendCode()}
            >
              {countdown > 0 ? `Resend OTP in ${countdown}s` : 'Resend OTP'}
            </button>
          </form>
        ) : null}

        {stage === 'reset' ? (
          <form className="mt-5 space-y-4" onSubmit={reset}>
            <Field label="New password" hint="At least 8 characters with letters and one number.">
              <Input type="password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} required minLength={8} />
            </Field>
            {error ? <ErrorNote message={error} /> : null}
            <button className="btn-primary w-full" disabled={busy}>
              {busy ? 'Saving...' : 'Change password'}
            </button>
          </form>
        ) : null}
      </div>
    </div>
  );
}
