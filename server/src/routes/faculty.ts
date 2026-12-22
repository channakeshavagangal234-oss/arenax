import { Router } from 'express';
import { z } from 'zod';
import { all, one, run, transaction } from '../db.js';
import { audit, requireAuth, requireRole } from '../auth.js';
import { asyncH, conflict, forbidden, id, notFound, nowIso, parseJson, todayIso } from '../http.js';
import { notify, notifyMany } from '../notify.js';
import { applyVerifiedResult, challengeParties, type ChallengeRow } from '../services/matches.js';

export const facultyRouter = Router();

interface AssignmentRow {
  id: string;
  match_id: string;
  faculty_user_id: string;
  status: string;
  confirmed_at: string | null;
  started_at: string | null;
}

async function assignedMatch(matchId: string, facultyUserId: string) {
  const match = await one<Record<string, unknown>>('SELECT * FROM matches WHERE id = ?', [matchId]);
  if (!match) throw notFound('Match not found.');
  const assignment = await one<AssignmentRow>('SELECT * FROM faculty_assignments WHERE match_id = ?', [matchId]);
  if (!assignment) throw notFound('This match has no faculty assignment.');
  if (assignment.faculty_user_id !== facultyUserId) {
    throw forbidden('Only the faculty member assigned to this match can work on it.');
  }
  return { match, assignment };
}

async function matchDetail(match: Record<string, unknown>) {
  const sport = await one<{ name: string; category: string; scoring_notes: string | null }>(
    'SELECT name, category, scoring_notes FROM sports WHERE id = ?',
    [match.sport_id],
  );
  const challenge = await one<ChallengeRow>('SELECT * FROM challenges WHERE id = ?', [match.challenge_id]);
  const court = match.court_id
    ? await one<Record<string, unknown>>(
        `SELECT c.id, c.name, c.price_per_hour, f.name AS facility_name, f.type, g.name AS ground_name,
                g.address, g.city, o.name AS organisation_name, o.contact_mobile
         FROM courts c JOIN facilities f ON f.id = c.facility_id JOIN grounds g ON g.id = f.ground_id
         JOIN organisations o ON o.id = g.organisation_id WHERE c.id = ?`,
        [match.court_id],
      )
    : null;

  let sides: Record<string, unknown> = {};
  if (challenge) {
    const info = await challengeParties(challenge);
    const members = async (teamId: string | null) =>
      teamId
        ? await all<Record<string, unknown>>(
            `SELECT u.id, u.full_name, u.player_id AS player_code, tm.role
             FROM team_members tm JOIN users u ON u.id = tm.player_id WHERE tm.team_id = ? ORDER BY tm.role, u.full_name`,
            [teamId],
          )
        : [];
    sides = {
      sideA: {
        label: info.sideALabel,
        kind: challenge.type === 'TEAM' ? 'TEAM' : 'PLAYER',
        id: challenge.challenger_team_id ?? challenge.challenger_id,
        players: challenge.type === 'TEAM' ? await members(challenge.challenger_team_id) : [],
      },
      sideB: {
        label: info.sideBLabel,
        kind: challenge.type === 'TEAM' ? 'TEAM' : 'PLAYER',
        id: challenge.opponent_team_id ?? challenge.opponent_id,
        players: challenge.type === 'TEAM' ? await members(challenge.opponent_team_id) : [],
      },
    };
  }

  const assignment = await one<AssignmentRow>('SELECT * FROM faculty_assignments WHERE match_id = ?', [match.id]);
  const score = await one<Record<string, unknown>>(
    'SELECT * FROM match_scores WHERE match_id = ? ORDER BY created_at DESC LIMIT 1',
    [match.id],
  );
  const report = await one<Record<string, unknown>>('SELECT * FROM match_reports WHERE match_id = ?', [match.id]);
  return {
    id: match.id,
    title: match.title,
    status: match.status,
    type: match.type,
    scheduledAt: match.scheduled_at,
    facilityName: match.facility_name,
    resultSummary: match.result_summary,
    sport,
    court: court
      ? {
          id: court.id,
          name: court.name,
          facilityName: court.facility_name,
          type: court.type,
          groundName: court.ground_name,
          address: court.address,
          city: court.city,
          organisationName: court.organisation_name,
          contactMobile: court.contact_mobile,
        }
      : null,
    sides,
    assignment: assignment
      ? {
          id: assignment.id,
          status: assignment.status,
          confirmedAt: assignment.confirmed_at,
          startedAt: assignment.started_at,
        }
      : null,
    score: score
      ? {
          id: score.id,
          sideALabel: score.side_a_label,
          sideAScore: score.side_a_score,
          sideBLabel: score.side_b_label,
          sideBScore: score.side_b_score,
          winnerSide: score.winner_side,
          detail: parseJson(score.detail, {}),
          recordedAt: score.created_at,
        }
      : null,
    report: report
      ? {
          id: report.id,
          summary: report.summary,
          incidents: report.incidents,
          status: report.status,
          submittedAt: report.submitted_at,
          verifiedAt: report.verified_at,
        }
      : null,
    events: await all<Record<string, unknown>>('SELECT * FROM match_events WHERE match_id = ? ORDER BY created_at', [match.id]),
    media: await all<Record<string, unknown>>('SELECT * FROM match_media WHERE match_id = ? ORDER BY created_at', [match.id]),
  };
}

facultyRouter.get(
  '/home',
  requireAuth,
  requireRole('FACULTY'),
  asyncH(async (req, res) => {
    const userId = req.user!.id;
    const profile = await one<Record<string, unknown>>(
      `SELECT f.faculty_id, f.sports, f.bio, f.organisation_id, u.full_name, u.email, u.mobile, u.avatar_url, o.name AS organisation_name
       FROM faculty_profiles f JOIN users u ON u.id = f.user_id
       LEFT JOIN organisations o ON o.id = f.organisation_id
       WHERE f.user_id = ?`,
      [userId],
    );
    const assignments = await all<Record<string, unknown>>(
      `SELECT m.id, m.title, m.scheduled_at, m.status, m.facility_name, fa.status AS assignment_status,
              s.name AS sport_name
       FROM faculty_assignments fa JOIN matches m ON m.id = fa.match_id JOIN sports s ON s.id = m.sport_id
       WHERE fa.faculty_user_id = ? ORDER BY m.scheduled_at`,
      [userId],
    );
    const today = todayIso();
    const pendingReports = assignments.filter(
      async (row) =>
        ['SCHEDULED', 'IN_PROGRESS', 'COMPLETED'].includes(String(row.status)) &&
        !await one('SELECT 1 FROM match_reports WHERE match_id = ?', [row.id]),
    );
    const notifications = await all<Record<string, unknown>>(
      'SELECT id, type, title, body, link, read_at, created_at FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 5',
      [userId],
    );
    const unread = await one<{ count: number }>(
      'SELECT COUNT(*) AS count FROM notifications WHERE user_id = ? AND read_at IS NULL',
      [userId],
    );
    const bookings = await all<Record<string, unknown>>(
      `SELECT b.id, b.status, sl.slot_date, sl.start_time, c.name AS court_name, g.name AS ground_name, m.title
       FROM bookings b
       JOIN booking_slots sl ON sl.id = b.slot_id
       JOIN courts c ON c.id = sl.court_id
       JOIN facilities f ON f.id = c.facility_id
       JOIN grounds g ON g.id = f.ground_id
       JOIN matches m ON m.id = b.match_id
       JOIN faculty_assignments fa ON fa.match_id = m.id
       WHERE fa.faculty_user_id = ? ORDER BY sl.slot_date DESC LIMIT 10`,
      [userId],
    );

    res.json({
      profile: profile
        ? {
            fullName: profile.full_name,
            facultyId: profile.faculty_id,
            email: profile.email,
            mobile: profile.mobile,
            avatarUrl: profile.avatar_url,
            sports: parseJson<string[]>(profile.sports, []),
            bio: profile.bio,
            organisationId: profile.organisation_id,
            organisationName: profile.organisation_name,
          }
        : null,
      todayMatches: assignments.filter((row) => String(row.scheduled_at).startsWith(today)),
      upcomingMatches: assignments.filter((row) => String(row.scheduled_at).slice(0, 10) > today),
      assignedMatches: assignments,
      pendingReports,
      completedMatches: assignments.filter((row) => String(row.status) === 'VERIFIED'),
      bookings,
      notifications,
      unreadCount: Number(unread?.count ?? 0),
      stats: {
        total: assignments.length,
        confirmed: assignments.filter((row) => row.assignment_status === 'CONFIRMED').length,
        verified: assignments.filter((row) => row.status === 'VERIFIED').length,
        pendingReports: pendingReports.length,
      },
    });
  }),
);

facultyRouter.get(
  '/matches',
  requireAuth,
  requireRole('FACULTY'),
  asyncH(async (req, res) => {
    const rows = await all<Record<string, unknown>>(
      `SELECT m.id, m.title, m.scheduled_at, m.status, m.facility_name, m.result_summary,
              fa.status AS assignment_status, s.name AS sport_name, m.type,
              (SELECT status FROM match_reports r WHERE r.match_id = m.id) AS report_status
       FROM faculty_assignments fa JOIN matches m ON m.id = fa.match_id JOIN sports s ON s.id = m.sport_id
       WHERE fa.faculty_user_id = ? ORDER BY m.scheduled_at DESC`,
      [req.user!.id],
    );
    res.json({ matches: rows });
  }),
);

facultyRouter.get(
  '/matches/:id',
  requireAuth,
  requireRole('FACULTY'),
  asyncH(async (req, res) => {
    const { match } = await assignedMatch(req.params.id, req.user!.id);
    res.json({ match: await matchDetail(match) });
  }),
);

facultyRouter.post(
  '/matches/:id/confirm',
  requireAuth,
  requireRole('FACULTY'),
  asyncH(async (req, res) => {
    const { match, assignment } = await assignedMatch(req.params.id, req.user!.id);
    if (assignment.status !== 'ASSIGNED') throw conflict('Supervision is already confirmed.');
    await run(`UPDATE faculty_assignments SET status = 'CONFIRMED', confirmed_at = ? WHERE id = ?`, [nowIso(), assignment.id]);
    const challenge = await one<ChallengeRow>('SELECT * FROM challenges WHERE id = ?', [String(match.challenge_id)]);
    if (challenge) {
      await notifyMany((await challengeParties(challenge)).participantIds, {
        type: 'MATCH_UPDATE',
        title: 'Faculty confirmed supervision',
        body: String(match.title),
        link: `/player/matches/${match.id}`,
      });
    }
    await audit(req.user, 'MATCH_SUPERVISION_CONFIRMED', 'MATCH', String(match.id), {}, req.ip);
    res.json({ match: await matchDetail(match) });
  }),
);

facultyRouter.post(
  '/matches/:id/start',
  requireAuth,
  requireRole('FACULTY'),
  asyncH(async (req, res) => {
    const { match, assignment } = await assignedMatch(req.params.id, req.user!.id);
    if (!['ASSIGNED', 'CONFIRMED'].includes(assignment.status)) throw conflict('This match already started.');
    await transaction(async () => {
      await run(`UPDATE faculty_assignments SET status = 'IN_PROGRESS', started_at = ?, confirmed_at = COALESCE(confirmed_at, ?) WHERE id = ?`, [
        nowIso(),
        nowIso(),
        assignment.id,
      ]);
      await run(`UPDATE matches SET status = 'IN_PROGRESS', updated_at = ? WHERE id = ?`, [nowIso(), match.id]);
      await run(`UPDATE challenges SET status = 'IN_PROGRESS' WHERE id = ?`, [match.challenge_id]);
    });
    res.json({ match: await matchDetail((await one<Record<string, unknown>>('SELECT * FROM matches WHERE id = ?', [match.id]))!) });
  }),
);

facultyRouter.post(
  '/matches/:id/score',
  requireAuth,
  requireRole('FACULTY'),
  asyncH(async (req, res) => {
    const { match } = await assignedMatch(req.params.id, req.user!.id);
    if (!['IN_PROGRESS', 'SCHEDULED'].includes(String(match.status))) {
      throw conflict('Start supervision before you record a score.');
    }
    const body = z
      .object({
        sideALabel: z.string().min(1).max(60),
        sideAScore: z.string().min(1).max(20),
        sideBLabel: z.string().min(1).max(60),
        sideBScore: z.string().min(1).max(20),
        winnerSide: z.enum(['A', 'B', 'DRAW']),
        detail: z.record(z.union([z.string(), z.number()])).optional(),
      })
      .parse(req.body);
    await run(
      `INSERT INTO match_scores (id, match_id, side_a_label, side_a_score, side_b_label, side_b_score, winner_side, detail, recorded_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id('msc'),
        match.id,
        body.sideALabel,
        body.sideAScore,
        body.sideBLabel,
        body.sideBScore,
        body.winnerSide,
        JSON.stringify(body.detail ?? {}),
        req.user!.id,
        nowIso(),
      ],
    );
    await audit(req.user, 'MATCH_SCORE_RECORDED', 'MATCH', String(match.id), { winnerSide: body.winnerSide }, req.ip);
    res.status(201).json({
      match: await matchDetail((await one<Record<string, unknown>>('SELECT * FROM matches WHERE id = ?', [String(match.id)]))!),
    });
  }),
);

facultyRouter.post(
  '/matches/:id/events',
  requireAuth,
  requireRole('FACULTY'),
  asyncH(async (req, res) => {
    const { match } = await assignedMatch(req.params.id, req.user!.id);
    const body = z
      .object({
        minute: z.string().max(20).optional(),
        eventType: z.string().min(2).max(40),
        side: z.enum(['A', 'B']).optional(),
        description: z.string().max(300).optional(),
      })
      .parse(req.body);
    await run(
      `INSERT INTO match_events (id, match_id, minute, event_type, side, description, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [id('mev'), match.id, body.minute ?? null, body.eventType, body.side ?? null, body.description ?? null, req.user!.id, nowIso()],
    );
    res.status(201).json({
      match: await matchDetail((await one<Record<string, unknown>>('SELECT * FROM matches WHERE id = ?', [match.id]))!),
    });
  }),
);

facultyRouter.post(
  '/matches/:id/media',
  requireAuth,
  requireRole('FACULTY'),
  asyncH(async (req, res) => {
    const { match } = await assignedMatch(req.params.id, req.user!.id);
    const body = z
      .object({
        type: z.enum(['IMAGE', 'VIDEO']),
        url: z.string().min(3).max(2000),
        caption: z.string().max(200).optional(),
      })
      .parse(req.body);
    if (!/^(https?:\/\/|\/uploads\/)/.test(body.url)) {
      throw conflict('Upload the file first, then attach the returned URL.');
    }
    await run(
      `INSERT INTO match_media (id, match_id, type, url, caption, uploaded_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [id('mme'), match.id, body.type, body.url, body.caption ?? null, req.user!.id, nowIso()],
    );
    res.status(201).json({
      match: await matchDetail((await one<Record<string, unknown>>('SELECT * FROM matches WHERE id = ?', [match.id]))!),
    });
  }),
);

/** Official result submission. Only the assigned faculty member, only with a score. */
facultyRouter.post(
  '/matches/:id/report',
  requireAuth,
  requireRole('FACULTY'),
  asyncH(async (req, res) => {
    const { match, assignment } = await assignedMatch(req.params.id, req.user!.id);
    const body = z
      .object({
        summary: z.string().min(20, 'Write at least 20 characters.').max(2000),
        incidents: z.string().max(1000).optional(),
      })
      .parse(req.body);
    if (match.status === 'VERIFIED') throw conflict('The result of this match is already verified.');
    const score = await one('SELECT 1 FROM match_scores WHERE match_id = ?', [match.id]);
    if (!score) throw conflict('Record the final score before you submit the result.');
    if (await one('SELECT 1 FROM match_reports WHERE match_id = ?', [match.id])) {
      throw conflict('The report for this match is already submitted.');
    }

    await transaction(async () => {
      await run(
        `INSERT INTO match_reports (id, match_id, faculty_id, summary, incidents, submitted_at, status)
         VALUES (?, ?, ?, ?, ?, ?, 'SUBMITTED')`,
        [id('mrp'), match.id, req.user!.id, body.summary, body.incidents ?? null, nowIso()],
      );
      await run(`UPDATE match_reports SET status = 'VERIFIED', verified_by = ?, verified_at = ? WHERE match_id = ?`, [
        req.user!.id,
        nowIso(),
        match.id,
      ]);
      await applyVerifiedResult(String(match.id));
      await run(`UPDATE faculty_assignments SET status = 'COMPLETED' WHERE id = ?`, [assignment.id]);
    });

    const challenge = await one<ChallengeRow>('SELECT * FROM challenges WHERE id = ?', [String(match.challenge_id)]);
    if (challenge) {
      await notifyMany((await challengeParties(challenge)).participantIds, {
        type: 'RESULT_VERIFIED',
        title: 'Official result published',
        body: String(match.title),
        link: `/player/matches/${match.id}`,
      });
    }
    await audit(req.user, 'MATCH_RESULT_VERIFIED', 'MATCH', String(match.id), { reportId: String(match.id) }, req.ip);

    res.json({ match: await matchDetail((await one<Record<string, unknown>>('SELECT * FROM matches WHERE id = ?', [String(match.id)]))!) });
  }),
);

facultyRouter.get(
  '/profile',
  requireAuth,
  requireRole('FACULTY'),
  asyncH(async (req, res) => {
    const profile = await one<Record<string, unknown>>(
      `SELECT f.faculty_id, f.sports, f.bio, f.organisation_id, f.verified_at,
              u.full_name, u.email, u.mobile, u.avatar_url, o.name AS organisation_name
       FROM faculty_profiles f JOIN users u ON u.id = f.user_id
       LEFT JOIN organisations o ON o.id = f.organisation_id WHERE f.user_id = ?`,
      [req.user!.id],
    );
    if (!profile) throw notFound('Faculty profile not found.');
    res.json({
      profile: {
        fullName: profile.full_name,
        facultyId: profile.faculty_id,
        email: profile.email,
        mobile: profile.mobile,
        avatarUrl: profile.avatar_url,
        sports: parseJson<string[]>(profile.sports, []),
        bio: profile.bio,
        organisationName: profile.organisation_name,
        verifiedAt: profile.verified_at,
      },
    });
  }),
);
