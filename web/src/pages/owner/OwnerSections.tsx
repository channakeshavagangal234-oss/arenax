import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiGet, apiPatch, apiPost } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { dateLabel, money, timeLabel, today } from '../../lib/format';
import { Card, Empty, ErrorNote, Field, Input, Loading, PageHeader, Select, StatusBadge, Tabs, Textarea } from '../../components/ui';

type Section = 'organisation' | 'grounds' | 'facilities' | 'courts' | 'bookings' | 'slots' | 'match-bookings' | 'earnings' | 'profile';

const TITLES: Record<Section, { title: string; subtitle: string }> = {
  organisation: { title: 'My organisation', subtitle: 'Organisation details and approval state.' },
  grounds: { title: 'My grounds', subtitle: 'Register a ground, set opening hours and manage its state.' },
  facilities: { title: 'My facilities', subtitle: 'Indoor and outdoor facilities with their courts and sports.' },
  courts: { title: 'Manage courts', subtitle: 'Add courts, set prices and put a court under maintenance.' },
  bookings: { title: 'Booking requests', subtitle: 'Accept or reject player and match bookings.' },
  slots: { title: 'Slot management', subtitle: 'Create slots, block a date and schedule maintenance.' },
  'match-bookings': { title: 'Match bookings', subtitle: 'Court bookings created by an accepted challenge.' },
  earnings: { title: 'Earnings', subtitle: 'Revenue from confirmed and completed bookings.' },
  profile: { title: 'Owner profile', subtitle: 'Your account details and organisation link.' },
};

export function OwnerSection({ section }: { section: Section }) {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const [groundForm, setGroundForm] = useState({ name: '', city: '', area: '', address: '', description: '', openTime: '06:00', closeTime: '22:00' });
  const [facilityForm, setFacilityForm] = useState({ groundId: '', name: '', type: 'OUTDOOR', capacity: '20', sportIds: [] as string[], courtNames: 'Court 1', price: '500' });
  const [courtForm, setCourtForm] = useState({ facilityId: '', name: '', price: '500', surface: '' });
  const [slotForm, setSlotForm] = useState({ courtId: '', date: today(), fromTime: '06:00', toTime: '22:00', durationMinutes: '60', price: '500' });
  const [slotDate, setSlotDate] = useState(today());
  const [rejecting, setRejecting] = useState<{ id: string; reason: string } | null>(null);
  const [bookingFilter, setBookingFilter] = useState('PENDING');

  const organisation = useQuery({ queryKey: ['owner-organisation'], queryFn: () => apiGet<{ organisation: Record<string, unknown> }>('/owner/organisation'), enabled: section === 'organisation' });
  const grounds = useQuery({ queryKey: ['owner-grounds'], queryFn: () => apiGet<{ grounds: Array<Record<string, unknown>> }>('/owner/grounds') });
  const facilities = useQuery({ queryKey: ['owner-facilities'], queryFn: () => apiGet<{ facilities: Array<Record<string, unknown>> }>('/owner/facilities') });
  const sports = useQuery({ queryKey: ['sports'], queryFn: () => apiGet<{ sports: Array<{ id: string; name: string }> }>('/sports') });
  const bookings = useQuery({
    queryKey: ['owner-bookings', bookingFilter],
    queryFn: () => apiGet<{ bookings: Array<Record<string, unknown>> }>(`/owner/bookings${bookingFilter ? `?status=${bookingFilter}` : ''}`),
    enabled: section === 'bookings',
  });
  const slots = useQuery({
    queryKey: ['owner-slots', slotDate],
    queryFn: () =>
      apiGet<{ slots: Array<Record<string, unknown>>; courts: Array<{ id: string; name: string; price_per_hour: number }> }>(`/owner/slots?date=${slotDate}`),
    enabled: section === 'slots',
  });
  const matchBookings = useQuery({ queryKey: ['owner-match-bookings'], queryFn: () => apiGet<{ matchBookings: Array<Record<string, unknown>> }>('/owner/match-bookings'), enabled: section === 'match-bookings' });
  const earnings = useQuery({
    queryKey: ['owner-earnings'],
    queryFn: () =>
      apiGet<{ totals: { bookings: number; gross: number }; byCourt: Array<Record<string, unknown>>; byMonth: Array<Record<string, unknown>> }>('/owner/earnings'),
    enabled: section === 'earnings',
  });

  function refresh(...keys: string[]) {
    for (const key of keys) void queryClient.invalidateQueries({ queryKey: [key] });
    void queryClient.invalidateQueries({ queryKey: ['owner-home'] });
  }

  const saveOrganisation = useMutation({
    mutationFn: (body: Record<string, unknown>) => apiPatch('/owner/organisation', body),
    onSuccess: () => {
      setMessage('Organisation updated.');
      refresh('owner-organisation');
    },
    onError: (caught) => setError(caught instanceof Error ? caught.message : 'Could not save.'),
  });

  const createGround = useMutation({
    mutationFn: () => apiPost('/owner/grounds', groundForm),
    onSuccess: () => {
      setMessage('Ground registered.');
      setGroundForm({ name: '', city: '', area: '', address: '', description: '', openTime: '06:00', closeTime: '22:00' });
      refresh('owner-grounds', 'owner-facilities');
    },
    onError: (caught) => setError(caught instanceof Error ? caught.message : 'Could not add the ground.'),
  });

  const createFacility = useMutation({
    mutationFn: () =>
      apiPost('/owner/facilities', {
        groundId: facilityForm.groundId,
        name: facilityForm.name,
        type: facilityForm.type,
        capacity: Number(facilityForm.capacity),
        sportIds: facilityForm.sportIds,
        courtNames: facilityForm.courtNames.split(',').map((item) => item.trim()).filter(Boolean),
        pricePerHour: Number(facilityForm.price),
      }),
    onSuccess: () => {
      setMessage('Facility created with its courts.');
      setFacilityForm({ ...facilityForm, name: '', sportIds: [] });
      refresh('owner-facilities');
    },
    onError: (caught) => setError(caught instanceof Error ? caught.message : 'Could not create the facility.'),
  });

  const createCourt = useMutation({
    mutationFn: () => apiPost(`/owner/facilities/${courtForm.facilityId}/courts`, { name: courtForm.name, pricePerHour: Number(courtForm.price), surface: courtForm.surface || undefined }),
    onSuccess: () => {
      setMessage('Court added.');
      setCourtForm({ ...courtForm, name: '' });
      refresh('owner-facilities');
    },
    onError: (caught) => setError(caught instanceof Error ? caught.message : 'Could not add the court.'),
  });

  const updateCourt = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Record<string, unknown> }) => apiPatch(`/owner/courts/${id}`, body),
    onSuccess: () => {
      setMessage('Court updated.');
      refresh('owner-facilities');
    },
    onError: (caught) => setError(caught instanceof Error ? caught.message : 'Could not update the court.'),
  });

  const decide = useMutation({
    mutationFn: ({ id, accept, reason }: { id: string; accept: boolean; reason?: string }) =>
      accept ? apiPost(`/owner/bookings/${id}/accept`) : apiPost(`/owner/bookings/${id}/reject`, { reason }),
    onSuccess: () => {
      setMessage('Booking updated.');
      setRejecting(null);
      refresh('owner-bookings', 'owner-slots');
    },
    onError: (caught) => setError(caught instanceof Error ? caught.message : 'Could not update the booking.'),
  });

  const createSlots = useMutation({
    mutationFn: () =>
      apiPost<{ created: number; skipped: number }>('/owner/slots', {
        courtId: slotForm.courtId,
        date: slotForm.date,
        fromTime: slotForm.fromTime,
        toTime: slotForm.toTime,
        durationMinutes: Number(slotForm.durationMinutes),
        price: Number(slotForm.price),
      }),
    onSuccess: (data) => {
      setMessage(`${data.created} slots created, ${data.skipped} already existed.`.trim());
      setSlotDate(slotForm.date);
      refresh('owner-slots');
    },
    onError: (caught) => setError(caught instanceof Error ? caught.message : 'Could not create slots.'),
  });

  const setSlotStatus = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) => apiPost(`/owner/slots/${id}/status`, { status }),
    onSuccess: () => {
      setMessage('Slot updated.');
      refresh('owner-slots');
    },
    onError: (caught) => setError(caught instanceof Error ? caught.message : 'Could not update the slot.'),
  });

  const meta = TITLES[section];

  return (
    <div className="space-y-6">
      <PageHeader title={meta.title} subtitle={meta.subtitle} />
      {error ? <ErrorNote message={error} /> : null}
      {message ? <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{message}</div> : null}

      {section === 'organisation' ? (
        organisation.isLoading ? <Loading rows={3} /> : (
          <Card>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <p className="text-xs font-semibold uppercase text-slate-500">Organisation ID</p>
                <p className="text-lg font-bold tracking-wider">{String(organisation.data?.organisation.orgCode ?? '')}</p>
              </div>
              <div>
                <p className="text-xs font-semibold uppercase text-slate-500">Status</p>
                <StatusBadge status={String(organisation.data?.organisation.status ?? '')} />
              </div>
            </div>
            <form
              className="mt-5 grid gap-4 sm:grid-cols-2"
              onSubmit={(event) => {
                event.preventDefault();
                const data = new FormData(event.currentTarget);
                saveOrganisation.mutate({
                  name: String(data.get('name') ?? ''),
                  city: String(data.get('city') ?? ''),
                  address: String(data.get('address') ?? ''),
                  contactEmail: String(data.get('contactEmail') ?? ''),
                  contactMobile: String(data.get('contactMobile') ?? ''),
                });
              }}
            >
              <Field label="Organisation name">
                <Input name="name" defaultValue={String(organisation.data?.organisation.name ?? '')} />
              </Field>
              <Field label="City">
                <Input name="city" defaultValue={String(organisation.data?.organisation.city ?? '')} />
              </Field>
              <Field label="Address">
                <Input name="address" defaultValue={String(organisation.data?.organisation.address ?? '')} />
              </Field>
              <Field label="Contact mobile">
                <Input name="contactMobile" defaultValue={String(organisation.data?.organisation.contactMobile ?? '')} />
              </Field>
              <div className="sm:col-span-2">
                <button type="submit" className="btn-primary" disabled={saveOrganisation.isPending}>
                  Save organisation
                </button>
              </div>
            </form>
          </Card>
        )
      ) : null}

      {section === 'grounds' ? (
        <div className="grid gap-6 lg:grid-cols-[1fr_1.2fr]">
          <Card>
            <h2 className="text-lg font-bold">Register a ground</h2>
            <form
              className="mt-3 space-y-3"
              onSubmit={(event) => {
                event.preventDefault();
                createGround.mutate();
              }}
            >
              <Field label="Ground name">
                <Input value={groundForm.name} onChange={(event) => setGroundForm({ ...groundForm, name: event.target.value })} required />
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="City">
                  <Input value={groundForm.city} onChange={(event) => setGroundForm({ ...groundForm, city: event.target.value })} required />
                </Field>
                <Field label="Area">
                  <Input value={groundForm.area} onChange={(event) => setGroundForm({ ...groundForm, area: event.target.value })} />
                </Field>
              </div>
              <Field label="Address">
                <Input value={groundForm.address} onChange={(event) => setGroundForm({ ...groundForm, address: event.target.value })} />
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Opens at">
                  <Input type="time" value={groundForm.openTime} onChange={(event) => setGroundForm({ ...groundForm, openTime: event.target.value })} />
                </Field>
                <Field label="Closes at">
                  <Input type="time" value={groundForm.closeTime} onChange={(event) => setGroundForm({ ...groundForm, closeTime: event.target.value })} />
                </Field>
              </div>
              <Field label="Description">
                <Textarea value={groundForm.description} onChange={(event) => setGroundForm({ ...groundForm, description: event.target.value })} />
              </Field>
              <button type="submit" className="btn-primary w-full" disabled={createGround.isPending}>
                {createGround.isPending ? 'Saving...' : 'Register ground'}
              </button>
            </form>
          </Card>

          <Card>
            <h2 className="text-lg font-bold">Registered grounds</h2>
            {grounds.isLoading ? <Loading rows={2} /> : null}
            <div className="mt-3 space-y-2">
              {(grounds.data?.grounds ?? []).map((ground) => (
                <div key={String(ground.id)} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-3">
                  <div>
                    <p className="text-sm font-semibold">{String(ground.name)}</p>
                    <p className="text-xs text-slate-500">
                      {String(ground.city ?? '')} · {String(ground.open_time)} to {String(ground.close_time)}
                    </p>
                  </div>
                  <StatusBadge status={String(ground.status)} />
                </div>
              ))}
              {(grounds.data?.grounds ?? []).length === 0 ? <p className="text-sm text-slate-500">No ground yet.</p> : null}
            </div>
          </Card>
        </div>
      ) : null}

      {section === 'facilities' ? (
        <div className="grid gap-6 lg:grid-cols-[1fr_1.2fr]">
          <Card>
            <h2 className="text-lg font-bold">Add a facility</h2>
            <form
              className="mt-3 space-y-3"
              onSubmit={(event) => {
                event.preventDefault();
                createFacility.mutate();
              }}
            >
              <Field label="Ground">
                <Select value={facilityForm.groundId} onChange={(event) => setFacilityForm({ ...facilityForm, groundId: event.target.value })} required>
                  <option value="">Choose a ground</option>
                  {(grounds.data?.grounds ?? []).map((ground) => (
                    <option key={String(ground.id)} value={String(ground.id)}>
                      {String(ground.name)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Facility name">
                <Input value={facilityForm.name} onChange={(event) => setFacilityForm({ ...facilityForm, name: event.target.value })} required />
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Type">
                  <Select value={facilityForm.type} onChange={(event) => setFacilityForm({ ...facilityForm, type: event.target.value })}>
                    <option value="OUTDOOR">Outdoor</option>
                    <option value="INDOOR">Indoor</option>
                  </Select>
                </Field>
                <Field label="Capacity">
                  <Input type="number" value={facilityForm.capacity} onChange={(event) => setFacilityForm({ ...facilityForm, capacity: event.target.value })} />
                </Field>
              </div>
              <Field label="Sports" hint="Hold Ctrl (Windows) to pick more than one.">
                <select
                  multiple
                  className="input h-28"
                  value={facilityForm.sportIds}
                  onChange={(event) => setFacilityForm({ ...facilityForm, sportIds: Array.from(event.target.selectedOptions).map((option) => option.value) })}
                >
                  {(sports.data?.sports ?? []).map((sport) => (
                    <option key={sport.id} value={sport.id}>
                      {sport.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Court names" hint="Separate with a comma.">
                <Input value={facilityForm.courtNames} onChange={(event) => setFacilityForm({ ...facilityForm, courtNames: event.target.value })} />
              </Field>
              <Field label="Price per hour">
                <Input type="number" value={facilityForm.price} onChange={(event) => setFacilityForm({ ...facilityForm, price: event.target.value })} />
              </Field>
              <button type="submit" className="btn-primary w-full" disabled={createFacility.isPending || !facilityForm.groundId}>
                {createFacility.isPending ? 'Saving...' : 'Create facility'}
              </button>
            </form>
          </Card>

          <Card>
            <h2 className="text-lg font-bold">My facilities</h2>
            {facilities.isLoading ? <Loading rows={2} /> : null}
            <div className="mt-3 space-y-2">
              {(facilities.data?.facilities ?? []).map((facility) => (
                <div key={String(facility.id)} className="rounded-xl border border-slate-200 p-3">
                  <p className="text-sm font-semibold">
                    {String(facility.name)} · {String(facility.ground_name)}
                  </p>
                  <p className="text-xs text-slate-500">
                    {String(facility.type).toLowerCase()} · capacity {String(facility.capacity)} · {String(facility.court_count ?? (facility.courts as unknown[]).length)} courts
                  </p>
                  <p className="text-xs text-slate-500">
                    Sports: {(facility.sports as Array<{ name: string }>).map((sport) => sport.name).join(', ') || 'none'}
                  </p>
                </div>
              ))}
              {(facilities.data?.facilities ?? []).length === 0 ? <p className="text-sm text-slate-500">No facility yet.</p> : null}
            </div>
          </Card>
        </div>
      ) : null}

      {section === 'courts' ? (
        <div className="space-y-6">
          <Card>
            <h2 className="text-lg font-bold">Add a court</h2>
            <div className="mt-3 grid gap-3 sm:grid-cols-4">
              <Field label="Facility">
                <Select value={courtForm.facilityId} onChange={(event) => setCourtForm({ ...courtForm, facilityId: event.target.value })}>
                  <option value="">Choose</option>
                  {(facilities.data?.facilities ?? []).map((facility) => (
                    <option key={String(facility.id)} value={String(facility.id)}>
                      {String(facility.name)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Court name">
                <Input value={courtForm.name} onChange={(event) => setCourtForm({ ...courtForm, name: event.target.value })} />
              </Field>
              <Field label="Price per hour">
                <Input type="number" value={courtForm.price} onChange={(event) => setCourtForm({ ...courtForm, price: event.target.value })} />
              </Field>
              <div className="flex items-end">
                <button type="button" className="btn-primary w-full" disabled={createCourt.isPending || !courtForm.facilityId || !courtForm.name} onClick={() => createCourt.mutate()}>
                  Add court
                </button>
              </div>
            </div>
          </Card>

          {(facilities.data?.facilities ?? []).map((facility) => (
            <Card key={String(facility.id)}>
              <h3 className="text-base font-bold">
                {String(facility.name)} <span className="text-xs font-normal text-slate-500">({String(facility.ground_name)})</span>
              </h3>
              <div className="mt-3 space-y-2">
                {(facility.courts as Array<Record<string, unknown>>).map((court) => (
                  <div key={String(court.id)} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-3">
                    <div>
                      <p className="text-sm font-semibold">{String(court.name)}</p>
                      <p className="text-xs text-slate-500">{money(Number(court.price_per_hour))} per hour · {String(court.surface ?? 'surface not set')}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusBadge status={String(court.status)} />
                      <button
                        type="button"
                        className="btn-ghost px-3 py-1.5 text-xs"
                        onClick={() => updateCourt.mutate({ id: String(court.id), body: { status: court.status === 'ACTIVE' ? 'MAINTENANCE' : 'ACTIVE' } })}
                      >
                        {court.status === 'ACTIVE' ? 'Under maintenance' : 'Make active'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          ))}
        </div>
      ) : null}

      {section === 'bookings' ? (
        <div className="space-y-4">
          <Tabs
            tabs={[
              { id: 'PENDING', label: 'Pending' },
              { id: 'CONFIRMED', label: 'Confirmed' },
              { id: 'REJECTED', label: 'Rejected' },
              { id: '', label: 'All' },
            ]}
            active={bookingFilter}
            onChange={setBookingFilter}
          />
          {bookings.isLoading ? <Loading rows={3} /> : null}
          {(bookings.data?.bookings ?? []).length === 0 && !bookings.isLoading ? <Empty title="No booking in this list" hint="New requests appear here as soon as a player books a slot." /> : null}
          <div className="space-y-2">
            {(bookings.data?.bookings ?? []).map((booking) => {
              const player = booking.player as { name: string; playerId: string; mobile: string | null };
              return (
                <Card key={String(booking.id)}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-bold">
                          {String(booking.ground ?? '')} · {String(booking.court ?? '')}
                        </p>
                        <StatusBadge status={String(booking.status)} />
                        <span className="chip bg-slate-100 text-slate-600">{String(booking.purpose).toLowerCase()}</span>
                      </div>
                      <p className="text-xs text-slate-500">
                        {dateLabel(String((booking.slot as Record<string, unknown>).date))}{' '}
                        {timeLabel(String((booking.slot as Record<string, unknown>).startTime))} · {player?.name} ({player?.playerId})
                      </p>
                      {booking.note ? <p className="text-xs text-slate-500">Note: {String(booking.note)}</p> : null}
                      {booking.matchId ? <p className="text-xs font-semibold text-pitch-700">Match booking</p> : null}
                    </div>
                    <div className="flex flex-col items-end gap-2">
                      <p className="text-base font-bold">{money(Number(booking.amount))}</p>
                      {booking.status === 'PENDING' ? (
                        <div className="flex gap-2">
                          <button type="button" className="btn-primary px-3 py-1.5 text-xs" onClick={() => decide.mutate({ id: String(booking.id), accept: true })}>
                            Accept
                          </button>
                          <button
                            type="button"
                            className="btn-ghost px-3 py-1.5 text-xs text-rose-600"
                            onClick={() => setRejecting({ id: String(booking.id), reason: '' })}
                          >
                            Reject
                          </button>
                        </div>
                      ) : null}
                    </div>
                  </div>
                  {rejecting?.id === String(booking.id) ? (
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Input value={rejecting.reason} onChange={(event) => setRejecting({ ...rejecting, reason: event.target.value })} placeholder="Reason for the player" />
                      <button
                        type="button"
                        className="btn-danger px-3"
                        disabled={rejecting.reason.length < 3}
                        onClick={() => decide.mutate({ id: rejecting.id, accept: false, reason: rejecting.reason })}
                      >
                        Send rejection
                      </button>
                    </div>
                  ) : null}
                </Card>
              );
            })}
          </div>
        </div>
      ) : null}

      {section === 'slots' ? (
        <div className="grid gap-6 lg:grid-cols-[1fr_1.3fr]">
          <Card>
            <h2 className="text-lg font-bold">Create slots</h2>
            <div className="mt-3 space-y-3">
              <Field label="Court">
                <Select value={slotForm.courtId} onChange={(event) => setSlotForm({ ...slotForm, courtId: event.target.value })}>
                  <option value="">Choose a court</option>
                  {(slots.data?.courts ?? []).map((court) => (
                    <option key={court.id} value={court.id}>
                      {court.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Date">
                  <Input type="date" value={slotForm.date} onChange={(event) => setSlotForm({ ...slotForm, date: event.target.value })} />
                </Field>
                <Field label="Slot length (minutes)">
                  <Select value={slotForm.durationMinutes} onChange={(event) => setSlotForm({ ...slotForm, durationMinutes: event.target.value })}>
                    <option value="30">30</option>
                    <option value="60">60</option>
                    <option value="90">90</option>
                    <option value="120">120</option>
                  </Select>
                </Field>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="From">
                  <Input type="time" value={slotForm.fromTime} onChange={(event) => setSlotForm({ ...slotForm, fromTime: event.target.value })} />
                </Field>
                <Field label="To">
                  <Input type="time" value={slotForm.toTime} onChange={(event) => setSlotForm({ ...slotForm, toTime: event.target.value })} />
                </Field>
              </div>
              <Field label="Price per slot">
                <Input type="number" value={slotForm.price} onChange={(event) => setSlotForm({ ...slotForm, price: event.target.value })} />
              </Field>
              <button type="button" className="btn-primary w-full" disabled={createSlots.isPending || !slotForm.courtId} onClick={() => createSlots.mutate()}>
                {createSlots.isPending ? 'Creating...' : 'Create slots'}
              </button>
            </div>
          </Card>

          <Card>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-bold">Slots on {dateLabel(slotDate)}</h2>
              <Input type="date" className="w-auto" value={slotDate} onChange={(event) => setSlotDate(event.target.value)} />
            </div>
            {slots.isLoading ? <Loading rows={3} /> : null}
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              {(slots.data?.slots ?? []).map((slot) => (
                <div key={String(slot.id)} className="rounded-xl border border-slate-200 p-3">
                  <p className="text-sm font-semibold">
                    {String(slot.court_name)} · {timeLabel(String(slot.start_time))}
                  </p>
                  <p className="text-xs text-slate-500">{money(Number(slot.price))}</p>
                  <div className="mt-2 flex items-center gap-2">
                    <StatusBadge status={String(slot.booking_status ?? slot.status)} />
                    {slot.status === 'AVAILABLE' && !slot.booking_status ? (
                      <button
                        type="button"
                        className="text-xs font-semibold text-rose-600"
                        onClick={() => setSlotStatus.mutate({ id: String(slot.id), status: 'BLOCKED' })}
                      >
                        Block
                      </button>
                    ) : slot.status === 'BLOCKED' ? (
                      <button
                        type="button"
                        className="text-xs font-semibold text-pitch-700"
                        onClick={() => setSlotStatus.mutate({ id: String(slot.id), status: 'AVAILABLE' })}
                      >
                        Open
                      </button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
            {(slots.data?.slots ?? []).length === 0 && !slots.isLoading ? <p className="mt-2 text-sm text-slate-500">No slot on this date.</p> : null}
          </Card>
        </div>
      ) : null}

      {section === 'match-bookings' ? (
        <Card>
          {matchBookings.isLoading ? <Loading rows={3} /> : null}
          {(matchBookings.data?.matchBookings ?? []).length === 0 && !matchBookings.isLoading ? (
            <Empty title="No match booking" hint="A match booking appears when a challenge with a court is accepted." />
          ) : null}
          <div className="space-y-2">
            {(matchBookings.data?.matchBookings ?? []).map((row) => (
              <div key={String(row.id)} className="rounded-xl border border-slate-200 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-semibold">{String(row.title)}</p>
                  <StatusBadge status={String(row.status)} />
                </div>
                <p className="text-xs text-slate-500">
                  {dateLabel(String(row.slot_date))} {timeLabel(String(row.start_time))} · {String(row.ground_name)} · {String(row.court_name)}
                </p>
                <p className="mt-1 text-xs text-slate-500">Match status: {String(row.match_status).toLowerCase()} · You cannot change the match result.</p>
              </div>
            ))}
          </div>
        </Card>
      ) : null}

      {section === 'earnings' ? (
        <div className="space-y-6">
          {earnings.isLoading ? <Loading rows={3} /> : null}
          <div className="grid gap-3 sm:grid-cols-3">
            <Card>
              <p className="text-xs font-semibold uppercase text-slate-500">Confirmed bookings</p>
              <p className="text-2xl font-bold">{earnings.data?.totals.bookings ?? 0}</p>
            </Card>
            <Card>
              <p className="text-xs font-semibold uppercase text-slate-500">Revenue</p>
              <p className="text-2xl font-bold text-emerald-700">{money(earnings.data?.totals.gross ?? 0)}</p>
            </Card>
            <Card>
              <p className="text-xs font-semibold uppercase text-slate-500">Payment mode</p>
              <p className="text-sm text-slate-600">Mock provider. No card is charged in this release.</p>
            </Card>
          </div>
          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <h2 className="text-lg font-bold">By court</h2>
              <table className="mt-3 w-full text-left text-sm">
                <thead>
                  <tr className="text-xs uppercase text-slate-500">
                    <th className="py-1">Court</th>
                    <th className="py-1">Bookings</th>
                    <th className="py-1">Revenue</th>
                  </tr>
                </thead>
                <tbody>
                  {(earnings.data?.byCourt ?? []).map((row) => (
                    <tr key={String(row.court)} className="border-t border-slate-100">
                      <td className="py-1.5">{String(row.court)}</td>
                      <td className="py-1.5">{String(row.bookings)}</td>
                      <td className="py-1.5">{money(Number(row.revenue))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
            <Card>
              <h2 className="text-lg font-bold">By month</h2>
              <table className="mt-3 w-full text-left text-sm">
                <thead>
                  <tr className="text-xs uppercase text-slate-500">
                    <th className="py-1">Month</th>
                    <th className="py-1">Bookings</th>
                    <th className="py-1">Revenue</th>
                  </tr>
                </thead>
                <tbody>
                  {(earnings.data?.byMonth ?? []).map((row) => (
                    <tr key={String(row.month)} className="border-t border-slate-100">
                      <td className="py-1.5">{String(row.month)}</td>
                      <td className="py-1.5">{String(row.bookings)}</td>
                      <td className="py-1.5">{money(Number(row.revenue))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          </div>
        </div>
      ) : null}

      {section === 'profile' ? (
        <Card>
          <p className="text-sm font-semibold">{user?.fullName}</p>
          <p className="text-xs text-slate-500">
            {user?.email} · {user?.mobile} · {user?.organisationName} ({user?.orgCode})
          </p>
          <p className="mt-4 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600">
            Your Organisation ID is part of your sign-in. An administrator changes it only with a new organisation record.
          </p>
        </Card>
      ) : null}
    </div>
  );
}
