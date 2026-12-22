/**
 * Live data tools for the assistant.
 *
 * Every tool takes the caller's AuthUser and filters inside the SQL.
 * The model never receives a query it can widen: it only picks a tool and arguments.
 */
import { all, one } from '../db.js';
import type { AuthUser, Role } from '../auth.js';
import { todayIso } from '../http.js';
import { pendingChallengesFor } from '../routes/challenges.js';
import { playerMatches } from '../routes/players.js';
import { ownerBookings } from '../routes/bookings.js';

export interface ToolResult {
  tool: string;
  summary: string;
  data: unknown;
}

export interface ToolDefinition {
  name: string;
  roles: Role[];
  description: string;
  run: (user: AuthUser, args: Record<string, unknown>) => ToolResult | Promise<ToolResult>;
}

async function listSports() {
  return all<{ id: string; name: string; category: string }>('SELECT id, name, category FROM sports ORDER BY name');
}

async function findSportId(value: unknown): Promise<string | null> {
  if (typeof value !== 'string' || !value.trim()) return null;
  const raw = value.trim().toLowerCase();
  const sport = await one<{ id: string }>(
    `SELECT id FROM sports WHERE lower(id) = ? OR lower(name) = ? OR lower(name) LIKE ? LIMIT 1`,
    [raw, raw, `%${raw}%`],
  );
  return sport?.id ?? null;
}

function normaliseDate(value: unknown): string {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  if (typeof value === 'string') {
    const lowered = value.toLowerCase();
    if (lowered.includes('tomorrow')) {
      const date = new Date();
      date.setDate(date.getDate() + 1);
      return date.toISOString().slice(0, 10);
    }
    if (lowered.includes('today')) return todayIso();
  }
  return todayIso();
}

export const tools: ToolDefinition[] = [
  {
    name: 'search_available_slots',
    roles: ['PLAYER', 'FACULTY', 'OWNER', 'ADMIN'],
    description: 'Find free booking slots on a date, filtered by sport, city, indoor/outdoor or ground name.',
    run: async (_user, args) => {
      const date = normaliseDate(args.date);
      const sportId = await findSportId(args.sport);
      const city = typeof args.city === 'string' && args.city.trim() ? args.city.trim().toLowerCase() : null;
      const type = typeof args.type === 'string' ? args.type.toUpperCase() : null;
      const query = typeof args.query === 'string' && args.query.trim() ? args.query.trim().toLowerCase() : null;

      const params: unknown[] = [date];
      let sql = `SELECT sl.id AS slot_id, sl.slot_date, sl.start_time, sl.end_time, sl.price,
                        c.id AS court_id, c.name AS court_name, f.type, f.name AS facility_name,
                        g.name AS ground_name, g.city, o.name AS organisation_name,
                        (SELECT s.name FROM facility_sports fs JOIN sports s ON s.id = fs.sport_id
                          WHERE fs.facility_id = f.id ORDER BY s.name LIMIT 1) AS sport_name
                 FROM booking_slots sl
                 JOIN courts c ON c.id = sl.court_id
                 JOIN facilities f ON f.id = c.facility_id
                 JOIN grounds g ON g.id = f.ground_id
                 JOIN organisations o ON o.id = g.organisation_id
                 WHERE sl.status = 'AVAILABLE' AND c.status = 'ACTIVE' AND g.status = 'ACTIVE'
                   AND sl.slot_date = ?
                   AND NOT EXISTS (SELECT 1 FROM bookings b WHERE b.slot_id = sl.id AND b.status IN ('PENDING','CONFIRMED','COMPLETED'))`;
      if (sportId) {
        sql += ' AND EXISTS (SELECT 1 FROM facility_sports fs WHERE fs.facility_id = f.id AND fs.sport_id = ?)';
        params.push(sportId);
      }
      if (city) {
        sql += ' AND lower(g.city) = ?';
        params.push(city);
      }
      if (type === 'INDOOR' || type === 'OUTDOOR') {
        sql += ' AND f.type = ?';
        params.push(type);
      }
      if (query) {
        sql += ' AND (lower(g.name) LIKE ? OR lower(c.name) LIKE ? OR lower(f.name) LIKE ?)';
        params.push(`%${query}%`, `%${query}%`, `%${query}%`);
      }
      sql += ' ORDER BY sl.start_time LIMIT 12';
      const slots = await all(sql, params);
      return {
        tool: 'search_available_slots',
        summary: slots.length
          ? `${slots.length} free slot(s) on ${date}.`
          : `No free slot matches that request on ${date}.`,
        data: { date, slots },
      };
    },
  },
  {
    name: 'search_facilities',
    roles: ['PLAYER', 'FACULTY', 'OWNER', 'ADMIN'],
    description: 'List grounds and indoor/outdoor facilities, with courts, prices and sports.',
    run: async (_user, args) => {
      const city = typeof args.city === 'string' && args.city.trim() ? args.city.trim().toLowerCase() : null;
      const sportId = await findSportId(args.sport);
      const params: unknown[] = [];
      let sql = `SELECT DISTINCT g.id, g.name, g.city, g.area, g.open_time, g.close_time,
                        o.name AS organisation_name,
                        (SELECT MIN(c.price_per_hour) FROM facilities f2 JOIN courts c ON c.facility_id = f2.id
                          WHERE f2.ground_id = g.id) AS min_price,
                        (SELECT GROUP_CONCAT(DISTINCT f3.type) FROM facilities f3 WHERE f3.ground_id = g.id) AS types,
                        (SELECT GROUP_CONCAT(DISTINCT s2.name) FROM facilities f3
                           JOIN facility_sports fs2 ON fs2.facility_id = f3.id
                           JOIN sports s2 ON s2.id = fs2.sport_id WHERE f3.ground_id = g.id) AS sports
                 FROM grounds g
                 JOIN organisations o ON o.id = g.organisation_id
                 LEFT JOIN facilities f ON f.ground_id = g.id
                 LEFT JOIN facility_sports fs ON fs.facility_id = f.id
                 WHERE g.status = 'ACTIVE'`;
      if (city) {
        sql += ' AND lower(g.city) = ?';
        params.push(city);
      }
      if (sportId) {
        sql += ' AND fs.sport_id = ?';
        params.push(sportId);
      }
      sql += ' ORDER BY g.name LIMIT 10';
      const grounds = await all(sql, params);
      return {
        tool: 'search_facilities',
        summary: grounds.length ? `${grounds.length} matching ground(s).` : 'No ground matches that filter.',
        data: { grounds },
      };
    },
  },
  {
    name: 'search_players_by_sport',
    roles: ['PLAYER', 'ADMIN'],
    description: 'Find players interested in one sport. Returns name, player ID and skill level only.',
    run: async (_user, args) => {
      const sportId = await findSportId(args.sport);
      if (!sportId) {
        return { tool: 'search_players_by_sport', summary: 'I could not match that sport name.', data: { players: [], sports: await listSports() } };
      }
      const players = await all<Record<string, unknown>>(
        `SELECT u.id, u.full_name, u.player_id, p.skill_level, p.city, s.name AS sport_name
         FROM player_sports ps
         JOIN users u ON u.id = ps.user_id
         JOIN player_profiles p ON p.user_id = u.id
         JOIN sports s ON s.id = ps.sport_id
         WHERE ps.sport_id = ? AND u.status = 'ACTIVE'
         ORDER BY u.full_name LIMIT 10`,
        [sportId],
      );
      return {
        tool: 'search_players_by_sport',
        summary: players.length ? `${players.length} player(s) play that sport.` : 'No player has listed that sport yet.',
        data: { players },
      };
    },
  },
  {
    name: 'list_my_challenges',
    roles: ['PLAYER'],
    description: 'Challenges sent to this player or to their team, and challenges they sent.',
    run: async (user) => {
      const inbox = await pendingChallengesFor(user.id, 10);
      const sent = await all<Record<string, unknown>>(
        `SELECT ch.id, ch.status, ch.proposed_date, ch.proposed_time, s.name AS sport_name
         FROM challenges ch JOIN sports s ON s.id = ch.sport_id
         WHERE ch.challenger_id = ? ORDER BY ch.created_at DESC LIMIT 10`,
        [user.id],
      );
      return {
        tool: 'list_my_challenges',
        summary: inbox.length ? `${inbox.length} challenge(s) wait for your answer.` : 'No challenge is waiting for you.',
        data: { inbox, sent },
      };
    },
  },
  {
    name: 'get_my_ranking',
    roles: ['PLAYER'],
    description: 'This player\'s ranking points and position per sport, with win/loss statistics.',
    run: async (user) => {
      const rankings = await all<Record<string, unknown>>(
        `SELECT s.name AS sport_name, r.points, r.rank_position, r.wins, r.losses, r.draws, r.matches_played
         FROM rankings r JOIN sports s ON s.id = r.sport_id
         WHERE r.subject_type = 'PLAYER' AND r.subject_id = ? ORDER BY r.points DESC`,
        [user.id],
      );
      const stats = await one<Record<string, unknown>>(
        'SELECT wins, losses, draws, matches_played FROM player_profiles WHERE user_id = ?',
        [user.id],
      );
      return {
        tool: 'get_my_ranking',
        summary: rankings.length ? 'Here is your ranking.' : 'You have no verified match yet, so no ranking exists.',
        data: { rankings, stats },
      };
    },
  },
  {
    name: 'list_my_matches',
    roles: ['PLAYER'],
    description: 'Matches and bookings of this player, with status and result.',
    run: async (user) => {
      const matches = await playerMatches(user.id, 10);
      const bookings = await all<Record<string, unknown>>(
        `SELECT b.id, b.status, b.purpose, sl.slot_date, sl.start_time, c.name AS court_name, g.name AS ground_name
         FROM bookings b JOIN booking_slots sl ON sl.id = b.slot_id JOIN courts c ON c.id = sl.court_id
         JOIN facilities f ON f.id = c.facility_id JOIN grounds g ON g.id = f.ground_id
         WHERE b.player_id = ? ORDER BY sl.slot_date DESC LIMIT 10`,
        [user.id],
      );
      return {
        tool: 'list_my_matches',
        summary: `${matches.length} match(es) and ${bookings.length} booking(s) found.`,
        data: { matches, bookings },
      };
    },
  },
  {
    name: 'list_my_assignments',
    roles: ['FACULTY'],
    description: 'Matches assigned to this faculty member, with report status.',
    run: async (user) => {
      const matches = await all<Record<string, unknown>>(
        `SELECT m.id, m.title, m.scheduled_at, m.status, m.facility_name, fa.status AS assignment_status,
                s.name AS sport_name,
                (SELECT status FROM match_reports r WHERE r.match_id = m.id) AS report_status
         FROM faculty_assignments fa JOIN matches m ON m.id = fa.match_id
         JOIN sports s ON s.id = m.sport_id
         WHERE fa.faculty_user_id = ? ORDER BY m.scheduled_at`,
        [user.id],
      );
      return {
        tool: 'list_my_assignments',
        summary: matches.length ? `${matches.length} match(es) assigned to you.` : 'No match is assigned to you yet.',
        data: { matches },
      };
    },
  },
  {
    name: 'list_my_facilities',
    roles: ['OWNER'],
    description: 'Grounds, facilities, courts and the open bookings of this owner organisation.',
    run: async (user) => {
      const organisationId = user.organisationId;
      if (!organisationId) {
        return { tool: 'list_my_facilities', summary: 'This account has no organisation.', data: { grounds: [] } };
      }
      const grounds = await all<Record<string, unknown>>(
        `SELECT g.id, g.name, g.city, g.status,
                (SELECT COUNT(*) FROM facilities f WHERE f.ground_id = g.id) AS facilities,
                (SELECT COUNT(*) FROM facilities f JOIN courts c ON c.facility_id = f.id WHERE f.ground_id = g.id) AS courts
         FROM grounds g WHERE g.organisation_id = ? ORDER BY g.name`,
        [organisationId],
      );
      const bookings = (await ownerBookings(organisationId)).slice(0, 10).map((row) => ({
        id: row.id,
        status: row.status,
        date: row.slot_date,
        startTime: row.start_time,
        court: row.court_name,
        ground: row.ground_name,
        player: row.player_name,
        amount: row.amount,
      }));
      const revenue = await one<{ total: number }>(
        `SELECT COALESCE(SUM(b.amount), 0) AS total FROM bookings b
         JOIN booking_slots sl ON sl.id = b.slot_id JOIN courts c ON c.id = sl.court_id
         JOIN facilities f ON f.id = c.facility_id JOIN grounds g ON g.id = f.ground_id
         WHERE g.organisation_id = ? AND b.status IN ('CONFIRMED','COMPLETED')`,
        [organisationId],
      );
      return {
        tool: 'list_my_facilities',
        summary: `${grounds.length} ground(s), revenue ₹${Number(revenue?.total ?? 0)}.`,
        data: { grounds, bookings, revenue: Number(revenue?.total ?? 0) },
      };
    },
  },
  {
    name: 'platform_stats',
    roles: ['ADMIN'],
    description: 'Counts of users, bookings, matches, disputes and support tickets.',
    run: async () => {
      const count = async (table: string, where = '') => Number((await one<{ c: number }>(`SELECT COUNT(*) AS c FROM ${table} ${where}`))?.c ?? 0);
      const stats = {
        players: await count('users', `WHERE role = 'PLAYER'`),
        faculty: await count('users', `WHERE role = 'FACULTY'`),
        owners: await count('users', `WHERE role = 'OWNER'`),
        bookings: await count('bookings'),
        pendingBookings: await count('bookings', `WHERE status = 'PENDING'`),
        matches: await count('matches'),
        openDisputes: await count('disputes', `WHERE status = 'OPEN'`),
        openTickets: await count('support_tickets', `WHERE status IN ('OPEN','IN_REVIEW')`),
      };
      return { tool: 'platform_stats', summary: 'Platform counts ready.', data: stats };
    },
  },
];

export function toolsForRole(role: Role): ToolDefinition[] {
  return tools.filter((tool) => tool.roles.includes(role));
}

export async function runTool(name: string, user: AuthUser, args: Record<string, unknown>): Promise<ToolResult | null> {
  const tool = tools.find((candidate) => candidate.name === name);
  if (!tool) return null;
  if (!tool.roles.includes(user.role)) return null;
  return tool.run(user, args);
}
