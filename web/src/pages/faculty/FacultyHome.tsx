import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { apiGet } from '../../lib/api';
import { dateTimeLabel } from '../../lib/format';
import { Card, Empty, ErrorNote, Loading, PageHeader, Stat, StatusBadge } from '../../components/ui';

interface FacultyHomeData {
  profile: { fullName: string; facultyId: string; sports: string[]; organisationName: string | null } | null;
  todayMatches: Array<{ id: string; title: string; scheduled_at: string; status: string; assignment_status: string; sport_name: string }>;
  upcomingMatches: Array<{ id: string; title: string; scheduled_at: string; status: string; assignment_status: string; sport_name: string }>;
  assignedMatches: Array<{ id: string; title: string; scheduled_at: string; status: string; assignment_status: string; sport_name: string }>;
  pendingReports: Array<{ id: string; title: string; scheduled_at: string }>;
  completedMatches: Array<{ id: string; title: string }>;
  bookings: Array<{ id: string; slot_date: string; start_time: string; court_name: string; ground_name: string; title: string }>;
  notifications: Array<{ id: string; title: string; body: string | null; created_at: string }>;
  stats: { total: number; confirmed: number; verified: number; pendingReports: number };
}

export function FacultyHome() {
  const home = useQuery({ queryKey: ['faculty-home'], queryFn: () => apiGet<FacultyHomeData>('/faculty/home') });

  if (home.isLoading) return <Loading rows={4} />;
  if (home.isError) return <ErrorNote message={(home.error as Error).message} onRetry={() => void home.refetch()} />;
  const data = home.data!;

  return (
    <div className="space-y-6">
      <PageHeader
        title={data.profile ? `Welcome, ${data.profile.fullName}` : 'Faculty dashboard'}
        subtitle={`Faculty ID ${data.profile?.facultyId ?? '-'} · ${data.profile?.organisationName ?? 'No organisation'}`}
        actions={
          <Link to="/faculty/matches" className="btn-primary">
            Assigned matches
          </Link>
        }
      />

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Assigned" value={data.stats.total} />
        <Stat label="Confirmed" value={data.stats.confirmed} />
        <Stat label="Verified results" value={data.stats.verified} tone="good" />
        <Stat label="Pending reports" value={data.stats.pendingReports} tone={data.stats.pendingReports ? 'warn' : 'default'} />
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <h2 className="text-lg font-bold">Today</h2>
          <div className="mt-3 space-y-2">
            {data.todayMatches.length === 0 ? (
              <p className="text-sm text-slate-500">No match today.</p>
            ) : (
              data.todayMatches.map((match) => (
                <Link key={match.id} to={`/faculty/matches/${match.id}`} className="block rounded-xl border border-slate-200 p-3 hover:border-pitch-300">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-semibold">{match.title}</p>
                    <StatusBadge status={match.status} />
                  </div>
                  <p className="text-xs text-slate-500">{dateTimeLabel(match.scheduled_at)}</p>
                </Link>
              ))
            )}
          </div>
        </Card>

        <Card>
          <h2 className="text-lg font-bold">Needs a report</h2>
          <div className="mt-3 space-y-2">
            {data.pendingReports.length === 0 ? (
              <p className="text-sm text-slate-500">Every match has a report. Well done.</p>
            ) : (
              data.pendingReports.map((match) => (
                <Link key={match.id} to={`/faculty/matches/${match.id}`} className="block rounded-xl border border-amber-200 bg-amber-50 p-3">
                  <p className="text-sm font-semibold text-amber-900">{match.title}</p>
                  <p className="text-xs text-amber-800">{dateTimeLabel(match.scheduled_at)}</p>
                </Link>
              ))
            )}
          </div>
        </Card>

        <Card>
          <h2 className="text-lg font-bold">Upcoming matches</h2>
          <div className="mt-3 space-y-2">
            {data.upcomingMatches.length === 0 ? (
              <Empty title="No upcoming match" hint="A new match appears when a challenge is accepted." />
            ) : (
              data.upcomingMatches.map((match) => (
                <Link key={match.id} to={`/faculty/matches/${match.id}`} className="block rounded-xl border border-slate-200 p-3 hover:border-pitch-300">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-semibold">{match.title}</p>
                    <StatusBadge status={match.assignment_status} />
                  </div>
                  <p className="text-xs text-slate-500">{dateTimeLabel(match.scheduled_at)} · {match.sport_name}</p>
                </Link>
              ))
            )}
          </div>
        </Card>

        <Card>
          <h2 className="text-lg font-bold">Related court bookings</h2>
          <div className="mt-3 space-y-2">
            {data.bookings.length === 0 ? (
              <p className="text-sm text-slate-500">No booking is linked to your matches.</p>
            ) : (
              data.bookings.map((booking) => (
                <div key={booking.id} className="rounded-xl border border-slate-200 p-3">
                  <p className="text-sm font-semibold">{booking.ground_name} · {booking.court_name}</p>
                  <p className="text-xs text-slate-500">
                    {booking.slot_date} {booking.start_time} · {booking.title}
                  </p>
                </div>
              ))
            )}
          </div>
        </Card>
      </div>

      <Card>
        <h2 className="text-lg font-bold">Notifications</h2>
        <div className="mt-3 space-y-2">
          {data.notifications.length === 0 ? (
            <p className="text-sm text-slate-500">Nothing new.</p>
          ) : (
            data.notifications.map((item) => (
              <div key={item.id} className="rounded-xl border border-slate-200 p-3">
                <p className="text-sm font-medium">{item.title}</p>
                {item.body ? <p className="text-xs text-slate-500">{item.body}</p> : null}
              </div>
            ))
          )}
        </div>
      </Card>
    </div>
  );
}
