import { Router } from 'express';
import { all, one } from '../db.js';
import { requireAuth } from '../auth.js';
import { asyncH, forbidden, notFound, parseJson } from '../http.js';

export const matchesRouter = Router();

matchesRouter.get(
  '/:id',
  requireAuth,
  asyncH(async (req, res) => {
    const match = await one<Record<string, unknown>>('SELECT * FROM matches WHERE id = ?', [req.params.id]);
    if (!match) throw notFound('Match not found.');
    const challenge = await one<Record<string, unknown>>('SELECT * FROM challenges WHERE id = ?', [match.challenge_id]);
    const user = req.user!;

    const memberOfTeam = async (teamId: string | null) =>
      Boolean(teamId && await one('SELECT 1 FROM team_members WHERE team_id = ? AND player_id = ?', [teamId, user.id]));
    const isAssignedFaculty = Boolean(
      (await one('SELECT 1 FROM faculty_assignments WHERE match_id = ? AND faculty_user_id = ?', [match.id, user.id])),
    );
    const isParticipant =
      Boolean(challenge) &&
      ((challenge!.challenger_id as string) === user.id ||
        (challenge!.opponent_id as string) === user.id ||
        await memberOfTeam(challenge!.challenger_team_id as string | null) ||
        await memberOfTeam(challenge!.opponent_team_id as string | null));
    const isOwner = Boolean(
      match.court_id &&
        await one(
          `SELECT 1 FROM courts c JOIN facilities f ON f.id = c.facility_id JOIN grounds g ON g.id = f.ground_id
           WHERE c.id = ? AND g.organisation_id = ?`,
          [match.court_id, user.organisationId ?? ''],
        ),
    );

    if (!isParticipant && !isAssignedFaculty && !isOwner && user.role !== 'ADMIN') throw forbidden();

    const sport = await one<{ name: string; category: string }>('SELECT name, category FROM sports WHERE id = ?', [match.sport_id]);
    const court = match.court_id
      ? await one<Record<string, unknown>>(
          `SELECT c.id, c.name, f.name AS facility_name, f.type, g.name AS ground_name, g.address, g.city, g.area
           FROM courts c JOIN facilities f ON f.id = c.facility_id JOIN grounds g ON g.id = f.ground_id
           WHERE c.id = ?`,
          [match.court_id],
        )
      : null;
    const scoreRow = await one<Record<string, unknown>>(
      'SELECT * FROM match_scores WHERE match_id = ? ORDER BY created_at DESC LIMIT 1',
      [match.id],
    );
    const report = await one<Record<string, unknown>>('SELECT * FROM match_reports WHERE match_id = ?', [match.id]);
    const assignment = await one<Record<string, unknown>>(
      `SELECT fa.*, u.full_name FROM faculty_assignments fa JOIN users u ON u.id = fa.faculty_user_id WHERE fa.match_id = ?`,
      [match.id],
    );

    res.json({
      match: {
        id: match.id,
        title: match.title,
        type: match.type,
        status: match.status,
        scheduledAt: match.scheduled_at,
        facilityName: match.facility_name,
        resultSummary: match.result_summary,
        sport,
        venue: court
          ? {
              courtName: court.name,
              facilityName: court.facility_name,
              groundName: court.ground_name,
              type: court.type,
              city: court.city,
              address: court.address,
            }
          : null,
        challengeId: match.challenge_id,
        challengeType: challenge?.type ?? null,
        sides:
          challenge?.type === 'TEAM'
            ? {
                a: (await one<{ name: string }>('SELECT name FROM teams WHERE id = ?', [challenge.challenger_team_id]))?.name ?? 'Team A',
                b: (await one<{ name: string }>('SELECT name FROM teams WHERE id = ?', [challenge.opponent_team_id]))?.name ?? 'Team B',
              }
            : {
                a: (await one<{ full_name: string }>('SELECT full_name FROM users WHERE id = ?', [challenge?.challenger_id]))?.full_name ?? 'Player A',
                b: (await one<{ full_name: string }>('SELECT full_name FROM users WHERE id = ?', [challenge?.opponent_id]))?.full_name ?? 'Player B',
              },
        faculty: assignment ? { name: assignment.full_name, status: assignment.status } : null,
        score: scoreRow
          ? {
              sideALabel: scoreRow.side_a_label,
              sideAScore: scoreRow.side_a_score,
              sideBLabel: scoreRow.side_b_label,
              sideBScore: scoreRow.side_b_score,
              winnerSide: scoreRow.winner_side,
              detail: parseJson<Record<string, unknown>>(scoreRow.detail, {}),
              recordedAt: scoreRow.created_at,
            }
          : null,
        report: report
          ? { summary: report.summary, incidents: report.incidents, status: report.status, submittedAt: report.submitted_at }
          : null,
        events: await all('SELECT * FROM match_events WHERE match_id = ? ORDER BY created_at', [match.id]),
        media: await all('SELECT id, type, url, caption, created_at FROM match_media WHERE match_id = ? ORDER BY created_at', [match.id]),
        viewer: { isParticipant, isAssignedFaculty, isOwner },
      },
    });
  }),
);
