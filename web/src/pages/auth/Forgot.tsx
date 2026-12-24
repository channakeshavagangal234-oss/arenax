import { useState } from 'react';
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
  const [devOtp, setDevOtp] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function request(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      const data = await apiPost<{ devOtp?: string }>('/auth/otp/request', { identifier });
      setDevOtp(data.devOtp ?? '');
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
          <form className="mt-5 space-y-4" onSubmit={request}>
            <Field label="Email or mobile number">
              <Input value={identifier} onChange={(event) => setIdentifier(event.target.value)} required />
            </Field>
            {error ? <ErrorNote message={error} /> : null}
            <button className="btn-primary w-full" disabled={busy}>
              {busy ? 'Sending...' : 'Send code'}
            </button>
          </form>
        ) : null}

        {stage === 'verify' ? (
          <form className="mt-5 space-y-4" onSubmit={verify}>
            {devOtp ? <SuccessNote message={`Development mode: your code is ${devOtp}.`} /> : null}
            <Field label="6 digit code">
              <Input value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} required />
            </Field>
            {error ? <ErrorNote message={error} /> : null}
            <button className="btn-primary w-full" disabled={busy || code.length !== 6}>
              {busy ? 'Checking...' : 'Verify code'}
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
