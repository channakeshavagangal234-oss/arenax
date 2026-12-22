import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiGet, apiPost } from '../../lib/api';
import { dateTimeLabel } from '../../lib/format';
import { Card, Empty, ErrorNote, Loading, PageHeader, Tabs } from '../../components/ui';
import { useState } from 'react';

interface Notification {
  id: string;
  type: string;
  title: string;
  body: string | null;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}

export function NotificationsPage() {
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const notifications = useQuery({
    queryKey: ['notifications', filter],
    queryFn: () => apiGet<{ notifications: Notification[] }>(`/notifications${filter === 'unread' ? '?unread=1' : ''}`),
    refetchInterval: 20_000,
  });

  const markRead = useMutation({
    mutationFn: (id: string) => apiPost(`/notifications/${id}/read`),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['notifications'] }),
  });
  const markAll = useMutation({
    mutationFn: () => apiPost('/notifications/read-all'),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['notifications'] }),
  });

  const list = notifications.data?.notifications ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Notifications"
        subtitle="Booking, challenge, match, result and support updates."
        actions={
          <button type="button" className="btn-ghost" onClick={() => markAll.mutate()} disabled={markAll.isPending}>
            Mark all as read
          </button>
        }
      />

      <Tabs
        tabs={[
          { id: 'all', label: 'All' },
          { id: 'unread', label: 'Unread' },
        ]}
        active={filter}
        onChange={(value) => setFilter(value)}
      />

      {notifications.isLoading ? <Loading rows={4} /> : null}
      {notifications.isError ? <ErrorNote message={(notifications.error as Error).message} onRetry={() => void notifications.refetch()} /> : null}

      {!notifications.isLoading && list.length === 0 ? <Empty title="Nothing here" hint="New activity will appear as a notification." /> : null}

      <div className="space-y-2">
        {list.map((item) => (
          <Card key={item.id} className={item.readAt ? '' : 'border-l-4 border-l-pitch-500'}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-sm font-semibold">{item.title}</p>
                {item.body ? <p className="text-sm text-slate-600">{item.body}</p> : null}
                <p className="mt-1 text-xs text-slate-400">
                  {item.type.replace(/_/g, ' ').toLowerCase()} · {dateTimeLabel(item.createdAt)}
                </p>
              </div>
              <div className="flex gap-2">
                {item.link ? (
                  <Link to={item.link} className="btn-ghost px-3 py-1.5 text-xs">
                    Open
                  </Link>
                ) : null}
                {!item.readAt ? (
                  <button type="button" className="btn-ghost px-3 py-1.5 text-xs" onClick={() => markRead.mutate(item.id)}>
                    Mark read
                  </button>
                ) : null}
              </div>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
