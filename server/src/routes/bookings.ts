import { Router } from 'express';
import { z } from 'zod';
import { all, one, run, transaction } from '../db.js';
import { audit, requireAuth, requireRole } from '../auth.js';
import { asyncH, badRequest, conflict, forbidden, HttpError, id, notFound, nowIso } from '../http.js';
import { notify } from '../notify.js';

export const bookingsRouter = Router();

export interface SlotDetail {
  id: string;
  slot_date: string;
  start_time: string;
  end_time: string;
  price: number;
  status: string;
  court_id: string;
  court_name: string;
  facility_id: string;
  facility_name: string;
  ground_id: string;
  ground_name: string;
  organisation_id: string;
  owner_user_id: string | null;
}

export async function loadSlot(slotId: string): Promise<SlotDetail | undefined> {
  return one<SlotDetail>(
    `SELECT sl.id, sl.slot_date, sl.start_time, sl.end_time, sl.price, sl.status,
            c.id AS court_id, c.name AS court_name,
            f.id AS facility_id, f.name AS facility_name,
            g.id AS ground_id, g.name AS ground_name, g.organisation_id, o.owner_user_id
     FROM booking_slots sl
     JOIN courts c ON c.id = sl.court_id
     JOIN facilities f ON f.id = c.facility_id
     JOIN grounds g ON g.id = f.ground_id
     JOIN organisations o ON o.id = g.organisation_id
     WHERE sl.id = ?`,
    [slotId],
  );
}

export async function bookingDetail(bookingId: string) {
  const row = await one<Record<string, unknown>>(
    `SELECT b.*, sl.slot_date, sl.start_time, sl.end_time, sl.price AS slot_price,
            c.name AS court_name, c.id AS court_id, f.name AS facility_name, f.type,
            g.name AS ground_name, g.id AS ground_id, g.city, o.name AS organisation_name, o.id AS organisation_id,
            u.full_name AS player_name, u.player_id, u.mobile AS player_mobile, u.email AS player_email,
            (SELECT p.status FROM payments p WHERE p.booking_id = b.id ORDER BY p.created_at DESC LIMIT 1) AS payment_status,
            (SELECT p.id FROM payments p WHERE p.booking_id = b.id ORDER BY p.created_at DESC LIMIT 1) AS payment_id
     FROM bookings b
     JOIN booking_slots sl ON sl.id = b.slot_id
     JOIN courts c ON c.id = sl.court_id
     JOIN facilities f ON f.id = c.facility_id
     JOIN grounds g ON g.id = f.ground_id
     JOIN organisations o ON o.id = g.organisation_id
     JOIN users u ON u.id = b.player_id
     WHERE b.id = ?`,
    [bookingId],
  );
  if (!row) return null;
  return {
    id: row.id,
    status: row.status,
    purpose: row.purpose,
    amount: row.amount,
    note: row.note,
    rejectionReason: row.rejection_reason,
    matchId: row.match_id,
    createdAt: row.created_at,
    decidedAt: row.decided_at,
    slot: {
      id: row.slot_id,
      date: row.slot_date,
      startTime: row.start_time,
      endTime: row.end_time,
      price: row.slot_price,
    },
    court: { id: row.court_id, name: row.court_name },
    facility: { name: row.facility_name, type: row.type },
    ground: { id: row.ground_id, name: row.ground_name, city: row.city },
    organisation: { id: row.organisation_id, name: row.organisation_name },
    player: {
      id: row.player_id_user ?? row.player_id,
      userId: row.player_id_user,
      name: row.player_name,
      playerCode: row.player_id,
    },
    payment: { id: row.payment_id, status: row.payment_status ?? 'PENDING', amount: row.amount },
  };
}

/** Player creates a booking request for one available slot. Atomic against double booking. */
export async function createBooking(playerId: string, slotId: string, purpose: string, note?: string) {
  return transaction(async () => {
    const slot = await loadSlot(slotId);
    if (!slot) throw notFound('Slot not found.');
    if (slot.status !== 'AVAILABLE') throw conflict('This slot is blocked by the owner.');
    const active = await one<{ id: string }>(
      `SELECT id FROM bookings WHERE slot_id = ? AND status IN ('PENDING','CONFIRMED','COMPLETED')`,
      [slotId],
    );
    if (active) throw new HttpError(409, 'That slot is already booked. Pick another time.', 'SLOT_TAKEN');
    if (slot.slot_date < new Date().toISOString().slice(0, 10)) throw badRequest('You cannot book a past slot.');

    const bookingId = id('bkg');
    await run(
      `INSERT INTO bookings (id, slot_id, player_id, purpose, status, amount, note, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'PENDING', ?, ?, ?, ?)`,
      [bookingId, slotId, playerId, purpose, slot.price, note ?? null, nowIso(), nowIso()],
    );
    await run(`INSERT INTO payments (id, booking_id, amount, method, status, reference, created_at) VALUES (?, ?, ?, 'MOCK', 'PENDING', ?, ?)`, [
      id('pay'),
      bookingId,
      slot.price,
      `PAY-${bookingId.slice(-6).toUpperCase()}`,
      nowIso(),
    ]);
    return bookingId;
  });
}

bookingsRouter.post(
  '/',
  requireAuth,
  requireRole('PLAYER'),
  asyncH(async (req, res) => {
    const body = z
      .object({
        slotId: z.string().min(3),
        purpose: z.enum(['PRACTICE', 'COACHING', 'TRAINING']).default('PRACTICE'),
        note: z.string().max(300).optional(),
      })
      .parse(req.body);

    const bookingId = await createBooking(req.user!.id, body.slotId, body.purpose, body.note);
    const detail = (await bookingDetail(bookingId))!;
    await audit(req.user, 'BOOKING_CREATED', 'BOOKING', bookingId, { slotId: body.slotId, amount: detail.amount }, req.ip);

    await notify({
      userId: req.user!.id,
      type: 'BOOKING_CREATED',
      title: 'Booking request sent',
      body: `${detail.ground.name} - ${detail.court.name}, ${detail.slot.date} ${detail.slot.startTime}`,
      link: '/player/bookings',
    });
    const slot = (await loadSlot(body.slotId))!;
    if (slot.owner_user_id) {
      await notify({
        userId: slot.owner_user_id,
        type: 'BOOKING_CREATED',
        title: 'New booking request',
        body: `${detail.player.name} asked for ${detail.court.name} on ${detail.slot.date} ${detail.slot.startTime}`,
        link: '/owner/bookings',
      });
    }
    res.status(201).json({ booking: detail });
  }),
);

bookingsRouter.get(
  '/:id',
  requireAuth,
  asyncH(async (req, res) => {
    const detail = await bookingDetail(req.params.id);
    if (!detail) throw notFound('Booking not found.');
    const user = req.user!;
    if (user.role === 'PLAYER' && detail.player.userId !== user.id) throw forbidden();
    if (user.role === 'OWNER' && detail.organisation.id !== user.organisationId) throw forbidden();
    if (user.role === 'FACULTY') throw forbidden();
    res.json({ booking: detail });
  }),
);

bookingsRouter.post(
  '/:id/cancel',
  requireAuth,
  requireRole('PLAYER'),
  asyncH(async (req, res) => {
    const booking = await one<Record<string, unknown>>('SELECT * FROM bookings WHERE id = ?', [req.params.id]);
    if (!booking) throw notFound('Booking not found.');
    if (booking.player_id !== req.user!.id) throw forbidden();
    if (!['PENDING', 'CONFIRMED'].includes(String(booking.status))) {
      throw conflict('This booking can no longer be cancelled.');
    }
    const slot = (await loadSlot(String(booking.slot_id)))!;
    if (slot.slot_date < new Date().toISOString().slice(0, 10)) throw conflict('Past bookings cannot be cancelled.');

    await transaction(async () => {
      await run('UPDATE bookings SET status = ?, updated_at = ? WHERE id = ?', ['CANCELLED', nowIso(), req.params.id]);
      await run(`UPDATE payments SET status = 'REFUNDED' WHERE booking_id = ? AND status = 'PAID'`, [req.params.id]);
    });

    await audit(req.user, 'BOOKING_CANCELLED', 'BOOKING', req.params.id, {}, req.ip);
    await notify({
      userId: req.user!.id,
      type: 'BOOKING_CANCELLED',
      title: 'Booking cancelled',
      body: `${slot.ground_name} - ${slot.court_name}, ${slot.slot_date} ${slot.start_time}`,
      link: '/player/bookings',
    });
    if (slot.owner_user_id) {
      await notify({
        userId: slot.owner_user_id,
        type: 'BOOKING_CANCELLED',
        title: 'A player cancelled a booking',
        body: `${slot.court_name}, ${slot.slot_date} ${slot.start_time}`,
        link: '/owner/bookings',
      });
    }
    res.json({ booking: await bookingDetail(req.params.id) });
  }),
);

/** Owner lists bookings of their organisation. */
export async function ownerBookings(organisationId: string, status?: string) {
  const params: unknown[] = [organisationId];
  let where = `WHERE g.organisation_id = ?`;
  if (status) {
    where += ' AND b.status = ?';
    params.push(status);
  }
  return all<Record<string, unknown>>(
    `SELECT b.id, b.status, b.purpose, b.amount, b.note, b.rejection_reason, b.match_id, b.created_at,
            sl.slot_date, sl.start_time, sl.end_time, c.name AS court_name,
            g.name AS ground_name, u.full_name AS player_name, u.player_id, u.mobile AS player_mobile,
            (SELECT p.status FROM payments p WHERE p.booking_id = b.id ORDER BY p.created_at DESC LIMIT 1) AS payment_status
     FROM bookings b
     JOIN booking_slots sl ON sl.id = b.slot_id
     JOIN courts c ON c.id = sl.court_id
     JOIN facilities f ON f.id = c.facility_id
     JOIN grounds g ON g.id = f.ground_id
     JOIN users u ON u.id = b.player_id
     ${where} ORDER BY b.created_at DESC LIMIT 200`,
    params,
  );
}
