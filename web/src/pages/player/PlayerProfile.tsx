import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiGet, apiPatch, apiPut } from '../../lib/api';
import { dateLabel, statusStyle, titleCase } from '../../lib/format';
import { Avatar, Card, ErrorNote, Field, Input, Loading, PageHeader, Select, Stat, StatusBadge, Textarea } from '../../components/ui';

interface Profile {
  id: string;
  playerId: string;
  fullName: string;
  email: string | null;
  mobile: string | null;
  dateOfBirth: string | null;
  avatarUrl: string | null;
  city: string | null;
  area: string | null;
  bio: string | null;
  playingPosition: string | null;
  skillLevel: string;
  achievements: string[];
  stats: { wins: number; losses: number; draws: number; matchesPlayed: number };
  settings: { privacyShowContact: boolean; notifyEmail: boolean; notifyPush: boolean };
  sports: Array<{ id: string; name: string; category: string; skill_level: string }>;
  teams: Array<{ id: string; name: string; role: string; sport_name: string }>;
  rankings: Array<{ sport_name: string; points: number; rank_position: number; wins: number; losses: number }>;
  matches: Array<{ id: string; title: string; scheduled_at: string; status: string; result_summary: string | null }>;
}

export function PlayerProfile() {
  const queryClient = useQueryClient();
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const profile = useQuery({ queryKey: ['player-profile'], queryFn: () => apiGet<{ profile: Profile }>('/players/me') });
  const sports = useQuery({ queryKey: ['sports'], queryFn: () => apiGet<{ sports: Array<{ id: string; name: string; category: string }> }>('/sports') });

  const [form, setForm] = useState({
    fullName: '',
    dateOfBirth: '',
    avatarUrl: '',
    city: '',
    area: '',
    bio: '',
    playingPosition: '',
    skillLevel: 'BEGINNER',
    achievements: '',
    privacyShowContact: false,
  });
  const [selectedSports, setSelectedSports] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!profile.data) return;
    const data = profile.data.profile;
    setForm({
      fullName: data.fullName,
      dateOfBirth: data.dateOfBirth ?? '',
      avatarUrl: data.avatarUrl ?? '',
      city: data.city ?? '',
      area: data.area ?? '',
      bio: data.bio ?? '',
      playingPosition: data.playingPosition ?? '',
      skillLevel: data.skillLevel,
      achievements: data.achievements.join(', '),
      privacyShowContact: data.settings?.privacyShowContact ?? false,
    });
    setSelectedSports(Object.fromEntries(data.sports.map((sport) => [sport.id, sport.skill_level])));
  }, [profile.data]);

  const save = useMutation({
    mutationFn: () =>
      apiPatch('/players/me', {
        fullName: form.fullName,
        dateOfBirth: form.dateOfBirth || undefined,
        avatarUrl: form.avatarUrl || null,
        city: form.city || null,
        area: form.area || null,
        bio: form.bio || null,
        playingPosition: form.playingPosition || null,
        skillLevel: form.skillLevel,
        achievements: form.achievements
          ? form.achievements.split(',').map((item) => item.trim()).filter(Boolean).slice(0, 20)
          : [],
        privacyShowContact: form.privacyShowContact,
      }),
    onSuccess: () => {
      setMessage('Profile saved.');
      setError('');
      void queryClient.invalidateQueries({ queryKey: ['player-profile'] });
      void queryClient.invalidateQueries({ queryKey: ['player-home'] });
    },
    onError: (caught) => {
      setMessage('');
      setError(caught instanceof Error ? caught.message : 'Could not save the profile.');
    },
  });

  const saveSports = useMutation({
    mutationFn: () =>
      apiPut('/players/me/sports', {
        sports: Object.entries(selectedSports).map(([sportId, skillLevel]) => ({ sportId, skillLevel })),
      }),
    onSuccess: () => {
      setMessage('Sports saved.');
      void queryClient.invalidateQueries({ queryKey: ['player-profile'] });
      void queryClient.invalidateQueries({ queryKey: ['player-home'] });
    },
    onError: (caught) => setError(caught instanceof Error ? caught.message : 'Could not save sports.'),
  });

  if (profile.isLoading) return <Loading rows={4} />;
  if (profile.isError) return <ErrorNote message={(profile.error as Error).message} onRetry={() => void profile.refetch()} />;
  const data = profile.data!.profile;

  return (
    <div className="space-y-6">
      <PageHeader title="My profile" subtitle={`Player ID ${data.playerId}. This ID is how other players find you.`} />

      {message ? <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{message}</div> : null}
      {error ? <ErrorNote message={error} /> : null}

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Matches" value={data.stats.matchesPlayed} />
        <Stat label="Wins" value={data.stats.wins} tone="good" />
        <Stat label="Losses" value={data.stats.losses} tone="warn" />
        <Stat label="Draws" value={data.stats.draws} />
      </section>

      <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
        <Card>
          <div className="mb-4 flex items-center gap-4">
            <Avatar name={data.fullName} url={data.avatarUrl} size={64} />
            <div>
              <h2 className="text-lg font-bold">{data.fullName}</h2>
              <p className="text-sm text-slate-500">
                {data.playerId} · {titleCase(data.skillLevel)}
              </p>
              <p className="text-xs text-slate-500">{[data.city, data.area].filter(Boolean).join(', ') || 'Add your area'}</p>
            </div>
          </div>

          <div className="space-y-4">
            <Field label="Full name">
              <Input value={form.fullName} onChange={(event) => setForm({ ...form, fullName: event.target.value })} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Date of birth">
                <Input type="date" value={form.dateOfBirth} onChange={(event) => setForm({ ...form, dateOfBirth: event.target.value })} />
              </Field>
              <Field label="Skill level">
                <Select value={form.skillLevel} onChange={(event) => setForm({ ...form, skillLevel: event.target.value })}>
                  <option value="BEGINNER">Beginner</option>
                  <option value="INTERMEDIATE">Intermediate</option>
                  <option value="ADVANCED">Advanced</option>
                  <option value="PRO">Pro</option>
                </Select>
              </Field>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="City">
                <Input value={form.city} onChange={(event) => setForm({ ...form, city: event.target.value })} />
              </Field>
              <Field label="Area">
                <Input value={form.area} onChange={(event) => setForm({ ...form, area: event.target.value })} />
              </Field>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Playing position">
                <Input value={form.playingPosition} onChange={(event) => setForm({ ...form, playingPosition: event.target.value })} placeholder="Forward, wicket keeper..." />
              </Field>
              <Field label="Photo link" hint="Paste an image link. Files stay small on the free plan.">
                <Input value={form.avatarUrl} onChange={(event) => setForm({ ...form, avatarUrl: event.target.value })} placeholder="https://..." />
              </Field>
            </div>
            <Field label="About you">
              <Textarea value={form.bio} onChange={(event) => setForm({ ...form, bio: event.target.value })} maxLength={500} />
            </Field>
            <Field label="Achievements" hint="Separate items with a comma.">
              <Input value={form.achievements} onChange={(event) => setForm({ ...form, achievements: event.target.value })} placeholder="District champion 2025, Best keeper 2024" />
            </Field>
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={form.privacyShowContact}
                onChange={(event) => setForm({ ...form, privacyShowContact: event.target.checked })}
                className="h-4 w-4 rounded border-slate-300"
              />
              Show my email and mobile number on my public profile
            </label>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-primary" onClick={() => save.mutate()} disabled={save.isPending}>
                {save.isPending ? 'Saving...' : 'Save profile'}
              </button>
              <span className="self-center text-xs text-slate-500">
                {save.isPending ? 'Saving...' : save.isSuccess ? 'Saved just now' : ''}
              </span>
            </div>
          </div>
        </Card>

        <div className="space-y-6">
          <Card>
            <h2 className="text-lg font-bold">Sports and skill</h2>
            <p className="text-sm text-slate-600">Pick the sports you play. Other players use this to find you.</p>
            <div className="mt-3 space-y-2">
              {(sports.data?.sports ?? []).map((sport) => {
                const active = sport.id in selectedSports;
                return (
                  <div key={sport.id} className="flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2">
                    <input
                      type="checkbox"
                      id={`sport-${sport.id}`}
                      checked={active}
                      onChange={(event) => {
                        const next = { ...selectedSports };
                        if (event.target.checked) next[sport.id] = 'INTERMEDIATE';
                        else delete next[sport.id];
                        setSelectedSports(next);
                      }}
                      className="h-4 w-4"
                    />
                    <label htmlFor={`sport-${sport.id}`} className="flex-1 text-sm">
                      {sport.name} <span className="text-xs text-slate-400">({sport.category.toLowerCase()})</span>
                    </label>
                    {active ? (
                      <select
                        className="rounded-lg border border-slate-200 px-2 py-1 text-xs"
                        value={selectedSports[sport.id]}
                        onChange={(event) => setSelectedSports({ ...selectedSports, [sport.id]: event.target.value })}
                        aria-label={`Skill level for ${sport.name}`}
                      >
                        <option value="BEGINNER">Beginner</option>
                        <option value="INTERMEDIATE">Intermediate</option>
                        <option value="ADVANCED">Advanced</option>
                        <option value="PRO">Pro</option>
                      </select>
                    ) : null}
                  </div>
                );
              })}
            </div>
            <button type="button" className="btn-primary mt-3 w-full" onClick={() => saveSports.mutate()} disabled={saveSports.isPending}>
              {saveSports.isPending ? 'Saving...' : 'Save sports'}
            </button>
          </Card>

          <Card>
            <h2 className="text-lg font-bold">Rankings</h2>
            <div className="mt-2 space-y-2">
              {data.rankings.length === 0 ? (
                <p className="text-sm text-slate-500">No verified match yet. Rankings appear after a faculty member submits a result.</p>
              ) : (
                data.rankings.map((ranking) => (
                  <div key={ranking.sport_name} className="flex items-center justify-between rounded-xl border border-slate-200 px-3 py-2">
                    <span className="text-sm font-medium">{ranking.sport_name}</span>
                    <span className="text-sm font-bold">
                      #{ranking.rank_position} · {ranking.points} pts
                    </span>
                  </div>
                ))
              )}
            </div>
          </Card>

          <Card>
            <h2 className="text-lg font-bold">Teams</h2>
            <div className="mt-2 space-y-2">
              {data.teams.length === 0 ? (
                <p className="text-sm text-slate-500">You are not in a team yet.</p>
              ) : (
                data.teams.map((team) => (
                  <div key={team.id} className="flex items-center justify-between rounded-xl border border-slate-200 px-3 py-2">
                    <span className="text-sm">
                      {team.name} <span className="text-xs text-slate-500">({team.sport_name})</span>
                    </span>
                    <span className="chip bg-slate-100 text-slate-700">{titleCase(team.role)}</span>
                  </div>
                ))
              )}
            </div>
          </Card>
        </div>
      </div>

      <Card>
        <h2 className="text-lg font-bold">Match history</h2>
        <div className="mt-3 space-y-2">
          {data.matches.length === 0 ? (
            <p className="text-sm text-slate-500">No match yet.</p>
          ) : (
            data.matches.map((match) => (
              <div key={match.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-3">
                <div>
                  <p className="text-sm font-semibold">{match.title}</p>
                  <p className="text-xs text-slate-500">
                    {dateLabel(match.scheduled_at)} {match.result_summary ? `· ${match.result_summary}` : ''}
                  </p>
                </div>
                <span className={`chip ${statusStyle(match.status)}`}>
                  <StatusBadge status={match.status} />
                </span>
              </div>
            ))
          )}
        </div>
      </Card>
    </div>
  );
}
