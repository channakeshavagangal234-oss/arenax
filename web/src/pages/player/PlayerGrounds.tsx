import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiGet, apiPost } from '../../lib/api';
import { addDays, dateLabel, money, timeLabel, today } from '../../lib/format';
import { Card, Empty, ErrorNote, Field, Input, Loading, PageHeader, Select, StatusBadge } from '../../components/ui';

interface Court {
  id: string;
  name: string;
  surface: string | null;
  pricePerHour: number;
  capacity: number;
  openSlots: number;
}

interface Facility {
  id: string;
  name: string;
  type: 'INDOOR' | 'OUTDOOR';
  description: string | null;
  capacity: number;
  courts: Court[];
  sports: Array<{ id: string; name: string }>;
}

interface Ground {
  id: string;
  name: string;
  description: string | null;
  address: string | null;
  city: string | null;
  area: string | null;
  photoUrl: string | null;
  openTime: string;
  closeTime: string;
  organisation: { name: string; contactMobile: string | null };
  facilities: Facility[];
  supportSports?: string[];
  openSlotsOnDate: number;
  date: string;
}

interface Slot {
  id: string;
  date: string;
  startTime: string;
  endTime: string;
  price: number;
  status: string;
}

export function PlayerGrounds() {
  const queryClient = useQueryClient();
  const [filters, setFilters] = useState({ q: '', sport: '', type: '', city: '' });
  const [apply, setApply] = useState(filters);
  const [date, setDate] = useState(today());
  const [selectedCourt, setSelectedCourt] = useState<{ court: Court; ground: Ground; facility: Facility } | null>(null);
  const [purpose, setPurpose] = useState<'PRACTICE' | 'COACHING' | 'TRAINING'>('PRACTICE');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const sports = useQuery({ queryKey: ['sports'], queryFn: () => apiGet<{ sports: Array<{ id: string; name: string; category: string }> }>('/sports') });

  const grounds = useQuery({
    queryKey: ['grounds', apply, date],
    queryFn: () => {
      const params = new URLSearchParams();
      if (apply.q) params.set('q', apply.q);
      if (apply.sport) params.set('sport', apply.sport);
      if (apply.type) params.set('type', apply.type);
      if (apply.city) params.set('city', apply.city);
      params.set('date', date);
      return apiGet<{ grounds: Ground[]; cities: string[] }>(`/facilities?${params.toString()}`);
    },
  });

  const slots = useQuery({
    queryKey: ['court-slots', selectedCourt?.court.id, date],
    queryFn: () => apiGet<{ slots: Slot[]; court: { name: string; groundName: string } }>(`/courts/${selectedCourt!.court.id}/slots?date=${date}`),
    enabled: Boolean(selectedCourt),
  });

  const book = useMutation({
    mutationFn: (slotId: string) => apiPost<{ booking: { id: string } }>('/bookings', { slotId, purpose, note: note || undefined }),
    onSuccess: () => {
      setSuccess('Booking request sent. The owner will confirm it.');
      setError('');
      setNote('');
      void queryClient.invalidateQueries({ queryKey: ['court-slots'] });
      void queryClient.invalidateQueries({ queryKey: ['player-home'] });
    },
    onError: (caught) => {
      setSuccess('');
      setError(caught instanceof Error ? caught.message : 'Booking failed.');
    },
  });

  const cities = grounds.data?.cities ?? [];
  const list = grounds.data?.grounds ?? [];
  const days = useMemo(() => Array.from({ length: 7 }, (_, index) => addDays(index)), []);

  return (
    <div className="space-y-6">
      <PageHeader title="Ground booking" subtitle="Find a ground, check the real free slots and send a request to the owner." />

      <Card>
        <form
          className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5"
          onSubmit={(event) => {
            event.preventDefault();
            setApply(filters);
          }}
        >
          <Field label="Ground name">
            <Input value={filters.q} onChange={(event) => setFilters({ ...filters, q: event.target.value })} placeholder="Greenfield" />
          </Field>
          <Field label="Sport">
            <Select value={filters.sport} onChange={(event) => setFilters({ ...filters, sport: event.target.value })}>
              <option value="">Any sport</option>
              {(sports.data?.sports ?? []).map((sport) => (
                <option key={sport.id} value={sport.id}>
                  {sport.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Type">
            <Select value={filters.type} onChange={(event) => setFilters({ ...filters, type: event.target.value })}>
              <option value="">Indoor and outdoor</option>
              <option value="INDOOR">Indoor</option>
              <option value="OUTDOOR">Outdoor</option>
            </Select>
          </Field>
          <Field label="City">
            <Select value={filters.city} onChange={(event) => setFilters({ ...filters, city: event.target.value })}>
              <option value="">Any city</option>
              {cities.map((city) => (
                <option key={city} value={city}>
                  {city}
                </option>
              ))}
            </Select>
          </Field>
          <div className="flex items-end">
            <button type="submit" className="btn-primary w-full">
              Search
            </button>
          </div>
        </form>
      </Card>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-slate-700">Date</h2>
          <div className="flex flex-wrap gap-2">
            {days.map((day) => (
              <button
                key={day}
                type="button"
                onClick={() => setDate(day)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                  date === day ? 'bg-ink text-white' : 'border border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                {day === today() ? 'Today' : dateLabel(day).slice(0, 6)}
              </button>
            ))}
            <input type="date" className="input w-auto py-1 text-xs" value={date} onChange={(event) => setDate(event.target.value)} />
          </div>
        </div>
      </Card>

      {error ? <ErrorNote message={error} /> : null}
      {success ? (
        <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {success}
        </div>
      ) : null}

      {grounds.isLoading ? <Loading rows={3} /> : null}
      {grounds.isError ? <ErrorNote message={(grounds.error as Error).message} onRetry={() => void grounds.refetch()} /> : null}

      {!grounds.isLoading && list.length === 0 ? (
        <Empty title="No ground matches these filters" hint="Try another city or sport, or clear the filters." />
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        {list.map((ground) => (
          <Card key={ground.id} className="flex flex-col gap-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold">{ground.name}</h2>
                <p className="text-xs text-slate-500">
                  {[ground.area, ground.city].filter(Boolean).join(', ') || 'Location not set'} · {ground.openTime} to {ground.closeTime}
                </p>
                <p className="mt-1 text-xs text-slate-500">Owner: {ground.organisation.name}</p>
              </div>
              <span className="chip bg-pitch-100 text-pitch-800">{ground.openSlotsOnDate} open</span>
            </div>

            {ground.description ? <p className="text-sm text-slate-600">{ground.description}</p> : null}

            <div className="space-y-3">
              {ground.facilities.map((facility) => (
                <div key={facility.id} className="rounded-xl border border-slate-200 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-semibold">
                      {facility.name}{' '}
                      <span className="text-xs font-normal text-slate-500">
                        ({facility.type === 'INDOOR' ? 'Indoor' : 'Outdoor'}, capacity {facility.capacity})
                      </span>
                    </p>
                    <p className="text-xs text-slate-500">{facility.sports.map((sport) => sport.name).join(', ')}</p>
                  </div>
                  <div className="mt-2 space-y-2">
                    {facility.courts.map((court) => (
                      <div key={court.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2">
                        <div>
                          <p className="text-sm font-medium">{court.name}</p>
                          <p className="text-xs text-slate-500">
                            {money(court.pricePerHour)} per hour · {court.surface ?? 'Surface not set'} · {court.openSlots} open slots
                          </p>
                        </div>
                        <button
                          type="button"
                          className="btn-ghost px-3 py-1.5 text-xs"
                          onClick={() => {
                            setSelectedCourt({ court, ground, facility });
                            setError('');
                            setSuccess('');
                          }}
                        >
                          View slots
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </Card>
        ))}
      </div>

      {selectedCourt ? (
        <Card>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold">
                {selectedCourt.ground.name} · {selectedCourt.court.name}
              </h2>
              <p className="text-sm text-slate-600">
                {dateLabel(date)} · {selectedCourt.facility.type === 'INDOOR' ? 'Indoor' : 'Outdoor'} · {money(selectedCourt.court.pricePerHour)} per hour
              </p>
            </div>
            <button type="button" className="btn-ghost px-3 py-1.5 text-xs" onClick={() => setSelectedCourt(null)}>
              Close
            </button>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {slots.isLoading ? <Loading rows={2} /> : null}
            {slots.data?.slots.map((slot) => {
              const free = slot.status === 'AVAILABLE';
              return (
                <button
                  key={slot.id}
                  type="button"
                  disabled={!free || book.isPending}
                  onClick={() => book.mutate(slot.id)}
                  className={`rounded-xl border px-3 py-2 text-left text-sm transition ${
                    free ? 'border-slate-200 hover:border-pitch-400 hover:bg-pitch-50' : 'border-slate-200 bg-slate-100 text-slate-400'
                  }`}
                >
                  <span className="block font-semibold">
                    {timeLabel(slot.startTime)} - {timeLabel(slot.endTime)}
                  </span>
                  <span className="block text-xs">{free ? `${money(slot.price)} · tap to book` : 'Not available'}</span>
                </button>
              );
            })}
          </div>
          {slots.data && slots.data.slots.length === 0 ? (
            <p className="mt-3 text-sm text-slate-500">The owner has no slot on this date. Try another day.</p>
          ) : null}

          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            <Field label="Purpose">
              <Select value={purpose} onChange={(event) => setPurpose(event.target.value as typeof purpose)}>
                <option value="PRACTICE">Practice</option>
                <option value="COACHING">Coaching</option>
                <option value="TRAINING">Training</option>
              </Select>
            </Field>
            <Field label="Note to the owner" hint="Optional: number of players or equipment needs.">
              <Input value={note} onChange={(event) => setNote(event.target.value)} placeholder="Practice for 8 players" />
            </Field>
          </div>
          <p className="mt-2 text-xs text-slate-500">
            Pick a free time above. The chosen purpose and note are sent with the request. The owner confirms before the slot is locked.
          </p>
        </Card>
      ) : null}
    </div>
  );
}
