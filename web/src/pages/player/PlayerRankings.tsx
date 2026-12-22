import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiGet } from '../../lib/api';
import { Card, Empty, ErrorNote, Loading, PageHeader, Select, Tabs } from '../../components/ui';

interface RankingRow {
  subject_type: 'PLAYER' | 'TEAM';
  subject_id: string;
  name: string;
  avatar_url: string | null;
  points: number;
  wins: number;
  losses: number;
  draws: number;
  matches_played: number;
  rank_position: number;
  sport_id: string;
}

export function PlayerRankings() {
  const [sport, setSport] = useState('');
  const [kind, setKind] = useState<'PLAYER' | 'TEAM'>('PLAYER');
  const sports = useQuery({ queryKey: ['sports'], queryFn: () => apiGet<{ sports: Array<{ id: string; name: string }> }>('/sports') });
  const rankings = useQuery({
    queryKey: ['rankings', sport],
    queryFn: () => apiGet<{ rankings: RankingRow[] }>(`/rankings${sport ? `?sport=${sport}` : ''}`),
  });

  const list = (rankings.data?.rankings ?? []).filter((row) => row.subject_type === kind);

  return (
    <div className="space-y-6">
      <PageHeader title="Rankings" subtitle="Only verified results change these tables. An assigned faculty member submits each result." />

      <div className="flex flex-wrap items-end gap-3">
        <Tabs
          tabs={[
            { id: 'PLAYER', label: 'Players' },
            { id: 'TEAM', label: 'Teams' },
          ]}
          active={kind}
          onChange={(value) => setKind(value)}
        />
        <div className="mb-4 min-w-[200px]">
          <Select value={sport} onChange={(event) => setSport(event.target.value)} aria-label="Sport">
            <option value="">All sports</option>
            {(sports.data?.sports ?? []).map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </Select>
        </div>
      </div>

      {rankings.isLoading ? <Loading rows={4} /> : null}
      {rankings.isError ? <ErrorNote message={(rankings.error as Error).message} onRetry={() => void rankings.refetch()} /> : null}

      <Card>
        {list.length === 0 ? (
          <Empty title="No verified ranking yet" hint="A ranking appears after the first supervised match with a submitted result." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
                  <th className="py-2 pr-3">#</th>
                  <th className="py-2 pr-3">Name</th>
                  <th className="py-2 pr-3">Sport</th>
                  <th className="py-2 pr-3">Points</th>
                  <th className="py-2 pr-3">W</th>
                  <th className="py-2 pr-3">L</th>
                  <th className="py-2">Played</th>
                </tr>
              </thead>
              <tbody>
                {list.map((row) => (
                  <tr key={`${row.subject_type}-${row.subject_id}-${row.sport_id}`} className="border-b border-slate-100 last:border-0">
                    <td className="py-2 pr-3 font-bold">{row.rank_position}</td>
                    <td className="py-2 pr-3">{row.name}</td>
                    <td className="py-2 pr-3 text-slate-600">{row.sport_id}</td>
                    <td className="py-2 pr-3 font-semibold">{row.points}</td>
                    <td className="py-2 pr-3 text-emerald-700">{row.wins}</td>
                    <td className="py-2 pr-3 text-rose-700">{row.losses}</td>
                    <td className="py-2">{row.matches_played}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
