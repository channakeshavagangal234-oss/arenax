import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiGet, apiPost } from '../../lib/api';
import { dateLabel, dateTimeLabel, money, titleCase } from '../../lib/format';
import { Card, Empty, ErrorNote, Field, Input, Loading, PageHeader, Select, StatusBadge, Tabs, Textarea } from '../../components/ui';

type Section = 'users' | 'faculty' | 'organisations' | 'bookings' | 'challenges' | 'matches' | 'payments' | 'disputes' | 'support' | 'audit' | 'analytics';

const TITLES: Record<Section, { title: string; subtitle: string }> = {
  users: { title: 'User management', subtitle: 'Players, faculty and owners. Suspend an account with a reason.' },
  faculty: { title: 'Faculty provisioning', subtitle: 'Create a faculty account. ArenaX generates the Faculty ID.' },
  organisations: { title: 'Organisation management', subtitle: 'Approve or suspend a facility organisation.' },
  bookings: { title: 'Booking management', subtitle: 'Read-only view for support and payment checks.' },
  challenges: { title: 'Challenge monitoring', subtitle: 'Every individual and team challenge with its state.' },
  matches: { title: 'Match monitoring', subtitle: 'Scheduled, supervised and verified matches.' },
  payments: { title: 'Payments', subtitle: 'Mock payment records for confirmed bookings.' },
  disputes: { title: 'Disputes', subtitle: 'Review the report and evidence, then uphold or void the result. The original record stays.' },
  support: { title: 'Support tickets', subtitle: 'Tickets from every role. Reply here; the user is notified.' },
  audit: { title: 'Audit logs', subtitle: 'Sign-ins, booking decisions, results and assistant queries.' },
  analytics: { title: 'Analytics', subtitle: 'Bookings, revenue, popular sports and busiest grounds.' },
};

export function AdminSection({ section }: { section: Section }) {
  const queryClient = useQueryClient();
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [search, setSearch] = useState('');
  const [facultyForm, setFacultyForm] = useState({ fullName: '', email: '', mobile: '', password: '', organisationId: '', sports: '' });
  const [reply, setReply] = useState<{ id: string; text: string } | null>(null);
  const [resolution, setResolution] = useState<{ id: string; text: string; action: 'UPHOLD' | 'VOID' } | null>(null);
  const [suspend, setSuspend] = useState<{ id: string; reason: string } | null>(null);

  const users = useQuery({
    queryKey: ['admin-users', roleFilter, search],
    queryFn: () => apiGet<{ users: Array<Record<string, unknown>> }>(`/admin/users?role=${roleFilter}&q=${encodeURIComponent(search)}`),
    enabled: section === 'users',
  });
  const organisations = useQuery({ queryKey: ['admin-organisations'], queryFn: () => apiGet<{ organisations: Array<Record<string, unknown>> }>('/admin/organisations'), enabled: section === 'organisations' || section === 'faculty' });
  const bookings = useQuery({ queryKey: ['admin-bookings'], queryFn: () => apiGet<{ bookings: Array<Record<string, unknown>> }>('/admin/bookings'), enabled: section === 'bookings' });
  const challenges = useQuery({ queryKey: ['admin-challenges'], queryFn: () => apiGet<{ challenges: Array<Record<string, unknown>> }>('/admin/challenges'), enabled: section === 'challenges' });
  const matches = useQuery({ queryKey: ['admin-matches'], queryFn: () => apiGet<{ matches: Array<Record<string, unknown>> }>('/admin/matches'), enabled: section === 'matches' });
  const payments = useQuery({ queryKey: ['admin-payments'], queryFn: () => apiGet<{ payments: Array<Record<string, unknown>>; totals: Record<string, unknown> }>('/admin/payments'), enabled: section === 'payments' });
  const disputes = useQuery({ queryKey: ['admin-disputes'], queryFn: () => apiGet<{ disputes: Array<Record<string, unknown>> }>('/admin/disputes'), enabled: section === 'disputes' });
  const tickets = useQuery({ queryKey: ['admin-tickets'], queryFn: () => apiGet<{ tickets: Array<Record<string, unknown>> }>('/admin/tickets'), enabled: section === 'support' });
  const logs = useQuery({ queryKey: ['admin-audit'], queryFn: () => apiGet<{ logs: Array<Record<string, unknown>> }>('/admin/audit'), enabled: section === 'audit' });
  const analytics = useQuery({
    queryKey: ['admin-analytics'],
    queryFn: () =>
      apiGet<{ bookingsByDay: Array<Record<string, unknown>>; sportsPopularity: Array<Record<string, unknown>>; topGrounds: Array<Record<string, unknown>> }>('/admin/analytics'),
    enabled: section === 'analytics',
  });

  const suspendUser = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason?: string }) => apiPost(`/admin/users/${id}/suspend`, { reason }),
    onSuccess: () => {
      setMessage('Account suspended.');
      setSuspend(null);
      void queryClient.invalidateQueries({ queryKey: ['admin-users'] });
    },
    onError: (caught) => setError(caught instanceof Error ? caught.message : 'Could not suspend.'),
  });

  const activateUser = useMutation({
    mutationFn: (id: string) => apiPost(`/admin/users/${id}/activate`),
    onSuccess: () => {
      setMessage('Account activated.');
      void queryClient.invalidateQueries({ queryKey: ['admin-users'] });
    },
    onError: (caught) => setError(caught instanceof Error ? caught.message : 'Could not activate.'),
  });

  const setOrgStatus = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) => apiPost(`/admin/organisations/${id}/status`, { status }),
    onSuccess: () => {
      setMessage('Organisation updated.');
      void queryClient.invalidateQueries({ queryKey: ['admin-organisations'] });
    },
    onError: (caught) => setError(caught instanceof Error ? caught.message : 'Could not update the organisation.'),
  });

  const createFaculty = useMutation({
    mutationFn: () =>
      apiPost<{ faculty: { facultyId: string } }>('/admin/faculty', {
        fullName: facultyForm.fullName,
        email: facultyForm.email,
        mobile: facultyForm.mobile || undefined,
        password: facultyForm.password,
        organisationId: facultyForm.organisationId || undefined,
        sports: facultyForm.sports.split(',').map((item) => item.trim()).filter(Boolean),
      }),
    onSuccess: (data) => {
      setMessage(`Faculty created. Faculty ID: ${data.faculty.facultyId}`);
      setFacultyForm({ fullName: '', email: '', mobile: '', password: '', organisationId: '', sports: '' });
      void queryClient.invalidateQueries({ queryKey: ['admin-users'] });
    },
    onError: (caught) => setError(caught instanceof Error ? caught.message : 'Could not create the faculty account.'),
  });

  const resolveDispute = useMutation({
    mutationFn: ({ id, text, action }: { id: string; text: string; action: 'UPHOLD' | 'VOID' }) =>
      apiPost(`/admin/disputes/${id}/resolve`, { resolution: text, action }),
    onSuccess: () => {
      setMessage('Dispute resolved. The match record is kept.');
      setResolution(null);
      void queryClient.invalidateQueries({ queryKey: ['admin-disputes'] });
    },
    onError: (caught) => setError(caught instanceof Error ? caught.message : 'Could not resolve the dispute.'),
  });

  const replyTicket = useMutation({
    mutationFn: ({ id, text }: { id: string; text: string }) => apiPost(`/admin/tickets/${id}/reply`, { reply: text, status: 'RESOLVED' }),
    onSuccess: () => {
      setMessage('Reply sent to the user.');
      setReply(null);
      void queryClient.invalidateQueries({ queryKey: ['admin-tickets'] });
    },
    onError: (caught) => setError(caught instanceof Error ? caught.message : 'Could not reply.'),
  });

  const meta = TITLES[section];

  return (
    <div className="space-y-6">
      <PageHeader title={meta.title} subtitle={meta.subtitle} />
      {error ? <ErrorNote message={error} /> : null}
      {message ? <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{message}</div> : null}

      {section === 'users' ? (
        <Card>
          <div className="flex flex-wrap gap-2">
            <Input className="max-w-xs" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name, email or mobile" />
            <Select className="max-w-[180px]" value={roleFilter} onChange={(event) => setRoleFilter(event.target.value)}>
              <option value="">All roles</option>
              <option value="PLAYER">Players</option>
              <option value="FACULTY">Faculty</option>
              <option value="OWNER">Owners</option>
              <option value="ADMIN">Admins</option>
            </Select>
          </div>
          {users.isLoading ? <Loading rows={3} /> : null}
          <div className="mt-4 space-y-2">
            {(users.data?.users ?? []).map((user) => (
              <div key={String(user.id)} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-3">
                <div>
                  <p className="text-sm font-semibold">
                    {String(user.full_name)} <span className="text-xs font-normal text-slate-500">({String(user.role).toLowerCase()})</span>
                  </p>
                  <p className="text-xs text-slate-500">
                    {String(user.email ?? user.mobile ?? '')} · {String(user.player_id ?? user.faculty_id ?? user.organisation_name ?? '')}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge status={String(user.status)} />
                  {user.role !== 'ADMIN' ? (
                    user.status === 'SUSPENDED' ? (
                      <button type="button" className="btn-ghost px-3 py-1.5 text-xs" onClick={() => activateUser.mutate(String(user.id))}>
                        Activate
                      </button>
                    ) : (
                      <button type="button" className="btn-ghost px-3 py-1.5 text-xs text-rose-600" onClick={() => setSuspend({ id: String(user.id), reason: '' })}>
                        Suspend
                      </button>
                    )
                  ) : null}
                </div>
                {suspend?.id === String(user.id) ? (
                  <div className="flex w-full gap-2">
                    <Input value={suspend.reason} onChange={(event) => setSuspend({ ...suspend, reason: event.target.value })} placeholder="Reason shown to the user" />
                    <button type="button" className="btn-danger px-3" onClick={() => suspendUser.mutate({ id: suspend.id, reason: suspend.reason })}>
                      Confirm
                    </button>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        </Card>
      ) : null}

      {section === 'faculty' ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <h2 className="text-lg font-bold">Create a faculty account</h2>
            <div className="mt-3 space-y-3">
              <Field label="Full name">
                <Input value={facultyForm.fullName} onChange={(event) => setFacultyForm({ ...facultyForm, fullName: event.target.value })} />
              </Field>
              <Field label="Email">
                <Input type="email" value={facultyForm.email} onChange={(event) => setFacultyForm({ ...facultyForm, email: event.target.value })} />
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Mobile">
                  <Input value={facultyForm.mobile} onChange={(event) => setFacultyForm({ ...facultyForm, mobile: event.target.value })} />
                </Field>
                <Field label="Temporary password">
                  <Input value={facultyForm.password} onChange={(event) => setFacultyForm({ ...facultyForm, password: event.target.value })} />
                </Field>
              </div>
              <Field label="Organisation">
                <Select value={facultyForm.organisationId} onChange={(event) => setFacultyForm({ ...facultyForm, organisationId: event.target.value })}>
                  <option value="">No organisation</option>
                  {(organisations.data?.organisations ?? []).map((org) => (
                    <option key={String(org.id)} value={String(org.id)}>
                      {String(org.name)} ({String(org.org_code)})
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Sports" hint="Comma separated sport ids, for example cricket, chess.">
                <Input value={facultyForm.sports} onChange={(event) => setFacultyForm({ ...facultyForm, sports: event.target.value })} />
              </Field>
              <button
                type="button"
                className="btn-primary w-full"
                disabled={createFaculty.isPending || !facultyForm.fullName || !facultyForm.email || facultyForm.password.length < 8}
                onClick={() => createFaculty.mutate()}
              >
                {createFaculty.isPending ? 'Creating...' : 'Create faculty account'}
              </button>
              <p className="text-xs text-slate-500">Give the Faculty ID to the person in a private channel. Faculty cannot self-register.</p>
            </div>
          </Card>
          <Card>
            <h2 className="text-lg font-bold">Existing faculty</h2>
            <div className="mt-3 space-y-2">
              {(users.data?.users ?? []).filter((user) => user.role === 'FACULTY').length === 0 ? (
                <p className="text-sm text-slate-500">Open the Users page and filter by Faculty to see accounts.</p>
              ) : null}
              <button type="button" className="btn-ghost w-full" onClick={() => { setRoleFilter('FACULTY'); }}>
                Open the faculty list on the Users page
              </button>
            </div>
          </Card>
        </div>
      ) : null}

      {section === 'organisations' ? (
        <Card>
          {organisations.isLoading ? <Loading rows={3} /> : null}
          <div className="space-y-2">
            {(organisations.data?.organisations ?? []).map((org) => (
              <div key={String(org.id)} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-3">
                <div>
                  <p className="text-sm font-semibold">
                    {String(org.name)} <span className="text-xs font-normal text-slate-500">{String(org.org_code)}</span>
                  </p>
                  <p className="text-xs text-slate-500">
                    Owner: {String(org.owner_name ?? '-')} · {String(org.city ?? '')} · {String(org.ground_count)} grounds
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge status={String(org.status)} />
                  {org.status === 'PENDING' ? (
                    <button type="button" className="btn-primary px-3 py-1.5 text-xs" onClick={() => setOrgStatus.mutate({ id: String(org.id), status: 'ACTIVE' })}>
                      Approve
                    </button>
                  ) : org.status === 'ACTIVE' ? (
                    <button type="button" className="btn-ghost px-3 py-1.5 text-xs text-rose-600" onClick={() => setOrgStatus.mutate({ id: String(org.id), status: 'SUSPENDED' })}>
                      Suspend
                    </button>
                  ) : (
                    <button type="button" className="btn-ghost px-3 py-1.5 text-xs" onClick={() => setOrgStatus.mutate({ id: String(org.id), status: 'ACTIVE' })}>
                      Reactivate
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </Card>
      ) : null}

      {section === 'bookings' ? (
        <Card>
          {bookings.isLoading ? <Loading rows={3} /> : null}
          <div className="space-y-2">
            {(bookings.data?.bookings ?? []).map((booking) => (
              <div key={String(booking.id)} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-3">
                <div>
                  <p className="text-sm font-semibold">
                    {String(booking.ground_name)} · {String(booking.court_name)}
                  </p>
                  <p className="text-xs text-slate-500">
                    {String(booking.player_name)} · {dateLabel(String(booking.slot_date))} · {money(Number(booking.amount))} · {String(booking.organisation_name)}
                  </p>
                </div>
                <StatusBadge status={String(booking.status)} />
              </div>
            ))}
          </div>
        </Card>
      ) : null}

      {section === 'challenges' ? (
        <Card>
          {challenges.isLoading ? <Loading rows={3} /> : null}
          <div className="space-y-2">
            {(challenges.data?.challenges ?? []).map((challenge) => (
              <div key={String(challenge.id)} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-3">
                <div>
                  <p className="text-sm font-semibold">
                    {String(challenge.challenger_name ?? 'Team')} vs {String(challenge.opponent_name ?? 'Team')} · {String(challenge.sport_name)}
                  </p>
                  <p className="text-xs text-slate-500">
                    {String(challenge.type).toLowerCase()} · {dateLabel(String(challenge.proposed_date))} {String(challenge.proposed_time)}
                  </p>
                </div>
                <StatusBadge status={String(challenge.status)} />
              </div>
            ))}
          </div>
        </Card>
      ) : null}

      {section === 'matches' ? (
        <Card>
          {matches.isLoading ? <Loading rows={3} /> : null}
          <div className="space-y-2">
            {(matches.data?.matches ?? []).map((match) => (
              <div key={String(match.id)} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-3">
                <div>
                  <p className="text-sm font-semibold">{String(match.title)}</p>
                  <p className="text-xs text-slate-500">
                    {dateTimeLabel(String(match.scheduled_at))} · Faculty: {String(match.faculty_name ?? 'not assigned')} · Report:{' '}
                    {String(match.report_status ?? 'none').toLowerCase()}
                  </p>
                  {match.result_summary ? <p className="text-xs text-slate-600">{String(match.result_summary)}</p> : null}
                </div>
                <StatusBadge status={String(match.status)} />
              </div>
            ))}
          </div>
        </Card>
      ) : null}

      {section === 'payments' ? (
        <div className="space-y-4">
          <Card>
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <p className="text-xs uppercase text-slate-500">Collected</p>
                <p className="text-xl font-bold text-emerald-700">{money(Number(payments.data?.totals.collected ?? 0))}</p>
              </div>
              <div>
                <p className="text-xs uppercase text-slate-500">Refunded</p>
                <p className="text-xl font-bold text-rose-700">{money(Number(payments.data?.totals.refunded ?? 0))}</p>
              </div>
              <div>
                <p className="text-xs uppercase text-slate-500">Records</p>
                <p className="text-xl font-bold">{String(payments.data?.totals.count ?? 0)}</p>
              </div>
            </div>
          </Card>
          <Card>
            {payments.isLoading ? <Loading rows={3} /> : null}
            <div className="space-y-2">
              {(payments.data?.payments ?? []).map((payment) => (
                <div key={String(payment.id)} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-3">
                  <div>
                    <p className="text-sm font-semibold">
                      {String(payment.reference ?? payment.id)} · {money(Number(payment.amount))}
                    </p>
                    <p className="text-xs text-slate-500">
                      {String(payment.player_name)} · {String(payment.ground_name)} · {String(payment.method)}
                    </p>
                  </div>
                  <StatusBadge status={String(payment.status)} />
                </div>
              ))}
            </div>
          </Card>
        </div>
      ) : null}

      {section === 'disputes' ? (
        <Card>
          {disputes.isLoading ? <Loading rows={3} /> : null}
          {(disputes.data?.disputes ?? []).length === 0 && !disputes.isLoading ? <Empty title="No dispute" hint="A dispute appears when a player or captain questions a verified result." /> : null}
          <div className="space-y-3">
            {(disputes.data?.disputes ?? []).map((dispute) => (
              <div key={String(dispute.id)} className="rounded-xl border border-slate-200 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-semibold">{String(dispute.title)}</p>
                  <div className="flex items-center gap-2">
                    <StatusBadge status={String(dispute.status)} />
                    <StatusBadge status={String(dispute.match_status)} />
                  </div>
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  Raised by {String(dispute.raised_by_name)} · {dateTimeLabel(String(dispute.created_at))}
                </p>
                <p className="mt-2 rounded-lg bg-rose-50 px-2 py-1 text-xs text-rose-900">{String(dispute.reason)}</p>
                {dispute.report_summary ? <p className="mt-2 text-xs text-slate-600">Faculty report: {String(dispute.report_summary)}</p> : null}
                {dispute.result_summary ? <p className="text-xs text-slate-600">Result: {String(dispute.result_summary)}</p> : null}

                {dispute.status === 'OPEN' ? (
                  resolution?.id === String(dispute.id) ? (
                    <div className="mt-3 space-y-2">
                      <Textarea value={resolution.text} onChange={(event) => setResolution({ ...resolution, text: event.target.value })} placeholder="Resolution note for both sides (10 characters or more)." />
                      <div className="flex flex-wrap gap-2">
                        <button type="button" className="btn-primary px-3 text-xs" disabled={resolution.text.length < 10} onClick={() => resolveDispute.mutate(resolution)}>
                          Uphold the result
                        </button>
                        <button
                          type="button"
                          className="btn-danger px-3 text-xs"
                          disabled={resolution.text.length < 10}
                          onClick={() => resolveDispute.mutate({ ...resolution, action: 'VOID' })}
                        >
                          Void the result
                        </button>
                        <button type="button" className="btn-ghost px-3 text-xs" onClick={() => setResolution(null)}>
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button type="button" className="btn-ghost mt-3 px-3 py-1.5 text-xs" onClick={() => setResolution({ id: String(dispute.id), text: '', action: 'UPHOLD' })}>
                      Resolve
                    </button>
                  )
                ) : (
                  <p className="mt-2 text-xs text-emerald-800">Resolution: {String(dispute.resolution ?? '')}</p>
                )}
              </div>
            ))}
          </div>
        </Card>
      ) : null}

      {section === 'support' ? (
        <Card>
          {tickets.isLoading ? <Loading rows={3} /> : null}
          <div className="space-y-3">
            {(tickets.data?.tickets ?? []).map((ticket) => (
              <div key={String(ticket.id)} className="rounded-xl border border-slate-200 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-semibold">{String(ticket.subject)}</p>
                  <StatusBadge status={String(ticket.status)} />
                </div>
                <p className="text-xs text-slate-500">
                  {String(ticket.user_name)} ({String(ticket.user_role).toLowerCase()}) · {String(ticket.category).toLowerCase()} · {dateTimeLabel(String(ticket.created_at))}
                </p>
                <p className="mt-2 text-sm text-slate-700">{String(ticket.message)}</p>
                {ticket.admin_reply ? <p className="mt-2 rounded-lg bg-slate-50 px-2 py-1 text-xs text-slate-700">Your reply: {String(ticket.admin_reply)}</p> : null}
                {reply?.id === String(ticket.id) ? (
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Input value={reply.text} onChange={(event) => setReply({ ...reply, text: event.target.value })} placeholder="Reply to the user" />
                    <button type="button" className="btn-primary px-3" disabled={reply.text.length < 2} onClick={() => replyTicket.mutate(reply)}>
                      Send reply
                    </button>
                  </div>
                ) : (
                  <button type="button" className="btn-ghost mt-2 px-3 py-1.5 text-xs" onClick={() => setReply({ id: String(ticket.id), text: '' })}>
                    Reply
                  </button>
                )}
              </div>
            ))}
          </div>
        </Card>
      ) : null}

      {section === 'audit' ? (
        <Card>
          {logs.isLoading ? <Loading rows={4} /> : null}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="text-xs uppercase text-slate-500">
                  <th className="py-2">Time</th>
                  <th className="py-2">Actor</th>
                  <th className="py-2">Action</th>
                  <th className="py-2">Entity</th>
                  <th className="py-2">Details</th>
                </tr>
              </thead>
              <tbody>
                {(logs.data?.logs ?? []).map((log) => (
                  <tr key={String(log.id)} className="border-t border-slate-100">
                    <td className="py-1.5 text-xs text-slate-500">{dateTimeLabel(String(log.created_at))}</td>
                    <td className="py-1.5 text-xs">{String(log.actor_role ?? 'system')}</td>
                    <td className="py-1.5 text-xs font-medium">{String(log.action)}</td>
                    <td className="py-1.5 text-xs">{String(log.entity_type ?? '')}</td>
                    <td className="py-1.5 text-xs text-slate-500">{String(log.metadata).slice(0, 80)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : null}

      {section === 'analytics' ? (
        <div className="space-y-6">
          {analytics.isLoading ? <Loading rows={3} /> : null}
          <Card>
            <h2 className="text-lg font-bold">Bookings per day</h2>
            <table className="mt-3 w-full text-left text-sm">
              <thead>
                <tr className="text-xs uppercase text-slate-500">
                  <th className="py-1">Day</th>
                  <th className="py-1">Bookings</th>
                  <th className="py-1">Revenue</th>
                </tr>
              </thead>
              <tbody>
                {(analytics.data?.bookingsByDay ?? []).map((row) => (
                  <tr key={String(row.day)} className="border-t border-slate-100">
                    <td className="py-1.5">{dateLabel(String(row.day))}</td>
                    <td className="py-1.5">{String(row.bookings)}</td>
                    <td className="py-1.5">{money(Number(row.revenue))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <h2 className="text-lg font-bold">Challenges by sport</h2>
              <ul className="mt-3 space-y-1 text-sm">
                {(analytics.data?.sportsPopularity ?? []).map((row) => (
                  <li key={String(row.name)} className="flex justify-between border-t border-slate-100 py-1.5">
                    <span>{titleCase(String(row.name))}</span>
                    <span className="font-semibold">{String(row.challenges)}</span>
                  </li>
                ))}
              </ul>
            </Card>
            <Card>
              <h2 className="text-lg font-bold">Busiest grounds</h2>
              <ul className="mt-3 space-y-1 text-sm">
                {(analytics.data?.topGrounds ?? []).map((row) => (
                  <li key={String(row.name)} className="flex justify-between border-t border-slate-100 py-1.5">
                    <span>{String(row.name)}</span>
                    <span className="font-semibold">{String(row.bookings)}</span>
                  </li>
                ))}
              </ul>
            </Card>
          </div>
        </div>
      ) : null}
    </div>
  );
}
