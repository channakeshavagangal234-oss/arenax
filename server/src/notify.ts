import { id, nowIso } from './http.js';
import { run } from './db.js';

export type NotificationType =
  | 'REGISTRATION'
  | 'OTP'
  | 'BOOKING_CREATED'
  | 'BOOKING_CONFIRMED'
  | 'BOOKING_REJECTED'
  | 'BOOKING_CANCELLED'
  | 'CHALLENGE_RECEIVED'
  | 'CHALLENGE_ACCEPTED'
  | 'CHALLENGE_DECLINED'
  | 'CHALLENGE_CANCELLED'
  | 'FACULTY_ASSIGNED'
  | 'MATCH_REMINDER'
  | 'MATCH_UPDATE'
  | 'RESULT_SUBMITTED'
  | 'RESULT_VERIFIED'
  | 'RANKING_UPDATED'
  | 'FRIEND_REQUEST'
  | 'FRIEND_ACCEPTED'
  | 'TEAM_INVITE'
  | 'SUPPORT_UPDATE';

const listeners = new Map<string, Set<(payload: unknown) => void>>();

export function subscribe(userId: string, send: (payload: unknown) => void): () => void {
  if (!listeners.has(userId)) listeners.set(userId, new Set());
  listeners.get(userId)!.add(send);
  return () => {
    listeners.get(userId)?.delete(send);
  };
}

export interface NotifyInput {
  userId: string;
  type: NotificationType;
  title: string;
  body?: string;
  link?: string;
}

export async function notify(input: NotifyInput): Promise<void> {
  const notificationId = id('ntf');
  const createdAt = nowIso();
  await run(
    `INSERT INTO notifications (id, user_id, type, title, body, link, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [notificationId, input.userId, input.type, input.title, input.body ?? null, input.link ?? null, createdAt],
  );
  const payload = {
    id: notificationId,
    userId: input.userId,
    type: input.type,
    title: input.title,
    body: input.body ?? null,
    link: input.link ?? null,
    readAt: null,
    createdAt,
  };
  listeners.get(input.userId)?.forEach((send) => {
    try {
      send(payload);
    } catch {
      // A dead SSE client must not break the request.
    }
  });
}

export async function notifyMany(userIds: string[], input: Omit<NotifyInput, 'userId'>): Promise<void> {
  for (const userId of [...new Set(userIds.filter(Boolean))]) await notify({ ...input, userId });
}
