import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiGet, apiPost } from '../../lib/api';
import { dateLabel, money, timeLabel } from '../../lib/format';
import { Card, Empty, ErrorNote, Field, Input, Loading, Modal, PageHeader, Select, StatusBadge, Tabs, Textarea } from '../../components/ui';

interface Challenge {
  id: string;
  type: 'INDIVIDUAL' | 'TEAM';
  status: string;
  sportName: string | null;
  proposedDate: string;
  proposedTime: string;
  message: string | null;
  challenger: { name: string; player_id: string } | null;
  opponent: { name: string; player_id: string } | null;
  challengerTeam: { name: string } | null;
  opponentTeam: { name: string } | null;
  court: { name: string; groundName: string; price: number | null } | null;
  match: { id: string; status: string } | null;
  permissions: { canAccept: boolean; canDecline: boolean; canCancel: boolean; canDispute: boolean };
}

interface Team {
  id: string;
  name: string;
  sport_id: string;
  sport_name: string;
  role: string;
}

export function PlayerChallenges() {
  const queryClient = useQueryClient();
  const [box, setBox] = useState<'inbox' | 'sent' | 'team'>('inbox');
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const challenges = useQuery({
    queryKey: ['challenges', box],
    queryFn: () => apiGet<{ challenges: Challenge[] }>(`/challenges?box=${box}`),
  });
  const teams = useQuery({ queryKey: ['my-teams'], queryFn: () => apiGet<{ teams: Team[] }>('/teams/mine') });
  const sports = useQuery({ queryKey: ['sports'], queryFn: () => apiGet<{ sports: Array<{ id: string; name: string }> }>('/sports') });

  const [form, setForm] = useState({
    type: 'INDIVIDUAL' as 'INDIVIDUAL' | 'TEAM',
    sportId: '',
    date: '',
    time: '17:00',
    opponentPlayerId: '',
    opponentTeamId: '',
    challengerTeamId: '',
    message: '',
  });

  const players = useQuery({
    queryKey: ['player-search', form.sportId],
    queryFn: () => apiGet<{ players: Array<{ id: string; fullName: string; playerId: string; sports: string[] }> }>(`/players/search?sport=${form.sportId}`),
    enabled: form.type === 'INDIVIDUAL',
  });
  const allTeams = useQuery({
    queryKey: ['team-search', form.sportId],
    queryFn: () => apiGet<{ teams: Array<{ id: string; name: string; sport_id: string }> }>(`/teams?sport=${form.sportId}`),
    enabled: form.type === 'TEAM',
  });

  function refresh() {
    void queryClient.invalidateQueries({ queryKey: ['challenges'] });
    void queryClient.invalidateQueries({ queryKey: ['player-home'] });
  }

  const respond = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'accept' | 'decline' | 'cancel' }) => apiPost(`/challenges/${id}/${action}`),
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
        sportId: form.sportId,
        date: form.date,
        time: form.time,
        opponentPlayerId: form.type === 'INDIVIDUAL' ? form.opponentPlayerId : undefined,
        opponentTeamId: form.type === 'TEAM' ? form.opponentTeamId : undefined,
        challengerTeamId: form.type === 'TEAM' ? form.challengerTeamId : undefined,
        message: form.message || undefined,
      }),
    onSuccess: () => {
      setOpen(false);
      setSuccess('Challenge sent. The other side has seven days to answer.');
      setError('');
      refresh();
    },
    onError: (caught) => setError(caught instanceof Error ? caught.message : 'Could not send the challenge.'),
  });

  const captainTeams = (teams.data?.teams ?? []).filter((team) => team.role === 'CAPTAIN');
  const list = challenges.data?.challenges ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Challenges"
        subtitle="Individual and team challenges. A captain sends team challenges. The other side accepts or declines."
        actions={
          <button type="button" className="btn-primary" onClick={() => setOpen(true)}>
            Send a challenge
          </button>
        }
      />

      {error ? <ErrorNote message={error} /> : null}
      {success ? <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{success}</div> : null}

      <Tabs
        tabs={[
          { id: 'inbox', label: 'Received' },
          { id: 'sent', label: 'Sent' },
          { id: 'team', label: 'My teams' },
        ]}
        active={box}
        onChange={(value) => setBox(value)}
      />

      {challenges.isLoading ? <Loading rows={3} /> : null}
      {challenges.isError ? <ErrorNote message={(challenges.error as Error).message} onRetry={() => void challenges.refetch()} /> : null}

      {!challenges.isLoading && list.length === 0 ? (
        <Empty title="No challenge here" hint="Send a challenge to a player or to a team captain." action={<button className="btn-primary" onClick={() => setOpen(true)}>Send a challenge</button>} />
      ) : null}

      <div className="space-y-3">
        {list.map((challenge) => (
          <Card key={challenge.id}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base font-bold">
                    {challenge.type === 'TEAM'
                      ? `${challenge.challengerTeam?.name ?? 'Team A'} vs ${challenge.opponentTeam?.name ?? 'Team B'}`
                      : `${challenge.challenger?.name ?? 'Player A'} vs ${challenge.opponent?.name ?? 'Player B'}`}
                  </h2>
                  <StatusBadge status={challenge.status} />
                  <span className="chip bg-slate-100 text-slate-600">{challenge.sportName}</span>
                </div>
                <p className="mt-1 text-sm text-slate-600">
                  {dateLabel(challenge.proposedDate)} at {timeLabel(challenge.proposedTime)}
                  {challenge.court ? ` · ${challenge.court.groundName} (${challenge.court.name})${challenge.court.price ? ` · ${money(challenge.court.price)}` : ''}` : ' · Venue to be agreed'}
                </p>
                {challenge.message ? <p className="text-xs text-slate-500">“{challenge.message}”</p> : null}
                {challenge.match ? (
                  <Link to={`/player/matches/${challenge.match.id}`} className="mt-1 inline-block text-xs font-semibold text-pitch-700 underline">
                    Open the match
                  </Link>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-2">
                {challenge.permissions.canAccept ? (
                  <>
                    <button type="button" className="btn-primary px-3 py-1.5 text-xs" onClick={() => respond.mutate({ id: challenge.id, action: 'accept' })}>
                      Accept
                    </button>
                    <button type="button" className="btn-ghost px-3 py-1.5 text-xs" onClick={() => respond.mutate({ id: challenge.id, action: 'decline' })}>
                      Decline
                    </button>
                  </>
                ) : null}
                {challenge.permissions.canCancel ? (
                  <button type="button" className="btn-ghost px-3 py-1.5 text-xs text-rose-600" onClick={() => respond.mutate({ id: challenge.id, action: 'cancel' })}>
                    Cancel
                  </button>
                ) : null}
              </div>
            </div>
          </Card>
        ))}
      </div>

      <Modal open={open} title="Send a challenge" onClose={() => setOpen(false)}>
        <div className="space-y-4">
          <Field label="Challenge type">
            <Select value={form.type} onChange={(event) => setForm({ ...form, type: event.target.value as 'INDIVIDUAL' | 'TEAM' })}>
              <option value="INDIVIDUAL">Individual player</option>
              <option value="TEAM">Team</option>
            </Select>
          </Field>
          <Field label="Sport">
            <Select value={form.sportId} onChange={(event) => setForm({ ...form, sportId: event.target.value, opponentPlayerId: '', opponentTeamId: '' })}>
              <option value="">Choose a sport</option>
              {(sports.data?.sports ?? []).map((sport) => (
                <option key={sport.id} value={sport.id}>
                  {sport.name}
                </option>
              ))}
            </Select>
          </Field>

          {form.type === 'INDIVIDUAL' ? (
            <Field label="Opponent" hint="Search by name or player ID.">
              <Select value={form.opponentPlayerId} onChange={(event) => setForm({ ...form, opponentPlayerId: event.target.value })}>
                <option value="">Choose a player</option>
                {(players.data?.players ?? []).map((player) => (
                  <option key={player.id} value={player.id}>
                    {player.fullName} ({player.playerId})
                  </option>
                ))}
              </Select>
            </Field>
          ) : (
            <>
              <Field label="Your team" hint="You must be the captain of this team.">
                <Select value={form.challengerTeamId} onChange={(event) => setForm({ ...form, challengerTeamId: event.target.value, sportId: captainTeams.find((team) => team.id === event.target.value)?.sport_id ?? form.sportId })}>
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

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Date">
              <Input type="date" value={form.date} onChange={(event) => setForm({ ...form, date: event.target.value })} />
            </Field>
            <Field label="Time">
              <Input type="time" value={form.time} onChange={(event) => setForm({ ...form, time: event.target.value })} />
            </Field>
          </div>
          <Field label="Message" hint="Optional: rules, overs, number of games.">
            <Textarea value={form.message} onChange={(event) => setForm({ ...form, message: event.target.value })} maxLength={300} />
          </Field>

          <button type="button" className="btn-primary w-full" onClick={() => create.mutate()} disabled={create.isPending || !form.sportId || !form.date}>
            {create.isPending ? 'Sending...' : 'Send challenge'}
          </button>
          <p className="text-xs text-slate-500">On accept, ArenaX creates the match and assigns a faculty member automatically.</p>
        </div>
      </Modal>
    </div>
  );
}
