import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiGet, apiPost } from '../../lib/api';
import { addDays, dateLabel, money, timeLabel, today } from '../../lib/format';
import { Card, Empty, ErrorNote, Field, Input, Loading, PageHeader, Select } from '../../components/ui';
import { GroundMap, type MapGround } from '../../components/GroundMap';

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
  stateName: string | null;
  districtName: string | null;
  cityName: string | null;
  latitude: number | null;
  longitude: number | null;
  photoUrl: string | null;
  openTime: string;
  closeTime: string;
  organisation: { name: string; contactMobile: string | null };
  facilities: Facility[];
  supportedSports: string[];
  minPrice: number;
  openSlotsOnDate: number;
  distanceKm: number | null;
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

interface LocationOption {
  id: string;
  name: string;
}

interface Filters {
  q: string;
  sport: string;
  type: string;
  countryId: string;
  stateId: string;
  districtId: string;
  cityId: string;
}

const EMPTY_FILTERS: Filters = {
  q: '',
  sport: '',
  type: '',
  countryId: 'co-in',
  stateId: '',
  districtId: '',
  cityId: '',
};

export function PlayerGrounds() {
  const queryClient = useQueryClient();
  const detailRef = useRef<HTMLDivElement | null>(null);
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [apply, setApply] = useState<Filters>(EMPTY_FILTERS);
  const [date, setDate] = useState(today());
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [radiusKm, setRadiusKm] = useState('25');
  const [geoError, setGeoError] = useState('');
  const [selectedGroundId, setSelectedGroundId] = useState<string | null>(null);
  const [selectedCourt, setSelectedCourt] = useState<{ court: Court; ground: Ground; facility: Facility } | null>(null);
  const [purpose, setPurpose] = useState<'PRACTICE' | 'COACHING' | 'TRAINING'>('PRACTICE');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const config = useQuery({ queryKey: ['config'], queryFn: () => apiGet<{ mapsApiKey: string; mapsEnabled: boolean }>('/config') });
  const sports = useQuery({ queryKey: ['sports'], queryFn: () => apiGet<{ sports: Array<{ id: string; name: string; category: string }> }>('/sports') });
  const countries = useQuery({ queryKey: ['locations', 'countries'], queryFn: () => apiGet<{ countries: LocationOption[] }>('/locations/countries') });
  const states = useQuery({
    queryKey: ['locations', 'states', filters.countryId],
    queryFn: () => apiGet<{ states: LocationOption[] }>(`/locations/states?countryId=${encodeURIComponent(filters.countryId)}`),
    enabled: Boolean(filters.countryId),
  });
  const districts = useQuery({
    queryKey: ['locations', 'districts', filters.stateId],
    queryFn: () => apiGet<{ districts: LocationOption[] }>(`/locations/districts?stateId=${encodeURIComponent(filters.stateId)}`),
    enabled: Boolean(filters.stateId),
  });
  const cities = useQuery({
    queryKey: ['locations', 'cities', filters.districtId],
    queryFn: () => apiGet<{ cities: LocationOption[] }>(`/locations/cities?districtId=${encodeURIComponent(filters.districtId)}`),
    enabled: Boolean(filters.districtId),
  });

  const grounds = useQuery({
    queryKey: ['grounds', apply, date, coords, radiusKm],
    queryFn: () => {
      const params = new URLSearchParams();
      if (apply.q) params.set('q', apply.q);
      if (apply.sport) params.set('sport', apply.sport);
      if (apply.type) params.set('type', apply.type);
      if (apply.countryId) params.set('countryId', apply.countryId);
      if (apply.stateId) params.set('stateId', apply.stateId);
      if (apply.districtId) params.set('districtId', apply.districtId);
      if (apply.cityId) params.set('cityId', apply.cityId);
      if (coords) {
        params.set('lat', String(coords.lat));
        params.set('lng', String(coords.lng));
        if (radiusKm) params.set('radiusKm', radiusKm);
        params.set('sort', 'distance');
      }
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
      void queryClient.invalidateQueries({ queryKey: ['grounds'] });
    },
    onError: (caught) => {
      setSuccess('');
      setError(caught instanceof Error ? caught.message : 'Booking failed.');
    },
  });

  const list = grounds.data?.grounds ?? [];
  const days = useMemo(() => Array.from({ length: 7 }, (_, index) => addDays(index)), []);
  const selectedGround = list.find((ground) => ground.id === selectedGroundId) ?? null;

  useEffect(() => {
    if (selectedGroundId && !selectedGround && !grounds.isLoading) setSelectedGroundId(null);
  }, [selectedGroundId, selectedGround, grounds.isLoading]);

  function focusGround(groundId: string, mode: 'view' | 'book') {
    setSelectedGroundId(groundId);
    const ground = list.find((item) => item.id === groundId);
    if (mode === 'book' && ground) {
      const facility = ground.facilities.find((item) => item.courts.length > 0);
      const court = facility?.courts[0];
      if (facility && court) {
        setSelectedCourt({ court, ground, facility });
        setDate(today());
      }
    }
    window.setTimeout(() => detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  }

  function useCurrentLocation() {
    setGeoError('');
    if (!navigator.geolocation) {
      setGeoError('This browser does not share location.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setCoords({ lat: position.coords.latitude, lng: position.coords.longitude });
        setFilters((current) => ({ ...current, stateId: '', districtId: '', cityId: '' }));
        setApply((current) => ({ ...current, stateId: '', districtId: '', cityId: '' }));
      },
      () => setGeoError('Location permission was not given. Pick a state, district and city instead.'),
      { enableHighAccuracy: false, timeout: 10_000 },
    );
  }

  const mapGrounds: MapGround[] = list.map((ground) => ({
    id: ground.id,
    name: ground.name,
    address: ground.address,
    city: ground.city,
    area: ground.area,
    latitude: ground.latitude,
    longitude: ground.longitude,
    photoUrl: ground.photoUrl,
    supportedSports: ground.supportedSports,
    minPrice: ground.minPrice,
    openSlotsOnDate: ground.openSlotsOnDate,
    distanceKm: ground.distanceKm,
    facilities: ground.facilities.map((facility) => ({ type: facility.type })),
  }));

  return (
    <div className="space-y-6">
      <PageHeader title="Ground booking" subtitle="Pick a country, state, district and city, or use your location. See real slots and send a request to the owner." />

      <Card>
        <form
          className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
          onSubmit={(event) => {
            event.preventDefault();
            setApply(filters);
          }}
        >
          <Field label="Country">
            <Select
              value={filters.countryId}
              onChange={(event) => {
                setFilters({ ...filters, countryId: event.target.value, stateId: '', districtId: '', cityId: '' });
                setApply({ ...apply, countryId: event.target.value, stateId: '', districtId: '', cityId: '' });
              }}
            >
              {(countries.data?.countries ?? [{ id: 'co-in', name: 'India' }]).map((country) => (
                <option key={country.id} value={country.id}>
                  {country.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="State">
            <Select
              value={filters.stateId}
              onChange={(event) => {
                const stateId = event.target.value;
                setFilters({ ...filters, stateId, districtId: '', cityId: '' });
                setApply({ ...apply, stateId, districtId: '', cityId: '' });
              }}
            >
              <option value="">All states</option>
              {(states.data?.states ?? []).map((state) => (
                <option key={state.id} value={state.id}>
                  {state.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="District">
            <Select
              value={filters.districtId}
              onChange={(event) => {
                const districtId = event.target.value;
                setFilters({ ...filters, districtId, cityId: '' });
                setApply({ ...apply, districtId, cityId: '' });
              }}
              disabled={!filters.stateId}
            >
              <option value="">{filters.stateId ? 'All districts' : 'Choose a state first'}</option>
              {(districts.data?.districts ?? []).map((district) => (
                <option key={district.id} value={district.id}>
                  {district.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="City or town">
            <Select
              value={filters.cityId}
              onChange={(event) => {
                setFilters({ ...filters, cityId: event.target.value });
                setApply({ ...apply, cityId: event.target.value });
              }}
              disabled={!filters.districtId}
            >
              <option value="">{filters.districtId ? 'All cities and towns' : 'Choose a district first'}</option>
              {(cities.data?.cities ?? []).map((city) => (
                <option key={city.id} value={city.id}>
                  {city.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Ground, area or location name">
            <Input value={filters.q} onChange={(event) => setFilters({ ...filters, q: event.target.value })} placeholder="Greenfield, Kothrud, Pune" />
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
          <Field label="Facility type">
            <Select value={filters.type} onChange={(event) => setFilters({ ...filters, type: event.target.value })}>
              <option value="">Indoor and outdoor</option>
              <option value="INDOOR">Indoor</option>
              <option value="OUTDOOR">Outdoor</option>
            </Select>
          </Field>
          <div className="flex items-end gap-2">
            <button type="submit" className="btn-primary flex-1">
              Search
            </button>
            <button
              type="button"
              className="btn-ghost"
              onClick={() => {
                setFilters({ ...EMPTY_FILTERS });
                setApply({ ...EMPTY_FILTERS });
                setCoords(null);
                setGeoError('');
              }}
            >
              Clear
            </button>
          </div>
        </form>

        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4">
          <button type="button" className="btn-ghost px-3 py-1.5 text-xs" onClick={useCurrentLocation}>
            ⌖ Use my current location
          </button>
          {coords ? (
            <>
              <span className="text-xs text-slate-600">
                Showing grounds near you ({coords.lat.toFixed(3)}, {coords.lng.toFixed(3)})
              </span>
              <Select value={radiusKm} onChange={(event) => setRadiusKm(event.target.value)} className="w-auto py-1 text-xs" aria-label="Search radius">
                <option value="5">Within 5 km</option>
                <option value="10">Within 10 km</option>
                <option value="25">Within 25 km</option>
                <option value="50">Within 50 km</option>
                <option value="200">Within 200 km</option>
                <option value="">Any distance</option>
              </Select>
              <button type="button" className="btn-ghost px-3 py-1.5 text-xs" onClick={() => setCoords(null)}>
                Stop using my location
              </button>
            </>
          ) : (
            <span className="text-xs text-slate-500">Allow location access to sort grounds by distance.</span>
          )}
          {geoError ? <p className="w-full text-xs text-rose-700">{geoError}</p> : null}
        </div>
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

      {!grounds.isLoading && list.length > 0 ? (
        <Card>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold">Map view</h2>
              <p className="text-xs text-slate-500">Click a marker to see the ground, its sports, price, slots and distance.</p>
            </div>
            <span className="chip bg-slate-100 text-slate-600">{list.length} grounds</span>
          </div>
          <GroundMap
            grounds={mapGrounds}
            apiKey={config.data?.mapsApiKey ?? ''}
            onView={(groundId) => focusGround(groundId, 'view')}
            onBook={(groundId) => focusGround(groundId, 'book')}
          />
        </Card>
      ) : null}

      {selectedGround ? (
        <div ref={detailRef}>
          <Card className="border-pitch-300">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-xl font-bold">{selectedGround.name}</h2>
                <p className="text-xs text-slate-500">
                  {[selectedGround.area, selectedGround.city].filter(Boolean).join(', ') || 'Location not set'} · {selectedGround.openTime} to {selectedGround.closeTime}
                  {selectedGround.distanceKm !== null ? ` · ${selectedGround.distanceKm} km away` : ''}
                </p>
                <p className="mt-1 text-xs text-slate-500">Owner: {selectedGround.organisation.name}</p>
              </div>
              <button type="button" className="btn-ghost px-3 py-1.5 text-xs" onClick={() => setSelectedGroundId(null)}>
                Close
              </button>
            </div>
            {selectedGround.photoUrl ? (
              <img src={selectedGround.photoUrl} alt={selectedGround.name} className="mt-3 h-48 w-full rounded-xl object-cover" />
            ) : null}
            {selectedGround.description ? <p className="mt-3 text-sm text-slate-600">{selectedGround.description}</p> : null}
            <div className="mt-3 grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-4">
              <p><span className="font-semibold">Address:</span> {selectedGround.address ?? 'Not set'}</p>
              <p><span className="font-semibold">Sports:</span> {selectedGround.supportedSports.join(', ') || 'Not listed'}</p>
              <p><span className="font-semibold">Facilities:</span> {Array.from(new Set(selectedGround.facilities.map((item) => (item.type === 'INDOOR' ? 'Indoor' : 'Outdoor')))).join(' & ') || 'Not set'}</p>
              <p><span className="font-semibold">From:</span> {money(selectedGround.minPrice)} · {selectedGround.openSlotsOnDate} open slots</p>
            </div>
          </Card>
        </div>
      ) : null}

      {grounds.isLoading ? <Loading rows={3} /> : null}
      {grounds.isError ? <ErrorNote message={(grounds.error as Error).message} onRetry={() => void grounds.refetch()} /> : null}

      {!grounds.isLoading && list.length === 0 ? (
        <Empty title="No ground matches these filters" hint="Try a wider location, another sport, or clear the filters." />
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        {list.map((ground) => (
          <Card key={ground.id} className="flex flex-col gap-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold">{ground.name}</h2>
                <p className="text-xs text-slate-500">
                  {[ground.area, ground.city].filter(Boolean).join(', ') || 'Location not set'} · {ground.openTime} to {ground.closeTime}
                  {ground.distanceKm !== null ? ` · ${ground.distanceKm} km away` : ''}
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
                            setSelectedGroundId(ground.id);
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

            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-ghost px-3 py-1.5 text-xs" onClick={() => focusGround(ground.id, 'view')}>
                View details
              </button>
              <button type="button" className="btn-primary px-3 py-1.5 text-xs" onClick={() => focusGround(ground.id, 'book')}>
                Book now
              </button>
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
