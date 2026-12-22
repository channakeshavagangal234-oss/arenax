import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiGet, apiPost } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { Card, ErrorNote, Field, Input, Loading, PageHeader, Select, Textarea, Tabs } from '../../components/ui';

const LEGAL_TABS = [
  { id: 'terms', label: 'Terms' },
  { id: 'privacy', label: 'Privacy' },
  { id: 'guidelines', label: 'Community guidelines' },
];

export function SettingsPage() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<'security' | 'problem' | 'legal'>('security');
  const [legalDoc, setLegalDoc] = useState('terms');
  const [passwords, setPasswords] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const [ticket, setTicket] = useState({ subject: '', category: 'OTHER', message: '' });
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const legal = useQuery({
    queryKey: ['legal', legalDoc],
    queryFn: () => apiGet<{ document: { title: string; content: string } | null }>(`/support/legal/${legalDoc}`),
    enabled: tab === 'legal',
  });

  const tickets = useQuery({ queryKey: ['my-tickets'], queryFn: () => apiGet<{ tickets: Array<{ id: string; subject: string; status: string; admin_reply: string | null; created_at: string }> }>('/support/tickets') });

  const change = useMutation({
    mutationFn: () => apiPost('/auth/password/change', { currentPassword: passwords.currentPassword, newPassword: passwords.newPassword }),
    onSuccess: () => {
      setMessage('Password changed.');
      setError('');
      setPasswords({ currentPassword: '', newPassword: '', confirm: '' });
    },
    onError: (caught) => {
      setMessage('');
      setError(caught instanceof Error ? caught.message : 'Could not change the password.');
    },
  });

  const sendTicket = useMutation({
    mutationFn: () => apiPost('/support/tickets', ticket),
    onSuccess: () => {
      setMessage('Support ticket sent to the administrator.');
      setError('');
      setTicket({ subject: '', category: 'OTHER', message: '' });
      void queryClient.invalidateQueries({ queryKey: ['my-tickets'] });
    },
    onError: (caught) => {
      setMessage('');
      setError(caught instanceof Error ? caught.message : 'Could not send the ticket.');
    },
  });

  return (
    <div className="space-y-6">
      <PageHeader title="Settings" subtitle="Account security, support and the policies of ArenaX." />

      {error ? <ErrorNote message={error} /> : null}
      {message ? <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{message}</div> : null}

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold">{user?.fullName}</p>
            <p className="text-xs text-slate-500">
              {user?.email ?? user?.mobile} · {user?.role.toLowerCase()}
              {user?.playerId ? ` · ${user.playerId}` : ''}
              {user?.facultyId ? ` · ${user.facultyId}` : ''}
              {user?.orgCode ? ` · ${user.orgCode}` : ''}
            </p>
          </div>
          <button
            type="button"
            className="btn-ghost text-rose-600"
            onClick={() => {
              logout();
              navigate('/login');
            }}
          >
            Sign out
          </button>
        </div>
      </Card>

      <Tabs
        tabs={[
          { id: 'security', label: 'Account security' },
          { id: 'problem', label: 'Report a problem' },
          { id: 'legal', label: 'Policies' },
        ]}
        active={tab}
        onChange={(value) => setTab(value)}
      />

      {tab === 'security' ? (
        <Card>
          <h2 className="text-lg font-bold">Change password</h2>
          <p className="text-sm text-slate-600">ArenaX stores only a hash of your password.</p>
          <div className="mt-4 grid gap-4 sm:max-w-md">
            <Field label="Current password">
              <Input type="password" value={passwords.currentPassword} onChange={(event) => setPasswords({ ...passwords, currentPassword: event.target.value })} />
            </Field>
            <Field label="New password" hint="At least 8 characters with letters and one number.">
              <Input type="password" value={passwords.newPassword} onChange={(event) => setPasswords({ ...passwords, newPassword: event.target.value })} />
            </Field>
            <Field label="Repeat new password">
              <Input type="password" value={passwords.confirm} onChange={(event) => setPasswords({ ...passwords, confirm: event.target.value })} />
            </Field>
            <button
              type="button"
              className="btn-primary"
              disabled={change.isPending || passwords.newPassword.length < 8 || passwords.newPassword !== passwords.confirm}
              onClick={() => change.mutate()}
            >
              {change.isPending ? 'Saving...' : 'Change password'}
            </button>
            {passwords.newPassword && passwords.confirm && passwords.newPassword !== passwords.confirm ? (
              <p className="text-xs text-rose-600">The two passwords are different.</p>
            ) : null}
          </div>
          <p className="mt-4 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600">
            Privacy and notification options are on your profile page. Contact details stay hidden unless you turn contact sharing on.
          </p>
        </Card>
      ) : null}

      {tab === 'problem' ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <h2 className="text-lg font-bold">Report a problem</h2>
            <p className="text-sm text-slate-600">Your message becomes a support ticket in the administrator dashboard. Developers do not receive it.</p>
            <div className="mt-4 space-y-4">
              <Field label="Subject">
                <Input value={ticket.subject} onChange={(event) => setTicket({ ...ticket, subject: event.target.value })} />
              </Field>
              <Field label="Category">
                <Select value={ticket.category} onChange={(event) => setTicket({ ...ticket, category: event.target.value })}>
                  <option value="BOOKING">Booking</option>
                  <option value="MATCH">Match</option>
                  <option value="ACCOUNT">Account</option>
                  <option value="PAYMENT">Payment</option>
                  <option value="FACILITY">Facility</option>
                  <option value="OTHER">Other</option>
                </Select>
              </Field>
              <Field label="What happened?">
                <Textarea value={ticket.message} onChange={(event) => setTicket({ ...ticket, message: event.target.value })} maxLength={2000} />
              </Field>
              <button
                type="button"
                className="btn-primary"
                disabled={sendTicket.isPending || ticket.subject.length < 4 || ticket.message.length < 10}
                onClick={() => sendTicket.mutate()}
              >
                {sendTicket.isPending ? 'Sending...' : 'Send to support'}
              </button>
            </div>
          </Card>

          <Card>
            <h2 className="text-lg font-bold">My tickets</h2>
            {tickets.isLoading ? <Loading rows={2} /> : null}
            <div className="mt-3 space-y-2">
              {(tickets.data?.tickets ?? []).length === 0 ? (
                <p className="text-sm text-slate-500">No ticket yet.</p>
              ) : (
                tickets.data!.tickets.map((item) => (
                  <div key={item.id} className="rounded-xl border border-slate-200 p-3">
                    <p className="text-sm font-semibold">{item.subject}</p>
                    <p className="text-xs text-slate-500">{item.status.toLowerCase()}</p>
                    {item.admin_reply ? <p className="mt-2 rounded-lg bg-slate-50 px-2 py-1 text-xs text-slate-700">Admin: {item.admin_reply}</p> : null}
                  </div>
                ))
              )}
            </div>
          </Card>
        </div>
      ) : null}

      {tab === 'legal' ? (
        <Card>
          <Tabs tabs={LEGAL_TABS} active={legalDoc} onChange={setLegalDoc} />
          {legal.isLoading ? <Loading rows={2} /> : null}
          {legal.data?.document ? (
            <div>
              <h2 className="text-lg font-bold">{legal.data.document.title}</h2>
              <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-slate-700">{legal.data.document.content}</p>
            </div>
          ) : (
            <p className="text-sm text-slate-500">This document is not available.</p>
          )}
        </Card>
      ) : null}
    </div>
  );
}
