import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { apiGet } from '../../lib/api';
import { dateTimeLabel } from '../../lib/format';
import { Card, Empty, ErrorNote, Loading, PageHeader, StatusBadge, Tabs } from '../../components/ui';

interface MatchRow {
  id: string;
  title: string;
  scheduled_at: string;
  status: string;
  assignment_status: string;
  sport_name: string;
  facility_name: string | null;
  report_status: string | null;
  type: string;
}

export function FacultyMatches({ mode = 'all' }: { mode?: 'all' | 'schedule' | 'reports' }) {
  const [filter, setFilter] = useState<'all' | 'open' | 'done'>('all');
  const matches = useQuery({ queryKey: ['faculty-matches'], queryFn: () => apiGet<{ matches: MatchRow[] }>('/faculty/matches') });

  const titles = {
    all: ['Assigned matches', 'Every match the platform assigned to you. Tap one to supervise it.'],
    schedule: ['Match schedule', 'Your matches in time order. Confirm supervision before the match.'],
    reports: ['Match reports', 'A match needs a report until the official result is submitted.'],
  } as const;
  const [title, subtitle] = titles[mode];

  let list = matches.data?.matches ?? [];
  if (mode === 'reports') list = list.filter((match) => !match.report_status && match.status !== 'CANCELLED');
  if (mode === 'schedule') list = [...list].sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at));
  if (filter === 'open') list = list.filter((match) => ['SCHEDULED', 'IN_PROGRESS', 'COMPLETED'].includes(match.status));
  if (filter === 'done') list = list.filter((match) => match.status === 'VERIFIED');

  return (
    <div className="space-y-6">
      <PageHeader title={title} subtitle={subtitle} />

      {mode === 'all' ? (
        <Tabs
          tabs={[
            { id: 'all', label: 'All' },
            { id: 'open', label: 'Open' },
            { id: 'done', label: 'Verified' },
          ]}
          active={filter}
          onChange={(value) => setFilter(value)}
        />
      ) : null}

      {matches.isLoading ? <Loading rows={4} /> : null}
      {matches.isError ? <ErrorNote message={(matches.error as Error).message} onRetry={() => void matches.refetch()} /> : null}
      {!matches.isLoading && list.length === 0 ? <Empty title="No match in this list" hint="A match appears when two players or teams accept a challenge." /> : null}

      <div className="space-y-2">
        {list.map((match) => (
          <Card key={match.id} className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold">{match.title}</h2>
                <StatusBadge status={match.status} />
                <span className="chip bg-slate-100 text-slate-600">{match.assignment_status.toLowerCase()}</span>
              </div>
              <p className="text-xs text-slate-500">
                {dateTimeLabel(match.scheduled_at)} · {match.sport_name} · {match.facility_name ?? 'Venue to be confirmed'}
              </p>
              <p className="text-xs text-slate-500">Report: {match.report_status ? match.report_status.toLowerCase() : 'not submitted'}</p>
            </div>
            <Link to={`/faculty/matches/${match.id}`} className="btn-primary px-3 py-1.5 text-xs">
              Open match
            </Link>
          </Card>
        ))}
      </div>
    </div>
  );
}
