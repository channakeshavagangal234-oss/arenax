import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, apiGet, apiPost } from '../../lib/api';
import { dateTimeLabel } from '../../lib/format';
import { Card, ErrorNote, Field, Input, Loading, PageHeader, Select, StatusBadge, Textarea } from '../../components/ui';

interface Match {
  id: string;
  title: string;
  status: string;
  type: string;
  scheduledAt: string;
  facilityName: string | null;
  sport: { name: string; category: string; scoring_notes: string | null } | null;
  court: { courtName?: string; name?: string; facilityName: string; groundName: string; city: string | null; address: string | null } | null;
  sides: { sideA: { label: string; players: Array<{ id: string; full_name: string; role: string }> }; sideB: { label: string; players: Array<{ id: string; full_name: string; role: string }> } };
  assignment: { status: string } | null;
  score: { sideALabel: string; sideAScore: string; sideBLabel: string; sideBScore: string; winnerSide: string; recordedAt: string } | null;
  report: { summary: string; incidents: string | null; status: string; submittedAt: string } | null;
  events: Array<{ id: string; minute: string | null; event_type: string; description: string | null }>;
  media: Array<{ id: string; type: string; url: string; caption: string | null }>;
}

export function FacultyMatchDetail() {
  const { id } = useParams();
  const queryClient = useQueryClient();
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [scoreForm, setScoreForm] = useState({ sideAScore: '', sideBScore: '', winnerSide: 'A' });
  const [eventForm, setEventForm] = useState({ minute: '', eventType: '', description: '' });
  const [reportForm, setReportForm] = useState({ summary: '', incidents: '' });
  const [uploading, setUploading] = useState(false);

  const match = useQuery({ queryKey: ['faculty-match', id], queryFn: () => apiGet<{ match: Match }>(`/faculty/matches/${id}`) });

  function refresh() {
    void queryClient.invalidateQueries({ queryKey: ['faculty-match', id] });
    void queryClient.invalidateQueries({ queryKey: ['faculty-matches'] });
    void queryClient.invalidateQueries({ queryKey: ['faculty-home'] });
  }

  const action = useMutation({
    mutationFn: (path: 'confirm' | 'start') => apiPost(`/faculty/matches/${id}/${path}`),
    onSuccess: () => {
      setError('');
      setMessage('Match updated.');
      refresh();
    },
    onError: (caught) => setError(caught instanceof Error ? caught.message : 'Action failed.'),
  });

  const saveScore = useMutation({
    mutationFn: () =>
      apiPost(`/faculty/matches/${id}/score`, {
        sideALabel: match.data!.match.sides.sideA.label,
        sideAScore: scoreForm.sideAScore,
        sideBLabel: match.data!.match.sides.sideB.label,
        sideBScore: scoreForm.sideBScore,
        winnerSide: scoreForm.winnerSide,
      }),
    onSuccess: () => {
      setMessage('Score saved.');
      setError('');
      refresh();
    },
    onError: (caught) => setError(caught instanceof Error ? caught.message : 'Could not save the score.'),
  });

  const saveEvent = useMutation({
    mutationFn: () => apiPost(`/faculty/matches/${id}/events`, eventForm),
    onSuccess: () => {
      setEventForm({ minute: '', eventType: '', description: '' });
      setMessage('Event added.');
      refresh();
    },
    onError: (caught) => setError(caught instanceof Error ? caught.message : 'Could not add the event.'),
  });

  const submit = useMutation({
    mutationFn: () => apiPost(`/faculty/matches/${id}/report`, { summary: reportForm.summary, incidents: reportForm.incidents || undefined }),
    onSuccess: () => {
      setMessage('Official result submitted. Rankings and statistics updated.');
      setError('');
      refresh();
    },
    onError: (caught) => setError(caught instanceof Error ? caught.message : 'Could not submit the report.'),
  });

  async function upload(file: File) {
    setUploading(true);
    setError('');
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Could not read the file.'));
        reader.readAsDataURL(file);
      });
      const uploaded = await api<{ url: string; type: 'IMAGE' | 'VIDEO' }>('/support/uploads', { method: 'POST', body: { fileName: file.name, dataUrl } });
      await apiPost(`/faculty/matches/${id}/media`, { type: uploaded.type, url: uploaded.url, caption: file.name });
      setMessage('Media attached.');
      refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Upload failed.');
    } finally {
      setUploading(false);
    }
  }

  if (match.isLoading) return <Loading rows={4} />;
  if (match.isError) return <ErrorNote message={(match.error as Error).message} onRetry={() => void match.refetch()} />;
  const data = match.data!.match;
  const verified = data.status === 'VERIFIED';

  return (
    <div className="space-y-6">
      <PageHeader
        title={data.title}
        subtitle={`${data.sport?.name ?? ''} · ${dateTimeLabel(data.scheduledAt)}`}
        actions={
          <Link to="/faculty/matches" className="btn-ghost">
            All matches
          </Link>
        }
      />

      {error ? <ErrorNote message={error} /> : null}
      {message ? <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{message}</div> : null}

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-bold">Supervision</h2>
            <div className="flex gap-2">
              <StatusBadge status={data.status} />
              {data.assignment ? <StatusBadge status={data.assignment.status} /> : null}
            </div>
          </div>

          <dl className="mt-4 grid gap-3 sm:grid-cols-2">
            <div>
              <dt className="text-xs font-semibold uppercase text-slate-500">Venue</dt>
              <dd className="text-sm">
                {data.court ? `${data.court.groundName} · ${data.court.facilityName}` : data.facilityName ?? 'To be confirmed'}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase text-slate-500">Sport rules</dt>
              <dd className="text-sm text-slate-600">{data.sport?.scoring_notes ?? 'Standard rules apply.'}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase text-slate-500">Side A</dt>
              <dd className="text-sm">
                {data.sides.sideA.label}
                {data.sides.sideA.players.length ? ` (${data.sides.sideA.players.length} players)` : ''}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase text-slate-500">Side B</dt>
              <dd className="text-sm">
                {data.sides.sideB.label}
                {data.sides.sideB.players.length ? ` (${data.sides.sideB.players.length} players)` : ''}
              </dd>
            </div>
          </dl>

          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" className="btn-ghost" disabled={action.isPending || data.assignment?.status === 'CONFIRMED'} onClick={() => action.mutate('confirm')}>
              Confirm supervision
            </button>
            <button
              type="button"
              className="btn-primary"
              disabled={action.isPending || ['IN_PROGRESS', 'COMPLETED', 'VERIFIED'].includes(data.status)}
              onClick={() => action.mutate('start')}
            >
              Start supervision
            </button>
          </div>

          <div className="mt-6 rounded-2xl border border-slate-200 p-4">
            <h3 className="text-sm font-bold">Record the score</h3>
            <div className="mt-3 grid gap-3 sm:grid-cols-4">
              <Field label={data.sides.sideA.label}>
                <Input value={scoreForm.sideAScore} onChange={(event) => setScoreForm({ ...scoreForm, sideAScore: event.target.value })} disabled={verified} />
              </Field>
              <Field label={data.sides.sideB.label}>
                <Input value={scoreForm.sideBScore} onChange={(event) => setScoreForm({ ...scoreForm, sideBScore: event.target.value })} disabled={verified} />
              </Field>
              <Field label="Winner">
                <Select value={scoreForm.winnerSide} onChange={(event) => setScoreForm({ ...scoreForm, winnerSide: event.target.value })} disabled={verified}>
                  <option value="A">{data.sides.sideA.label}</option>
                  <option value="B">{data.sides.sideB.label}</option>
                  <option value="DRAW">Draw</option>
                </Select>
              </Field>
              <div className="flex items-end">
                <button
                  type="button"
                  className="btn-primary w-full"
                  disabled={verified || saveScore.isPending || !scoreForm.sideAScore || !scoreForm.sideBScore}
                  onClick={() => saveScore.mutate()}
                >
                  Save score
                </button>
              </div>
            </div>
            {data.score ? (
              <p className="mt-3 rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
                Current: {data.score.sideALabel} {data.score.sideAScore} - {data.score.sideBScore} {data.score.sideBLabel}
              </p>
            ) : null}
          </div>

          <div className="mt-4 rounded-2xl border border-slate-200 p-4">
            <h3 className="text-sm font-bold">Add an event</h3>
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              <Field label="Minute or over">
                <Input value={eventForm.minute} onChange={(event) => setEventForm({ ...eventForm, minute: event.target.value })} placeholder="42" />
              </Field>
              <Field label="Type">
                <Input value={eventForm.eventType} onChange={(event) => setEventForm({ ...eventForm, eventType: event.target.value })} placeholder="Goal, wicket, foul" />
              </Field>
              <Field label="Note">
                <Input value={eventForm.description} onChange={(event) => setEventForm({ ...eventForm, description: event.target.value })} />
              </Field>
            </div>
            <button type="button" className="btn-ghost mt-3" disabled={!eventForm.eventType || saveEvent.isPending} onClick={() => saveEvent.mutate()}>
              Add event
            </button>
            {data.events.length ? (
              <ul className="mt-3 space-y-1 text-sm text-slate-600">
                {data.events.map((event) => (
                  <li key={event.id}>
                    {event.minute ? `${event.minute}' ` : ''}
                    <strong>{event.event_type}</strong>
                    {event.description ? ` - ${event.description}` : ''}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </Card>

        <div className="space-y-4">
          <Card>
            <h2 className="text-lg font-bold">Official result</h2>
            {verified ? (
              <p className="mt-2 text-sm text-emerald-800">This result is verified. Only an administrator can change it through a dispute.</p>
            ) : (
              <div className="mt-3 space-y-3">
                <Field label="Match summary" hint="At least 20 characters. Write what happened and any incident.">
                  <Textarea value={reportForm.summary} onChange={(event) => setReportForm({ ...reportForm, summary: event.target.value })} maxLength={2000} />
                </Field>
                <Field label="Incidents">
                  <Input value={reportForm.incidents} onChange={(event) => setReportForm({ ...reportForm, incidents: event.target.value })} />
                </Field>
                <button
                  type="button"
                  className="btn-primary w-full"
                  disabled={submit.isPending || reportForm.summary.length < 20 || !data.score}
                  onClick={() => submit.mutate()}
                >
                  {submit.isPending ? 'Submitting...' : 'Submit official result'}
                </button>
                {!data.score ? <p className="text-xs text-amber-700">Record the score first.</p> : null}
                <p className="text-xs text-slate-500">You are the only person who can submit this result. Rankings update at once.</p>
              </div>
            )}
            {data.report ? (
              <div className="mt-4 rounded-xl border border-slate-200 p-3">
                <p className="text-xs font-semibold uppercase text-slate-500">Report ({data.report.status.toLowerCase()})</p>
                <p className="mt-1 whitespace-pre-wrap text-sm">{data.report.summary}</p>
                {data.report.incidents ? <p className="mt-1 text-xs text-amber-800">Incident: {data.report.incidents}</p> : null}
              </div>
            ) : null}
          </Card>

          <Card>
            <h2 className="text-lg font-bold">Photos and videos</h2>
            <p className="mt-1 text-xs text-slate-500">Keep files under 2 MB. Photos help if a player disputes the result.</p>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,video/mp4,video/webm"
              className="mt-3 block w-full text-xs"
              disabled={uploading || verified}
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void upload(file);
              }}
            />
            {uploading ? <p className="mt-2 text-xs text-slate-500">Uploading...</p> : null}
            <div className="mt-3 space-y-2">
              {data.media.map((item) =>
                item.type === 'IMAGE' ? (
                  <img key={item.id} src={item.url} alt={item.caption ?? 'Match photo'} className="w-full rounded-xl" />
                ) : (
                  <video key={item.id} src={item.url} controls className="w-full rounded-xl" />
                ),
              )}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
