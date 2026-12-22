import { Router } from 'express';
import { z } from 'zod';
import { all } from '../db.js';
import { requireAuth } from '../auth.js';
import { asyncH, badRequest } from '../http.js';
import { answerQuestion, readActionToken, sessionHistory } from '../rag/pipeline.js';
import { createBooking } from './bookings.js';
import { cancelBookingAsPlayer, createIndividualChallenge } from '../services/challengeActions.js';

export const aiRouter = Router();

aiRouter.post(
  '/chat',
  requireAuth,
  asyncH(async (req, res) => {
    const body = z
      .object({ message: z.string().min(2).max(500), sessionId: z.string().optional() })
      .parse(req.body);
    const result = await answerQuestion(req.user!, body.message, body.sessionId);
    res.json(result);
  }),
);

aiRouter.get(
  '/sessions',
  requireAuth,
  asyncH(async (req, res) => {
    const sessions = await all<Record<string, unknown>>(
      `SELECT s.id, s.title, s.created_at, s.updated_at,
              (SELECT COUNT(*) FROM chat_messages m WHERE m.session_id = s.id) AS message_count
       FROM chat_sessions s WHERE s.user_id = ? ORDER BY s.updated_at DESC LIMIT 20`,
      [req.user!.id],
    );
    res.json({ sessions });
  }),
);

aiRouter.get(
  '/sessions/:id',
  requireAuth,
  asyncH(async (req, res) => {
    const history = await sessionHistory(req.user!.id, req.params.id);
    if (!history) throw badRequest('Conversation not found.');
    res.json(history);
  }),
);

/** Runs a prepared action after the user confirms it. Re-checks permissions and availability. */
aiRouter.post(
  '/confirm',
  requireAuth,
  asyncH(async (req, res) => {
    const body = z.object({ token: z.string().min(10) }).parse(req.body);
    let action: { kind: string; payload: Record<string, unknown> };
    try {
      action = readActionToken(body.token, req.user!);
    } catch {
      throw badRequest('This action expired. Ask the assistant again.');
    }

    if (action.kind === 'BOOKING') {
      if (req.user!.role !== 'PLAYER') throw badRequest('Only players can book a slot.');
      const bookingId = await createBooking(req.user!.id, String(action.payload.slotId), 'PRACTICE', 'Created with the assistant');
      return res.json({ ok: true, kind: action.kind, bookingId, link: '/player/bookings' });
    }
    if (action.kind === 'CANCEL_BOOKING') {
      if (req.user!.role !== 'PLAYER') throw badRequest('Only players can cancel their booking.');
      await cancelBookingAsPlayer(req.user!.id, String(action.payload.bookingId));
      return res.json({ ok: true, kind: action.kind, bookingId: action.payload.bookingId, link: '/player/bookings' });
    }
    if (action.kind === 'CHALLENGE') {
      if (req.user!.role !== 'PLAYER') throw badRequest('Only players can send a challenge.');
      const challengeId = await createIndividualChallenge(req.user!.id, {
        opponentPlayerId: String(action.payload.opponentPlayerId),
        sportId: String(action.payload.sportId),
        date: String(action.payload.date),
        time: String(action.payload.time),
        courtId: action.payload.courtId ? String(action.payload.courtId) : null,
      });
      return res.json({ ok: true, kind: action.kind, challengeId, link: '/player/challenges' });
    }
    throw badRequest('Unknown action.');
  }),
);
