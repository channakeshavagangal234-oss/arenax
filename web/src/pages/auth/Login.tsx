import { useCallback, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { HOME_BY_ROLE, useAuth, type Role, type SessionUser } from '../../lib/auth';
import { ErrorNote, Field, Input } from '../../components/ui';
import { GoogleSignIn } from '../../components/GoogleSignIn';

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
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [facultyId, setFacultyId] = useState('');
  const [orgCode, setOrgCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      const user = await login({ identifier, password, role, facultyId: facultyId || undefined, orgCode: orgCode || undefined });
      navigate(HOME_BY_ROLE[user.role], { replace: true });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Sign in failed.');
    } finally {
      setBusy(false);
    }
  }

  const onGoogleDone = useCallback(
    (data: { token: string; user: SessionUser }) => {
      setSession(data.token, data.user);
      navigate(HOME_BY_ROLE[data.user.role], { replace: true });
    },
    [setSession, navigate],
  );

  const active = ROLES.find((item) => item.id === role)!;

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
            Four dashboards, one account system. Choose your role, then sign in with the details that role needs.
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
          <GoogleSignIn onDone={onGoogleDone} onError={setError} />
          <div className="mb-5 grid grid-cols-2 gap-2">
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

          <form className="space-y-4" onSubmit={submit}>
            <Field label="Email or mobile number">
              <Input
                value={identifier}
                onChange={(event) => setIdentifier(event.target.value)}
                placeholder="you@example.com or +919000000010"
                autoComplete="username"
                required
              />
            </Field>
            <Field label="Password">
              <Input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="current-password"
                required
              />
            </Field>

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

            <button type="submit" className="btn-primary w-full py-2.5" disabled={busy}>
              {busy ? 'Signing in...' : `Sign in as ${active.label.toLowerCase()}`}
            </button>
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
