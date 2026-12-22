import { Router } from 'express';
import { z } from 'zod';
import { all, one, run, transaction } from '../db.js';
import { audit, hashPassword, requireAuth, requireRole } from '../auth.js';
import { asyncH, badRequest, conflict, id, notFound, nowIso, publicCode } from '../http.js';
import { notify } from '../notify.js';

export const adminRouter = Router();

adminRouter.use(requireAuth, requireRole('ADMIN'));

adminRouter.get(
  '/stats',
  asyncH(async (_req, res) => {
    const count = async (sql: string, params: unknown[] = []) => Number((await one<{ count: number }>(sql, params))?.count ?? 0);
    const revenue = await one<{ total: number }>(
      `SELECT COALESCE(SUM(amount), 0) AS total FROM bookings WHERE status IN ('CONFIRMED','COMPLETED')`,
    );
    res.json({
      players: await count(`SELECT COUNT(*) AS count FROM users WHERE role = 'PLAYER'`),
      faculty: await count(`SELECT COUNT(*) AS count FROM users WHERE role = 'FACULTY'`),
      owners: await count(`SELECT COUNT(*) AS count FROM users WHERE role = 'OWNER'`),
      organisations: await count('SELECT COUNT(*) AS count FROM organisations'),
      pendingOrganisations: await count(`SELECT COUNT(*) AS count FROM organisations WHERE status = 'PENDING'`),
      grounds: await count('SELECT COUNT(*) AS count FROM grounds'),
      facilities: await count('SELECT COUNT(*) AS count FROM facilities'),
      courts: await count('SELECT COUNT(*) AS count FROM courts'),
      bookings: await count('SELECT COUNT(*) AS count FROM bookings'),
      pendingBookings: await count(`SELECT COUNT(*) AS count FROM bookings WHERE status = 'PENDING'`),
      challenges: await count('SELECT COUNT(*) AS count FROM challenges'),
      pendingChallenges: await count(`SELECT COUNT(*) AS count FROM challenges WHERE status = 'PENDING'`),
      matches: await count('SELECT COUNT(*) AS count FROM matches'),
      verifiedMatches: await count(`SELECT COUNT(*) AS count FROM matches WHERE status = 'VERIFIED'`),
      openDisputes: await count(`SELECT COUNT(*) AS count FROM disputes WHERE status = 'OPEN'`),
      openTickets: await count(`SELECT COUNT(*) AS count FROM support_tickets WHERE status IN ('OPEN','IN_REVIEW')`),
      suspended: await count(`SELECT COUNT(*) AS count FROM users WHERE status = 'SUSPENDED'`),
      revenue: Number(revenue?.total ?? 0),
      sports: await count('SELECT COUNT(*) AS count FROM sports'),
    });
  }),
);

adminRouter.get(
  '/users',
  asyncH(async (req, res) => {
    const role = String(req.query.role ?? '').trim();
    const q = String(req.query.q ?? '').trim().toLowerCase();
    const params: unknown[] = [];
    let sql = `SELECT u.id, u.role, u.full_name, u.email, u.mobile, u.status, u.player_id, u.faculty_id,
                      u.organisation_id, u.created_at, u.last_login_at, o.name AS organisation_name
               FROM users u LEFT JOIN organisations o ON o.id = u.organisation_id WHERE 1 = 1`;
    if (role) {
      sql += ' AND u.role = ?';
      params.push(role);
    }
    if (q) {
      sql += ' AND (lower(u.full_name) LIKE ? OR lower(u.email) LIKE ? OR u.mobile LIKE ?)';
      params.push(`%${q}%`, `%${q}%`, `%${q}%`);
    }
    sql += ' ORDER BY u.created_at DESC LIMIT 200';
    res.json({ users: await all(sql, params) });
  }),
);

adminRouter.post(
  '/users/:id/suspend',
  asyncH(async (req, res) => {
    const body = z.object({ reason: z.string().max(200).optional() }).parse(req.body ?? {});
    const user = await one<{ id: string; role: string }>('SELECT id, role FROM users WHERE id = ?', [req.params.id]);
    if (!user) throw notFound('User not found.');
    if (user.role === 'ADMIN') throw badRequest('Administrators cannot suspend each other here.');
    await run(`UPDATE users SET status = 'SUSPENDED', updated_at = ? WHERE id = ?`, [nowIso(), user.id]);
    await audit(req.user, 'ACCOUNT_SUSPENDED', 'USER', user.id, { reason: body.reason }, req.ip);
    await notify({
      userId: user.id,
      type: 'SUPPORT_UPDATE',
      title: 'Your account is suspended',
      body: body.reason ?? 'Contact support for details.',
      link: '/settings',
    });
    res.json({ ok: true, status: 'SUSPENDED' });
  }),
);

adminRouter.post(
  '/users/:id/activate',
  asyncH(async (req, res) => {
    const user = await one<{ id: string }>('SELECT id FROM users WHERE id = ?', [req.params.id]);
    if (!user) throw notFound('User not found.');
    await run(`UPDATE users SET status = 'ACTIVE', updated_at = ? WHERE id = ?`, [nowIso(), user.id]);
    await audit(req.user, 'ACCOUNT_ACTIVATED', 'USER', user.id, {}, req.ip);
    await notify({ userId: user.id, type: 'SUPPORT_UPDATE', title: 'Your account is active again', link: '/settings' });
    res.json({ ok: true, status: 'ACTIVE' });
  }),
);

adminRouter.get(
  '/organisations',
  asyncH(async (_req, res) => {
    const organisations = await all<Record<string, unknown>>(
      `SELECT o.*, u.full_name AS owner_name, u.email AS owner_email, u.mobile AS owner_mobile,
              (SELECT COUNT(*) FROM grounds g WHERE g.organisation_id = o.id) AS ground_count
       FROM organisations o LEFT JOIN users u ON u.id = o.owner_user_id ORDER BY o.created_at DESC`,
    );
    res.json({ organisations });
  }),
);

adminRouter.post(
  '/organisations/:id/status',
  asyncH(async (req, res) => {
    const body = z.object({ status: z.enum(['ACTIVE', 'PENDING', 'SUSPENDED']) }).parse(req.body);
    const organisation = await one<Record<string, unknown>>('SELECT * FROM organisations WHERE id = ?', [req.params.id]);
    if (!organisation) throw notFound('Organisation not found.');
    await run('UPDATE organisations SET status = ? WHERE id = ?', [body.status, organisation.id]);
    if (organisation.owner_user_id) {
      await notify({
        userId: String(organisation.owner_user_id),
        type: 'SUPPORT_UPDATE',
        title: `Organisation ${body.status.toLowerCase()}`,
        body: `${organisation.name} (${organisation.org_code})`,
        link: '/owner',
      });
    }
    await audit(req.user, 'ORGANISATION_STATUS_CHANGED', 'ORGANISATION', String(organisation.id), { status: body.status }, req.ip);
    res.json({ ok: true, status: body.status });
  }),
);

/** Faculty provisioning. Only an administrator can create a faculty account. */
adminRouter.post(
  '/faculty',
  asyncH(async (req, res) => {
    const body = z
      .object({
        fullName: z.string().min(2).max(80),
        email: z.string().email(),
        mobile: z.string().min(10).max(15).optional(),
        password: z.string().min(8).max(72),
        organisationId: z.string().optional(),
        sports: z.array(z.string()).max(10).default([]),
      })
      .parse(req.body);

    if (await one('SELECT 1 FROM users WHERE lower(email) = lower(?)', [body.email])) {
      throw conflict('This email is already in use.');
    }
    if (body.organisationId && !await one('SELECT 1 FROM organisations WHERE id = ?', [body.organisationId])) {
      throw notFound('Organisation not found.');
    }
    const userId = id('usr');
    const facultyId = publicCode('FAC');
    const passwordHash = await hashPassword(body.password);
    await transaction(async () => {
      await run(
        `INSERT INTO users (id, role, full_name, email, mobile, password_hash, status, faculty_id, organisation_id, created_at, updated_at)
         VALUES (?, 'FACULTY', ?, ?, ?, ?, 'ACTIVE', ?, ?, ?, ?)`,
        [userId, body.fullName, body.email.toLowerCase(), body.mobile ?? null, passwordHash, facultyId, body.organisationId ?? null, nowIso(), nowIso()],
      );
      await run(
        `INSERT INTO faculty_profiles (user_id, faculty_id, organisation_id, sports, verified_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [userId, facultyId, body.organisationId ?? null, JSON.stringify(body.sports), nowIso(), nowIso()],
      );
    });
    await audit(req.user, 'FACULTY_PROVISIONED', 'USER', userId, { facultyId }, req.ip);
    await notify({
      userId,
      type: 'REGISTRATION',
      title: 'Your faculty account is ready',
      body: `Your Faculty ID is ${facultyId}. Use it to sign in.`,
      link: '/faculty',
    });
    res.status(201).json({ faculty: { id: userId, facultyId, fullName: body.fullName, email: body.email } });
  }),
);

adminRouter.get(
  '/bookings',
  asyncH(async (req, res) => {
    const status = String(req.query.status ?? '');
    const params: unknown[] = [];
    let where = 'WHERE 1 = 1';
    if (status) {
      where += ' AND b.status = ?';
      params.push(status);
    }
    const bookings = await all<Record<string, unknown>>(
      `SELECT b.id, b.status, b.purpose, b.amount, b.created_at, sl.slot_date, sl.start_time,
              c.name AS court_name, g.name AS ground_name, o.name AS organisation_name,
              u.full_name AS player_name, u.player_id AS player_code
       FROM bookings b JOIN booking_slots sl ON sl.id = b.slot_id
       JOIN courts c ON c.id = sl.court_id JOIN facilities f ON f.id = c.facility_id
       JOIN grounds g ON g.id = f.ground_id JOIN organisations o ON o.id = g.organisation_id
       JOIN users u ON u.id = b.player_id ${where} ORDER BY b.created_at DESC LIMIT 200`,
      params,
    );
    res.json({ bookings });
  }),
);

adminRouter.get(
  '/challenges',
  asyncH(async (_req, res) => {
    const challenges = await all<Record<string, unknown>>(
      `SELECT c.id, c.type, c.status, c.proposed_date, c.proposed_time, c.created_at, s.name AS sport_name,
              u.full_name AS challenger_name, uo.full_name AS opponent_name
       FROM challenges c JOIN sports s ON s.id = c.sport_id
       LEFT JOIN users u ON u.id = c.challenger_id
       LEFT JOIN users uo ON uo.id = c.opponent_id
       ORDER BY c.created_at DESC LIMIT 200`,
    );
    res.json({ challenges });
  }),
);

adminRouter.get(
  '/matches',
  asyncH(async (_req, res) => {
    const matches = await all<Record<string, unknown>>(
      `SELECT m.id, m.title, m.status, m.scheduled_at, m.result_summary, m.facility_name,
              s.name AS sport_name, u.full_name AS faculty_name, fa.status AS assignment_status,
              r.status AS report_status
       FROM matches m JOIN sports s ON s.id = m.sport_id
       LEFT JOIN faculty_assignments fa ON fa.match_id = m.id
       LEFT JOIN users u ON u.id = fa.faculty_user_id
       LEFT JOIN match_reports r ON r.match_id = m.id
       ORDER BY m.scheduled_at DESC LIMIT 200`,
    );
    res.json({ matches });
  }),
);

adminRouter.get(
  '/payments',
  asyncH(async (_req, res) => {
    const payments = await all<Record<string, unknown>>(
      `SELECT p.id, p.amount, p.method, p.status, p.reference, p.created_at,
              b.id AS booking_id, u.full_name AS player_name, g.name AS ground_name
       FROM payments p JOIN bookings b ON b.id = p.booking_id
       JOIN users u ON u.id = b.player_id
       JOIN booking_slots sl ON sl.id = b.slot_id JOIN courts c ON c.id = sl.court_id
       JOIN facilities f ON f.id = c.facility_id JOIN grounds g ON g.id = f.ground_id
       ORDER BY p.created_at DESC LIMIT 200`,
    );
    const totals = await one<Record<string, unknown>>(
      `SELECT COALESCE(SUM(CASE WHEN status = 'PAID' THEN amount ELSE 0 END), 0) AS collected,
              COALESCE(SUM(CASE WHEN status = 'REFUNDED' THEN amount ELSE 0 END), 0) AS refunded,
              COUNT(*) AS count FROM payments`,
    );
    res.json({ payments, totals });
  }),
);

adminRouter.get(
  '/disputes',
  asyncH(async (_req, res) => {
    const disputes = await all<Record<string, unknown>>(
      `SELECT d.*, m.title, m.status AS match_status, m.result_summary, u.full_name AS raised_by_name,
              s.name AS sport_name, r.summary AS report_summary
       FROM disputes d JOIN matches m ON m.id = d.match_id
       JOIN users u ON u.id = d.raised_by JOIN sports s ON s.id = m.sport_id
       LEFT JOIN match_reports r ON r.match_id = m.id
       ORDER BY d.created_at DESC`,
    );
    res.json({ disputes });
  }),
);

adminRouter.post(
  '/disputes/:id/resolve',
  asyncH(async (req, res) => {
    const body = z
      .object({ resolution: z.string().min(10).max(1000), action: z.enum(['UPHOLD', 'VOID']) })
      .parse(req.body);
    const dispute = await one<Record<string, unknown>>('SELECT * FROM disputes WHERE id = ?', [req.params.id]);
    if (!dispute) throw notFound('Dispute not found.');
    if (dispute.status !== 'OPEN') throw conflict('This dispute is already closed.');

    await transaction(async () => {
      await run(`UPDATE disputes SET status = 'RESOLVED', resolution = ?, resolved_by = ?, resolved_at = ? WHERE id = ?`, [
        body.resolution,
        req.user!.id,
        nowIso(),
        dispute.id,
      ]);
      // The match record is never deleted. A void keeps the evidence and marks the result void.
      await run(`UPDATE matches SET status = ?, updated_at = ? WHERE id = ?`, [
        body.action === 'VOID' ? 'CANCELLED' : 'VERIFIED',
        nowIso(),
        dispute.match_id,
      ]);
      await run(`UPDATE challenges SET status = ? WHERE id = (SELECT challenge_id FROM matches WHERE id = ?)`, [
        body.action === 'VOID' ? 'CANCELLED' : 'COMPLETED',
        dispute.match_id,
      ]);
      const match = await one<{ challenge_id: string }>('SELECT challenge_id FROM matches WHERE id = ?', [dispute.match_id]);
      if (match) {
        const participants = (await all<{ user_id: string }>(
          'SELECT user_id FROM challenge_participants WHERE challenge_id = ?',
          [match.challenge_id],
        )).map((row) => row.user_id);
        for (const userId of participants) {
          await notify({
            userId,
            type: 'SUPPORT_UPDATE',
            title: 'Dispute resolved',
            body: body.resolution,
            link: `/player/matches/${dispute.match_id}`,
          });
        }
      }
    });
    await audit(req.user, 'DISPUTE_RESOLVED', 'DISPUTE', String(dispute.id), { action: body.action }, req.ip);
    res.json({ ok: true });
  }),
);

adminRouter.get(
  '/tickets',
  asyncH(async (_req, res) => {
    const tickets = await all<Record<string, unknown>>(
      `SELECT t.*, u.full_name AS user_name, u.role AS user_role, u.email
       FROM support_tickets t JOIN users u ON u.id = t.user_id ORDER BY t.created_at DESC`,
    );
    res.json({ tickets });
  }),
);

adminRouter.post(
  '/tickets/:id/reply',
  asyncH(async (req, res) => {
    const body = z
      .object({ reply: z.string().min(2).max(2000), status: z.enum(['OPEN', 'IN_REVIEW', 'RESOLVED', 'CLOSED']).default('RESOLVED') })
      .parse(req.body);
    const ticket = await one<Record<string, unknown>>('SELECT * FROM support_tickets WHERE id = ?', [req.params.id]);
    if (!ticket) throw notFound('Ticket not found.');
    await run('UPDATE support_tickets SET admin_reply = ?, status = ?, updated_at = ? WHERE id = ?', [
      body.reply,
      body.status,
      nowIso(),
      ticket.id,
    ]);
    await notify({
      userId: String(ticket.user_id),
      type: 'SUPPORT_UPDATE',
      title: 'Support replied to your ticket',
      body: body.reply.slice(0, 140),
      link: '/settings',
    });
    await audit(req.user, 'TICKET_REPLIED', 'TICKET', String(ticket.id), { status: body.status }, req.ip);
    res.json({ ok: true });
  }),
);

adminRouter.get(
  '/audit',
  asyncH(async (req, res) => {
    const limit = Math.min(Number(req.query.limit ?? 100), 500);
    const logs = await all<Record<string, unknown>>(
      `SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT ?`,
      [limit],
    );
    res.json({ logs });
  }),
);

adminRouter.get(
  '/analytics',
  asyncH(async (_req, res) => {
    const bookingsByDay = await all<Record<string, unknown>>(
      `SELECT sl.slot_date AS day, COUNT(b.id) AS bookings, COALESCE(SUM(b.amount), 0) AS revenue
       FROM bookings b JOIN booking_slots sl ON sl.id = b.slot_id
       WHERE b.status IN ('CONFIRMED','COMPLETED') GROUP BY day ORDER BY day DESC LIMIT 14`,
    );
    const sportsPopularity = await all<Record<string, unknown>>(
      `SELECT s.name, COUNT(c.id) AS challenges FROM sports s
       LEFT JOIN challenges c ON c.sport_id = s.id GROUP BY s.id ORDER BY challenges DESC, s.name`,
    );
    const topGrounds = await all<Record<string, unknown>>(
      `SELECT g.name, COUNT(b.id) AS bookings FROM grounds g
       LEFT JOIN facilities f ON f.ground_id = g.id LEFT JOIN courts c ON c.facility_id = f.id
       LEFT JOIN booking_slots sl ON sl.court_id = c.id
       LEFT JOIN bookings b ON b.slot_id = sl.id AND b.status IN ('CONFIRMED','COMPLETED')
       GROUP BY g.id ORDER BY bookings DESC LIMIT 10`,
    );
    res.json({ bookingsByDay, sportsPopularity, topGrounds });
  }),
);
