import { useQuery } from '@tanstack/react-query';
import { apiGet } from '../../lib/api';
import { Avatar, Card, ErrorNote, Loading, PageHeader } from '../../components/ui';

interface FacultyProfile {
  fullName: string;
  facultyId: string;
  email: string | null;
  mobile: string | null;
  avatarUrl: string | null;
  sports: string[];
  bio: string | null;
  organisationName: string | null;
  verifiedAt: string | null;
}

export function FacultyProfile() {
  const profile = useQuery({ queryKey: ['faculty-profile'], queryFn: () => apiGet<{ profile: FacultyProfile }>('/faculty/profile') });

  if (profile.isLoading) return <Loading rows={3} />;
  if (profile.isError) return <ErrorNote message={(profile.error as Error).message} onRetry={() => void profile.refetch()} />;
  const data = profile.data!.profile;

  return (
    <div className="space-y-6">
      <PageHeader title="Faculty profile" subtitle="Faculty details are managed by the administrator who created the account." />
      <Card>
        <div className="flex items-center gap-4">
          <Avatar name={data.fullName} url={data.avatarUrl} size={64} />
          <div>
            <h2 className="text-xl font-bold">{data.fullName}</h2>
            <p className="text-sm text-slate-500">Faculty ID {data.facultyId}</p>
            <p className="text-xs text-slate-500">{data.organisationName ?? 'No organisation'}</p>
          </div>
        </div>
        <dl className="mt-5 grid gap-3 sm:grid-cols-2">
          <div>
            <dt className="text-xs font-semibold uppercase text-slate-500">Email</dt>
            <dd className="text-sm">{data.email ?? '-'}</dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase text-slate-500">Mobile</dt>
            <dd className="text-sm">{data.mobile ?? '-'}</dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase text-slate-500">Sports you supervise</dt>
            <dd className="text-sm">{data.sports.length ? data.sports.join(', ') : 'All sports'}</dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase text-slate-500">Verified</dt>
            <dd className="text-sm">{data.verifiedAt ? data.verifiedAt.slice(0, 10) : 'Not recorded'}</dd>
          </div>
        </dl>
        {data.bio ? <p className="mt-4 text-sm text-slate-600">{data.bio}</p> : null}
        <p className="mt-5 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600">
          To change your Faculty ID or sports, contact an administrator. Your account cannot be used to sign in without the Faculty ID.
        </p>
      </Card>
    </div>
  );
}
