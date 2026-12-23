import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { apiGet } from '../../lib/api';
import { dateTimeLabel } from '../../lib/format';
import { Card, Empty, ErrorNote, Loading, PageHeader, StatusBadge, Tabs } from '../../components/ui';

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

const TABS = [
  { id: 'UPCOMING', label: 'Upcoming' },
  { id: 'ACTIVE', label: 'Active' },
  { id: 'COMPLETED', label: 'Completed' },
  { id: 'ALL', label: 'All' },
] as const;

type TabId = (typeof TABS)[number]['id'];

function tabOf(status: string): TabId {
  if (status === 'IN_PROGRESS') return 'ACTIVE';
  if (status === 'SCHEDULED') return 'UPCOMING';
  return 'COMPLETED';
}

export function PlayerMatches() {
  const [tab, setTab] = useState<TabId>('UPCOMING');
  const matches = useQuery({ queryKey: ['player-matches'], queryFn: () => apiGet<{ matches: MatchRow[] }>('/players/me/matches') });
  const all = matches.data?.matches ?? [];
  const list = all.filter((match) => tab === 'ALL' || tabOf(match.status) === tab);

  return (
    <div className="space-y-6">
      <PageHeader title="My matches" subtitle="Only an assigned faculty member can submit the official result. Rankings change after that result." />

      <Tabs
        tabs={TABS.map((item) => ({
          ...item,
          count: item.id === 'ALL' ? all.length : all.filter((match) => tabOf(match.status) === item.id).length,
        }))}
        active={tab}
        onChange={setTab}
      />

      {matches.isLoading ? <Loading rows={3} /> : null}
      {matches.isError ? <ErrorNote message={(matches.error as Error).message} onRetry={() => void matches.refetch()} /> : null}

      {!matches.isLoading && all.length === 0 ? (
        <Empty title="No match yet" hint="Accept a challenge or send one. A match appears here when the challenge is accepted." />
      ) : null}

      {!matches.isLoading && all.length > 0 && list.length === 0 ? (
        <Empty title="No match in this list" hint="Open another tab to see your other matches." />
      ) : null}

      <Card>
        {list.length > 0 ? (
          <div className="space-y-2">
            {list.map((match) => (
              <Link key={match.id} to={`/player/matches/${match.id}`} className="block rounded-xl border border-slate-200 p-3 hover:border-pitch-300">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-semibold">{match.title}</p>
                  <StatusBadge status={match.status} />
                </div>
                <p className="text-xs text-slate-500">
                  {dateTimeLabel(match.scheduled_at)} · {match.facility_name ?? 'Venue to be confirmed'} · {match.sport_name}
                </p>
                {match.result_summary ? <p className="mt-1 text-xs font-semibold text-emerald-700">Result: {match.result_summary}</p> : null}
              </Link>
            ))}
          </div>
        ) : null}
      </Card>
    </div>
  );
}
