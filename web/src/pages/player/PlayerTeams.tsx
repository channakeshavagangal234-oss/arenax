import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiGet, apiPatch, apiPost } from '../../lib/api';
import { dateLabel } from '../../lib/format';
import { Card, Empty, ErrorNote, Field, Input, Loading, Modal, PageHeader, Select, StatusBadge, Textarea } from '../../components/ui';

interface TeamSummary {
  id: string;
  name: string;
  city: string | null;
  sport_name: string;
  sport_id: string;
  member_count: number;
  my_role: string | null;
  captain_id: string;
}

interface TeamDetail {
  id: string;
  name: string;
  description: string | null;
  city: string | null;
  captainId: string;
  captainName: string | null;
  sport: { id: string; name: string } | null;
  members: Array<{ id: string; fullName: string; playerId: string; skillLevel: string | null; role: string }>;
  ranking: { points: number; wins: number; losses: number; rankPosition: number } | null;
  viewer: { isMember: boolean; isCaptain: boolean };
}

export function PlayerTeams() {
  const queryClient = useQueryClient();
  const [query, setQuery] = useState('');
  const [sportFilter, setSportFilter] = useState('');
  const [openTeam, setOpenTeam] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [newTeam, setNewTeam] = useState({ name: '', sportId: '', city: '', description: '' });

  const mine = useQuery({ queryKey: ['my-teams'], queryFn: () => apiGet<{ teams: TeamSummary[]; invites: Array<{ id: string; team_name: string; sport_name: string; created_at: string }> }>('/teams/mine') });
  const sports = useQuery({ queryKey: ['sports'], queryFn: () => apiGet<{ sports: Array<{ id: string; name: string }> }>('/sports') });
  const teams = useQuery({
    queryKey: ['teams', query, sportFilter],
    queryFn: () => apiGet<{ teams: TeamSummary[] }>(`/teams?q=${encodeURIComponent(query)}&sport=${sportFilter}`),
  });
  const detail = useQuery({
    queryKey: ['team', openTeam],
    queryFn: () => apiGet<{ team: TeamDetail }>(`/teams/${openTeam}`),
    enabled: Boolean(openTeam),
  });

  function refresh() {
    void queryClient.invalidateQueries({ queryKey: ['teams'] });
    void queryClient.invalidateQueries({ queryKey: ['my-teams'] });
    void queryClient.invalidateQueries({ queryKey: ['team'] });
    void queryClient.invalidateQueries({ queryKey: ['player-home'] });
  }

  const create = useMutation({
    mutationFn: () => apiPost<{ team: TeamDetail }>('/teams', newTeam),
    onSuccess: (data) => {
      setCreateOpen(false);
      setMessage('Team created. You are the captain.');
      setOpenTeam(data.team.id);
      refresh();
    },
    onError: (caught) => setError(caught instanceof Error ? caught.message : 'Could not create the team.'),
  });

  const join = useMutation({
    mutationFn: (teamId: string) => apiPost(`/teams/${teamId}/join`),
    onSuccess: () => {
      setMessage('You joined the team.');
      refresh();
    },
    onError: (caught) => setError(caught instanceof Error ? caught.message : 'Could not join.'),
  });

  const invite = useMutation({
    mutationFn: ({ teamId, playerId }: { teamId: string; playerId: string }) => apiPost(`/teams/${teamId}/invite`, { playerId }),
    onSuccess: () => setMessage('Invitation sent.'),
    onError: (caught) => setError(caught instanceof Error ? caught.message : 'Could not invite.'),
  });

  const makeCaptain = useMutation({
    mutationFn: ({ teamId, playerId }: { teamId: string; playerId: string }) => apiPost(`/teams/${teamId}/captain`, { playerId }),
    onSuccess: () => {
      setMessage('Captain updated.');
      refresh();
    },
    onError: (caught) => setError(caught instanceof Error ? caught.message : 'Could not change the captain.'),
  });

  const leave = useMutation({
    mutationFn: (teamId: string) => apiPost(`/teams/${teamId}/leave`),
    onSuccess: () => {
      setMessage('You left the team.');
      setOpenTeam(null);
      refresh();
    },
    onError: (caught) => setError(caught instanceof Error ? caught.message : 'Could not leave the team.'),
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Teams"
        subtitle="Create a team, join one, invite players. Only the captain can send official team challenges."
        actions={
          <button type="button" className="btn-primary" onClick={() => setCreateOpen(true)}>
            Create team
          </button>
        }
      />

      {error ? <ErrorNote message={error} /> : null}
      {message ? <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{message}</div> : null}

      <div className="grid gap-6 lg:grid-cols-[1fr_1.4fr]">
        <div className="space-y-6">
          <Card>
            <h2 className="text-lg font-bold">My teams</h2>
            <div className="mt-3 space-y-2">
              {(mine.data?.teams ?? []).length === 0 ? (
                <p className="text-sm text-slate-500">You are not in a team yet.</p>
              ) : (
                mine.data!.teams.map((team) => (
                  <button
                    key={team.id}
                    type="button"
                    onClick={() => setOpenTeam(team.id)}
                    className="flex w-full items-center justify-between rounded-xl border border-slate-200 px-3 py-2 text-left hover:bg-slate-50"
                  >
                    <span>
                      <span className="block text-sm font-semibold">{team.name}</span>
                      <span className="text-xs text-slate-500">
                        {team.sport_name} · {team.member_count} members
                      </span>
                    </span>
                    <span className="chip bg-slate-100 text-slate-700">{team.my_role ? team.my_role.toLowerCase() : 'member'}</span>
                  </button>
                ))
              )}
            </div>
          </Card>

          <Card>
            <h2 className="text-lg font-bold">Invitations</h2>
            <div className="mt-3 space-y-2">
              {(mine.data?.invites ?? []).length === 0 ? (
                <p className="text-sm text-slate-500">No invitation right now.</p>
              ) : (
                mine.data!.invites.map((invite) => (
                  <div key={invite.id} className="rounded-xl border border-slate-200 p-3">
                    <p className="text-sm font-semibold">{invite.team_name}</p>
                    <p className="text-xs text-slate-500">
                      {invite.sport_name} · sent {dateLabel(invite.created_at)}
                    </p>
                    <div className="mt-2 flex gap-2">
                      <button
                        type="button"
                        className="btn-primary px-3 py-1.5 text-xs"
                        onClick={async () => {
                          await apiPost(`/teams/invites/${invite.id}/respond`, { accept: true });
                          setMessage('Invitation accepted.');
                          refresh();
                        }}
                      >
                        Accept
                      </button>
                      <button
                        type="button"
                        className="btn-ghost px-3 py-1.5 text-xs"
                        onClick={async () => {
                          await apiPost(`/teams/invites/${invite.id}/respond`, { accept: false });
                          refresh();
                        }}
                      >
                        Decline
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </Card>
        </div>

        <Card>
          <div className="flex flex-wrap items-end gap-2">
            <Field label="Search teams">
              <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Team name or city" />
            </Field>
            <Field label="Sport">
              <Select value={sportFilter} onChange={(event) => setSportFilter(event.target.value)}>
                <option value="">Any sport</option>
                {(sports.data?.sports ?? []).map((sport) => (
                  <option key={sport.id} value={sport.id}>
                    {sport.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          <div className="mt-4 space-y-2">
            {teams.isLoading ? <Loading rows={3} /> : null}
            {(teams.data?.teams ?? []).map((team) => (
              <div key={team.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-3">
                <div>
                  <p className="text-sm font-semibold">{team.name}</p>
                  <p className="text-xs text-slate-500">
                    {team.sport_name} · {team.city ?? 'City not set'} · {team.member_count} members
                  </p>
                </div>
                <div className="flex gap-2">
                  <button type="button" className="btn-ghost px-3 py-1.5 text-xs" onClick={() => setOpenTeam(team.id)}>
                    View
                  </button>
                  {team.my_role ? (
                    <StatusBadge status={team.my_role} />
                  ) : (
                    <button type="button" className="btn-primary px-3 py-1.5 text-xs" onClick={() => join.mutate(team.id)}>
                      Join
                    </button>
                  )}
                </div>
              </div>
            ))}
            {!teams.isLoading && (teams.data?.teams ?? []).length === 0 ? <Empty title="No team found" hint="Create one and invite your friends." /> : null}
          </div>
        </Card>
      </div>

      <Modal open={Boolean(openTeam)} title={detail.data?.team.name ?? 'Team'} onClose={() => setOpenTeam(null)}>
        {detail.isLoading ? <Loading rows={3} /> : null}
        {detail.data ? (
          <div className="space-y-4">
            <div>
              <p className="text-sm text-slate-600">
                {detail.data.team.sport?.name} · {detail.data.team.city ?? 'City not set'}
              </p>
              <p className="text-xs text-slate-500">
                Captain: {detail.data.team.captainName ?? 'Not set'}
                {detail.data.team.ranking ? ` · ${detail.data.team.ranking.points} pts · rank #${detail.data.team.ranking.rankPosition}` : ' · no verified match yet'}
              </p>
            </div>

            <div className="space-y-1">
              {detail.data.team.members.map((member) => (
                <div key={member.id} className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2">
                  <div>
                    <p className="text-sm font-medium">{member.fullName}</p>
                    <p className="text-xs text-slate-500">
                      {member.playerId} · {member.skillLevel?.toLowerCase() ?? 'unrated'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge status={member.role} />
                    {detail.data!.team.viewer.isCaptain && member.role !== 'CAPTAIN' ? (
                      <button
                        type="button"
                        className="text-xs font-semibold text-pitch-700"
                        onClick={() => makeCaptain.mutate({ teamId: detail.data!.team.id, playerId: member.id })}
                      >
                        Make captain
                      </button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>

            {detail.data.team.viewer.isCaptain ? (
              <form
                className="flex gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  const input = (event.currentTarget.elements.namedItem('playerId') as HTMLInputElement).value;
                  if (input) invite.mutate({ teamId: detail.data!.team.id, playerId: input });
                }}
              >
                <Input name="playerId" placeholder="Invite by user ID (AXP...)" />
                <button type="submit" className="btn-primary px-3">
                  Invite
                </button>
              </form>
            ) : null}

            {detail.data.team.viewer.isMember ? (
              <button type="button" className="btn-ghost w-full text-rose-600" onClick={() => leave.mutate(detail.data!.team.id)}>
                Leave team
              </button>
            ) : (
              <button type="button" className="btn-primary w-full" onClick={() => join.mutate(detail.data!.team.id)}>
                Join this team
              </button>
            )}
          </div>
        ) : null}
      </Modal>

      <Modal open={createOpen} title="Create a team" onClose={() => setCreateOpen(false)}>
        <div className="space-y-4">
          <Field label="Team name">
            <Input value={newTeam.name} onChange={(event) => setNewTeam({ ...newTeam, name: event.target.value })} />
          </Field>
          <Field label="Sport">
            <Select value={newTeam.sportId} onChange={(event) => setNewTeam({ ...newTeam, sportId: event.target.value })}>
              <option value="">Choose a sport</option>
              {(sports.data?.sports ?? []).map((sport) => (
                <option key={sport.id} value={sport.id}>
                  {sport.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="City">
            <Input value={newTeam.city} onChange={(event) => setNewTeam({ ...newTeam, city: event.target.value })} />
          </Field>
          <Field label="About the team">
            <Textarea value={newTeam.description} onChange={(event) => setNewTeam({ ...newTeam, description: event.target.value })} />
          </Field>
          <button type="button" className="btn-primary w-full" disabled={create.isPending || newTeam.name.length < 3 || !newTeam.sportId} onClick={() => create.mutate()}>
            {create.isPending ? 'Creating...' : 'Create team'}
          </button>
        </div>
      </Modal>
    </div>
  );
}
