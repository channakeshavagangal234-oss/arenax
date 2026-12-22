import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { apiPost } from '../../lib/api';
import { useAuth, type SessionUser } from '../../lib/auth';
import { ErrorNote, Field, Input, SuccessNote } from '../../components/ui';

export function RegisterOrg() {
  const navigate = useNavigate();
  const { setSession } = useAuth();
  const [form, setForm] = useState({
    organisationName: '',
    fullName: '',
    email: '',
    mobile: '',
    password: '',
    address: '',
    city: '',
  });
  const [created, setCreated] = useState<{ orgCode: string } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  function update(key: keyof typeof form, value: string) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      const data = await apiPost<{ token: string; user: SessionUser; orgCode: string }>('/auth/register/organisation', form);
      setSession(data.token, data.user);
      setCreated({ orgCode: data.orgCode });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Registration failed.');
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
          Sign in
        </Link>
      </header>

      <main className="mx-auto w-full max-w-xl px-5 pb-16">
        <div className="card p-6">
          <h1 className="text-2xl font-bold tracking-tight">Register your organisation</h1>
          <p className="mt-1 text-sm text-slate-600">
            You get an Organisation ID. Keep it: you need it every time you sign in to the owner dashboard.
          </p>

          {created ? (
            <div className="mt-5 space-y-4">
              <SuccessNote message="Organisation created. An administrator will approve it." />
              <div className="rounded-2xl border border-pitch-200 bg-pitch-50 p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-pitch-700">Your Organisation ID</p>
                <p className="mt-1 text-2xl font-black tracking-wider text-pitch-900">{created.orgCode}</p>
                <p className="mt-2 text-xs text-pitch-800">Write it down. It cannot be guessed from your email.</p>
              </div>
              <button type="button" className="btn-primary w-full" onClick={() => navigate('/owner')}>
                Open the owner dashboard
              </button>
            </div>
          ) : (
            <form className="mt-5 space-y-4" onSubmit={submit}>
              <Field label="Organisation name">
                <Input value={form.organisationName} onChange={(event) => update('organisationName', event.target.value)} required />
              </Field>
              <Field label="Owner full name">
                <Input value={form.fullName} onChange={(event) => update('fullName', event.target.value)} required />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Email address">
                  <Input type="email" value={form.email} onChange={(event) => update('email', event.target.value)} required />
                </Field>
                <Field label="Mobile number">
                  <Input value={form.mobile} onChange={(event) => update('mobile', event.target.value)} placeholder="+919000000010" required />
                </Field>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="City">
                  <Input value={form.city} onChange={(event) => update('city', event.target.value)} />
                </Field>
                <Field label="Address">
                  <Input value={form.address} onChange={(event) => update('address', event.target.value)} />
                </Field>
              </div>
              <Field label="Password" hint="At least 8 characters with letters and one number.">
                <Input type="password" value={form.password} onChange={(event) => update('password', event.target.value)} required minLength={8} />
              </Field>
              {error ? <ErrorNote message={error} /> : null}
              <button type="submit" className="btn-primary w-full py-2.5" disabled={busy}>
                {busy ? 'Creating organisation...' : 'Create organisation'}
              </button>
            </form>
          )}
        </div>
      </main>
    </div>
  );
}
