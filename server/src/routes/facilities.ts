import { Router } from 'express';
import { all, one } from '../db.js';
import { asyncH, notFound, todayIso } from '../http.js';
import { topRankings } from '../services/rankings.js';

export const facilitiesRouter = Router();

interface GroundRow {
  id: string;
  name: string;
  description: string | null;
  address: string | null;
  city: string | null;
  area: string | null;
  photo_url: string | null;
  open_time: string;
  close_time: string;
  organisation_id: string;
  organisation_name: string;
  org_code: string;
  contact_mobile: string | null;
}

export async function groundDetail(groundId: string) {
  const ground = await one<GroundRow>(
    `SELECT g.*, o.name AS organisation_name, o.org_code, o.contact_mobile
     FROM grounds g JOIN organisations o ON o.id = g.organisation_id
     WHERE g.id = ?`,
    [groundId],
  );
  if (!ground) return null;

  const facilities = await all<Record<string, unknown>>(
    'SELECT * FROM facilities WHERE ground_id = ? ORDER BY type, name',
    [groundId],
  );
  const result = await Promise.all(facilities.map(async (facility) => {
    const courts = await all<Record<string, unknown>>(
      `SELECT c.*, (SELECT COUNT(*) FROM booking_slots sl WHERE sl.court_id = c.id AND sl.status = 'AVAILABLE') AS open_slots
       FROM courts c WHERE c.facility_id = ? ORDER BY c.name`,
      [facility.id],
    );
    const sports = await all<Record<string, unknown>>(
      `SELECT s.id, s.name, s.category FROM facility_sports fs JOIN sports s ON s.id = fs.sport_id
       WHERE fs.facility_id = ? ORDER BY s.name`,
      [facility.id],
    );
    return {
      id: facility.id,
      name: facility.name,
      type: facility.type,
      description: facility.description,
      photoUrl: facility.photo_url,
      capacity: facility.capacity,
      status: facility.status,
      courts: courts.map((court) => ({
        id: court.id,
        name: court.name,
        surface: court.surface,
        pricePerHour: court.price_per_hour,
        capacity: court.capacity,
        status: court.status,
        openSlots: Number(court.open_slots ?? 0),
      })),
      sports,
    };
  }));

  return {
    id: ground.id,
    name: ground.name,
    description: ground.description,
    address: ground.address,
    city: ground.city,
    area: ground.area,
    photoUrl: ground.photo_url,
    openTime: ground.open_time,
    closeTime: ground.close_time,
    organisation: {
      id: ground.organisation_id,
      name: ground.organisation_name,
      orgCode: ground.org_code,
      contactMobile: ground.contact_mobile,
    },
    facilities: result,
    supportedSports: [...new Set(result.flatMap((facility) => (facility.sports as Array<{ name: string }>).map((sport) => sport.name)))],
    minPrice: Math.min(...result.flatMap((facility) => (facility.courts as Array<{ pricePerHour: number }>).map((court) => court.pricePerHour)), 0),
  };
}

facilitiesRouter.get(
  '/rankings',
  asyncH(async (req, res) => {
    const sport = String(req.query.sport ?? '').trim() || undefined;
    res.json({ rankings: await topRankings(sport, 100) });
  }),
);

facilitiesRouter.get('/sports', async (_req, res) => {
  const sports = await all<Record<string, unknown>>(
    'SELECT id, name, category, participation, scoring_notes, min_players, max_players, icon FROM sports WHERE is_active = 1 ORDER BY category, name',
  );
  res.json({ sports });
});

facilitiesRouter.get(
  '/facilities',
  asyncH(async (req, res) => {
    const q = String(req.query.q ?? '').trim().toLowerCase();
    const city = String(req.query.city ?? '').trim().toLowerCase();
    const sport = String(req.query.sport ?? '').trim();
    const type = String(req.query.type ?? '').trim().toUpperCase();
    const date = String(req.query.date ?? todayIso());

    const params: unknown[] = [];
    let sql = `SELECT DISTINCT g.id
               FROM grounds g
               JOIN organisations o ON o.id = g.organisation_id
               JOIN facilities f ON f.ground_id = g.id
               LEFT JOIN facility_sports fs ON fs.facility_id = f.id
               WHERE g.status = 'ACTIVE' AND o.status <> 'SUSPENDED'`;
    if (q) {
      sql += ' AND (lower(g.name) LIKE ? OR lower(g.city) LIKE ? OR lower(g.area) LIKE ?)';
      params.push(`%${q}%`, `%${q}%`, `%${q}%`);
    }
    if (city) {
      sql += ' AND lower(g.city) = ?';
      params.push(city);
    }
    if (sport) {
      sql += ' AND fs.sport_id = ?';
      params.push(sport);
    }
    if (type === 'INDOOR' || type === 'OUTDOOR') {
      sql += ' AND f.type = ?';
      params.push(type);
    }
    sql += ' ORDER BY g.name LIMIT 50';

    const ids = (await all<{ id: string }>(sql, params)).map((row) => row.id);
    const grounds = await Promise.all(ids.map(async (groundId) => {
      const detail = (await groundDetail(groundId))!;
      const openToday = await one<{ count: number }>(
        `SELECT COUNT(*) AS count FROM booking_slots sl
         JOIN courts c ON c.id = sl.court_id
         JOIN facilities f ON f.id = c.facility_id
         WHERE f.ground_id = ? AND sl.slot_date = ? AND sl.status = 'AVAILABLE'
           AND NOT EXISTS (SELECT 1 FROM bookings b WHERE b.slot_id = sl.id AND b.status IN ('PENDING','CONFIRMED','COMPLETED'))`,
        [groundId, date],
      );
      return { ...detail, openSlotsOnDate: Number(openToday?.count ?? 0), date };
    }));

    const cities = (await all<{ city: string }>(
      `SELECT DISTINCT city FROM grounds WHERE city IS NOT NULL AND status = 'ACTIVE' ORDER BY city`,
    )).map((row) => row.city);

    res.json({ grounds, cities });
  }),
);

facilitiesRouter.get(
  '/facilities/:id',
  asyncH(async (req, res) => {
    const facility = await one<{ ground_id: string }>('SELECT ground_id FROM facilities WHERE id = ?', [req.params.id]);
    if (!facility) throw notFound('Facility not found.');
    const ground = await groundDetail(String(facility.ground_id));
    const single = ground?.facilities.find((item) => item.id === req.params.id) ?? null;
    res.json({ ground, facility: single });
  }),
);

/** Slots for one court on one date. */
facilitiesRouter.get(
  '/courts/:courtId/slots',
  asyncH(async (req, res) => {
    const date = String(req.query.date ?? todayIso());
    const court = await one<Record<string, unknown>>(
      `SELECT c.id, c.name, c.price_per_hour, f.name AS facility_name, f.type, g.name AS ground_name, g.id AS ground_id
       FROM courts c JOIN facilities f ON f.id = c.facility_id JOIN grounds g ON g.id = f.ground_id
       WHERE c.id = ?`,
      [req.params.courtId],
    );
    if (!court) throw notFound('Court not found.');
    const slots = await all<Record<string, unknown>>(
      `SELECT sl.id, sl.slot_date, sl.start_time, sl.end_time, sl.price, sl.status,
              (SELECT b.status FROM bookings b WHERE b.slot_id = sl.id AND b.status IN ('PENDING','CONFIRMED','COMPLETED') LIMIT 1) AS booking_status
       FROM booking_slots sl WHERE sl.court_id = ? AND sl.slot_date = ? ORDER BY sl.start_time`,
      [req.params.courtId, date],
    );
    res.json({
      court: {
        id: court.id,
        name: court.name,
        facilityName: court.facility_name,
        type: court.type,
        groundId: court.ground_id,
        groundName: court.ground_name,
        pricePerHour: court.price_per_hour,
      },
      date,
      slots: slots.map((slot) => ({
        id: slot.id,
        date: slot.slot_date,
        startTime: slot.start_time,
        endTime: slot.end_time,
        price: slot.price,
        status: slot.booking_status ? 'BOOKED' : slot.status,
      })),
    });
  }),
);

/** All slots for a facility on one date, grouped by court. */
facilitiesRouter.get(
  '/facilities/:id/slots',
  asyncH(async (req, res) => {
    const date = String(req.query.date ?? todayIso());
    const facility = await one<{ ground_id: string }>('SELECT ground_id FROM facilities WHERE id = ?', [req.params.id]);
    if (!facility) throw notFound('Facility not found.');
    const courts = await all<Record<string, unknown>>(
      'SELECT id, name, price_per_hour FROM courts WHERE facility_id = ? AND status = ? ORDER BY name',
      [req.params.id, 'ACTIVE'],
    );
    const payload = await Promise.all(courts.map(async (court) => ({
      court: { id: court.id, name: court.name, pricePerHour: court.price_per_hour },
      slots: (await all<Record<string, unknown>>(
        `SELECT sl.id, sl.start_time, sl.end_time, sl.price, sl.status,
                (SELECT b.status FROM bookings b WHERE b.slot_id = sl.id AND b.status IN ('PENDING','CONFIRMED','COMPLETED') LIMIT 1) AS booking_status
         FROM booking_slots sl WHERE sl.court_id = ? AND sl.slot_date = ? ORDER BY sl.start_time`,
        [court.id, date],
      )).map((slot) => ({
        id: slot.id,
        startTime: slot.start_time,
        endTime: slot.end_time,
        price: slot.price,
        status: slot.booking_status ? 'BOOKED' : slot.status,
      })),
    })));
    res.json({ date, courts: payload });
  }),
);

facilitiesRouter.get(
  '/grounds/:id',
  asyncH(async (req, res) => {
    const ground = await groundDetail(req.params.id);
    if (!ground) throw notFound('Ground not found.');
    res.json({ ground });
  }),
);
