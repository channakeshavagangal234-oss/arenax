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
  country_id: string | null;
  state_id: string | null;
  district_id: string | null;
  city_id: string | null;
  latitude: number | null;
  longitude: number | null;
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

  const location = ground.city_id
    ? await one<{ stateId: string; stateName: string; districtId: string; districtName: string; cityName: string }>(
        `SELECT s.id AS stateId, s.name AS stateName, d.id AS districtId, d.name AS districtName, c.name AS cityName
         FROM cities c JOIN districts d ON d.id = c.district_id JOIN states s ON s.id = d.state_id
         WHERE c.id = ?`,
        [ground.city_id],
      )
    : undefined;

  return {
    id: ground.id,
    name: ground.name,
    description: ground.description,
    address: ground.address,
    city: ground.city,
    area: ground.area,
    latitude: ground.latitude ?? null,
    longitude: ground.longitude ?? null,
    countryId: (ground.country_id as string | null) ?? null,
    stateId: location?.stateId ?? (ground.state_id as string | null) ?? null,
    stateName: location?.stateName ?? null,
    districtId: location?.districtId ?? (ground.district_id as string | null) ?? null,
    districtName: location?.districtName ?? null,
    cityId: (ground.city_id as string | null) ?? null,
    cityName: location?.cityName ?? ground.city ?? null,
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

function distanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (value: number) => (value * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return Math.round(6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 10) / 10;
}

facilitiesRouter.get(
  '/facilities',
  asyncH(async (req, res) => {
    const q = String(req.query.q ?? '').trim().toLowerCase();
    const city = String(req.query.city ?? '').trim().toLowerCase();
    const sport = String(req.query.sport ?? '').trim();
    const type = String(req.query.type ?? '').trim().toUpperCase();
    const date = String(req.query.date ?? todayIso());
    const countryId = String(req.query.countryId ?? '').trim();
    const stateId = String(req.query.stateId ?? '').trim();
    const districtId = String(req.query.districtId ?? '').trim();
    const cityId = String(req.query.cityId ?? '').trim();
    const latRaw = String(req.query.lat ?? '').trim();
    const lngRaw = String(req.query.lng ?? '').trim();
    const lat = Number(latRaw);
    const lng = Number(lngRaw);
    const hasOrigin = latRaw !== '' && lngRaw !== '' && Number.isFinite(lat) && Number.isFinite(lng);
    const radiusRaw = Number(req.query.radiusKm);
    const radiusKm = Number.isFinite(radiusRaw) && radiusRaw > 0 ? radiusRaw : null;
    const sort = String(req.query.sort ?? '').trim().toLowerCase();

    const params: unknown[] = [];
    let sql = `SELECT DISTINCT g.id
               FROM grounds g
               JOIN organisations o ON o.id = g.organisation_id
               JOIN facilities f ON f.ground_id = g.id
               LEFT JOIN facility_sports fs ON fs.facility_id = f.id
               LEFT JOIN cities ct ON ct.id = g.city_id
               LEFT JOIN districts d ON d.id = ct.district_id
               LEFT JOIN states st ON st.id = d.state_id
               WHERE g.status = 'ACTIVE' AND o.status <> 'SUSPENDED'`;
    if (q) {
      sql += ' AND (lower(g.name) LIKE ? OR lower(g.city) LIKE ? OR lower(g.area) LIKE ? OR lower(g.address) LIKE ? OR lower(ct.name) LIKE ? OR lower(d.name) LIKE ? OR lower(st.name) LIKE ?)';
      params.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
    }
    if (city) {
      sql += ' AND lower(g.city) = ?';
      params.push(city);
    }
    if (countryId) {
      sql += ' AND g.country_id = ?';
      params.push(countryId);
    }
    if (stateId) {
      sql += ' AND (st.id = ? OR g.state_id = ?)';
      params.push(stateId, stateId);
    }
    if (districtId) {
      sql += ' AND (d.id = ? OR g.district_id = ?)';
      params.push(districtId, districtId);
    }
    if (cityId) {
      sql += ' AND g.city_id = ?';
      params.push(cityId);
    }
    if (sport) {
      sql += ' AND fs.sport_id = ?';
      params.push(sport);
    }
    if (type === 'INDOOR' || type === 'OUTDOOR') {
      sql += ' AND f.type = ?';
      params.push(type);
    }
    sql += ' ORDER BY g.name LIMIT 200';

    const ids = (await all<{ id: string }>(sql, params)).map((row) => row.id);
    let grounds = await Promise.all(ids.map(async (groundId) => {
      const detail = (await groundDetail(groundId))!;
      const openToday = await one<{ count: number }>(
        `SELECT COUNT(*) AS count FROM booking_slots sl
         JOIN courts c ON c.id = sl.court_id
         JOIN facilities f ON f.id = c.facility_id
         WHERE f.ground_id = ? AND sl.slot_date = ? AND sl.status = 'AVAILABLE'
           AND NOT EXISTS (SELECT 1 FROM bookings b WHERE b.slot_id = sl.id AND b.status IN ('PENDING','CONFIRMED','COMPLETED'))`,
        [groundId, date],
      );
      const groundLat = detail.latitude === null || detail.latitude === undefined ? null : Number(detail.latitude);
      const groundLng = detail.longitude === null || detail.longitude === undefined ? null : Number(detail.longitude);
      const distance =
        hasOrigin && groundLat !== null && groundLng !== null
          ? distanceKm(lat, lng, groundLat, groundLng)
          : null;
      return { ...detail, openSlotsOnDate: Number(openToday?.count ?? 0), date, distanceKm: distance };
    }));

    if (hasOrigin) {
      grounds = grounds.filter(
        (ground) =>
          ground.distanceKm !== null && (radiusKm === null || ground.distanceKm <= radiusKm),
      );
      grounds.sort((a, b) => Number(a.distanceKm) - Number(b.distanceKm));
    } else if (sort === 'distance') {
      grounds.sort((a, b) => (a.distanceKm ?? Number.MAX_SAFE_INTEGER) - (b.distanceKm ?? Number.MAX_SAFE_INTEGER));
    } else if (sort === 'price') {
      grounds.sort((a, b) => a.minPrice - b.minPrice);
    }

    const cities = (await all<{ city: string }>(
      `SELECT DISTINCT city FROM grounds WHERE city IS NOT NULL AND status = 'ACTIVE' ORDER BY city`,
    )).map((row) => row.city);

    res.json({ grounds, cities });
  }),
);

/** Light list for pickers such as the challenge form. */
facilitiesRouter.get(
  '/grounds/options',
  asyncH(async (req, res) => {
    const city = String(req.query.city ?? '').trim();
    const sport = String(req.query.sport ?? '').trim();
    const params: unknown[] = [];
    let sql = `SELECT DISTINCT g.id, g.name, g.city, g.area, g.address
               FROM grounds g`;
    if (sport) {
      sql += ` JOIN facilities f ON f.ground_id = g.id JOIN facility_sports fs ON fs.facility_id = f.id`;
    }
    sql += ` WHERE g.status = 'ACTIVE'`;
    if (sport) {
      sql += ' AND fs.sport_id = ?';
      params.push(sport);
    }
    if (city) {
      sql += ' AND lower(g.city) = lower(?)';
      params.push(city);
    }
    sql += ' ORDER BY g.name LIMIT 200';
    res.json({ grounds: await all<Record<string, unknown>>(sql, params) });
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
