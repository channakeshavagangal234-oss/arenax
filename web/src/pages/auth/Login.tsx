import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { apiPost } from '../../lib/api';
import { HOME_BY_ROLE, useAuth, type Role, type SessionUser } from '../../lib/auth';
import { ErrorNote, Field, Input, SuccessNote } from '../../components/ui';

const ROLES: Array<{ id: Role; label: string; hint: string }> = [
  { id: 'PLAYER', label: 'Player', hint: 'Book grounds, challenge players and teams.' },
  { id: 'FACULTY', label: 'Faculty', hint: 'Supervise matches and submit official results.' },
  { id: 'OWNER', label: 'Facility owner', hint: 'Manage grounds, courts and bookings.' },
  { id: 'ADMIN', label: 'Administrator', hint: 'Platform operations and disputes.' },
];

export function Login() {
  const { login, setSession } = useAuth();
  const navigate = useNavigate();
  const [role, setRole] = useState<Role>('PLAYER');
  const [mode, setMode] = useState<'PASSWORD' | 'OTP'>('PASSWORD');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [facultyId, setFacultyId] = useState('');
  const [orgCode, setOrgCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // OTP sign-in state. The code is never stored in state or shown on this page.
  const [otpStage, setOtpStage] = useState<'request' | 'verify'>('request');
  const [otpMessage, setOtpMessage] = useState('');
  const [otpDestination, setOtpDestination] = useState('');
  const [code, setCode] = useState('');
  const [countdown, setCountdown] = useState(0);

  useEffect(() => {
    if (countdown <= 0) return;
    const timer = window.setInterval(() => setCountdown((value) => (value > 0 ? value - 1 : 0)), 1000);
    return () => window.clearInterval(timer);
  }, [countdown]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      if (mode === 'PASSWORD') {
        const user = await login({ identifier, password, role, facultyId: facultyId || undefined, orgCode: orgCode || undefined });
        navigate(HOME_BY_ROLE[user.role], { replace: true });
      } else if (otpStage === 'request') {
        const data = await apiPost<{ message: string; destination: string; resendAfterSeconds: number }>(
          '/auth/otp/login/request',
          { identifier: identifier.trim() },
        );
        setOtpMessage(data.message);
        setOtpDestination(data.destination);
        setCountdown(data.resendAfterSeconds ?? 30);
        setCode('');
        setOtpStage('verify');
      } else {
        const data = await apiPost<{ token: string; user: SessionUser }>('/auth/otp/login/verify', {
          identifier: identifier.trim(),
          code,
          role,
          facultyId: facultyId || undefined,
          orgCode: orgCode || undefined,
        });
        setSession(data.token, data.user);
        navigate(HOME_BY_ROLE[data.user.role], { replace: true });
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Sign in failed.');
    } finally {
      setBusy(false);
    }
  }

  async function resendOtp() {
    setError('');
    setBusy(true);
    try {
      const data = await apiPost<{ message: string; destination: string; resendAfterSeconds: number }>(
        '/auth/otp/login/resend',
        { identifier: identifier.trim() },
      );
      setOtpMessage(data.message);
      setOtpDestination(data.destination);
      setCountdown(data.resendAfterSeconds ?? 30);
      setCode('');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not resend the code.');
    } finally {
      setBusy(false);
    }
  }

  const active = ROLES.find((item) => item.id === role)!;
  const submitLabel =
    mode === 'PASSWORD'
      ? busy
        ? 'Signing in...'
        : `Sign in as ${active.label.toLowerCase()}`
      : otpStage === 'request'
        ? busy
          ? 'Sending OTP...'
          : 'Send OTP'
        : busy
          ? 'Checking OTP...'
          : 'Verify OTP and sign in';
  const submitDisabled = busy || (mode === 'OTP' && otpStage === 'verify' && code.length !== 6);

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between px-5 py-5">
        <Link to="/" className="text-xl font-black tracking-tight text-ink">
          Arena<span className="text-pitch-600">X</span>
        </Link>
        <Link to="/register" className="text-sm font-semibold text-pitch-700">
          Create a player account
        </Link>
      </header>

      <main className="mx-auto grid w-full max-w-5xl flex-1 gap-6 px-5 pb-12 lg:grid-cols-[1fr_1.1fr]">
        <div className="hidden flex-col justify-center lg:flex">
          <h1 className="text-3xl font-black tracking-tight text-ink">Welcome back to the ground.</h1>
          <p className="mt-3 text-sm text-slate-600">
            Four dashboards, one account system. Choose your role, then sign in with your password or with a one time code sent to your phone or email.
          </p>
          <ul className="mt-6 space-y-3 text-sm text-slate-600">
            {ROLES.map((item) => (
              <li key={item.id} className="flex gap-3">
                <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-pitch-500" />
                <span>
                  <strong className="text-slate-800">{item.label}</strong> - {item.hint}
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div className="card p-6">
          <div className="mb-4 grid grid-cols-2 gap-2">
            {ROLES.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setRole(item.id)}
                aria-pressed={role === item.id}
                className={`rounded-xl border px-3 py-2 text-sm font-semibold transition ${
                  role === item.id ? 'border-pitch-500 bg-pitch-50 text-pitch-800' : 'border-slate-200 bg-white text-slate-600'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="mb-5 grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1">
            {(['PASSWORD', 'OTP'] as const).map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => {
                  setMode(item);
                  setError('');
                }}
                aria-pressed={mode === item}
                className={`rounded-lg px-3 py-1.5 text-sm font-semibold transition ${
                  mode === item ? 'bg-white text-ink shadow-sm' : 'text-slate-600'
                }`}
              >
                {item === 'PASSWORD' ? 'Password' : 'OTP sign in'}
              </button>
            ))}
          </div>

          <form className="space-y-4" onSubmit={submit}>
            {mode === 'OTP' && otpStage === 'verify' ? (
              <SuccessNote message={`${otpMessage} (${otpDestination})`} />
            ) : (
              <Field label="Email or mobile number" hint={mode === 'OTP' ? 'Use the email or mobile number saved on your account.' : undefined}>
                <Input
                  value={identifier}
                  onChange={(event) => setIdentifier(event.target.value)}
                  placeholder="you@example.com or +919000000010"
                  autoComplete="username"
                  required
                />
              </Field>
            )}

            {mode === 'PASSWORD' ? (
              <Field label="Password">
                <Input
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="current-password"
                  required
                />
              </Field>
            ) : otpStage === 'verify' ? (
              <Field label="6 digit OTP" hint="Enter the code sent to your registered mobile number or email address.">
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
            ) : null}

            {role === 'FACULTY' ? (
              <Field label="Faculty ID" hint="Given by your administrator or owner, for example FAC-7K2M9Q.">
                <Input value={facultyId} onChange={(event) => setFacultyId(event.target.value)} placeholder="FAC-XXXXXX" required />
              </Field>
            ) : null}

            {role === 'OWNER' ? (
              <Field label="Organisation ID" hint="The ID from your organisation registration, for example ORG-7K2M9Q.">
                <Input value={orgCode} onChange={(event) => setOrgCode(event.target.value)} placeholder="ORG-XXXXXX" required />
              </Field>
            ) : null}

            {error ? <ErrorNote message={error} /> : null}

            <button type="submit" className="btn-primary w-full py-2.5" disabled={submitDisabled}>
              {submitLabel}
            </button>

            {mode === 'OTP' && otpStage === 'verify' ? (
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <button
                  type="button"
                  className="font-semibold text-pitch-700 disabled:cursor-not-allowed disabled:opacity-50"
                  onClick={() => void resendOtp()}
                  disabled={busy || countdown > 0}
                >
                  {countdown > 0 ? `Resend OTP in ${countdown}s` : 'Resend OTP'}
                </button>
                <button
                  type="button"
                  className="text-xs text-slate-500 underline"
                  onClick={() => {
                    setOtpStage('request');
                    setCode('');
                    setError('');
                  }}
                >
                  Change email or mobile number
                </button>
              </div>
            ) : null}
          </form>

          <div className="mt-4 flex flex-wrap justify-between gap-2 text-sm">
            <Link to="/forgot-password" className="font-semibold text-pitch-700">
              Forgot password?
            </Link>
            <Link to="/register/organisation" className="font-semibold text-slate-600">
              Register a facility
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
