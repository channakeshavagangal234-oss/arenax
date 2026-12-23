import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiGet, apiPost, apiPut } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { dateLabel, money, timeLabel } from '../../lib/format';
import { Avatar, Card, Empty, ErrorNote, Loading, PageHeader, Stat, StatusBadge } from '../../components/ui';

interface HomeData {
  profile: {
    fullName: string;
    playerId: string;
    avatarUrl: string | null;
    city: string | null;
    skillLevel: string;
    sports: Array<{
      id: string;
      name: string;
      category: string;
      skill_level: string;
      playingPosition?: string | null;
      experienceYears?: number;
      preferredFormat?: string | null;
      interestType?: string;
    }>;
    stats: { wins: number; losses: number; draws: number; matchesPlayed: number };
    rankings: Array<{ sport_name: string; points: number; rank_position: number }>;
    teams: Array<{ id: string; name: string; role: string }>;
  };
  nearbyGrounds: Array<{ id: string; name: string; city: string | null; photo_url: string | null; type: string; price: number | null }>;
  availableSlots: Array<{ id: string; slot_date: string; start_time: string; end_time: string; price: number; court_name: string; ground_name: string; facility_id: string }>;
  upcomingMatches: Array<{ id: string; title: string; scheduled_at: string; status: string; facility_name: string | null }>;
  pendingChallenges: Array<{ id: string; sport_name: string; proposed_date: string; proposed_time: string; from_name: string | null; from_team: string | null; type: string }>;
  recommendedTeams: Array<{ id: string; name: string; sport_name: string; member_count: number }>;
  recommendedPlayers: Array<{ id: string; full_name: string; player_id: string; avatar_url: string | null; skill_level: string }>;
  recentActivity: Array<{ id: string; status: string; purpose: string; slot_date: string; start_time: string; court_name: string; ground_name: string }>;
  notifications: Array<{ id: string; title: string; body: string; created_at: string; read_at: string | null }>;
  unreadCount: number;
}

export function PlayerHome() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [error, setError] = useState('');
  const [bookingSlot, setBookingSlot] = useState<string | null>(null);

  const home = useQuery({ queryKey: ['player-home'], queryFn: () => apiGet<HomeData>('/players/me/home') });
  const sports = useQuery({ queryKey: ['sports'], queryFn: () => apiGet<{ sports: Array<{ id: string; name: string; category: string }> }>('/sports') });

  const saveSports = useMutation({
    mutationFn: (sports: Array<Record<string, unknown>>) => apiPut('/players/me/sports', { sports }),
    onSuccess: () => {
      setError('');
      void queryClient.invalidateQueries({ queryKey: ['player-home'] });
      void queryClient.invalidateQueries({ queryKey: ['player-profile'] });
    },
    onError: (caught) => setError(caught instanceof Error ? caught.message : 'Could not save your sports.'),
  });

  const book = useMutation({
    mutationFn: (slotId: string) => apiPost('/bookings', { slotId, purpose: 'PRACTICE' }),
    onSuccess: () => {
      setError('');
      setBookingSlot(null);
      void queryClient.invalidateQueries({ queryKey: ['player-home'] });
      void queryClient.invalidateQueries({ queryKey: ['player-bookings'] });
    },
    onError: (caught) => setError(caught instanceof Error ? caught.message : 'Booking failed.'),
  });

  if (home.isLoading) return <Loading rows={5} />;
  if (home.isError) return <ErrorNote message={(home.error as Error).message} onRetry={() => void home.refetch()} />;

  const data = home.data!;
  const selected = new Set(data.profile.sports.map((sport) => sport.id));
  const firstName = data.profile.fullName.split(' ')[0];

  function toggleSport(sportId: string) {
    // Keep the detailed preferences from My profile when toggling here.
    const current = data.profile.sports.map((sport) => ({
      sportId: sport.id,
      skillLevel: sport.skill_level,
      playingPosition: sport.playingPosition ?? null,
      experienceYears: sport.experienceYears ?? 0,
      preferredFormat: sport.preferredFormat ?? null,
      interestType: sport.interestType ?? 'CASUAL',
    }));
    if (selected.has(sportId)) {
      saveSports.mutate(current.filter((sport) => sport.sportId !== sportId));
    } else {
      saveSports.mutate([...current, { sportId, skillLevel: 'BEGINNER', playingPosition: null, experienceYears: 0, preferredFormat: null, interestType: 'CASUAL' }]);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Welcome back, ${firstName}`}
        subtitle={`Player ID ${data.profile.playerId} · ${data.profile.city ?? 'Add your city'} · ${data.profile.skillLevel.toLowerCase()}`}
        actions={
          <>
            <Link to="/player/grounds" className="btn-primary">
              Book a ground
            </Link>
            <Link to="/player/challenges" className="btn-ghost">
              New challenge
            </Link>
          </>
        }
      />

      {error ? <ErrorNote message={error} /> : null}

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Matches played" value={data.profile.stats.matchesPlayed} />
        <Stat label="Wins" value={data.profile.stats.wins} tone="good" />
        <Stat label="Losses" value={data.profile.stats.losses} tone="warn" />
        <Stat
          label="Best ranking"
          value={data.profile.rankings.length ? `#${Math.min(...data.profile.rankings.map((row) => row.rank_position))}` : '—'}
          hint={data.profile.rankings.length ? `${data.profile.rankings[0].sport_name} · ${data.profile.rankings[0].points} pts` : 'Play a supervised match'}
        />
      </section>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold">Your sports</h2>
            <p className="text-sm text-slate-600">Your picks filter grounds, slots, teams and challenges. Set skill, position and format in My profile.</p>
          </div>
          {saveSports.isPending ? <span className="text-xs text-slate-500">Saving...</span> : null}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {(sports.data?.sports ?? []).map((sport) => (
            <button
              key={sport.id}
              type="button"
              onClick={() => toggleSport(sport.id)}
              aria-pressed={selected.has(sport.id)}
              className={`rounded-full border px-3 py-1.5 text-sm font-medium transition ${
                selected.has(sport.id)
                  ? 'border-pitch-500 bg-pitch-50 text-pitch-800'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              {sport.name}
              <span className="ml-1 text-[10px] uppercase text-slate-400">{sport.category === 'INDOOR' ? 'in' : 'out'}</span>
            </button>
          ))}
        </div>
        {!data.profile.sports.length ? (
          <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800">
            Pick at least one sport to get better ground suggestions.
          </p>
        ) : null}
      </Card>

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          <Card>
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold">Free slots today and tomorrow</h2>
              <Link to="/player/grounds" className="text-sm font-semibold text-pitch-700">
                All grounds
              </Link>
            </div>
            <div className="mt-3 space-y-2">
              {data.availableSlots.length === 0 ? (
                <Empty title="No open slot right now" hint="Owners add new slots every day. Check another date on the ground booking page." />
              ) : (
                data.availableSlots.map((slot) => (
                  <div key={slot.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-3">
                    <div>
                      <p className="text-sm font-semibold">
                        {slot.ground_name} · {slot.court_name}
                      </p>
                      <p className="text-xs text-slate-500">
                        {dateLabel(slot.slot_date)} · {timeLabel(slot.start_time)} to {timeLabel(slot.end_time)}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-sm font-bold text-slate-800">{money(slot.price)}</span>
                      <button
                        type="button"
                        className="btn-primary px-3 py-1.5 text-xs"
                        onClick={() => setBookingSlot(slot.id)}
                        disabled={book.isPending}
                      >
                        Book
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </Card>

          <Card>
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold">Nearby grounds</h2>
              <Link to="/player/grounds" className="text-sm font-semibold text-pitch-700">
                Search
              </Link>
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {data.nearbyGrounds.length === 0 ? (
                <div className="sm:col-span-2">
                  <Empty title="No ground yet" hint="Pick a sport, or ask an owner to register a ground near you." />
                </div>
              ) : (
                data.nearbyGrounds.map((ground) => (
                  <Link
                    key={ground.id}
                    to="/player/grounds"
                    className="group rounded-xl border border-slate-200 p-3 transition hover:border-pitch-300 hover:bg-pitch-50/40"
                  >
                    <p className="text-sm font-semibold group-hover:text-pitch-800">{ground.name}</p>
                    <p className="text-xs text-slate-500">
                      {ground.city ?? 'City not set'} · {ground.type === 'INDOOR' ? 'Indoor' : 'Outdoor'}
                    </p>
                    <p className="mt-1 text-xs font-semibold text-slate-700">{ground.price ? `From ${money(ground.price)}` : 'Ask the owner'}</p>
                  </Link>
                ))
              )}
            </div>
          </Card>

          <Card>
            <h2 className="text-lg font-bold">Upcoming matches</h2>
            <div className="mt-3 space-y-2">
              {data.upcomingMatches.length === 0 ? (
                <Empty title="No match scheduled" hint="Accept a challenge or send one to get on the calendar." />
              ) : (
                data.upcomingMatches.map((match) => (
                  <Link key={match.id} to={`/player/matches/${match.id}`} className="block rounded-xl border border-slate-200 p-3 hover:bg-slate-50">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-semibold">{match.title}</p>
                      <StatusBadge status={match.status} />
                    </div>
                    <p className="text-xs text-slate-500">
                      {dateLabel(match.scheduled_at)} · {match.facility_name ?? 'Venue to be confirmed'}
                    </p>
                  </Link>
                ))
              )}
            </div>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold">Pending challenges</h2>
              <Link to="/player/challenges" className="text-sm font-semibold text-pitch-700">
                Open
              </Link>
            </div>
            <div className="mt-3 space-y-2">
              {data.pendingChallenges.length === 0 ? (
                <p className="text-sm text-slate-500">No challenge is waiting for your answer.</p>
              ) : (
                data.pendingChallenges.map((challenge) => (
                  <div key={challenge.id} className="rounded-xl border border-amber-200 bg-amber-50 p-3">
                    <p className="text-sm font-semibold text-amber-900">
                      {challenge.from_name ?? challenge.from_team ?? 'Another player'} challenged you
                    </p>
                    <p className="text-xs text-amber-800">
                      {challenge.sport_name} · {dateLabel(challenge.proposed_date)} at {timeLabel(challenge.proposed_time)}
                    </p>
                    <Link to="/player/challenges" className="mt-2 inline-block text-xs font-bold text-amber-900 underline">
                      Accept or decline
                    </Link>
                  </div>
                ))
              )}
            </div>
          </Card>

          <Card>
            <h2 className="text-lg font-bold">Recommended teams</h2>
            <div className="mt-3 space-y-2">
              {data.recommendedTeams.length === 0 ? (
                <p className="text-sm text-slate-500">No team matches your sports yet. You can create one.</p>
              ) : (
                data.recommendedTeams.map((team) => (
                  <Link key={team.id} to="/player/teams" className="flex items-center justify-between rounded-xl border border-slate-200 p-3 hover:bg-slate-50">
                    <div>
                      <p className="text-sm font-semibold">{team.name}</p>
                      <p className="text-xs text-slate-500">
                        {team.sport_name} · {team.member_count} members
                      </p>
                    </div>
                    <span className="text-xs font-semibold text-pitch-700">View</span>
                  </Link>
                ))
              )}
            </div>
          </Card>

          <Card>
            <h2 className="text-lg font-bold">Players you may know</h2>
            <div className="mt-3 space-y-2">
              {data.recommendedPlayers.map((player) => (
                <div key={player.id} className="flex items-center gap-3 rounded-xl border border-slate-200 p-2.5">
                  <Avatar name={player.full_name} url={player.avatar_url} size={34} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">{player.full_name}</p>
                    <p className="text-xs text-slate-500">
                      {player.player_id} · {player.skill_level.toLowerCase()}
                    </p>
                  </div>
                  <Link to="/player/friends" className="text-xs font-semibold text-pitch-700">
                    Connect
                  </Link>
                </div>
              ))}
            </div>
          </Card>

          <Card>
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold">Notifications</h2>
              <Link to="/notifications" className="text-sm font-semibold text-pitch-700">
                All
              </Link>
            </div>
            <div className="mt-3 space-y-2">
              {data.notifications.length === 0 ? (
                <p className="text-sm text-slate-500">Nothing new.</p>
              ) : (
                data.notifications.slice(0, 4).map((item) => (
                  <div key={item.id} className="rounded-xl border border-slate-200 p-2.5">
                    <p className="text-sm font-medium text-slate-800">{item.title}</p>
                    {item.body ? <p className="text-xs text-slate-500">{item.body}</p> : null}
                  </div>
                ))
              )}
            </div>
          </Card>
        </div>
      </div>

      <Card>
        <h2 className="text-lg font-bold">Recent activity</h2>
        <div className="mt-3 space-y-2">
          {data.recentActivity.length === 0 ? (
            <Empty title="No activity yet" hint="Your bookings and matches will show here." />
          ) : (
            data.recentActivity.map((activity) => (
              <div key={activity.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-3">
                <div>
                  <p className="text-sm font-semibold">
                    {activity.ground_name} · {activity.court_name}
                  </p>
                  <p className="text-xs text-slate-500">
                    {dateLabel(activity.slot_date)} {timeLabel(activity.start_time)} · {activity.purpose.toLowerCase()}
                  </p>
                </div>
                <StatusBadge status={activity.status} />
              </div>
            ))
          )}
        </div>
      </Card>

      {bookingSlot ? (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-ink/40 p-4">
          <div className="card w-full max-w-sm p-5">
            <h3 className="text-lg font-bold">Confirm this booking?</h3>
            <p className="mt-1 text-sm text-slate-600">
              ArenaX sends a request to the facility owner. You get a notification when the owner answers.
            </p>
            <div className="mt-4 flex gap-2">
              <button type="button" className="btn-ghost flex-1" onClick={() => setBookingSlot(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn-primary flex-1"
                disabled={book.isPending}
                onClick={() => book.mutate(bookingSlot)}
              >
                {book.isPending ? 'Sending...' : 'Confirm booking'}
              </button>
            </div>
            <p className="mt-3 text-xs text-slate-500">
              Signed in as {user?.fullName}. Price is set by the owner and shown before you confirm.
            </p>
          </div>
        </div>
      ) : null}
    </div>
  );
}
