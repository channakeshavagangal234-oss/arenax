import { Router } from 'express';
import { z } from 'zod';
import { all, one, run, transaction } from '../db.js';
import { audit, requireAuth, requireRole } from '../auth.js';
import { asyncH, badRequest, conflict, forbidden, id, isoPlusMinutes, notFound, nowIso, todayIso } from '../http.js';
import { notify, notifyMany } from '../notify.js';
import { createMatchFromChallenge, type ChallengeRow } from '../services/matches.js';
import { CHALLENGE_TYPES, formatsFor } from '../services/challengeOptions.js';

export const challengesRouter = Router();

const dateRule = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD.');
const timeRule = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM.');

async function loadChallenge(challengeId: string): Promise<ChallengeRow> {
  const challenge = await one<ChallengeRow>('SELECT * FROM challenges WHERE id = ?', [challengeId]);
  if (!challenge) throw notFound('Challenge not found.');
  return challenge;
}

async function isCaptainOf(teamId: string | null, userId: string): Promise<boolean> {
  if (!teamId) return false;
  return Boolean((await one('SELECT 1 FROM teams WHERE id = ? AND captain_id = ?', [teamId, userId])));
}

async function isMemberOf(teamId: string | null, userId: string): Promise<boolean> {
  if (!teamId) return false;
  return Boolean((await one('SELECT 1 FROM team_members WHERE team_id = ? AND player_id = ?', [teamId, userId])));
}

async function challengeView(challenge: Record<string, unknown>, viewerId: string) {
  const sport = await one<{ name: string; category: string }>('SELECT name, category FROM sports WHERE id = ?', [
    challenge.sport_id,
  ]);
  const challenger = await one<{ id: string; full_name: string; player_id: string }>(
    'SELECT id, full_name, player_id FROM users WHERE id = ?',
    [challenge.challenger_id],
  );
  const opponent = challenge.opponent_id
    ? await one<{ id: string; full_name: string; player_id: string }>('SELECT id, full_name, player_id FROM users WHERE id = ?', [
        challenge.opponent_id,
      ])
    : null;
  const challengerTeam = challenge.challenger_team_id
    ? await one<{ id: string; name: string }>('SELECT id, name FROM teams WHERE id = ?', [challenge.challenger_team_id])
    : null;
  const opponentTeam = challenge.opponent_team_id
    ? await one<{ id: string; name: string }>('SELECT id, name FROM teams WHERE id = ?', [challenge.opponent_team_id])
    : null;
  const court = challenge.court_id
    ? await one<Record<string, unknown>>(
        `SELECT c.id, c.name, c.price_per_hour, f.name AS facility_name, g.name AS ground_name, g.city
         FROM courts c JOIN facilities f ON f.id = c.facility_id JOIN grounds g ON g.id = f.ground_id
         WHERE c.id = ?`,
        [challenge.court_id],
      )
    : null;
  const ground = challenge.ground_id
    ? await one<Record<string, unknown>>('SELECT id, name, address, city, area FROM grounds WHERE id = ?', [
        challenge.ground_id,
      ])
    : null;
  const match = await one<Record<string, unknown>>('SELECT id, status, scheduled_at FROM matches WHERE challenge_id = ?', [
    challenge.id,
  ]);
  const isOpen = challenge.type === 'INDIVIDUAL' && !challenge.opponent_id && !challenge.opponent_team_id;
  const canAccept =
    challenge.status === 'PENDING' &&
    (challenge.type === 'INDIVIDUAL'
      ? isOpen
        ? challenge.challenger_id !== viewerId
        : challenge.opponent_id === viewerId
      : await isCaptainOf(challenge.opponent_team_id as string, viewerId));
  return {
    id: challenge.id,
    type: challenge.type,
    status: challenge.status,
    sportId: challenge.sport_id,
    sportName: sport?.name ?? null,
    category: sport?.category ?? null,
    title:
      (challenge.title as string | null) ??
      `${sport?.name ?? 'Sport'} ${challenge.type === 'TEAM' ? 'team' : 'player'} challenge`,
    description: (challenge.description as string | null) ?? (challenge.message as string | null) ?? null,
    challengeType: (challenge.challenge_type as string | null) ?? 'FRIENDLY',
    format: (challenge.format as string | null) ?? null,
    playersNeeded: challenge.players_needed ?? null,
    rules: (challenge.rules as string | null) ?? null,
    entryFee: Number(challenge.entry_fee ?? 0),
    prize: (challenge.prize as string | null) ?? null,
    city: (challenge.city as string | null) ?? (ground?.city as string | null) ?? null,
    ground: ground
      ? { id: ground.id, name: ground.name, address: ground.address, city: ground.city, area: ground.area }
      : null,
    isOpen,
    proposedDate: challenge.proposed_date,
    proposedTime: challenge.proposed_time,
    message: challenge.message,
    expiresAt: challenge.expires_at,
    createdAt: challenge.created_at,
    respondedAt: challenge.responded_at,
    challenger: challenger ? { ...challenger, name: challenger.full_name } : null,
    opponent: opponent ? { ...opponent, name: opponent.full_name } : null,
    challengerTeam,
    opponentTeam,
    court: court
      ? {
          id: court.id,
          name: court.name,
          facilityName: court.facility_name,
          groundName: court.ground_name,
          city: court.city,
          price: court.price_per_hour,
        }
      : null,
    match,
    permissions: {
      canAccept,
      canDecline: canAccept,
      canJoin: isOpen && canAccept,
      canCancel: challenge.status === 'PENDING' && challenge.challenger_id === viewerId,
      canDispute: Boolean(match) && ['VERIFIED', 'COMPLETED'].includes(String(match?.status)) &&
        (challenge.challenger_id === viewerId ||
          challenge.opponent_id === viewerId ||
          await isMemberOf(challenge.challenger_team_id as string, viewerId) ||
          await isMemberOf(challenge.opponent_team_id as string, viewerId)),
    },
  };
}

challengesRouter.post(
  '/',
  requireAuth,
  requireRole('PLAYER'),
  asyncH(async (req, res) => {
    const body = z
      .object({
        type: z.enum(['INDIVIDUAL', 'TEAM']),
        sportId: z.string().min(1, 'Select a sport for the challenge.'),
        title: z.string().max(120).optional(),
        description: z.string().max(600).optional(),
        challengeType: z.enum(CHALLENGE_TYPES).default('FRIENDLY'),
        format: z.string().max(60).optional(),
        date: dateRule,
        time: timeRule,
        courtId: z.string().min(3).optional().nullable(),
        groundId: z.string().min(3).optional().nullable(),
        city: z.string().max(80).optional().nullable(),
        playersNeeded: z.number().int().min(1).max(100).optional().nullable(),
        rules: z.string().max(1000).optional().nullable(),
        entryFee: z.number().min(0).max(1000000).optional().nullable(),
        prize: z.string().max(200).optional().nullable(),
        open: z.boolean().optional(),
        message: z.string().max(600).optional(),
        opponentPlayerId: z.string().optional(),
        opponentTeamId: z.string().optional(),
        challengerTeamId: z.string().optional(),
      })
      .parse(req.body);

    if (!await one('SELECT 1 FROM sports WHERE id = ?', [body.sportId])) throw notFound('Sport not found.');
    if (body.date < todayIso()) throw badRequest('Pick today or a later date.');
    if (body.courtId && !await one('SELECT 1 FROM courts WHERE id = ?', [body.courtId])) throw notFound('Court not found.');
    if (body.format && !formatsFor(body.sportId).includes(body.format)) {
      throw badRequest('Pick a challenge format that fits the selected sport.');
    }
    let groundCity: string | null = null;
    if (body.groundId) {
      const ground = await one<{ id: string; city: string | null }>('SELECT id, city FROM grounds WHERE id = ?', [
        body.groundId,
      ]);
      if (!ground) throw notFound('Ground not found.');
      groundCity = ground.city;
    }

    const userId = req.user!.id;
    let opponentId: string | null = null;
    let opponentTeamId: string | null = null;
    let challengerTeamId: string | null = null;
    const isOpen = body.type === 'INDIVIDUAL' && Boolean(body.open);

    if (body.type === 'INDIVIDUAL') {
      if (isOpen) {
        opponentId = null;
      } else {
        if (!body.opponentPlayerId) throw badRequest('Pick the player you want to challenge, or make it an open challenge.');
        if (body.opponentPlayerId === userId) throw badRequest('You cannot challenge yourself.');
        const opponent = await one<{ id: string; role: string; full_name: string }>(
          'SELECT id, role, full_name FROM users WHERE id = ?',
          [body.opponentPlayerId],
        );
        if (!opponent || opponent.role !== 'PLAYER') throw notFound('Player not found.');
        opponentId = opponent.id;
      }
    } else {
      if (!body.challengerTeamId || !body.opponentTeamId) throw badRequest('Pick both teams.');
      if (!await isCaptainOf(body.challengerTeamId, userId)) throw forbidden('Only the team captain can send a team challenge.');
      if (body.challengerTeamId === body.opponentTeamId) throw badRequest('Pick two different teams.');
      const myTeam = await one<{ sport_id: string; name: string }>('SELECT sport_id, name FROM teams WHERE id = ?', [
        body.challengerTeamId,
      ]);
      const theirTeam = await one<{ sport_id: string; name: string; captain_id: string }>(
        'SELECT sport_id, name, captain_id FROM teams WHERE id = ? AND status = ?',
        [body.opponentTeamId, 'ACTIVE'],
      );
      if (!myTeam || !theirTeam) throw notFound('Team not found.');
      if (myTeam.sport_id !== body.sportId || theirTeam.sport_id !== body.sportId) {
        throw badRequest('Both teams must play the selected sport.');
      }
      if (theirTeam.captain_id === userId) throw badRequest('You cannot challenge your own team.');
      challengerTeamId = body.challengerTeamId;
      opponentTeamId = body.opponentTeamId;
    }
    const profile = await one<{ city: string | null }>('SELECT city FROM player_profiles WHERE user_id = ?', [userId]);
    const city = groundCity ?? (body.city || null) ?? profile?.city ?? null;
    const title = body.title?.trim() || `${(await one<{ name: string }>('SELECT name FROM sports WHERE id = ?', [body.sportId]))?.name ?? 'Sport'} ${body.challengeType.toLowerCase()} challenge`;
    const description = body.description ?? body.message ?? null;

    if (!isOpen) {
      const duplicate = await one<{ id: string }>(
        `SELECT id FROM challenges WHERE status = 'PENDING' AND sport_id = ?
          AND ((type = 'INDIVIDUAL' AND challenger_id = ? AND opponent_id = ?)
            OR (type = 'TEAM' AND challenger_team_id = ? AND opponent_team_id = ?))`,
        [body.sportId, userId, opponentId, challengerTeamId, opponentTeamId],
      );
      if (duplicate) throw conflict('You already sent this challenge. Wait for a reply.');
    }

    const challengeId = id('chl');
    await run(
      `INSERT INTO challenges (id, type, title, description, challenge_type, format, sport_id, challenger_id, opponent_id,
        challenger_team_id, opponent_team_id, proposed_date, proposed_time, court_id, ground_id, city, players_needed,
        rules, entry_fee, prize, message, status, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?, ?)`,
      [
        challengeId,
        body.type,
        title,
        description,
        body.challengeType,
        body.format ?? null,
        body.sportId,
        userId,
        opponentId,
        challengerTeamId,
        opponentTeamId,
        body.date,
        body.time,
        body.courtId ?? null,
        body.groundId ?? null,
        city,
        body.playersNeeded ?? null,
        body.rules ?? null,
        body.entryFee ?? 0,
        body.prize ?? null,
        description,
        isoPlusMinutes(7 * 24 * 60),
        nowIso(),
      ],
    );
    await run(`INSERT INTO challenge_participants (id, challenge_id, user_id, side) VALUES (?, ?, ?, 'CHALLENGER')`, [
      id('cpt'),
      challengeId,
      userId,
    ]);
    if (opponentId) {
      await run(`INSERT INTO challenge_participants (id, challenge_id, user_id, side) VALUES (?, ?, ?, 'OPPONENT')`, [
        id('cpt'),
        challengeId,
        opponentId,
      ]);
    }

    const sport = await one<{ name: string }>('SELECT name FROM sports WHERE id = ?', [body.sportId]);
    const recipients: string[] = [];
    if (opponentId) recipients.push(opponentId);
    if (opponentTeamId) {
      recipients.push(
        ...(await all<{ player_id: string }>('SELECT player_id FROM team_members WHERE team_id = ?', [opponentTeamId])).map(
          (row) => row.player_id,
        ),
      );
    }
    await notifyMany(recipients, {
      type: 'CHALLENGE_RECEIVED',
      title: `New ${sport?.name ?? 'sport'} challenge`,
      body: `${req.user!.fullName} proposed ${body.date} at ${body.time}.`,
      link: '/player/challenges',
    });
    await audit(req.user, 'CHALLENGE_CREATED', 'CHALLENGE', challengeId, { type: body.type, sportId: body.sportId }, req.ip);

    res.status(201).json({ challenge: await challengeView((await one<Record<string, unknown>>('SELECT * FROM challenges WHERE id = ?', [challengeId]))!, userId) });
  }),
);

challengesRouter.get(
  '/',
  requireAuth,
  asyncH(async (req, res) => {
    const userId = req.user!.id;
    const box = String(req.query.box ?? 'inbox');
    const status = String(req.query.status ?? '');

    let sql: string;
    const params: unknown[] = [];
    if (box === 'sent') {
      sql = `SELECT DISTINCT ch.* FROM challenges ch WHERE ch.challenger_id = ?`;
      params.push(userId);
    } else if (box === 'team') {
      sql = `SELECT DISTINCT ch.* FROM challenges ch WHERE ch.type = 'TEAM' AND ch.challenger_team_id IN
             (SELECT team_id FROM team_members WHERE player_id = ?)`;
      params.push(userId);
    } else {
      sql = `SELECT DISTINCT ch.* FROM challenges ch WHERE
               (ch.opponent_id = ? OR ch.opponent_team_id IN (SELECT team_id FROM team_members WHERE player_id = ?)
                OR ch.challenger_team_id IN (SELECT team_id FROM team_members WHERE player_id = ?))`;
      params.push(userId, userId, userId);
    }
    if (status) {
      sql += ' AND ch.status = ?';
      params.push(status);
    }
    sql += ' ORDER BY ch.created_at DESC LIMIT 100';

    // Expire stale pending challenges as they are read.
    await run(`UPDATE challenges SET status = 'EXPIRED' WHERE status = 'PENDING' AND expires_at < ?`, [nowIso()]);

    const rows = await all<Record<string, unknown>>(sql, params);
    res.json({ challenges: await Promise.all(rows.map(async (row) => challengeView(row, userId))) });
  }),
);

challengesRouter.get('/options', (_req, res) => {
  const formats: Record<string, string[]> = {};
  for (const sportId of [
    'cricket', 'badminton', 'chess', 'football', 'basketball', 'volleyball', 'tennis', 'table-tennis',
    'carrom', 'squash', 'snooker', 'kabaddi', 'kho-kho', 'athletics', 'yoga', 'swimming', 'boxing', 'archery',
  ]) {
    formats[sportId] = formatsFor(sportId);
  }
  res.json({ types: CHALLENGE_TYPES, formatsBySport: formats });
});

/** Open challenges that other players can join. Filters: sport, city, date, type. */
challengesRouter.get(
  '/discover',
  requireAuth,
  asyncH(async (req, res) => {
    const userId = req.user!.id;
    const sport = String(req.query.sport ?? '').trim();
    const city = String(req.query.city ?? '').trim();
    const date = String(req.query.date ?? '').trim();
    const challengeType = String(req.query.type ?? '').trim().toUpperCase();

    const params: unknown[] = [userId, nowIso()];
    let sql = `SELECT ch.* FROM challenges ch
               WHERE ch.status = 'PENDING' AND ch.type = 'INDIVIDUAL' AND ch.opponent_id IS NULL
                 AND ch.challenger_id <> ? AND ch.expires_at >= ?`;
    if (sport) {
      sql += ' AND ch.sport_id = ?';
      params.push(sport);
    }
    if (city) {
      sql += ' AND lower(ch.city) = lower(?)';
      params.push(city);
    }
    if (date) {
      sql += ' AND ch.proposed_date = ?';
      params.push(date);
    }
    if (challengeType) {
      sql += ' AND ch.challenge_type = ?';
      params.push(challengeType);
    }
    sql += ' ORDER BY ch.proposed_date ASC, ch.created_at DESC LIMIT 100';
    const rows = await all<Record<string, unknown>>(sql, params);
    const cities = (
      await all<{ city: string }>(
        `SELECT DISTINCT city FROM challenges WHERE city IS NOT NULL AND status = 'PENDING' AND opponent_id IS NULL ORDER BY city`,
      )
    ).map((row) => row.city);
    res.json({
      challenges: await Promise.all(rows.map(async (row) => challengeView(row, userId))),
      cities,
    });
  }),
);

challengesRouter.get(
  '/:id',
  requireAuth,
  asyncH(async (req, res) => {
    const challenge = await one<Record<string, unknown>>('SELECT * FROM challenges WHERE id = ?', [req.params.id]);
    if (!challenge) throw notFound('Challenge not found.');
    const userId = req.user!.id;
    const allowed =
      challenge.challenger_id === userId ||
      challenge.opponent_id === userId ||
      await isMemberOf(challenge.challenger_team_id as string, userId) ||
      await isMemberOf(challenge.opponent_team_id as string, userId) ||
      req.user!.role === 'ADMIN' ||
      Boolean((await one('SELECT 1 FROM faculty_assignments fa JOIN matches m ON m.id = fa.match_id WHERE m.challenge_id = ? AND fa.faculty_user_id = ?', [challenge.id, userId])));
    if (!allowed) throw forbidden();
    res.json({ challenge: await challengeView(challenge, userId) });
  }),
);

challengesRouter.post(
  '/:id/accept',
  requireAuth,
  requireRole('PLAYER'),
  asyncH(async (req, res) => {
    const challenge = await loadChallenge(req.params.id);
    const userId = req.user!.id;
    const openChallenge = challenge.type === 'INDIVIDUAL' && !challenge.opponent_id;
    const allowed =
      challenge.type === 'INDIVIDUAL'
        ? openChallenge
          ? challenge.challenger_id !== userId
          : challenge.opponent_id === userId
        : await isCaptainOf(challenge.opponent_team_id, userId);
    if (!allowed) throw forbidden('Only the challenged player or team captain can accept.');
    if (challenge.status !== 'PENDING') throw conflict('This challenge is no longer pending.');
    if (new Date(challenge.expires_at).getTime() < Date.now()) {
      await run(`UPDATE challenges SET status = 'EXPIRED' WHERE id = ?`, [challenge.id]);
      throw conflict('This challenge expired.');
    }

    const result = await transaction(async () => {
      const fresh = await loadChallenge(challenge.id);
      if (fresh.type === 'INDIVIDUAL' && !fresh.opponent_id) {
        await run('UPDATE challenges SET opponent_id = ? WHERE id = ? AND opponent_id IS NULL', [userId, fresh.id]);
        const already = await one('SELECT 1 FROM challenge_participants WHERE challenge_id = ? AND user_id = ?', [
          fresh.id,
          userId,
        ]);
        if (!already) {
          await run(`INSERT INTO challenge_participants (id, challenge_id, user_id, side) VALUES (?, ?, ?, 'OPPONENT')`, [
            id('cpt'),
            fresh.id,
            userId,
          ]);
        }
        fresh.opponent_id = userId;
      }
      return createMatchFromChallenge(fresh);
    });

    await notify({
      userId: challenge.challenger_id,
      type: 'CHALLENGE_ACCEPTED',
      title: 'Challenge accepted',
      body: `${req.user!.fullName} accepted. A match is scheduled.`,
      link: `/player/matches/${result.matchId}`,
    });
    await audit(req.user, 'CHALLENGE_ACCEPTED', 'CHALLENGE', challenge.id, { matchId: result.matchId }, req.ip);

    res.json({
      matchId: result.matchId,
      facultyAssigned: Boolean(result.facultyUserId),
      bookingId: result.bookingId,
      challenge: await challengeView((await one<Record<string, unknown>>('SELECT * FROM challenges WHERE id = ?', [challenge.id]))!, userId),
    });
  }),
);

challengesRouter.post(
  '/:id/decline',
  requireAuth,
  requireRole('PLAYER'),
  asyncH(async (req, res) => {
    const body = z.object({ reason: z.string().max(200).optional() }).parse(req.body ?? {});
    const challenge = await loadChallenge(req.params.id);
    const userId = req.user!.id;
    const allowed =
      challenge.type === 'INDIVIDUAL'
        ? challenge.opponent_id === userId
        : await isCaptainOf(challenge.opponent_team_id, userId);
    if (!allowed) throw forbidden();
    if (challenge.status !== 'PENDING') throw conflict('This challenge is no longer pending.');
    await run(`UPDATE challenges SET status = 'DECLINED', responded_at = ? WHERE id = ?`, [nowIso(), challenge.id]);
    await notify({
      userId: challenge.challenger_id,
      type: 'CHALLENGE_DECLINED',
      title: 'Challenge declined',
      body: body.reason ?? `${req.user!.fullName} declined.`,
      link: '/player/challenges',
    });
    res.json({ ok: true });
  }),
);

challengesRouter.post(
  '/:id/cancel',
  requireAuth,
  requireRole('PLAYER'),
  asyncH(async (req, res) => {
    const challenge = await loadChallenge(req.params.id);
    if (challenge.challenger_id !== req.user!.id) throw forbidden();
    if (challenge.status !== 'PENDING') throw conflict('Only pending challenges can be cancelled.');
    await run(`UPDATE challenges SET status = 'CANCELLED', responded_at = ? WHERE id = ?`, [nowIso(), challenge.id]);
    const recipients = challenge.type === 'INDIVIDUAL'
      ? [challenge.opponent_id!]
      : (await all<{ player_id: string }>('SELECT player_id FROM team_members WHERE team_id = ?', [challenge.opponent_team_id])).map((row) => row.player_id);
    await notifyMany(recipients.filter(Boolean), {
      type: 'CHALLENGE_CANCELLED',
      title: 'Challenge cancelled',
      body: `${req.user!.fullName} cancelled the challenge.`,
      link: '/player/challenges',
    });
    res.json({ ok: true });
  }),
);

challengesRouter.post(
  '/:id/dispute',
  requireAuth,
  asyncH(async (req, res) => {
    const body = z.object({ reason: z.string().min(10).max(500) }).parse(req.body);
    const challenge = await loadChallenge(req.params.id);
    const userId = req.user!.id;
    const participant =
      challenge.challenger_id === userId ||
      challenge.opponent_id === userId ||
      await isMemberOf(challenge.challenger_team_id, userId) ||
      await isMemberOf(challenge.opponent_team_id, userId);
    if (!participant) throw forbidden();
    const match = await one<{ id: string; status: string }>('SELECT id, status FROM matches WHERE challenge_id = ?', [
      challenge.id,
    ]);
    if (!match || !['VERIFIED', 'COMPLETED'].includes(match.status)) throw conflict('Only a finished match can be disputed.');
    if (await one('SELECT 1 FROM disputes WHERE match_id = ? AND status = ?', [match.id, 'OPEN'])) {
      throw conflict('A dispute for this match is already open.');
    }
    const disputeId = id('dsp');
    await run(
      `INSERT INTO disputes (id, match_id, raised_by, reason, status, created_at) VALUES (?, ?, ?, ?, 'OPEN', ?)`,
      [disputeId, match.id, userId, body.reason, nowIso()],
    );
    await run(`UPDATE matches SET status = 'DISPUTED', updated_at = ? WHERE id = ?`, [nowIso(), match.id]);
    await run(`UPDATE challenges SET status = 'DISPUTED' WHERE id = ?`, [challenge.id]);
    const admins = (await all<{ id: string }>(`SELECT id FROM users WHERE role = 'ADMIN'`)).map((row) => row.id);
    await notifyMany(admins, {
      type: 'SUPPORT_UPDATE',
      title: 'Match dispute opened',
      body: body.reason,
      link: '/admin/disputes',
    });
    res.status(201).json({ disputeId, status: 'OPEN' });
  }),
);

/** Used by the AI assistant: challenges waiting for this user. */
export async function pendingChallengesFor(userId: string, limit = 5) {
  return all<Record<string, unknown>>(
    `SELECT ch.id, ch.type, ch.proposed_date, ch.proposed_time, s.name AS sport_name,
            COALESCE(u.full_name, t.name, 'Opponent') AS from_name
     FROM challenges ch
     JOIN sports s ON s.id = ch.sport_id
     LEFT JOIN users u ON u.id = ch.challenger_id
     LEFT JOIN teams t ON t.id = ch.challenger_team_id
     WHERE ch.status = 'PENDING'
       AND (ch.opponent_id = ? OR ch.opponent_team_id IN (SELECT team_id FROM team_members WHERE player_id = ?))
     ORDER BY ch.created_at DESC LIMIT ?`,
    [userId, userId, limit],
  );
}
