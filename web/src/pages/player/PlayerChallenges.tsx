import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiGet, apiPost } from '../../lib/api';
import { dateLabel, money, timeLabel, titleCase } from '../../lib/format';
import { formatsFor, sportIcon } from '../../lib/sports';
import { Card, Empty, ErrorNote, Field, Input, Loading, Modal, PageHeader, Select, StatusBadge, Tabs, Textarea } from '../../components/ui';

interface Challenge {
  id: string;
  type: 'INDIVIDUAL' | 'TEAM';
  status: string;
  sportId: string;
  sportName: string | null;
  title: string;
  description: string | null;
  challengeType: string;
  format: string | null;
  playersNeeded: number | null;
  rules: string | null;
  entryFee: number;
  prize: string | null;
  city: string | null;
  isOpen: boolean;
  proposedDate: string;
  proposedTime: string;
  message: string | null;
  challenger: { name: string; player_id: string } | null;
  opponent: { name: string; player_id: string } | null;
  challengerTeam: { name: string } | null;
  opponentTeam: { name: string } | null;
  ground: { id: string; name: string; city: string | null; address: string | null } | null;
  court: { name: string; groundName: string; price: number | null } | null;
  match: { id: string; status: string } | null;
  permissions: { canAccept: boolean; canDecline: boolean; canJoin: boolean; canCancel: boolean; canDispute: boolean };
}

interface Team {
  id: string;
  name: string;
  sport_id: string;
  sport_name: string;
  role: string;
}

type Box = 'discover' | 'inbox' | 'sent' | 'team';

const CHALLENGE_TYPE_LABEL: Record<string, string> = {
  FRIENDLY: 'Friendly Match',
  COMPETITIVE: 'Competitive Match',
  TOURNAMENT: 'Tournament Challenge',
  PRACTICE: 'Practice Match',
};

export function PlayerChallenges() {
  const queryClient = useQueryClient();
  const [box, setBox] = useState<Box>('discover');
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [discoverFilters, setDiscoverFilters] = useState({ sport: '', city: '', date: '', type: '' });

  const challenges = useQuery({
    queryKey: ['challenges', box],
    queryFn: () => apiGet<{ challenges: Challenge[] }>(`/challenges?box=${box}`),
    enabled: box !== 'discover',
  });
  const discover = useQuery({
    queryKey: ['challenge-discover', discoverFilters],
    queryFn: () => {
      const params = new URLSearchParams();
      if (discoverFilters.sport) params.set('sport', discoverFilters.sport);
      if (discoverFilters.city) params.set('city', discoverFilters.city);
      if (discoverFilters.date) params.set('date', discoverFilters.date);
      if (discoverFilters.type) params.set('type', discoverFilters.type);
      return apiGet<{ challenges: Challenge[]; cities: string[] }>(`/challenges/discover?${params.toString()}`);
    },
    enabled: box === 'discover',
  });
  const teams = useQuery({ queryKey: ['my-teams'], queryFn: () => apiGet<{ teams: Team[] }>('/teams/mine') });
  const sports = useQuery({ queryKey: ['sports'], queryFn: () => apiGet<{ sports: Array<{ id: string; name: string }> }>('/sports') });
  const options = useQuery({
    queryKey: ['challenge-options'],
    queryFn: () => apiGet<{ types: string[]; formatsBySport: Record<string, string[]> }>('/challenges/options'),
  });

  const [form, setForm] = useState({
    title: '',
    type: 'INDIVIDUAL' as 'INDIVIDUAL' | 'TEAM',
    sportId: '',
    challengeType: 'FRIENDLY',
    format: '',
    description: '',
    open: false,
    opponentPlayerId: '',
    challengerTeamId: '',
    opponentTeamId: '',
    groundId: '',
    date: '',
    time: '17:00',
    playersNeeded: '',
    rules: '',
    entryFee: '',
    prize: '',
  });

  const players = useQuery({
    queryKey: ['player-search', form.sportId],
    queryFn: () =>
      apiGet<{ players: Array<{ id: string; fullName: string; playerId: string; sports: string[] }> }>(
        `/players/search?${form.sportId ? `sport=${encodeURIComponent(form.sportId)}` : ''}`,
      ),
    enabled: open && form.type === 'INDIVIDUAL' && !form.open,
  });
  const allTeams = useQuery({
    queryKey: ['team-search', form.sportId],
    queryFn: () => apiGet<{ teams: Array<{ id: string; name: string; sport_id: string }> }>(`/teams?sport=${form.sportId}`),
    enabled: open && form.type === 'TEAM' && Boolean(form.sportId),
  });
  const groundOptions = useQuery({
    queryKey: ['ground-options', form.sportId],
    queryFn: () =>
      apiGet<{ grounds: Array<{ id: string; name: string; city: string | null; area: string | null }> }>(
        `/grounds/options?${form.sportId ? `sport=${encodeURIComponent(form.sportId)}` : ''}`,
      ),
    enabled: open,
  });

  function refresh() {
    void queryClient.invalidateQueries({ queryKey: ['challenges'] });
    void queryClient.invalidateQueries({ queryKey: ['challenge-discover'] });
    void queryClient.invalidateQueries({ queryKey: ['player-home'] });
  }

  const respond = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'accept' | 'decline' | 'cancel' }) =>
      apiPost(`/challenges/${id}/${action}`),
    onSuccess: (_data, variables) => {
      setSuccess(
        variables.action === 'accept'
          ? 'Challenge accepted. A match is scheduled and a faculty member is assigned.'
          : variables.action === 'decline'
            ? 'Challenge declined.'
            : 'Challenge cancelled.',
      );
      setError('');
      refresh();
    },
    onError: (caught) => setError(caught instanceof Error ? caught.message : 'Action failed.'),
  });

  const create = useMutation({
    mutationFn: () =>
      apiPost('/challenges', {
        type: form.type,
        title: form.title.trim() || undefined,
        sportId: form.sportId,
        challengeType: form.challengeType,
        format: form.format || undefined,
        description: form.description.trim() || undefined,
        open: form.type === 'INDIVIDUAL' ? form.open : undefined,
        opponentPlayerId: form.type === 'INDIVIDUAL' && !form.open ? form.opponentPlayerId : undefined,
        opponentTeamId: form.type === 'TEAM' ? form.opponentTeamId : undefined,
        challengerTeamId: form.type === 'TEAM' ? form.challengerTeamId : undefined,
        groundId: form.groundId || undefined,
        date: form.date,
        time: form.time,
        playersNeeded: form.playersNeeded ? Number(form.playersNeeded) : undefined,
        rules: form.rules.trim() || undefined,
        entryFee: form.entryFee ? Number(form.entryFee) : undefined,
        prize: form.prize.trim() || undefined,
      }),
    onSuccess: () => {
      setOpen(false);
      setSuccess(form.open ? 'Open challenge posted. Other players can now join it.' : 'Challenge sent. The other side has seven days to answer.');
      setError('');
      refresh();
    },
    onError: (caught) => setError(caught instanceof Error ? caught.message : 'Could not send the challenge.'),
  });

  const captainTeams = (teams.data?.teams ?? []).filter((team) => team.role === 'CAPTAIN');
  const formatOptions = form.sportId
    ? options.data?.formatsBySport?.[form.sportId] ?? formatsFor(form.sportId)
    : [];
  const list = box === 'discover' ? discover.data?.challenges ?? [] : challenges.data?.challenges ?? [];
  const loading = box === 'discover' ? discover.isLoading : challenges.isLoading;
  const queryError = box === 'discover' ? discover.error : challenges.error;
  const canSubmit =
    Boolean(form.sportId && form.date) &&
    (form.type === 'INDIVIDUAL' ? form.open || Boolean(form.opponentPlayerId) : Boolean(form.challengerTeamId && form.opponentTeamId));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Challenges"
        subtitle="Create a challenge with a sport and format, find open challenges to join, and accept or decline requests."
        actions={
          <button type="button" className="btn-primary" onClick={() => setOpen(true)}>
            Create challenge
          </button>
        }
      />

      {error ? <ErrorNote message={error} /> : null}
      {success ? (
        <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {success}
        </div>
      ) : null}

      <Tabs
        tabs={[
          { id: 'discover', label: 'Discover' },
          { id: 'inbox', label: 'Received' },
          { id: 'sent', label: 'Sent' },
          { id: 'team', label: 'My teams' },
        ]}
        active={box}
        onChange={(value) => setBox(value)}
      />

      {box === 'discover' ? (
        <Card>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Sport">
              <Select value={discoverFilters.sport} onChange={(event) => setDiscoverFilters({ ...discoverFilters, sport: event.target.value })}>
                <option value="">Any sport</option>
                {(sports.data?.sports ?? []).map((sport) => (
                  <option key={sport.id} value={sport.id}>
                    {sport.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="City">
              <Select value={discoverFilters.city} onChange={(event) => setDiscoverFilters({ ...discoverFilters, city: event.target.value })}>
                <option value="">Any city</option>
                {(discover.data?.cities ?? []).map((city) => (
                  <option key={city} value={city}>
                    {city}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Challenge type">
              <Select value={discoverFilters.type} onChange={(event) => setDiscoverFilters({ ...discoverFilters, type: event.target.value })}>
                <option value="">Any type</option>
                {(options.data?.types ?? ['FRIENDLY', 'COMPETITIVE', 'TOURNAMENT', 'PRACTICE']).map((type) => (
                  <option key={type} value={type}>
                    {CHALLENGE_TYPE_LABEL[type] ?? titleCase(type)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Date">
              <Input type="date" value={discoverFilters.date} onChange={(event) => setDiscoverFilters({ ...discoverFilters, date: event.target.value })} />
            </Field>
          </div>
        </Card>
      ) : null}

      {loading ? <Loading rows={3} /> : null}
      {queryError ? <ErrorNote message={(queryError as Error).message} onRetry={() => void (box === 'discover' ? discover.refetch() : challenges.refetch())} /> : null}

      {!loading && list.length === 0 ? (
        <Empty
          title={box === 'discover' ? 'No open challenge right now' : 'No challenge here'}
          hint={
            box === 'discover'
              ? 'Post an open challenge, or send a direct challenge to a player or team.'
              : 'Send a challenge to a player or team captain.'
          }
          action={
            <button type="button" className="btn-primary" onClick={() => setOpen(true)}>
              Create challenge
            </button>
          }
        />
      ) : null}

      <div className="space-y-3">
        {list.map((challenge) => (
          <Card key={challenge.id}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base font-bold">{challenge.title}</h2>
                  <StatusBadge status={challenge.status} />
                  <span className="chip bg-pitch-100 text-pitch-800">
                    {sportIcon(challenge.sportId)} {challenge.sportName ?? 'Sport'}
                  </span>
                  <span className="chip bg-slate-100 text-slate-600">{CHALLENGE_TYPE_LABEL[challenge.challengeType] ?? titleCase(challenge.challengeType)}</span>
                  {challenge.format ? <span className="chip bg-sky-100 text-sky-800">{challenge.format}</span> : null}
                  {challenge.isOpen ? <span className="chip bg-amber-100 text-amber-800">Open challenge</span> : null}
                </div>
                <p className="mt-1 text-sm font-medium text-slate-700">
                  {challenge.type === 'TEAM'
                    ? `${challenge.challengerTeam?.name ?? 'Team A'} vs ${challenge.opponentTeam?.name ?? (challenge.isOpen ? 'Any team' : 'Team B')}`
                    : `${challenge.challenger?.name ?? 'Player A'} vs ${
                        challenge.opponent?.name ?? (challenge.isOpen ? 'Any player' : 'Player B')
                      }`}
                </p>
                <p className="mt-1 text-sm text-slate-600">
                  {dateLabel(challenge.proposedDate)} at {timeLabel(challenge.proposedTime)}
                  {challenge.ground
                    ? ` · ${challenge.ground.name}${challenge.ground.city ? `, ${challenge.ground.city}` : ''}`
                    : challenge.city
                      ? ` · ${challenge.city}`
                      : ' · Venue to be agreed'}
                </p>
                {challenge.ground?.address ? <p className="text-xs text-slate-500">{challenge.ground.address}</p> : null}
                <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
                  {challenge.playersNeeded ? <span>Players: {challenge.playersNeeded}</span> : null}
                  {challenge.entryFee > 0 ? <span>Entry fee: {money(challenge.entryFee)}</span> : null}
                  {challenge.prize ? <span>Prize: {challenge.prize}</span> : null}
                </div>
                {challenge.description ? <p className="mt-1 text-xs text-slate-500">“{challenge.description}”</p> : null}
                {challenge.rules ? <p className="mt-1 text-xs text-slate-500">Rules: {challenge.rules}</p> : null}
                {challenge.match ? (
                  <Link to={`/player/matches/${challenge.match.id}`} className="mt-1 inline-block text-xs font-semibold text-pitch-700 underline">
                    Open the match
                  </Link>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-2">
                {challenge.permissions.canAccept ? (
                  <>
                    <button
                      type="button"
                      className="btn-primary px-3 py-1.5 text-xs"
                      disabled={respond.isPending}
                      onClick={() => respond.mutate({ id: challenge.id, action: 'accept' })}
                    >
                      {challenge.isOpen && box === 'discover' ? 'Join challenge' : 'Accept'}
                    </button>
                    {!challenge.isOpen ? (
                      <button
                        type="button"
                        className="btn-ghost px-3 py-1.5 text-xs"
                        disabled={respond.isPending}
                        onClick={() => respond.mutate({ id: challenge.id, action: 'decline' })}
                      >
                        Decline
                      </button>
                    ) : null}
                  </>
                ) : null}
                {challenge.permissions.canCancel ? (
                  <button
                    type="button"
                    className="btn-ghost px-3 py-1.5 text-xs text-rose-600"
                    disabled={respond.isPending}
                    onClick={() => respond.mutate({ id: challenge.id, action: 'cancel' })}
                  >
                    Cancel
                  </button>
                ) : null}
              </div>
            </div>
          </Card>
        ))}
      </div>

      <Modal open={open} title="Create challenge" onClose={() => setOpen(false)}>
        <div className="space-y-4">
          <Field label="Challenge title">
            <Input
              value={form.title}
              onChange={(event) => setForm({ ...form, title: event.target.value })}
              placeholder="Sunday morning cricket match"
              maxLength={120}
            />
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Select sport (required)">
              <Select
                value={form.sportId}
                onChange={(event) =>
                  setForm({ ...form, sportId: event.target.value, format: '', opponentPlayerId: '', challengerTeamId: '', opponentTeamId: '' })
                }
                required
              >
                <option value="">Choose a sport</option>
                {(sports.data?.sports ?? []).map((sport) => (
                  <option key={sport.id} value={sport.id}>
                    {sportIcon(sport.id)} {sport.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Challenge type">
              <Select value={form.challengeType} onChange={(event) => setForm({ ...form, challengeType: event.target.value })}>
                {(options.data?.types ?? ['FRIENDLY', 'COMPETITIVE', 'TOURNAMENT', 'PRACTICE']).map((type) => (
                  <option key={type} value={type}>
                    {CHALLENGE_TYPE_LABEL[type] ?? titleCase(type)}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Player or team challenge">
              <Select
                value={form.type}
                onChange={(event) =>
                  setForm({ ...form, type: event.target.value as 'INDIVIDUAL' | 'TEAM', open: false, opponentPlayerId: '', opponentTeamId: '', challengerTeamId: '' })
                }
              >
                <option value="INDIVIDUAL">Player vs Player (One vs One)</option>
                <option value="TEAM">Team vs Team</option>
              </Select>
            </Field>
            <Field label="Playing format" hint={form.sportId ? 'Formats for the selected sport.' : 'Choose a sport first.'}>
              <Select value={form.format} onChange={(event) => setForm({ ...form, format: event.target.value })} disabled={!form.sportId}>
                <option value="">Any format</option>
                {formatOptions.map((format) => (
                  <option key={format} value={format}>
                    {format}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          {form.type === 'INDIVIDUAL' ? (
            <>
              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={form.open}
                  onChange={(event) => setForm({ ...form, open: event.target.checked, opponentPlayerId: '' })}
                  className="h-4 w-4 rounded border-slate-300"
                />
                Post as an open challenge (any player with this sport can accept)
              </label>
              {!form.open ? (
                <Field label="Select opponent" hint="Search by name or player ID. Pick a sport to narrow the list.">
                  <Select value={form.opponentPlayerId} onChange={(event) => setForm({ ...form, opponentPlayerId: event.target.value })}>
                    <option value="">Choose a player</option>
                    {(players.data?.players ?? []).map((player) => (
                      <option key={player.id} value={player.id}>
                        {player.fullName} ({player.playerId})
                      </option>
                    ))}
                  </Select>
                </Field>
              ) : null}
            </>
          ) : (
            <>
              <Field label="Your team" hint="You must be the captain of this team.">
                <Select
                  value={form.challengerTeamId}
                  onChange={(event) =>
                    setForm({
                      ...form,
                      challengerTeamId: event.target.value,
                      sportId: captainTeams.find((team) => team.id === event.target.value)?.sport_id ?? form.sportId,
                    })
                  }
                >
                  <option value="">Choose your team</option>
                  {(captainTeams.length ? captainTeams : teams.data?.teams ?? []).map((team) => (
                    <option key={team.id} value={team.id}>
                      {team.name} ({team.sport_name})
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Opponent team">
                <Select value={form.opponentTeamId} onChange={(event) => setForm({ ...form, opponentTeamId: event.target.value })}>
                  <option value="">Choose a team</option>
                  {(allTeams.data?.teams ?? []).filter((team) => team.id !== form.challengerTeamId).map((team) => (
                    <option key={team.id} value={team.id}>
                      {team.name}
                    </option>
                  ))}
                </Select>
              </Field>
            </>
          )}

          <Field label="Ground or location" hint="Optional. The ground city is used for challenge search.">
            <Select value={form.groundId} onChange={(event) => setForm({ ...form, groundId: event.target.value })}>
              <option value="">Venue to be agreed</option>
              {(groundOptions.data?.grounds ?? []).map((ground) => (
                <option key={ground.id} value={ground.id}>
                  {ground.name}
                  {ground.city ? ` · ${ground.city}` : ''}
                </option>
              ))}
            </Select>
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Preferred date">
              <Input type="date" value={form.date} min={new Date().toISOString().slice(0, 10)} onChange={(event) => setForm({ ...form, date: event.target.value })} />
            </Field>
            <Field label="Preferred time">
              <Input type="time" value={form.time} onChange={(event) => setForm({ ...form, time: event.target.value })} />
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Number of players">
              <Input
                type="number"
                min={1}
                max={100}
                value={form.playersNeeded}
                onChange={(event) => setForm({ ...form, playersNeeded: event.target.value })}
                placeholder="11"
              />
            </Field>
            <Field label="Entry fee (optional)">
              <Input
                type="number"
                min={0}
                value={form.entryFee}
                onChange={(event) => setForm({ ...form, entryFee: event.target.value })}
                placeholder="0"
              />
            </Field>
            <Field label="Prize or reward (optional)">
              <Input value={form.prize} onChange={(event) => setForm({ ...form, prize: event.target.value })} placeholder="Trophy, trophy + medal" />
            </Field>
          </div>

          <Field label="Challenge description">
            <Textarea
              value={form.description}
              onChange={(event) => setForm({ ...form, description: event.target.value })}
              maxLength={600}
              placeholder="Tell the opponent about the match."
            />
          </Field>
          <Field label="Challenge rules">
            <Textarea
              value={form.rules}
              onChange={(event) => setForm({ ...form, rules: event.target.value })}
              maxLength={1000}
              placeholder="Overs, games, time limit, officiating notes."
            />
          </Field>

          <button
            type="button"
            className="btn-primary w-full"
            onClick={() => create.mutate()}
            disabled={create.isPending || !canSubmit}
          >
            {create.isPending ? 'Sending...' : 'Submit challenge'}
          </button>
          <p className="text-xs text-slate-500">
            {form.sportId ? 'On accept, ArenaX creates the match and assigns a faculty member automatically.' : 'Select a sport to continue.'}
          </p>
        </div>
      </Modal>
    </div>
  );
}
