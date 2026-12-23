import { Router } from 'express';
import { z } from 'zod';
import { all, one, run, transaction } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { asyncH, notFound, nowIso, parseJson, plusDays, todayIso } from '../http.js';

export const playersRouter = Router();

interface UserRow {
  id: string;
  full_name: string;
  player_id: string;
  email: string | null;
  mobile: string | null;
  avatar_url: string | null;
  date_of_birth: string | null;
  city: string | null;
  area: string | null;
  bio: string | null;
  playing_position: string | null;
  skill_level: string;
  wins: number;
  losses: number;
  draws: number;
  matches_played: number;
  achievements: string;
  privacy_show_contact: number;
  notify_email: number;
  notify_push: number;
}

async function loadPlayer(userId: string): Promise<UserRow> {
  const row = await one<UserRow>(
    `SELECT u.id, u.full_name, u.player_id, u.email, u.mobile, u.avatar_url, u.date_of_birth,
            p.city, p.area, p.bio, p.playing_position, p.skill_level, p.wins, p.losses, p.draws,
            p.matches_played, p.achievements, p.privacy_show_contact, p.notify_email, p.notify_push
     FROM users u JOIN player_profiles p ON p.user_id = u.id WHERE u.id = ?`,
    [userId],
  );
  if (!row) throw notFound('Player not found.');
  return row;
}

export async function playerSports(userId: string) {
  const rows = await all<Record<string, unknown>>(
    `SELECT s.id, s.name, s.category, s.icon, ps.skill_level, ps.is_preferred,
            ps.playing_position, ps.experience_years, ps.preferred_format, ps.interest_type
     FROM player_sports ps JOIN sports s ON s.id = ps.sport_id
     WHERE ps.user_id = ? ORDER BY ps.is_preferred DESC, s.name`,
    [userId],
  );
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    category: row.category,
    icon: row.icon,
    skill_level: row.skill_level,
    is_preferred: row.is_preferred,
    playingPosition: row.playing_position ?? null,
    experienceYears: Number(row.experience_years ?? 0),
    preferredFormat: row.preferred_format ?? null,
    interestType: row.interest_type ?? 'CASUAL',
  }));
}

export async function playerTeams(userId: string) {
  return all<{ id: string; name: string; role: string; sport_name: string }>(
    `SELECT t.id, t.name, tm.role, s.name AS sport_name
     FROM team_members tm JOIN teams t ON t.id = tm.team_id JOIN sports s ON s.id = t.sport_id
     WHERE tm.player_id = ? ORDER BY t.name`,
    [userId],
  );
}

export async function playerRankings(userId: string) {
  return all<Record<string, unknown>>(
    `SELECT r.points, r.wins, r.losses, r.draws, r.matches_played, r.rank_position,
            r.sport_id, s.name AS sport_name
     FROM rankings r JOIN sports s ON s.id = r.sport_id
     WHERE r.subject_type = 'PLAYER' AND r.subject_id = ? ORDER BY s.name`,
    [userId],
  );
}

export async function playerMatches(userId: string, limit = 20) {
  return all<Record<string, unknown>>(
    `SELECT m.id, m.title, m.scheduled_at, m.status, m.facility_name, m.result_summary, m.type,
            s.name AS sport_name,
            (SELECT fa.faculty_user_id FROM faculty_assignments fa WHERE fa.match_id = m.id) AS faculty_id
     FROM matches m
     JOIN sports s ON s.id = m.sport_id
     JOIN challenges c ON c.id = m.challenge_id
     WHERE (c.type = 'INDIVIDUAL' AND (c.challenger_id = ? OR c.opponent_id = ?))
        OR (c.type = 'TEAM' AND (
             c.challenger_team_id IN (SELECT team_id FROM team_members WHERE player_id = ?)
          OR c.opponent_team_id IN (SELECT team_id FROM team_members WHERE player_id = ?)))
     ORDER BY m.scheduled_at DESC LIMIT ?`,
    [userId, userId, userId, userId, limit],
  );
}

async function profilePayload(userId: string, viewerId?: string) {
  const player = await loadPlayer(userId);
  const isOwner = viewerId === userId;
  const showContact = isOwner || player.privacy_show_contact === 1;
  return {
    id: player.id,
    playerId: player.player_id,
    fullName: player.full_name,
    email: showContact ? player.email : null,
    mobile: showContact ? player.mobile : null,
    dateOfBirth: player.date_of_birth,
    avatarUrl: player.avatar_url,
    city: player.city,
    area: player.area,
    bio: player.bio,
    playingPosition: player.playing_position,
    skillLevel: player.skill_level,
    achievements: parseJson<string[]>(player.achievements, []),
    stats: {
      wins: player.wins,
      losses: player.losses,
      draws: player.draws,
      matchesPlayed: player.matches_played,
    },
    settings: isOwner
      ? {
          privacyShowContact: player.privacy_show_contact === 1,
          notifyEmail: player.notify_email === 1,
          notifyPush: player.notify_push === 1,
        }
      : undefined,
    sports: await playerSports(userId),
    teams: await playerTeams(userId),
    rankings: await playerRankings(userId),
    matches: await playerMatches(userId, 10),
  };
}

playersRouter.get('/me', requireAuth, requireRole('PLAYER'), async (req, res) => {
  res.json({ profile: await profilePayload(req.user!.id, req.user!.id) });
});

playersRouter.patch(
  '/me',
  requireAuth,
  requireRole('PLAYER'),
  asyncH(async (req, res) => {
    const body = z
      .object({
        fullName: z.string().min(2).max(80).optional(),
        dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        avatarUrl: z.string().max(500).nullable().optional(),
        city: z.string().max(80).nullable().optional(),
        area: z.string().max(80).nullable().optional(),
        bio: z.string().max(500).nullable().optional(),
        playingPosition: z.string().max(60).nullable().optional(),
        skillLevel: z.enum(['BEGINNER', 'INTERMEDIATE', 'ADVANCED', 'PRO']).optional(),
        achievements: z.array(z.string().max(120)).max(20).optional(),
        privacyShowContact: z.boolean().optional(),
        notifyEmail: z.boolean().optional(),
        notifyPush: z.boolean().optional(),
      })
      .parse(req.body);

    const userId = req.user!.id;
    await transaction(async () => {
      if (body.fullName || body.dateOfBirth || body.avatarUrl !== undefined) {
        await run(
          `UPDATE users SET full_name = COALESCE(?, full_name),
             date_of_birth = COALESCE(?, date_of_birth),
             avatar_url = ?, updated_at = ? WHERE id = ?`,
          [body.fullName ?? null, body.dateOfBirth ?? null, body.avatarUrl ?? null, nowIso(), userId],
        );
      }
      await run(
        `UPDATE player_profiles SET
           city = COALESCE(?, city), area = COALESCE(?, area), bio = COALESCE(?, bio),
           playing_position = COALESCE(?, playing_position),
           skill_level = COALESCE(?, skill_level),
           achievements = COALESCE(?, achievements),
           privacy_show_contact = COALESCE(?, privacy_show_contact),
           notify_email = COALESCE(?, notify_email),
           notify_push = COALESCE(?, notify_push),
           updated_at = ?
         WHERE user_id = ?`,
        [
          body.city ?? null,
          body.area ?? null,
          body.bio ?? null,
          body.playingPosition ?? null,
          body.skillLevel ?? null,
          body.achievements ? JSON.stringify(body.achievements) : null,
          body.privacyShowContact === undefined ? null : body.privacyShowContact ? 1 : 0,
          body.notifyEmail === undefined ? null : body.notifyEmail ? 1 : 0,
          body.notifyPush === undefined ? null : body.notifyPush ? 1 : 0,
          nowIso(),
          userId,
        ],
      );
    });
    res.json({ profile: await profilePayload(userId, userId) });
  }),
);

playersRouter.put(
  '/me/sports',
  requireAuth,
  requireRole('PLAYER'),
  asyncH(async (req, res) => {
    const body = z
      .object({
        sports: z
          .array(
            z.object({
              sportId: z.string().min(1),
              skillLevel: z.enum(['BEGINNER', 'INTERMEDIATE', 'ADVANCED', 'PRO']).default('BEGINNER'),
              playingPosition: z.string().max(60).nullable().optional(),
              experienceYears: z.number().int().min(0).max(60).optional(),
              preferredFormat: z.string().max(60).nullable().optional(),
              interestType: z.enum(['CASUAL', 'COMPETITIVE']).default('CASUAL'),
            }),
          )
          .max(18),
      })
      .parse(req.body);
    const userId = req.user!.id;
    const seen = new Set<string>();
    await transaction(async () => {
      await run('DELETE FROM player_sports WHERE user_id = ?', [userId]);
      for (const sport of body.sports) {
        if (seen.has(sport.sportId)) continue;
        seen.add(sport.sportId);
        const exists = await one('SELECT 1 FROM sports WHERE id = ?', [sport.sportId]);
        if (!exists) continue;
        await run(
          `INSERT INTO player_sports (user_id, sport_id, skill_level, is_preferred, playing_position,
             experience_years, preferred_format, interest_type)
           VALUES (?, ?, ?, 1, ?, ?, ?, ?)
           ON CONFLICT (user_id, sport_id) DO UPDATE SET skill_level = excluded.skill_level,
             playing_position = excluded.playing_position, experience_years = excluded.experience_years,
             preferred_format = excluded.preferred_format, interest_type = excluded.interest_type`,
          [
            userId,
            sport.sportId,
            sport.skillLevel,
            sport.playingPosition ?? null,
            sport.experienceYears ?? 0,
            sport.preferredFormat ?? null,
            sport.interestType,
          ],
        );
      }
    });
    res.json({ sports: await playerSports(userId) });
  }),
);

playersRouter.get(
  '/search',
  requireAuth,
  asyncH(async (req, res) => {
    const q = String(req.query.q ?? '').trim();
    const sport = String(req.query.sport ?? '').trim();
    const params: unknown[] = [req.user!.id];
    let sql = `SELECT u.id, u.full_name, u.player_id, u.avatar_url, p.city, p.skill_level,
                 (SELECT COUNT(*) FROM player_sports ps WHERE ps.user_id = u.id) AS sport_count
               FROM users u JOIN player_profiles p ON p.user_id = u.id
               WHERE u.role = 'PLAYER' AND u.status = 'ACTIVE' AND u.id <> ?`;
    if (q) {
      sql += ` AND (lower(u.full_name) LIKE ? OR upper(u.player_id) LIKE ?)`;
      params.push(`%${q.toLowerCase()}%`, `%${q.toUpperCase()}%`);
    }
    if (sport) {
      sql += ` AND EXISTS (SELECT 1 FROM player_sports ps WHERE ps.user_id = u.id AND ps.sport_id = ?)`;
      params.push(sport);
    }
    sql += ' ORDER BY u.full_name LIMIT 30';
    const rows = await all<Record<string, unknown>>(sql, params);
    const ids = rows.map((row) => String(row.id));
    const sportsByUser = new Map<string, string[]>();
    if (ids.length) {
      const sports = await all<{ user_id: string; name: string }>(
        `SELECT ps.user_id, s.name FROM player_sports ps JOIN sports s ON s.id = ps.sport_id
         WHERE ps.user_id IN (${ids.map(() => '?').join(',')})`,
        ids,
      );
      for (const row of sports) {
        if (!sportsByUser.has(row.user_id)) sportsByUser.set(row.user_id, []);
        sportsByUser.get(row.user_id)!.push(row.name);
      }
    }
    res.json({
      players: rows.map((row) => ({
        id: row.id,
        fullName: row.full_name,
        playerId: row.player_id,
        avatarUrl: row.avatar_url,
        city: row.city,
        skillLevel: row.skill_level,
        sports: sportsByUser.get(String(row.id)) ?? [],
      })),
    });
  }),
);

playersRouter.get(
  '/:userId/profile',
  requireAuth,
  asyncH(async (req, res) => {
    const target = await one<{ id: string; role: string }>('SELECT id, role FROM users WHERE id = ?', [req.params.userId]);
    if (!target || target.role !== 'PLAYER') throw notFound('Player not found.');
    res.json({ profile: await profilePayload(String(target.id), req.user!.id) });
  }),
);

playersRouter.get(
  '/me/home',
  requireAuth,
  requireRole('PLAYER'),
  asyncH(async (req, res) => {
    const userId = req.user!.id;
    const profile = await profilePayload(userId, userId);
    const sportIds = profile.sports.map((sport) => sport.id);
    const placeholders = sportIds.map(() => '?').join(',');
    const date = todayIso();
    const tomorrow = plusDays(1);

    const nearby = sportIds.length
      ? await all<Record<string, unknown>>(
          `SELECT DISTINCT g.id, g.name, g.city, g.area, g.photo_url, f.type,
                  (SELECT MIN(c.price_per_hour) FROM courts c WHERE c.facility_id = f.id) AS price
           FROM grounds g
           JOIN facilities f ON f.ground_id = g.id
           JOIN facility_sports fs ON fs.facility_id = f.id
           WHERE g.status = 'ACTIVE' AND fs.sport_id IN (${placeholders})
           ORDER BY g.name LIMIT 6`,
          sportIds,
        )
      : await all<Record<string, unknown>>(
          `SELECT g.id, g.name, g.city, g.area, g.photo_url, 'OUTDOOR' AS type, NULL AS price
           FROM grounds g WHERE g.status = 'ACTIVE' ORDER BY g.name LIMIT 6`,
        );

    const openSlots = await all<Record<string, unknown>>(
      `SELECT sl.id, sl.slot_date, sl.start_time, sl.end_time, sl.price, c.name AS court_name,
              g.name AS ground_name, f.type, f.id AS facility_id,
              (SELECT s.name FROM facility_sports fs JOIN sports s ON s.id = fs.sport_id
                WHERE fs.facility_id = f.id LIMIT 1) AS sport_name
       FROM booking_slots sl
       JOIN courts c ON c.id = sl.court_id
       JOIN facilities f ON f.id = c.facility_id
       JOIN grounds g ON g.id = f.ground_id
       WHERE sl.status = 'AVAILABLE' AND c.status = 'ACTIVE'
         AND sl.slot_date IN (?, ?)
         AND NOT EXISTS (SELECT 1 FROM bookings b WHERE b.slot_id = sl.id AND b.status IN ('PENDING','CONFIRMED','COMPLETED'))
       ORDER BY sl.slot_date, sl.start_time LIMIT 8`,
      [date, tomorrow],
    );

    const upcoming = await all<Record<string, unknown>>(
      `SELECT m.id, m.title, m.scheduled_at, m.status, m.facility_name
       FROM matches m JOIN challenges c ON c.id = m.challenge_id
       WHERE ((c.type = 'INDIVIDUAL' AND (c.challenger_id = ? OR c.opponent_id = ?))
              OR (c.type = 'TEAM' AND (c.challenger_team_id IN (SELECT team_id FROM team_members WHERE player_id = ?)
                   OR c.opponent_team_id IN (SELECT team_id FROM team_members WHERE player_id = ?))))
         AND m.status IN ('SCHEDULED','IN_PROGRESS')
       ORDER BY m.scheduled_at LIMIT 5`,
      [userId, userId, userId, userId],
    );

    const pendingChallenges = await all<Record<string, unknown>>(
      `SELECT ch.id, ch.type, ch.proposed_date, ch.proposed_time, ch.status, s.name AS sport_name,
              u.full_name AS from_name, t.name AS from_team
       FROM challenges ch
       JOIN sports s ON s.id = ch.sport_id
       LEFT JOIN users u ON u.id = ch.challenger_id
       LEFT JOIN teams t ON t.id = ch.challenger_team_id
       WHERE ch.status = 'PENDING'
         AND (ch.opponent_id = ? OR ch.opponent_team_id IN (SELECT team_id FROM team_members WHERE player_id = ?))
       ORDER BY ch.created_at DESC LIMIT 5`,
      [userId, userId],
    );

    const recommendedTeams = await all<Record<string, unknown>>(
      `SELECT t.id, t.name, t.city, s.name AS sport_name, t.logo_url,
              (SELECT COUNT(*) FROM team_members tm WHERE tm.team_id = t.id) AS member_count
       FROM teams t JOIN sports s ON s.id = t.sport_id
       WHERE t.status = 'ACTIVE'
         AND t.id NOT IN (SELECT team_id FROM team_members WHERE player_id = ?)
         ${sportIds.length ? `AND t.sport_id IN (${placeholders})` : ''}
       ORDER BY member_count DESC LIMIT 4`,
      sportIds.length ? [userId, ...sportIds] : [userId],
    );

    const recommendedPlayers = await all<Record<string, unknown>>(
      `SELECT DISTINCT u.id, u.full_name, u.player_id, u.avatar_url, p.skill_level
       FROM users u JOIN player_profiles p ON p.user_id = u.id
       WHERE u.role = 'PLAYER' AND u.status = 'ACTIVE' AND u.id <> ?
       ${sportIds.length ? `AND EXISTS (SELECT 1 FROM player_sports ps WHERE ps.user_id = u.id AND ps.sport_id IN (${placeholders}))` : ''}
       ORDER BY RANDOM() LIMIT 6`,
      sportIds.length ? [userId, ...sportIds] : [userId],
    );

    const notifications = await all<Record<string, unknown>>(
      `SELECT id, type, title, body, link, read_at, created_at FROM notifications
       WHERE user_id = ? ORDER BY created_at DESC LIMIT 6`,
      [userId],
    );
    const unread = await one<{ count: number }>(
      'SELECT COUNT(*) AS count FROM notifications WHERE user_id = ? AND read_at IS NULL',
      [userId],
    );

    const recentActivity = await all<Record<string, unknown>>(
      `SELECT b.id, b.status, b.purpose, b.amount, b.created_at, sl.slot_date, sl.start_time,
              c.name AS court_name, g.name AS ground_name
       FROM bookings b
       JOIN booking_slots sl ON sl.id = b.slot_id
       JOIN courts c ON c.id = sl.court_id
       JOIN facilities f ON f.id = c.facility_id
       JOIN grounds g ON g.id = f.ground_id
       WHERE b.player_id = ? ORDER BY b.created_at DESC LIMIT 5`,
      [userId],
    );

    res.json({
      profile,
      sports: profile.sports,
      nearbyGrounds: nearby,
      availableSlots: openSlots,
      upcomingMatches: upcoming,
      pendingChallenges,
      recommendedTeams,
      recommendedPlayers,
      recentActivity,
      notifications,
      unreadCount: Number(unread?.count ?? 0),
    });
  }),
);

playersRouter.get('/me/matches', requireAuth, requireRole('PLAYER'), async (req, res) => {
  res.json({ matches: await playerMatches(req.user!.id, 50) });
});

playersRouter.get('/me/bookings', requireAuth, requireRole('PLAYER'), async (req, res) => {
  const rows = await all<Record<string, unknown>>(
    `SELECT b.id, b.status, b.purpose, b.amount, b.note, b.rejection_reason, b.created_at, b.match_id,
            sl.id AS slot_id, sl.slot_date, sl.start_time, sl.end_time, sl.price,
            c.name AS court_name, f.type, g.name AS ground_name, g.city,
            o.name AS organisation_name,
            (SELECT p.status FROM payments p WHERE p.booking_id = b.id) AS payment_status
     FROM bookings b
     JOIN booking_slots sl ON sl.id = b.slot_id
     JOIN courts c ON c.id = sl.court_id
     JOIN facilities f ON f.id = c.facility_id
     JOIN grounds g ON g.id = f.ground_id
     JOIN organisations o ON o.id = g.organisation_id
     WHERE b.player_id = ? ORDER BY sl.slot_date DESC, sl.start_time DESC`,
    [req.user!.id],
  );
  res.json({ bookings: rows });
});
