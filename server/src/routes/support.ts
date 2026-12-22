import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { z } from 'zod';
import { all, one, run } from '../db.js';
import { requireAuth } from '../auth.js';
import { asyncH, badRequest, id, nowIso } from '../http.js';
import { SERVER_ROOT } from '../env.js';
import { notify } from '../notify.js';

export const supportRouter = Router();

supportRouter.post(
  '/tickets',
  requireAuth,
  asyncH(async (req, res) => {
    const body = z
      .object({
        subject: z.string().min(4).max(120),
        category: z.enum(['BOOKING', 'MATCH', 'ACCOUNT', 'PAYMENT', 'FACILITY', 'OTHER']).default('OTHER'),
        message: z.string().min(10).max(2000),
      })
      .parse(req.body);
    const ticketId = id('tkt');
    await run(
      `INSERT INTO support_tickets (id, user_id, subject, category, message, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'OPEN', ?, ?)`,
      [ticketId, req.user!.id, body.subject, body.category, body.message, nowIso(), nowIso()],
    );
    const admins = (await all<{ id: string }>(`SELECT id FROM users WHERE role = 'ADMIN'`)).map((row) => row.id);
    for (const adminId of admins) {
      await notify({
        userId: adminId,
        type: 'SUPPORT_UPDATE',
        title: 'New support ticket',
        body: `${body.subject} - ${req.user!.fullName}`,
        link: '/admin/support',
      });
    }
    res.status(201).json({ ticket: { id: ticketId, status: 'OPEN' } });
  }),
);

supportRouter.get(
  '/tickets',
  requireAuth,
  asyncH(async (req, res) => {
    const tickets = await all<Record<string, unknown>>(
      `SELECT id, subject, category, message, status, admin_reply, created_at, updated_at
       FROM support_tickets WHERE user_id = ? ORDER BY created_at DESC`,
      [req.user!.id],
    );
    res.json({ tickets });
  }),
);

const UPLOAD_DIR = path.join(SERVER_ROOT, 'data', 'uploads');
const MAX_BYTES = 2_000_000;

/** Accepts a data URL from the browser and stores a small file. Nothing large is kept. */
supportRouter.post(
  '/uploads',
  requireAuth,
  asyncH(async (req, res) => {
    const body = z
      .object({
        fileName: z.string().min(1).max(120),
        dataUrl: z.string().min(20).max(3_000_000),
      })
      .parse(req.body);
    const match = /^data:(image\/(png|jpeg|jpg|webp)|video\/(mp4|webm));base64,([A-Za-z0-9+/=]+)$/.exec(body.dataUrl);
    if (!match) throw badRequest('Use a PNG, JPEG, WEBP, MP4 or WEBM file.');
    const buffer = Buffer.from(match[3], 'base64');
    if (buffer.length > MAX_BYTES) throw badRequest('Keep files under 2 MB.');

    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    const ext = match[2] === 'jpeg' ? 'jpg' : match[2];
    const safeName = `${id('upl')}.${ext}`;
    fs.writeFileSync(path.join(UPLOAD_DIR, safeName), buffer);
    res.status(201).json({ url: `/uploads/${safeName}`, type: match[1].startsWith('video') ? 'VIDEO' : 'IMAGE', bytes: buffer.length });
  }),
);

supportRouter.get('/legal/:doc', async (req, res) => {
  const doc = req.params.doc;
  const allowed = ['terms', 'privacy', 'guidelines'];
  if (!allowed.includes(doc)) throw badRequest('Unknown document.');
  const row = await one<{ title: string; content: string }>(
    `SELECT title, content FROM knowledge_chunks kc JOIN knowledge_documents kd ON kd.id = kc.document_id
     WHERE kd.collection = 'legal' AND lower(kd.title) LIKE ? ORDER BY kc.ordinal LIMIT 1`,
    [`%${doc}%`],
  );
  res.json({ document: row ? { title: row.title, content: row.content } : null });
});
