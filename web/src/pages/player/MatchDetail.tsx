import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiGet, apiPost } from '../../lib/api';
import { dateTimeLabel, timeLabel } from '../../lib/format';
import { Card, ErrorNote, Loading, PageHeader, StatusBadge, Textarea } from '../../components/ui';

interface Match {
  id: string;
  title: string;
  type: string;
  status: string;
  scheduledAt: string;
  facilityName: string | null;
  resultSummary: string | null;
  sport: { name: string; category: string } | null;
  venue: { courtName: string; facilityName: string; groundName: string; type: string; city: string | null; address: string | null } | null;
  challengeId: string;
  sides: { a: string; b: string };
  faculty: { name: string; status: string } | null;
  score: { sideALabel: string; sideAScore: string; sideBLabel: string; sideBScore: string; winnerSide: string; detail: Record<string, unknown> } | null;
  report: { summary: string; incidents: string | null; status: string; submittedAt: string } | null;
  events: Array<{ id: string; minute: string | null; event_type: string; description: string | null; created_at: string }>;
  media: Array<{ id: string; type: string; url: string; caption: string | null }>;
  viewer: { isParticipant: boolean; isAssignedFaculty: boolean; isOwner: boolean };
}

export function MatchDetail() {
  const { id } = useParams();
  const queryClient = useQueryClient();
  const [error, setError] = useState('');
  const [reason, setReason] = useState('');
  const [showDispute, setShowDispute] = useState(false);

  const match = useQuery({ queryKey: ['match', id], queryFn: () => apiGet<{ match: Match }>(`/matches/${id}`) });

  const dispute = useMutation({
    mutationFn: () => apiPost(`/challenges/${match.data!.match.challengeId}/dispute`, { reason }),
    onSuccess: () => {
      setShowDispute(false);
      setReason('');
      setError('');
      void queryClient.invalidateQueries({ queryKey: ['match', id] });
    },
    onError: (caught) => setError(caught instanceof Error ? caught.message : 'Could not open a dispute.'),
  });

  if (match.isLoading) return <Loading rows={4} />;
  if (match.isError) return <ErrorNote message={(match.error as Error).message} onRetry={() => void match.refetch()} />;
  const data = match.data!.match;

  return (
    <div className="space-y-6">
      <PageHeader
        title={data.title}
        subtitle={`${data.sport?.name ?? 'Sport'} · ${data.type.toLowerCase()} match`}
        actions={<Link to="/player/matches" className="btn-ghost">Back to matches</Link>}
      />

      {error ? <ErrorNote message={error} /> : null}

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-bold">Match details</h2>
            <StatusBadge status={data.status} />
          </div>
          <dl className="mt-4 grid gap-3 sm:grid-cols-2">
            <div>
              <dt className="text-xs font-semibold uppercase text-slate-500">When</dt>
              <dd className="text-sm">{dateTimeLabel(data.scheduledAt)}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase text-slate-500">Venue</dt>
              <dd className="text-sm">
                {data.venue ? `${data.venue.groundName} · ${data.venue.courtName} (${data.venue.type.toLowerCase()})` : data.facilityName ?? 'To be confirmed'}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase text-slate-500">Players</dt>
              <dd className="text-sm">
                {data.sides.a} vs {data.sides.b}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase text-slate-500">Faculty</dt>
              <dd className="text-sm">
                {data.faculty ? `${data.faculty.name} (${data.faculty.status.toLowerCase()})` : 'Not assigned yet'}
              </dd>
            </div>
          </dl>

          {data.score ? (
            <div className="mt-5 rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">Official result</p>
              <p className="mt-1 text-2xl font-black text-emerald-900">
                {data.score.sideALabel} {data.score.sideAScore} - {data.score.sideBScore} {data.score.sideBLabel}
              </p>
              <p className="text-xs text-emerald-800">
                Winner: {data.score.winnerSide === 'A' ? data.score.sideALabel : data.score.winnerSide === 'B' ? data.score.sideBLabel : 'Draw'}
              </p>
            </div>
          ) : (
            <p className="mt-5 rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-600">No official score yet. The faculty member records it at the venue.</p>
          )}

          {data.report ? (
            <div className="mt-4 rounded-xl border border-slate-200 p-3">
              <p className="text-sm font-semibold">Faculty report</p>
              <p className="mt-1 whitespace-pre-wrap text-sm text-slate-700">{data.report.summary}</p>
              {data.report.incidents ? <p className="mt-2 text-xs text-amber-800">Incident: {data.report.incidents}</p> : null}
              <p className="mt-2 text-xs text-slate-500">Status: {data.report.status.toLowerCase()}</p>
            </div>
          ) : null}

          {data.events.length ? (
            <div className="mt-4">
              <p className="text-sm font-semibold">Events</p>
              <ul className="mt-2 space-y-1 text-sm text-slate-600">
                {data.events.map((event) => (
                  <li key={event.id}>
                    {event.minute ? `${event.minute}' ` : ''}
                    <strong>{event.event_type}</strong>
                    {event.description ? ` - ${event.description}` : ''}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </Card>

        <div className="space-y-4">
          <Card>
            <h2 className="text-lg font-bold">Photos and videos</h2>
            <div className="mt-3 space-y-2">
              {data.media.length === 0 ? (
                <p className="text-sm text-slate-500">No media uploaded.</p>
              ) : (
                data.media.map((item) =>
                  item.type === 'IMAGE' ? (
                    <img key={item.id} src={item.url} alt={item.caption ?? 'Match photo'} className="w-full rounded-xl object-cover" />
                  ) : (
                    <video key={item.id} src={item.url} controls className="w-full rounded-xl" />
                  ),
                )
              )}
            </div>
          </Card>

          <Card>
            <h2 className="text-lg font-bold">Dispute</h2>
            <p className="mt-1 text-sm text-slate-600">If the result is wrong, open a dispute. An administrator reviews it and keeps the original record.</p>
            {['VERIFIED', 'COMPLETED'].includes(data.status) && data.viewer.isParticipant ? (
              showDispute ? (
                <div className="mt-3 space-y-2">
                  <Textarea value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Explain what was wrong (10 characters or more)." />
                  <div className="flex gap-2">
                    <button type="button" className="btn-ghost flex-1" onClick={() => setShowDispute(false)}>
                      Cancel
                    </button>
                    <button type="button" className="btn-danger flex-1" disabled={reason.length < 10 || dispute.isPending} onClick={() => dispute.mutate()}>
                      {dispute.isPending ? 'Sending...' : 'Send dispute'}
                    </button>
                  </div>
                </div>
              ) : (
                <button type="button" className="btn-ghost mt-3 w-full" onClick={() => setShowDispute(true)}>
                  Open a dispute
                </button>
              )
            ) : (
              <p className="mt-2 text-xs text-slate-500">A dispute is possible after the result is verified.</p>
            )}
          </Card>

          <Card>
            <h2 className="text-lg font-bold">Scheduled time</h2>
            <p className="mt-1 text-sm text-slate-600">{dateTimeLabel(data.scheduledAt)}</p>
            <p className="text-xs text-slate-500">Match reminders arrive as notifications.</p>
            {data.venue ? <p className="mt-2 text-xs text-slate-500">{data.venue.address ?? data.venue.city}</p> : null}
            {data.report?.submittedAt ? <p className="mt-2 text-xs text-slate-400">Report submitted at {timeLabel(data.report.submittedAt.slice(11, 16))}</p> : null}
          </Card>
        </div>
      </div>
    </div>
  );
}
