import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { apiPost } from '../../lib/api';
import { useAuth, type SessionUser } from '../../lib/auth';
import { ErrorNote, Field, Input, Select, SuccessNote } from '../../components/ui';

export function Register() {
  const navigate = useNavigate();
  const { setSession } = useAuth();
  const [step, setStep] = useState<'details' | 'otp'>('details');
  const [channel, setChannel] = useState<'EMAIL' | 'MOBILE'>('EMAIL');
  const [form, setForm] = useState({
    fullName: '',
    dateOfBirth: '',
    email: '',
    mobile: '',
    password: '',
  });
  const [registrationId, setRegistrationId] = useState('');
  const [message, setMessage] = useState('');
  const [destination, setDestination] = useState('');
  const [countdown, setCountdown] = useState(0);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (countdown <= 0) return;
    const timer = window.setInterval(() => setCountdown((value) => (value > 0 ? value - 1 : 0)), 1000);
    return () => window.clearInterval(timer);
  }, [countdown]);

  function update(key: keyof typeof form, value: string) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function start(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      const data = await apiPost<{
        registrationId: string;
        message: string;
        destination: string;
        expiresInSeconds: number;
        resendAfterSeconds: number;
      }>('/auth/register/start', {
        fullName: form.fullName,
        dateOfBirth: form.dateOfBirth,
        password: form.password,
        channel,
        email: channel === 'EMAIL' ? form.email : '',
        mobile: channel === 'MOBILE' ? form.mobile : '',
      });
      setRegistrationId(data.registrationId);
      setMessage(data.message);
      setDestination(data.destination);
      setCountdown(data.resendAfterSeconds ?? 30);
      setStep('otp');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Registration failed.');
    } finally {
      setBusy(false);
    }
  }

  async function verify(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      const data = await apiPost<{ token: string; user: SessionUser }>('/auth/register/verify', {
        registrationId,
        code,
      });
      setSession(data.token, data.user);
      navigate('/player', { replace: true });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Verification failed.');
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    setError('');
    setBusy(true);
    try {
      const data = await apiPost<{
        message?: string;
        destination: string;
        resendAfterSeconds: number;
      }>('/auth/register/resend', { registrationId });
      setMessage(data.message ?? `OTP has been resent to your registered ${channel === 'EMAIL' ? 'email address' : 'mobile number'}.`);
      setDestination(data.destination);
      setCountdown(data.resendAfterSeconds ?? 30);
      setCode('');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not resend the code.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <header className="mx-auto flex w-full max-w-3xl items-center justify-between px-5 py-5">
        <Link to="/" className="text-xl font-black tracking-tight text-ink">
          Arena<span className="text-pitch-600">X</span>
        </Link>
        <Link to="/login" className="text-sm font-semibold text-pitch-700">
          I already have an account
        </Link>
      </header>

      <main className="mx-auto w-full max-w-xl px-5 pb-16">
        <div className="card p-6">
          <h1 className="text-2xl font-bold tracking-tight">Create your player account</h1>
          <p className="mt-1 text-sm text-slate-600">
            {step === 'details'
              ? 'Your player ID is created after you verify the code.'
              : 'Enter the 6 digit code we sent you. The code expires in 5 minutes.'}
          </p>

          {step === 'details' ? (
            <form className="mt-5 space-y-4" onSubmit={start}>
              <Field label="Full name">
                <Input value={form.fullName} onChange={(event) => update('fullName', event.target.value)} required minLength={2} />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Date of birth">
                  <Input type="date" value={form.dateOfBirth} onChange={(event) => update('dateOfBirth', event.target.value)} required />
                </Field>
                <Field label="Verify with">
                  <Select value={channel} onChange={(event) => setChannel(event.target.value as 'EMAIL' | 'MOBILE')}>
                    <option value="EMAIL">Email address</option>
                    <option value="MOBILE">Mobile number</option>
                  </Select>
                </Field>
              </div>
              {channel === 'EMAIL' ? (
                <Field label="Email address">
                  <Input type="email" value={form.email} onChange={(event) => update('email', event.target.value)} required />
                </Field>
              ) : (
                <Field label="Mobile number" hint="Include the country code, for example +919000000010.">
                  <Input value={form.mobile} onChange={(event) => update('mobile', event.target.value)} required />
                </Field>
              )}
              <Field label="Password" hint="At least 8 characters with letters and one number.">
                <Input type="password" value={form.password} onChange={(event) => update('password', event.target.value)} required minLength={8} />
              </Field>

              {error ? <ErrorNote message={error} /> : null}

              <button type="submit" className="btn-primary w-full py-2.5" disabled={busy}>
                {busy ? 'Sending OTP...' : 'Send OTP'}
              </button>
            </form>
          ) : (
            <form className="mt-5 space-y-4" onSubmit={verify}>
              <SuccessNote message={`${message} (${destination})`} />
              <Field label="6 digit OTP" hint="Enter the code sent to your registered mobile number or email address.">
                <Input
                  value={code}
                  onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  placeholder="Enter 6 digit code"
                  required
                  minLength={6}
                  maxLength={6}
                />
              </Field>
              {error ? <ErrorNote message={error} /> : null}
              <button type="submit" className="btn-primary w-full py-2.5" disabled={busy || code.length !== 6}>
                {busy ? 'Verifying...' : 'Verify and create account'}
              </button>
              <button
                type="button"
                className="btn-ghost w-full disabled:cursor-not-allowed disabled:opacity-50"
                onClick={() => void resend()}
                disabled={busy || countdown > 0}
              >
                {countdown > 0 ? `Resend OTP in ${countdown}s` : 'Resend OTP'}
              </button>
            </form>
          )}
        </div>
      </main>
    </div>
  );
}
