import { Router } from 'express';
import { z } from 'zod';
import { all, one, run, transaction } from '../db.js';
import { audit, requireAuth, requireRole } from '../auth.js';
import { asyncH, badRequest, conflict, forbidden, id, notFound, nowIso, todayIso } from '../http.js';
import { notify } from '../notify.js';
import { ownerBookings } from './bookings.js';
import { findCityById } from '../services/locations.js';

export const ownerRouter = Router();

ownerRouter.use(requireAuth, requireRole('OWNER'));

function orgId(req: { user?: { organisationId?: string | null } }): string {
  const id = req.user?.organisationId;
  if (!id) throw forbidden('This account is not linked to an organisation.');
  return id;
}

async function ownGround(groundId: string, organisationId: string) {
  const ground = await one<Record<string, unknown>>('SELECT * FROM grounds WHERE id = ? AND organisation_id = ?', [
    groundId,
    organisationId,
  ]);
  if (!ground) throw notFound('Ground not found in your organisation.');
  return ground;
}

async function ownCourt(courtId: string, organisationId: string) {
  const court = await one<Record<string, unknown>>(
    `SELECT c.*, f.ground_id FROM courts c JOIN facilities f ON f.id = c.facility_id
     JOIN grounds g ON g.id = f.ground_id WHERE c.id = ? AND g.organisation_id = ?`,
    [courtId, organisationId],
  );
  if (!court) throw notFound('Court not found in your organisation.');
  return court;
}

ownerRouter.get(
  '/organisation',
  asyncH(async (req, res) => {
    const organisation = await one<Record<string, unknown>>('SELECT * FROM organisations WHERE id = ?', [orgId(req)]);
    if (!organisation) throw notFound('Organisation not found.');
    res.json({
      organisation: {
        id: organisation.id,
        name: organisation.name,
        orgCode: organisation.org_code,
        status: organisation.status,
        address: organisation.address,
        city: organisation.city,
        contactEmail: organisation.contact_email,
        contactMobile: organisation.contact_mobile,
        createdAt: organisation.created_at,
      },
    });
  }),
);

ownerRouter.patch(
  '/organisation',
  asyncH(async (req, res) => {
    const body = z
      .object({
        name: z.string().min(2).max(120).optional(),
        address: z.string().max(200).nullable().optional(),
        city: z.string().max(80).nullable().optional(),
        contactEmail: z.string().email().nullable().optional(),
        contactMobile: z.string().max(20).nullable().optional(),
      })
      .parse(req.body);
    await run(
      `UPDATE organisations SET name = COALESCE(?, name), address = COALESCE(?, address), city = COALESCE(?, city),
        contact_email = COALESCE(?, contact_email), contact_mobile = COALESCE(?, contact_mobile) WHERE id = ?`,
      [body.name ?? null, body.address ?? null, body.city ?? null, body.contactEmail ?? null, body.contactMobile ?? null, orgId(req)],
    );
    await audit(req.user, 'ORGANISATION_UPDATED', 'ORGANISATION', orgId(req), {}, req.ip);
    res.json({ ok: true });
  }),
);

ownerRouter.get(
  '/home',
  asyncH(async (req, res) => {
    const organisationId = orgId(req);
    const organisation = await one<Record<string, unknown>>('SELECT * FROM organisations WHERE id = ?', [organisationId]);
    const grounds = await all<Record<string, unknown>>(
      `SELECT g.id, g.name, g.city, g.photo_url, g.status,
              (SELECT COUNT(*) FROM facilities f WHERE f.ground_id = g.id) AS facility_count
       FROM grounds g WHERE g.organisation_id = ? ORDER BY g.name`,
      [organisationId],
    );
    const facilityCount = await one<{ count: number }>(
      `SELECT COUNT(*) AS count FROM facilities f JOIN grounds g ON g.id = f.ground_id WHERE g.organisation_id = ?`,
      [organisationId],
    );
    const bookings = await ownerBookings(organisationId);
    const today = todayIso();
    const revenue = await one<{ total: number }>(
      `SELECT COALESCE(SUM(b.amount), 0) AS total FROM bookings b
       JOIN booking_slots sl ON sl.id = b.slot_id
       JOIN courts c ON c.id = sl.court_id
       JOIN facilities f ON f.id = c.facility_id
       JOIN grounds g ON g.id = f.ground_id
       WHERE g.organisation_id = ? AND b.status IN ('CONFIRMED','COMPLETED')`,
      [organisationId],
    );
    const openSlots = await one<{ count: number }>(
      `SELECT COUNT(*) AS count FROM booking_slots sl
       JOIN courts c ON c.id = sl.court_id JOIN facilities f ON f.id = c.facility_id
       JOIN grounds g ON g.id = f.ground_id
       WHERE g.organisation_id = ? AND sl.status = 'AVAILABLE' AND sl.slot_date >= ?`,
      [organisationId, today],
    );
    const notifications = await all<Record<string, unknown>>(
      'SELECT id, type, title, body, link, read_at, created_at FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 5',
      [req.user!.id],
    );
    const unread = await one<{ count: number }>(
      'SELECT COUNT(*) AS count FROM notifications WHERE user_id = ? AND read_at IS NULL',
      [req.user!.id],
    );
    res.json({
      organisation: organisation
        ? {
            id: organisation.id,
            name: organisation.name,
            orgCode: organisation.org_code,
            status: organisation.status,
            city: organisation.city,
          }
        : null,
      grounds,
      stats: {
        grounds: grounds.length,
        facilities: Number(facilityCount?.count ?? 0),
        totalBookings: bookings.length,
        todayBookings: bookings.filter((row) => row.slot_date === today).length,
        upcomingBookings: bookings.filter((row) => String(row.slot_date) > today).length,
        pendingRequests: bookings.filter((row) => row.status === 'PENDING').length,
        confirmedBookings: bookings.filter((row) => row.status === 'CONFIRMED').length,
        availableSlots: Number(openSlots?.count ?? 0),
        revenue: Number(revenue?.total ?? 0),
      },
      recentBookings: bookings.slice(0, 6),
      notifications,
      unreadCount: Number(unread?.count ?? 0),
    });
  }),
);

ownerRouter.get(
  '/grounds',
  asyncH(async (req, res) => {
    const grounds = await all<Record<string, unknown>>(
      `SELECT * FROM grounds WHERE organisation_id = ? ORDER BY name`,
      [orgId(req)],
    );
    res.json({ grounds });
  }),
);

ownerRouter.post(
  '/grounds',
  asyncH(async (req, res) => {
    const body = z
      .object({
        name: z.string().min(2).max(120),
        description: z.string().max(600).optional(),
        address: z.string().max(200).optional(),
        city: z.string().min(2).max(80),
        area: z.string().max(80).optional(),
        photoUrl: z.string().max(500).optional(),
        countryId: z.string().max(30).optional(),
        stateId: z.string().max(60).optional(),
        districtId: z.string().max(90).optional(),
        cityId: z.string().max(120).optional(),
        latitude: z.number().min(-90).max(90).optional().nullable(),
        longitude: z.number().min(-180).max(180).optional().nullable(),
        openTime: z.string().regex(/^\d{2}:\d{2}$/).default('06:00'),
        closeTime: z.string().regex(/^\d{2}:\d{2}$/).default('22:00'),
      })
      .parse(req.body);
    let location = { countryId: body.countryId ?? null, stateId: body.stateId ?? null, districtId: body.districtId ?? null, cityId: body.cityId ?? null };
    if (body.cityId) {
      const found = await findCityById(body.cityId);
      if (!found) throw badRequest('Pick a city from the location list.');
      location = { countryId: 'co-in', stateId: found.state_id, districtId: found.district_id, cityId: found.city_id };
    }
    const groundId = id('gnd');
    await run(
      `INSERT INTO grounds (id, organisation_id, name, description, address, city, area, photo_url, open_time, close_time, status, created_at,
         country_id, state_id, district_id, city_id, latitude, longitude)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?, ?, ?, ?, ?, ?)`,
      [
        groundId,
        orgId(req),
        body.name,
        body.description ?? null,
        body.address ?? null,
        body.city,
        body.area ?? null,
        body.photoUrl ?? null,
        body.openTime,
        body.closeTime,
        nowIso(),
        location.countryId,
        location.stateId,
        location.districtId,
        location.cityId,
        body.latitude ?? null,
        body.longitude ?? null,
      ],
    );
    await audit(req.user, 'GROUND_CREATED', 'GROUND', groundId, { name: body.name }, req.ip);
    res.status(201).json({ ground: await one('SELECT * FROM grounds WHERE id = ?', [groundId]) });
  }),
);

ownerRouter.patch(
  '/grounds/:id',
  asyncH(async (req, res) => {
    await ownGround(req.params.id, orgId(req));
    const body = z
      .object({
        name: z.string().min(2).max(120).optional(),
        description: z.string().max(600).nullable().optional(),
        address: z.string().max(200).nullable().optional(),
        city: z.string().max(80).optional(),
        area: z.string().max(80).nullable().optional(),
        photoUrl: z.string().max(500).nullable().optional(),
        countryId: z.string().max(30).nullable().optional(),
        stateId: z.string().max(60).nullable().optional(),
        districtId: z.string().max(90).nullable().optional(),
        cityId: z.string().max(120).nullable().optional(),
        latitude: z.number().min(-90).max(90).nullable().optional(),
        longitude: z.number().min(-180).max(180).nullable().optional(),
        openTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
        closeTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
        status: z.enum(['ACTIVE', 'MAINTENANCE', 'INACTIVE']).optional(),
      })
      .parse(req.body);
    let cityId = body.cityId ?? null;
    let stateId = body.stateId ?? null;
    let districtId = body.districtId ?? null;
    if (body.cityId) {
      const found = await findCityById(body.cityId);
      if (!found) throw badRequest('Pick a city from the location list.');
      cityId = found.city_id;
      districtId = found.district_id;
      stateId = found.state_id;
    }
    await run(
      `UPDATE grounds SET name = COALESCE(?, name), description = COALESCE(?, description), address = COALESCE(?, address),
        city = COALESCE(?, city), area = COALESCE(?, area), photo_url = COALESCE(?, photo_url),
        open_time = COALESCE(?, open_time), close_time = COALESCE(?, close_time), status = COALESCE(?, status),
        country_id = COALESCE(?, country_id), state_id = COALESCE(?, state_id),
        district_id = COALESCE(?, district_id), city_id = COALESCE(?, city_id),
        latitude = COALESCE(?, latitude), longitude = COALESCE(?, longitude)
       WHERE id = ?`,
      [
        body.name ?? null,
        body.description ?? null,
        body.address ?? null,
        body.city ?? null,
        body.area ?? null,
        body.photoUrl ?? null,
        body.openTime ?? null,
        body.closeTime ?? null,
        body.status ?? null,
        body.countryId ?? null,
        stateId,
        districtId,
        cityId,
        body.latitude ?? null,
        body.longitude ?? null,
        req.params.id,
      ],
    );
    res.json({ ground: await one('SELECT * FROM grounds WHERE id = ?', [req.params.id]) });
  }),
);

ownerRouter.get(
  '/facilities',
  asyncH(async (req, res) => {
    const facilities = await all<Record<string, unknown>>(
      `SELECT f.*, g.name AS ground_name,
              (SELECT COUNT(*) FROM courts c WHERE c.facility_id = f.id) AS court_count
       FROM facilities f JOIN grounds g ON g.id = f.ground_id
       WHERE g.organisation_id = ? ORDER BY g.name, f.name`,
      [orgId(req)],
    );
    const withSports = await Promise.all(facilities.map(async (facility) => ({
      ...facility,
      sports: await all<{ id: string; name: string }>(
        `SELECT s.id, s.name FROM facility_sports fs JOIN sports s ON s.id = fs.sport_id WHERE fs.facility_id = ?`,
        [facility.id],
      ),
      courts: await all<Record<string, unknown>>('SELECT * FROM courts WHERE facility_id = ? ORDER BY name', [facility.id]),
    })));
    res.json({ facilities: withSports });
  }),
);

async function createFacility(organisationId: string, body: z.infer<typeof facilityBody>, actorId: string) {
  return transaction(async () => {
    const ground = await ownGround(body.groundId, organisationId);
    const facilityId = id('fac');
    await run(
      `INSERT INTO facilities (id, ground_id, name, type, description, photo_url, capacity, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?)`,
      [
        facilityId,
        ground.id,
        body.name,
        body.type,
        body.description ?? null,
        body.photoUrl ?? null,
        body.capacity ?? 10,
        nowIso(),
      ],
    );
    for (const sportId of body.sportIds ?? []) {
      if (!await one('SELECT 1 FROM sports WHERE id = ?', [sportId])) continue;
      await run('INSERT INTO facility_sports (facility_id, sport_id) VALUES (?, ?) ON CONFLICT DO NOTHING', [facilityId, sportId]);
    }
    const courtNames = body.courtNames?.length ? body.courtNames : [`${body.name} Court 1`];
    for (const courtName of courtNames) {
      await run(
        `INSERT INTO courts (id, facility_id, name, surface, price_per_hour, capacity, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE', ?)`,
        [id('crt'), facilityId, courtName, body.surface ?? null, body.pricePerHour ?? 0, body.capacity ?? 10, nowIso()],
      );
    }
    await audit({ id: actorId, role: 'OWNER', fullName: '', status: 'ACTIVE' }, 'FACILITY_CREATED', 'FACILITY', facilityId, { groundId: ground.id }, undefined);
    return facilityId;
  });
}

const facilityBody = z.object({
  groundId: z.string().min(3),
  name: z.string().min(2).max(100),
  type: z.enum(['INDOOR', 'OUTDOOR']),
  description: z.string().max(600).optional(),
  photoUrl: z.string().max(500).optional(),
  capacity: z.number().int().min(1).max(100000).optional(),
  sportIds: z.array(z.string()).max(10).optional(),
  courtNames: z.array(z.string().min(1).max(60)).max(20).optional(),
  pricePerHour: z.number().min(0).max(1000000).optional(),
  surface: z.string().max(60).optional(),
});

ownerRouter.post(
  '/facilities',
  asyncH(async (req, res) => {
    const body = facilityBody.parse(req.body);
    const facilityId = await createFacility(orgId(req), body, req.user!.id);
    res.status(201).json({ facility: await one('SELECT * FROM facilities WHERE id = ?', [facilityId]) });
  }),
);

ownerRouter.post(
  '/facilities/:id/courts',
  asyncH(async (req, res) => {
    const facility = await one<{ id: string; ground_id: string }>(
      `SELECT f.id, f.ground_id FROM facilities f JOIN grounds g ON g.id = f.ground_id
       WHERE f.id = ? AND g.organisation_id = ?`,
      [req.params.id, orgId(req)],
    );
    if (!facility) throw notFound('Facility not found in your organisation.');
    const body = z
      .object({
        name: z.string().min(2).max(60),
        surface: z.string().max(60).optional(),
        pricePerHour: z.number().min(0).max(1000000).default(0),
        capacity: z.number().int().min(1).max(100000).default(10),
      })
      .parse(req.body);
    const courtId = id('crt');
    await run(
      `INSERT INTO courts (id, facility_id, name, surface, price_per_hour, capacity, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE', ?)`,
      [courtId, facility.id, body.name, body.surface ?? null, body.pricePerHour, body.capacity, nowIso()],
    );
    res.status(201).json({ court: await one('SELECT * FROM courts WHERE id = ?', [courtId]) });
  }),
);

ownerRouter.patch(
  '/courts/:id',
  asyncH(async (req, res) => {
    await ownCourt(req.params.id, orgId(req));
    const body = z
      .object({
        name: z.string().min(2).max(60).optional(),
        pricePerHour: z.number().min(0).max(1000000).optional(),
        capacity: z.number().int().min(1).max(100000).optional(),
        status: z.enum(['ACTIVE', 'MAINTENANCE', 'INACTIVE']).optional(),
        surface: z.string().max(60).nullable().optional(),
      })
      .parse(req.body);
    await run(
      `UPDATE courts SET name = COALESCE(?, name), price_per_hour = COALESCE(?, price_per_hour),
        capacity = COALESCE(?, capacity), status = COALESCE(?, status), surface = COALESCE(?, surface) WHERE id = ?`,
      [body.name ?? null, body.pricePerHour ?? null, body.capacity ?? null, body.status ?? null, body.surface ?? null, req.params.id],
    );
    res.json({ court: await one('SELECT * FROM courts WHERE id = ?', [req.params.id]) });
  }),
);

ownerRouter.get(
  '/bookings',
  asyncH(async (req, res) => {
    const status = String(req.query.status ?? '');
    const rows = await ownerBookings(orgId(req), status || undefined);
    res.json({
      bookings: rows.map((row) => ({
        id: row.id,
        status: row.status,
        purpose: row.purpose,
        amount: row.amount,
        note: row.note,
        rejectionReason: row.rejection_reason,
        matchId: row.match_id,
        createdAt: row.created_at,
        slot: { date: row.slot_date, startTime: row.start_time, endTime: row.end_time },
        court: row.court_name,
        ground: row.ground_name,
        player: { name: row.player_name, playerId: row.player_id, mobile: row.player_mobile },
        paymentStatus: row.payment_status ?? 'PENDING',
      })),
    });
  }),
);

async function decideBooking(bookingId: string, organisationId: string, accept: boolean, reason?: string) {
  const booking = await one<Record<string, unknown>>(
    `SELECT b.*, sl.slot_date, sl.start_time, c.name AS court_name, g.name AS ground_name, g.organisation_id
     FROM bookings b JOIN booking_slots sl ON sl.id = b.slot_id
     JOIN courts c ON c.id = sl.court_id JOIN facilities f ON f.id = c.facility_id
     JOIN grounds g ON g.id = f.ground_id WHERE b.id = ?`,
    [bookingId],
  );
  if (!booking) throw notFound('Booking not found.');
  if (booking.organisation_id !== organisationId) throw forbidden();
  if (booking.status !== 'PENDING') throw conflict('This booking is already decided.');
  await run('UPDATE bookings SET status = ?, rejection_reason = ?, decided_at = ?, updated_at = ? WHERE id = ?', [
    accept ? 'CONFIRMED' : 'REJECTED',
    accept ? null : reason ?? 'Owner rejected the request.',
    nowIso(),
    nowIso(),
    bookingId,
  ]);
  await run(`UPDATE payments SET status = ? WHERE booking_id = ? AND status = 'PENDING'`, [
    accept ? 'PAID' : 'FAILED',
    bookingId,
  ]);
  await notify({
    userId: String(booking.player_id),
    type: accept ? 'BOOKING_CONFIRMED' : 'BOOKING_REJECTED',
    title: accept ? 'Booking confirmed' : 'Booking rejected',
    body: `${booking.ground_name} - ${booking.court_name}, ${booking.slot_date} ${booking.start_time}${
      accept ? '' : `. ${reason ?? ''}`
    }`,
    link: '/player/bookings',
  });
  return booking;
}

ownerRouter.post(
  '/bookings/:id/accept',
  asyncH(async (req, res) => {
    const booking = await decideBooking(req.params.id, orgId(req), true);
    await audit(req.user, 'BOOKING_ACCEPTED', 'BOOKING', req.params.id, {}, req.ip);
    res.json({ booking: { id: booking.id, status: 'CONFIRMED' } });
  }),
);

ownerRouter.post(
  '/bookings/:id/reject',
  asyncH(async (req, res) => {
    const body = z.object({ reason: z.string().min(3).max(200) }).parse(req.body);
    const booking = await decideBooking(req.params.id, orgId(req), false, body.reason);
    await audit(req.user, 'BOOKING_REJECTED', 'BOOKING', req.params.id, { reason: body.reason }, req.ip);
    res.json({ booking: { id: booking.id, status: 'REJECTED' } });
  }),
);

ownerRouter.get(
  '/slots',
  asyncH(async (req, res) => {
    const date = String(req.query.date ?? todayIso());
    const slots = await all<Record<string, unknown>>(
      `SELECT sl.*, c.name AS court_name, f.name AS facility_name, g.name AS ground_name,
              (SELECT b.status FROM bookings b WHERE b.slot_id = sl.id AND b.status IN ('PENDING','CONFIRMED','COMPLETED') LIMIT 1) AS booking_status
       FROM booking_slots sl JOIN courts c ON c.id = sl.court_id
       JOIN facilities f ON f.id = c.facility_id JOIN grounds g ON g.id = f.ground_id
       WHERE g.organisation_id = ? AND sl.slot_date = ? ORDER BY c.name, sl.start_time`,
      [orgId(req), date],
    );
    const courts = await all<Record<string, unknown>>(
      `SELECT c.id, c.name, c.price_per_hour, f.name AS facility_name, f.type
       FROM courts c JOIN facilities f ON f.id = c.facility_id JOIN grounds g ON g.id = f.ground_id
       WHERE g.organisation_id = ? ORDER BY f.name, c.name`,
      [orgId(req)],
    );
    res.json({ date, slots, courts });
  }),
);

/** Creates slots for one court between two times. Existing slots are skipped. */
ownerRouter.post(
  '/slots',
  asyncH(async (req, res) => {
    const body = z
      .object({
        courtId: z.string().min(3),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        fromTime: z.string().regex(/^\d{2}:\d{2}$/),
        toTime: z.string().regex(/^\d{2}:\d{2}$/),
        durationMinutes: z.number().int().min(30).max(240).default(60),
        price: z.number().min(0).max(1000000),
      })
      .parse(req.body);
    const court = await ownCourt(body.courtId, orgId(req));

    const toMinutes = (value: string) => {
      const [hours, minutes] = value.split(':').map(Number);
      return hours * 60 + minutes;
    };
    const start = toMinutes(body.fromTime);
    const end = toMinutes(body.toTime);
    if (end <= start) throw badRequest('End time must be after start time.');

    let created = 0;
    let skipped = 0;
    await transaction(async () => {
      for (let cursor = start; cursor + body.durationMinutes <= end; cursor += body.durationMinutes) {
        const startLabel = `${String(Math.floor(cursor / 60)).padStart(2, '0')}:${String(cursor % 60).padStart(2, '0')}`;
        const endLabelMinutes = cursor + body.durationMinutes;
        const endLabel = `${String(Math.floor(endLabelMinutes / 60)).padStart(2, '0')}:${String(
          endLabelMinutes % 60,
        ).padStart(2, '0')}`;
        const exists = await one('SELECT 1 FROM booking_slots WHERE court_id = ? AND slot_date = ? AND start_time = ?', [
          court.id,
          body.date,
          startLabel,
        ]);
        if (exists) {
          skipped += 1;
          continue;
        }
        await run(
          `INSERT INTO booking_slots (id, court_id, slot_date, start_time, end_time, price, status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 'AVAILABLE', ?)`,
          [id('slt'), court.id, body.date, startLabel, endLabel, body.price, nowIso()],
        );
        created += 1;
      }
    });
    res.status(201).json({ created, skipped });
  }),
);

ownerRouter.post(
  '/slots/:id/status',
  asyncH(async (req, res) => {
    const body = z
      .object({ status: z.enum(['AVAILABLE', 'BLOCKED', 'MAINTENANCE']), note: z.string().max(200).optional() })
      .parse(req.body);
    const slot = await one<Record<string, unknown>>(
      `SELECT sl.* FROM booking_slots sl JOIN courts c ON c.id = sl.court_id
       JOIN facilities f ON f.id = c.facility_id JOIN grounds g ON g.id = f.ground_id
       WHERE sl.id = ? AND g.organisation_id = ?`,
      [req.params.id, orgId(req)],
    );
    if (!slot) throw notFound('Slot not found in your organisation.');
    const active = await one('SELECT 1 FROM bookings WHERE slot_id = ? AND status IN (?, ?, ?)', [
      req.params.id,
      'PENDING',
      'CONFIRMED',
      'COMPLETED',
    ]);
    if (active && body.status !== 'AVAILABLE') throw conflict('This slot has an active booking.');
    await run('UPDATE booking_slots SET status = ?, note = ? WHERE id = ?', [body.status, body.note ?? null, req.params.id]);
    res.json({ ok: true });
  }),
);

ownerRouter.get(
  '/earnings',
  asyncH(async (req, res) => {
    const organisationId = orgId(req);
    const totals = await one<Record<string, unknown>>(
      `SELECT COUNT(*) AS bookings, COALESCE(SUM(b.amount), 0) AS gross
       FROM bookings b JOIN booking_slots sl ON sl.id = b.slot_id
       JOIN courts c ON c.id = sl.court_id JOIN facilities f ON f.id = c.facility_id
       JOIN grounds g ON g.id = f.ground_id
       WHERE g.organisation_id = ? AND b.status IN ('CONFIRMED','COMPLETED')`,
      [organisationId],
    );
    const byCourt = await all<Record<string, unknown>>(
      `SELECT c.name AS court, COUNT(b.id) AS bookings, COALESCE(SUM(b.amount), 0) AS revenue
       FROM courts c LEFT JOIN booking_slots sl ON sl.court_id = c.id
       LEFT JOIN bookings b ON b.slot_id = sl.id AND b.status IN ('CONFIRMED','COMPLETED')
       JOIN facilities f ON f.id = c.facility_id JOIN grounds g ON g.id = f.ground_id
       WHERE g.organisation_id = ? GROUP BY c.id ORDER BY revenue DESC`,
      [organisationId],
    );
    const byMonth = await all<Record<string, unknown>>(
      `SELECT substr(sl.slot_date, 1, 7) AS month, COUNT(b.id) AS bookings, COALESCE(SUM(b.amount), 0) AS revenue
       FROM bookings b JOIN booking_slots sl ON sl.id = b.slot_id
       JOIN courts c ON c.id = sl.court_id JOIN facilities f ON f.id = c.facility_id
       JOIN grounds g ON g.id = f.ground_id
       WHERE g.organisation_id = ? AND b.status IN ('CONFIRMED','COMPLETED')
       GROUP BY month ORDER BY month DESC LIMIT 12`,
      [organisationId],
    );
    res.json({
      totals: { bookings: Number(totals?.bookings ?? 0), gross: Number(totals?.gross ?? 0) },
      byCourt,
      byMonth,
    });
  }),
);

ownerRouter.get(
  '/match-bookings',
  asyncH(async (req, res) => {
    const rows = await all<Record<string, unknown>>(
      `SELECT b.id, b.status, b.amount, m.id AS match_id, m.title, m.scheduled_at, m.status AS match_status,
              sl.slot_date, sl.start_time, c.name AS court_name, g.name AS ground_name
       FROM bookings b JOIN matches m ON m.id = b.match_id
       JOIN booking_slots sl ON sl.id = b.slot_id JOIN courts c ON c.id = sl.court_id
       JOIN facilities f ON f.id = c.facility_id JOIN grounds g ON g.id = f.ground_id
       WHERE g.organisation_id = ? ORDER BY m.scheduled_at DESC`,
      [orgId(req)],
    );
    res.json({ matchBookings: rows });
  }),
);
