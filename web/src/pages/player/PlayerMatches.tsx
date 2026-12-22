import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { apiGet } from '../../lib/api';
import { dateTimeLabel } from '../../lib/format';
import { Card, Empty, ErrorNote, Loading, PageHeader, StatusBadge } from '../../components/ui';

interface MatchRow {
  id: string;
  title: string;
  scheduled_at: string;
  status: string;
  sport_name: string;
  facility_name: string | null;
  result_summary: string | null;
  type: string;
}

export function PlayerMatches() {
  const matches = useQuery({ queryKey: ['player-matches'], queryFn: () => apiGet<{ matches: MatchRow[] }>('/players/me/matches') });
  const list = matches.data?.matches ?? [];
  const live = list.filter((match) => ['SCHEDULED', 'IN_PROGRESS'].includes(match.status));
  const done = list.filter((match) => !['SCHEDULED', 'IN_PROGRESS'].includes(match.status));

  return (
    <div className="space-y-6">
      <PageHeader title="My matches" subtitle="Only an assigned faculty member can submit the official result. Rankings change after that result." />

      {matches.isLoading ? <Loading rows={3} /> : null}
      {matches.isError ? <ErrorNote message={(matches.error as Error).message} onRetry={() => void matches.refetch()} /> : null}

      {!matches.isLoading && list.length === 0 ? (
        <Empty title="No match yet" hint="Accept a challenge or send one. A match appears here when the challenge is accepted." />
      ) : null}

      {live.length ? (
        <Card>
          <h2 className="text-lg font-bold">Scheduled</h2>
          <div className="mt-3 space-y-2">
            {live.map((match) => (
              <Link key={match.id} to={`/player/matches/${match.id}`} className="block rounded-xl border border-slate-200 p-3 hover:border-pitch-300">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-semibold">{match.title}</p>
                  <StatusBadge status={match.status} />
                </div>
                <p className="text-xs text-slate-500">
                  {dateTimeLabel(match.scheduled_at)} · {match.facility_name ?? 'Venue to be confirmed'} · {match.sport_name}
                </p>
              </Link>
            ))}
          </div>
        </Card>
      ) : null}

      {done.length ? (
        <Card>
          <h2 className="text-lg font-bold">Finished</h2>
          <div className="mt-3 space-y-2">
            {done.map((match) => (
              <Link key={match.id} to={`/player/matches/${match.id}`} className="block rounded-xl border border-slate-200 p-3 hover:border-pitch-300">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-semibold">{match.title}</p>
                  <StatusBadge status={match.status} />
                </div>
                <p className="text-xs text-slate-500">
                  {dateTimeLabel(match.scheduled_at)} · {match.result_summary ?? 'No result'}
                </p>
              </Link>
            ))}
          </div>
        </Card>
      ) : null}
    </div>
  );
}
