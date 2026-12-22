import { Router } from 'express';
import { all, one, run } from '../db.js';
import { requireAuth } from '../auth.js';
import { asyncH, notFound, nowIso } from '../http.js';
import { subscribe } from '../notify.js';

export const notificationsRouter = Router();

notificationsRouter.get(
  '/',
  requireAuth,
  asyncH(async (req, res) => {
    const onlyUnread = String(req.query.unread ?? '') === '1';
    const rows = await all<Record<string, unknown>>(
      `SELECT id, type, title, body, link, read_at, created_at FROM notifications
       WHERE user_id = ? ${onlyUnread ? 'AND read_at IS NULL' : ''} ORDER BY created_at DESC LIMIT 100`,
      [req.user!.id],
    );
    res.json({
      notifications: rows.map((row) => ({
        id: row.id,
        type: row.type,
        title: row.title,
        body: row.body,
        link: row.link,
        readAt: row.read_at,
        createdAt: row.created_at,
      })),
    });
  }),
);

notificationsRouter.post(
  '/:id/read',
  requireAuth,
  asyncH(async (req, res) => {
    const row = await one<{ id: string; user_id: string }>('SELECT id, user_id FROM notifications WHERE id = ?', [
      req.params.id,
    ]);
    if (!row) throw notFound('Notification not found.');
    if (row.user_id !== req.user!.id) throw notFound('Notification not found.');
    await run('UPDATE notifications SET read_at = ? WHERE id = ? AND read_at IS NULL', [nowIso(), row.id]);
    res.json({ ok: true });
  }),
);

notificationsRouter.post(
  '/read-all',
  requireAuth,
  asyncH(async (req, res) => {
    await run('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL', [nowIso(), req.user!.id]);
    res.json({ ok: true });
  }),
);

/** Server-sent events: live notifications without a websocket server. */
notificationsRouter.get('/stream', requireAuth, (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  res.write(`event: ready\ndata: {"userId":"${req.user!.id}"}\n\n`);

  const unsubscribe = subscribe(req.user!.id, (payload) => {
    res.write(`event: notification\ndata: ${JSON.stringify(payload)}\n\n`);
  });
  const keepAlive = setInterval(() => res.write(': ping\n\n'), 25_000);

  req.on('close', () => {
    clearInterval(keepAlive);
    unsubscribe();
    res.end();
  });
});
