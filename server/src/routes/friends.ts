import { Router } from 'express';
import { z } from 'zod';
import { all, one, run } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { asyncH, conflict, forbidden, id, notFound, nowIso } from '../http.js';
import { notify } from '../notify.js';

export const friendsRouter = Router();

friendsRouter.get(
  '/',
  requireAuth,
  asyncH(async (req, res) => {
    const userId = req.user!.id;
    const friends = await all<Record<string, unknown>>(
      `SELECT u.id, u.full_name, u.player_id, u.avatar_url, p.city, p.skill_level, f.responded_at AS friends_since
       FROM friend_requests f
       JOIN users u ON u.id = CASE WHEN f.from_user_id = ? THEN f.to_user_id ELSE f.from_user_id END
       LEFT JOIN player_profiles p ON p.user_id = u.id
       WHERE f.status = 'ACCEPTED' AND (f.from_user_id = ? OR f.to_user_id = ?)
       ORDER BY u.full_name`,
      [userId, userId, userId],
    );
    const incoming = await all<Record<string, unknown>>(
      `SELECT f.id, f.created_at, u.id AS user_id, u.full_name, u.player_id, u.avatar_url
       FROM friend_requests f JOIN users u ON u.id = f.from_user_id
       WHERE f.to_user_id = ? AND f.status = 'PENDING' ORDER BY f.created_at DESC`,
      [userId],
    );
    const outgoing = await all<Record<string, unknown>>(
      `SELECT f.id, f.created_at, u.id AS user_id, u.full_name, u.player_id
       FROM friend_requests f JOIN users u ON u.id = f.to_user_id
       WHERE f.from_user_id = ? AND f.status = 'PENDING' ORDER BY f.created_at DESC`,
      [userId],
    );
    res.json({ friends, incoming, outgoing });
  }),
);

friendsRouter.post(
  '/requests',
  requireAuth,
  requireRole('PLAYER'),
  asyncH(async (req, res) => {
    const body = z.object({ toUserId: z.string().min(3) }).parse(req.body);
    const fromUserId = req.user!.id;
    if (body.toUserId === fromUserId) throw conflict('You cannot add yourself.');
    const target = await one<{ id: string; role: string; full_name: string }>(
      'SELECT id, role, full_name FROM users WHERE id = ?',
      [body.toUserId],
    );
    if (!target || target.role !== 'PLAYER') throw notFound('Player not found.');

    const existing = await one<Record<string, unknown>>(
      `SELECT * FROM friend_requests
       WHERE (from_user_id = ? AND to_user_id = ?) OR (from_user_id = ? AND to_user_id = ?)`,
      [fromUserId, target.id, target.id, fromUserId],
    );
    if (existing) {
      if (existing.status === 'ACCEPTED') throw conflict('You are already friends.');
      if (existing.status === 'PENDING' && existing.from_user_id === fromUserId) {
        throw conflict('You already sent a request.');
      }
      // The other player already asked: accept it.
      if (existing.status === 'PENDING' && existing.to_user_id === fromUserId) {
        await run(`UPDATE friend_requests SET status = 'ACCEPTED', responded_at = ? WHERE id = ?`, [nowIso(), existing.id]);
        await notify({ userId: target.id, type: 'FRIEND_ACCEPTED', title: `${req.user!.fullName} accepted your friend request`, link: '/player/friends' });
        return res.json({ status: 'ACCEPTED', id: existing.id });
      }
      await run(`UPDATE friend_requests SET status = 'PENDING', from_user_id = ?, to_user_id = ?, created_at = ?, responded_at = NULL WHERE id = ?`, [
        fromUserId,
        target.id,
        nowIso(),
        existing.id,
      ]);
      await notify({ userId: target.id, type: 'FRIEND_REQUEST', title: 'New friend request', body: `${req.user!.fullName} wants to connect.`, link: '/player/friends' });
      return res.status(201).json({ status: 'PENDING', id: existing.id });
    }

    const requestId = id('frq');
    await run(`INSERT INTO friend_requests (id, from_user_id, to_user_id, status, created_at) VALUES (?, ?, ?, 'PENDING', ?)`, [
      requestId,
      fromUserId,
      target.id,
      nowIso(),
    ]);
    await notify({
      userId: target.id,
      type: 'FRIEND_REQUEST',
      title: 'New friend request',
      body: `${req.user!.fullName} wants to connect.`,
      link: '/player/friends',
    });
    res.status(201).json({ status: 'PENDING', id: requestId });
  }),
);

friendsRouter.post(
  '/requests/:id/respond',
  requireAuth,
  asyncH(async (req, res) => {
    const body = z.object({ accept: z.boolean() }).parse(req.body);
    const request = await one<Record<string, unknown>>('SELECT * FROM friend_requests WHERE id = ?', [req.params.id]);
    if (!request) throw notFound('Request not found.');
    if (request.to_user_id !== req.user!.id) throw forbidden();
    if (request.status !== 'PENDING') throw conflict('This request was already answered.');
    await run('UPDATE friend_requests SET status = ?, responded_at = ? WHERE id = ?', [
      body.accept ? 'ACCEPTED' : 'DECLINED',
      nowIso(),
      request.id,
    ]);
    if (body.accept) {
      await notify({
        userId: String(request.from_user_id),
        type: 'FRIEND_ACCEPTED',
        title: `${req.user!.fullName} accepted your friend request`,
        link: '/player/friends',
      });
    }
    res.json({ ok: true, status: body.accept ? 'ACCEPTED' : 'DECLINED' });
  }),
);
