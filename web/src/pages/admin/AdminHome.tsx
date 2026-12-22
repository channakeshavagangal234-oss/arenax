import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { apiGet } from '../../lib/api';
import { money } from '../../lib/format';
import { Card, ErrorNote, Loading, PageHeader, Stat } from '../../components/ui';

interface Stats {
  players: number;
  faculty: number;
  owners: number;
  organisations: number;
  pendingOrganisations: number;
  grounds: number;
  facilities: number;
  courts: number;
  bookings: number;
  pendingBookings: number;
  challenges: number;
  pendingChallenges: number;
  matches: number;
  verifiedMatches: number;
  openDisputes: number;
  openTickets: number;
  suspended: number;
  revenue: number;
  sports: number;
}

export function AdminHome() {
  const stats = useQuery({ queryKey: ['admin-stats'], queryFn: () => apiGet<Stats>('/admin/stats') });

  if (stats.isLoading) return <Loading rows={4} />;
  if (stats.isError) return <ErrorNote message={(stats.error as Error).message} onRetry={() => void stats.refetch()} />;
  const data = stats.data!;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Platform overview"
        subtitle="Accounts, facilities, bookings, matches and disputes across ArenaX."
        actions={
          <>
            <Link to="/admin/faculty" className="btn-primary">
              Provision faculty
            </Link>
            <Link to="/admin/disputes" className="btn-ghost">
              Disputes
            </Link>
          </>
        }
      />

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Players" value={data.players} hint={`${data.suspended} suspended accounts`} />
        <Stat label="Faculty" value={data.faculty} />
        <Stat label="Organisations" value={data.organisations} hint={`${data.pendingOrganisations} pending approval`} tone={data.pendingOrganisations ? 'warn' : 'default'} />
        <Stat label="Revenue" value={money(data.revenue)} tone="good" hint="Confirmed and completed bookings" />
      </section>

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Grounds" value={data.grounds} hint={`${data.facilities} facilities, ${data.courts} courts`} />
        <Stat label="Bookings" value={data.bookings} hint={`${data.pendingBookings} pending`} />
        <Stat label="Matches" value={data.matches} hint={`${data.verifiedMatches} verified`} />
        <Stat label="Open disputes" value={data.openDisputes} tone={data.openDisputes ? 'warn' : 'default'} />
      </section>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card>
          <h2 className="text-lg font-bold">Needs attention</h2>
          <ul className="mt-3 space-y-2 text-sm">
            <li className="flex items-center justify-between rounded-xl border border-slate-200 px-3 py-2">
              <span>Organisations waiting</span>
              <Link to="/admin/organisations" className="font-semibold text-pitch-700">
                {data.pendingOrganisations}
              </Link>
            </li>
            <li className="flex items-center justify-between rounded-xl border border-slate-200 px-3 py-2">
              <span>Support tickets open</span>
              <Link to="/admin/support" className="font-semibold text-pitch-700">
                {data.openTickets}
              </Link>
            </li>
            <li className="flex items-center justify-between rounded-xl border border-slate-200 px-3 py-2">
              <span>Pending challenges</span>
              <Link to="/admin/challenges" className="font-semibold text-pitch-700">
                {data.pendingChallenges}
              </Link>
            </li>
            <li className="flex items-center justify-between rounded-xl border border-slate-200 px-3 py-2">
              <span>Open disputes</span>
              <Link to="/admin/disputes" className="font-semibold text-pitch-700">
                {data.openDisputes}
              </Link>
            </li>
          </ul>
        </Card>

        <Card>
          <h2 className="text-lg font-bold">Operations</h2>
          <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
            {[
              ['Users', '/admin/users'],
              ['Faculty', '/admin/faculty'],
              ['Bookings', '/admin/bookings'],
              ['Matches', '/admin/matches'],
              ['Payments', '/admin/payments'],
              ['Audit logs', '/admin/audit'],
              ['Analytics', '/admin/analytics'],
              ['Support', '/admin/support'],
            ].map(([label, to]) => (
              <Link key={to} to={to} className="rounded-xl border border-slate-200 px-3 py-2 text-center font-medium hover:bg-slate-50">
                {label}
              </Link>
            ))}
          </div>
        </Card>

        <Card>
          <h2 className="text-lg font-bold">Sports</h2>
          <p className="mt-2 text-sm text-slate-600">
            {data.sports} sports are active. To add a sport, add a row to the sports table with its format, scoring and ranking rule. No code change is needed.
          </p>
          <Link to="/admin/analytics" className="btn-ghost mt-3 w-full">
            See sport usage
          </Link>
        </Card>
      </div>
    </div>
  );
}
