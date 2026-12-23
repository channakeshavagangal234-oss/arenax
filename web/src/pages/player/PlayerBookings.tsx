import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiGet, apiPost } from '../../lib/api';
import { dateLabel, money, timeLabel } from '../../lib/format';
import { Card, Empty, ErrorNote, Loading, PageHeader, StatusBadge, Tabs } from '../../components/ui';

interface Booking {
  id: string;
  status: string;
  purpose: string;
  amount: number;
  note: string | null;
  rejection_reason: string | null;
  match_id: string | null;
  slot_date: string;
  start_time: string;
  end_time: string;
  court_name: string;
  ground_name: string;
  city: string | null;
  payment_status: string | null;
}

const TABS = [
  { id: 'ALL', label: 'All' },
  { id: 'UPCOMING', label: 'Upcoming' },
  { id: 'COMPLETED', label: 'Completed' },
  { id: 'CANCELLED', label: 'Cancelled' },
] as const;

function bookingTab(booking: Booking): Exclude<(typeof TABS)[number]['id'], 'ALL'> {
  if (['CANCELLED', 'REJECTED'].includes(booking.status)) return 'CANCELLED';
  if (booking.status === 'COMPLETED') return 'COMPLETED';
  if (['PENDING', 'CONFIRMED'].includes(booking.status) && booking.slot_date < new Date().toISOString().slice(0, 10)) {
    return 'COMPLETED';
  }
  return 'UPCOMING';
}

export function PlayerBookings() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>('ALL');
  const [error, setError] = useState('');

  const bookings = useQuery({
    queryKey: ['player-bookings'],
    queryFn: () => apiGet<{ bookings: Booking[] }>('/players/me/bookings'),
  });

  const cancel = useMutation({
    mutationFn: (bookingId: string) => apiPost(`/bookings/${bookingId}/cancel`),
    onSuccess: () => {
      setError('');
      void queryClient.invalidateQueries({ queryKey: ['player-bookings'] });
      void queryClient.invalidateQueries({ queryKey: ['player-home'] });
    },
    onError: (caught) => setError(caught instanceof Error ? caught.message : 'Could not cancel.'),
  });

  const list = (bookings.data?.bookings ?? []).filter(
    (booking) => tab === 'ALL' || bookingTab(booking) === tab,
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="My bookings"
        subtitle="Upcoming, completed and cancelled bookings, with price and payment state."
        actions={
          <Link to="/player/grounds" className="btn-primary">
            Book another slot
          </Link>
        }
      />

      <Tabs tabs={TABS.map((item) => ({ ...item, count: item.id === 'ALL' ? bookings.data?.bookings.length : undefined }))} active={tab} onChange={setTab} />

      {error ? <ErrorNote message={error} /> : null}
      {bookings.isLoading ? <Loading rows={4} /> : null}
      {bookings.isError ? <ErrorNote message={(bookings.error as Error).message} onRetry={() => void bookings.refetch()} /> : null}

      {!bookings.isLoading && list.length === 0 ? (
        <Empty title="No booking in this list" hint="Choose a ground and pick a free slot to send your first request." action={<Link to="/player/grounds" className="btn-primary">Find a ground</Link>} />
      ) : null}

      <div className="space-y-3">
        {list.map((booking) => (
          <Card key={booking.id} className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold">
                  {booking.ground_name} · {booking.court_name}
                </h2>
                <StatusBadge status={booking.status} />
                <span className="chip bg-slate-100 text-slate-600">{booking.purpose.toLowerCase()}</span>
              </div>
              <p className="mt-1 text-sm text-slate-600">
                {dateLabel(booking.slot_date)} · {timeLabel(booking.start_time)} to {timeLabel(booking.end_time)}
                {booking.city ? ` · ${booking.city}` : ''}
              </p>
              {booking.note ? <p className="text-xs text-slate-500">Note: {booking.note}</p> : null}
              {booking.rejection_reason ? (
                <p className="mt-1 rounded-lg bg-rose-50 px-2 py-1 text-xs text-rose-800">Owner: {booking.rejection_reason}</p>
              ) : null}
              {booking.match_id ? (
                <Link to={`/player/matches/${booking.match_id}`} className="mt-1 inline-block text-xs font-semibold text-pitch-700 underline">
                  This booking belongs to a match
                </Link>
              ) : null}
            </div>
            <div className="flex shrink-0 flex-col items-start gap-2 sm:items-end">
              <p className="text-lg font-bold">{money(booking.amount)}</p>
              <p className="text-xs text-slate-500">Payment: {String(booking.payment_status ?? 'PENDING').toLowerCase()}</p>
              {['PENDING', 'CONFIRMED'].includes(booking.status) ? (
                <button
                  type="button"
                  className="btn-ghost px-3 py-1.5 text-xs text-rose-600"
                  disabled={cancel.isPending}
                  onClick={() => cancel.mutate(booking.id)}
                >
                  Cancel booking
                </button>
              ) : null}
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
