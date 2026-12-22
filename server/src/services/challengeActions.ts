import { one, run, transaction } from '../db.js';
import { badRequest, conflict, id, isoPlusMinutes, notFound, nowIso, todayIso } from '../http.js';
import { notifyMany } from '../notify.js';

export interface DraftChallenge {
  opponentPlayerId: string;
  sportId: string;
  date: string;
  time: string;
  courtId?: string | null;
}

/** Shared by the HTTP route and the AI assistant confirmation step. */
export async function createIndividualChallenge(userId: string, draft: DraftChallenge): Promise<string> {
  const opponent = await one<{ id: string; role: string; full_name: string }>(
    'SELECT id, role, full_name FROM users WHERE id = ?',
    [draft.opponentPlayerId],
  );
  if (!opponent || opponent.role !== 'PLAYER') throw notFound('Player not found.');
  if (opponent.id === userId) throw badRequest('You cannot challenge yourself.');
  if (!await one('SELECT 1 FROM sports WHERE id = ?', [draft.sportId])) throw notFound('Sport not found.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.date) || draft.date < todayIso()) throw badRequest('Pick today or a later date.');
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(draft.time)) throw badRequest('Use HH:MM for the time.');
  if (draft.courtId && !await one('SELECT 1 FROM courts WHERE id = ?', [draft.courtId])) throw notFound('Court not found.');

  const duplicate = await one<{ id: string }>(
    `SELECT id FROM challenges WHERE status = 'PENDING' AND sport_id = ? AND challenger_id = ? AND opponent_id = ?`,
    [draft.sportId, userId, draft.opponentPlayerId],
  );
  if (duplicate) throw conflict('You already sent this challenge.');

  const challengeId = id('chl');
  await transaction(async () => {
    await run(
      `INSERT INTO challenges (id, type, sport_id, challenger_id, opponent_id, proposed_date, proposed_time,
        court_id, message, status, expires_at, created_at)
       VALUES (?, 'INDIVIDUAL', ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?, ?)`,
      [
        challengeId,
        draft.sportId,
        userId,
        draft.opponentPlayerId,
        draft.date,
        draft.time,
        draft.courtId ?? null,
        'Challenge prepared with the ArenaX assistant',
        isoPlusMinutes(7 * 24 * 60),
        nowIso(),
      ],
    );
    await run(`INSERT INTO challenge_participants (id, challenge_id, user_id, side) VALUES (?, ?, ?, 'CHALLENGER')`, [
      id('cpt'),
      challengeId,
      userId,
    ]);
    await run(`INSERT INTO challenge_participants (id, challenge_id, user_id, side) VALUES (?, ?, ?, 'OPPONENT')`, [
      id('cpt'),
      challengeId,
      draft.opponentPlayerId,
    ]);
  });

  const sport = await one<{ name: string }>('SELECT name FROM sports WHERE id = ?', [draft.sportId]);
  await notifyMany([draft.opponentPlayerId], {
    type: 'CHALLENGE_RECEIVED',
    title: `New ${sport?.name ?? 'sport'} challenge`,
    body: `Proposed for ${draft.date} at ${draft.time}.`,
    link: '/player/challenges',
  });
  return challengeId;
}

export async function cancelBookingAsPlayer(userId: string, bookingId: string): Promise<void> {
  const booking = await one<Record<string, unknown>>('SELECT * FROM bookings WHERE id = ? AND player_id = ?', [
    bookingId,
    userId,
  ]);
  if (!booking) throw notFound('Booking not found.');
  if (!['PENDING', 'CONFIRMED'].includes(String(booking.status))) {
    throw conflict('This booking can no longer be cancelled.');
  }
  await transaction(async () => {
    await run('UPDATE bookings SET status = ?, updated_at = ? WHERE id = ?', ['CANCELLED', nowIso(), bookingId]);
    await run(`UPDATE payments SET status = 'REFUNDED' WHERE booking_id = ? AND status = 'PAID'`, [bookingId]);
  });
}
