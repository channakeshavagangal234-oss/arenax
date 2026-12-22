import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiGet, apiPost } from '../../lib/api';
import { Avatar, Card, Empty, ErrorNote, Input, Loading, PageHeader, Select } from '../../components/ui';

export function PlayerFriends() {
  const queryClient = useQueryClient();
  const [query, setQuery] = useState('');
  const [sport, setSport] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const friends = useQuery({
    queryKey: ['friends'],
    queryFn: () =>
      apiGet<{
        friends: Array<{ id: string; full_name: string; player_id: string; avatar_url: string | null; city: string | null }>;
        incoming: Array<{ id: string; user_id: string; full_name: string; player_id: string }>;
        outgoing: Array<{ id: string; full_name: string }>;
      }>('/friends'),
  });
  const sports = useQuery({ queryKey: ['sports'], queryFn: () => apiGet<{ sports: Array<{ id: string; name: string }> }>('/sports') });
  const search = useQuery({
    queryKey: ['player-search', query, sport],
    queryFn: () =>
      apiGet<{ players: Array<{ id: string; fullName: string; playerId: string; city: string | null; skillLevel: string; sports: string[]; avatarUrl: string | null }> }>(
        `/players/search?q=${encodeURIComponent(query)}&sport=${sport}`,
      ),
  });

  const request = useMutation({
    mutationFn: (toUserId: string) => apiPost('/friends/requests', { toUserId }),
    onSuccess: () => {
      setMessage('Friend request sent.');
      setError('');
      void queryClient.invalidateQueries({ queryKey: ['friends'] });
    },
    onError: (caught) => setError(caught instanceof Error ? caught.message : 'Could not send the request.'),
  });

  const respond = useMutation({
    mutationFn: ({ requestId, accept }: { requestId: string; accept: boolean }) => apiPost(`/friends/requests/${requestId}/respond`, { accept }),
    onSuccess: () => {
      setMessage('Request answered.');
      void queryClient.invalidateQueries({ queryKey: ['friends'] });
    },
    onError: (caught) => setError(caught instanceof Error ? caught.message : 'Could not answer the request.'),
  });

  return (
    <div className="space-y-6">
      <PageHeader title="Find friends" subtitle="Search by name or player ID, send a friend request, or challenge the player directly." />

      {error ? <ErrorNote message={error} /> : null}
      {message ? <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{message}</div> : null}

      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <Card>
          <div className="flex flex-wrap gap-2">
            <div className="min-w-[200px] flex-1">
              <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Name or player ID (AXP-...)" />
            </div>
            <div className="w-40">
              <Select value={sport} onChange={(event) => setSport(event.target.value)} aria-label="Sport filter">
                <option value="">Any sport</option>
                {(sports.data?.sports ?? []).map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <div className="mt-4 space-y-2">
            {search.isLoading ? <Loading rows={3} /> : null}
            {(search.data?.players ?? []).map((player) => (
              <div key={player.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-3">
                <div className="flex items-center gap-3">
                  <Avatar name={player.fullName} url={player.avatarUrl} size={36} />
                  <div>
                    <p className="text-sm font-semibold">{player.fullName}</p>
                    <p className="text-xs text-slate-500">
                      {player.playerId} · {player.skillLevel.toLowerCase()} · {player.sports.join(', ') || 'no sport yet'}
                    </p>
                  </div>
                </div>
                <div className="flex gap-2">
                  <button type="button" className="btn-ghost px-3 py-1.5 text-xs" disabled={request.isPending} onClick={() => request.mutate(player.id)}>
                    Add friend
                  </button>
                  <Link to={`/player/challenges?opponent=${player.id}`} className="btn-primary px-3 py-1.5 text-xs">
                    Challenge
                  </Link>
                </div>
              </div>
            ))}
            {!search.isLoading && (search.data?.players ?? []).length === 0 ? <Empty title="No player matches" hint="Try another name, or clear the sport filter." /> : null}
          </div>
        </Card>

        <div className="space-y-6">
          <Card>
            <h2 className="text-lg font-bold">Friend requests</h2>
            <div className="mt-3 space-y-2">
              {(friends.data?.incoming ?? []).length === 0 ? (
                <p className="text-sm text-slate-500">No incoming request.</p>
              ) : (
                friends.data!.incoming.map((item) => (
                  <div key={item.id} className="rounded-xl border border-slate-200 p-3">
                    <p className="text-sm font-semibold">{item.full_name}</p>
                    <p className="text-xs text-slate-500">{item.player_id}</p>
                    <div className="mt-2 flex gap-2">
                      <button type="button" className="btn-primary px-3 py-1.5 text-xs" onClick={() => respond.mutate({ requestId: item.id, accept: true })}>
                        Accept
                      </button>
                      <button type="button" className="btn-ghost px-3 py-1.5 text-xs" onClick={() => respond.mutate({ requestId: item.id, accept: false })}>
                        Decline
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </Card>

          <Card>
            <h2 className="text-lg font-bold">My friends</h2>
            <div className="mt-3 space-y-2">
              {(friends.data?.friends ?? []).length === 0 ? (
                <p className="text-sm text-slate-500">No friend yet. Send a request from the search list.</p>
              ) : (
                friends.data!.friends.map((friend) => (
                  <div key={friend.id} className="flex items-center gap-3 rounded-xl border border-slate-200 p-2.5">
                    <Avatar name={friend.full_name} url={friend.avatar_url} size={32} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{friend.full_name}</p>
                      <p className="text-xs text-slate-500">{friend.player_id}</p>
                    </div>
                    <Link to="/player/challenges" className="text-xs font-semibold text-pitch-700">
                      Challenge
                    </Link>
                  </div>
                ))
              )}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
