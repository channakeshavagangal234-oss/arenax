import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { apiGet } from '../../lib/api';
import { dateLabel, money, timeLabel } from '../../lib/format';
import { Card, Empty, ErrorNote, Loading, PageHeader, Stat, StatusBadge } from '../../components/ui';

interface OwnerHomeData {
  organisation: { name: string; orgCode: string; status: string; city: string | null } | null;
  grounds: Array<{ id: string; name: string; city: string | null; facility_count: number }>;
  stats: {
    grounds: number;
    facilities: number;
    totalBookings: number;
    todayBookings: number;
    upcomingBookings: number;
    pendingRequests: number;
    confirmedBookings: number;
    availableSlots: number;
    revenue: number;
  };
  recentBookings: Array<{ id: string; status: string; player_name: string; court_name: string; ground_name: string; slot_date: string; start_time: string; amount: number }>;
  notifications: Array<{ id: string; title: string; body: string | null }>;
}

export function OwnerHome() {
  const home = useQuery({ queryKey: ['owner-home'], queryFn: () => apiGet<OwnerHomeData>('/owner/home') });

  if (home.isLoading) return <Loading rows={4} />;
  if (home.isError) return <ErrorNote message={(home.error as Error).message} onRetry={() => void home.refetch()} />;
  const data = home.data!;

  return (
    <div className="space-y-6">
      <PageHeader
        title={data.organisation?.name ?? 'Owner dashboard'}
        subtitle={`Organisation ID ${data.organisation?.orgCode ?? '-'} · status ${data.organisation?.status.toLowerCase() ?? '-'}`}
        actions={
          <>
            <Link to="/owner/bookings" className="btn-primary">
              Booking requests
            </Link>
            <Link to="/owner/grounds" className="btn-ghost">
              Add a ground
            </Link>
          </>
        }
      />

      {data.organisation?.status === 'PENDING' ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Your organisation is waiting for administrator approval. You can add grounds now; approval is needed before players see them in search.
        </div>
      ) : null}

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Grounds" value={data.stats.grounds} hint={`${data.stats.facilities} facilities`} />
        <Stat label="Pending requests" value={data.stats.pendingRequests} tone={data.stats.pendingRequests ? 'warn' : 'default'} />
        <Stat label="Available slots" value={data.stats.availableSlots} />
        <Stat label="Revenue" value={money(data.stats.revenue)} tone="good" hint="Confirmed and completed bookings" />
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <h2 className="text-lg font-bold">My grounds</h2>
          <div className="mt-3 space-y-2">
            {data.grounds.length === 0 ? (
              <Empty title="No ground yet" hint="Register your first ground to start taking bookings." action={<Link to="/owner/grounds" className="btn-primary">Add a ground</Link>} />
            ) : (
              data.grounds.map((ground) => (
                <Link key={ground.id} to="/owner/facilities" className="flex items-center justify-between rounded-xl border border-slate-200 p-3 hover:bg-slate-50">
                  <div>
                    <p className="text-sm font-semibold">{ground.name}</p>
                    <p className="text-xs text-slate-500">
                      {ground.city ?? 'City not set'} · {ground.facility_count} facilities
                    </p>
                  </div>
                  <span className="text-xs font-semibold text-pitch-700">Manage</span>
                </Link>
              ))
            )}
          </div>
        </Card>

        <Card>
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold">Recent bookings</h2>
            <Link to="/owner/bookings" className="text-sm font-semibold text-pitch-700">
              All
            </Link>
          </div>
          <div className="mt-3 space-y-2">
            {data.recentBookings.length === 0 ? (
              <p className="text-sm text-slate-500">No booking yet.</p>
            ) : (
              data.recentBookings.map((booking) => (
                <div key={booking.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-3">
                  <div>
                    <p className="text-sm font-semibold">
                      {booking.player_name} · {booking.court_name}
                    </p>
                    <p className="text-xs text-slate-500">
                      {dateLabel(booking.slot_date)} {timeLabel(booking.start_time)} · {money(booking.amount)}
                    </p>
                  </div>
                  <StatusBadge status={booking.status} />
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
