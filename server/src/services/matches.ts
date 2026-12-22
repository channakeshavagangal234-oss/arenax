import { all, one, run } from '../db.js';
import { conflict, id, nowIso } from '../http.js';
import { notify, notifyMany } from '../notify.js';
import { applyOutcome, ensureRanking } from './rankings.js';

export interface ChallengeRow {
  id: string;
  type: 'INDIVIDUAL' | 'TEAM';
  sport_id: string;
  challenger_id: string;
  opponent_id: string | null;
  challenger_team_id: string | null;
  opponent_team_id: string | null;
  proposed_date: string;
  proposed_time: string;
  court_id: string | null;
  message: string | null;
  status: string;
  expires_at: string;
}

/**
 * Picks a faculty member for a match.
 * 1. Faculty who list this sport and have no other match inside the +-2h window.
 * 2. Any faculty with no clash.
 * 3. Any active faculty at all (still recorded as assigned).
 */
export async function pickFaculty(sportId: string, scheduledAt: string): Promise<string | null> {
  const start = new Date(scheduledAt).getTime();
  const from = new Date(start - 2 * 3600_000).toISOString();
  const to = new Date(start + 2 * 3600_000).toISOString();

  const busy = (await all<{ faculty_user_id: string }>(
    `SELECT fa.faculty_user_id FROM faculty_assignments fa
     JOIN matches m ON m.id = fa.match_id
     WHERE m.scheduled_at BETWEEN ? AND ? AND fa.status <> 'REASSIGNED'`,
    [from, to],
  )).map((row) => row.faculty_user_id);

  const faculty = await all<{ user_id: string; sports: string }>(
    `SELECT f.user_id, f.sports FROM faculty_profiles f
     JOIN users u ON u.id = f.user_id
     WHERE u.status = 'ACTIVE'`,
  );
  const free = faculty.filter((row) => !busy.includes(row.user_id));
  const pool = free.length ? free : faculty;
  const matchingSport = pool.find((row) => {
    try {
      const sports = JSON.parse(row.sports) as string[];
      return Array.isArray(sports) && (sports.length === 0 || sports.includes(sportId));
    } catch {
      return false;
    }
  });
  return matchingSport?.user_id ?? pool[0]?.user_id ?? null;
}

export async function challengeParties(challenge: ChallengeRow): Promise<{
  title: string;
  participantIds: string[];
  sideALabel: string;
  sideBLabel: string;
  teamAId: string | null;
  teamBId: string | null;
  venueName: string | null;
}> {
  const sport = await one<{ name: string }>('SELECT name FROM sports WHERE id = ?', [challenge.sport_id]);
  const sportName = sport?.name ?? 'Match';

  if (challenge.type === 'INDIVIDUAL') {
    const a = await one<{ full_name: string }>('SELECT full_name FROM users WHERE id = ?', [challenge.challenger_id]);
    const b = await one<{ full_name: string }>('SELECT full_name FROM users WHERE id = ?', [challenge.opponent_id]);
    return {
      title: `${a?.full_name ?? 'Player A'} vs ${b?.full_name ?? 'Player B'} - ${sportName}`,
      participantIds: [challenge.challenger_id, challenge.opponent_id].filter(Boolean) as string[],
      sideALabel: a?.full_name ?? 'Player A',
      sideBLabel: b?.full_name ?? 'Player B',
      teamAId: null,
      teamBId: null,
      venueName: null,
    };
  }

  const teamA = await one<{ id: string; name: string }>('SELECT id, name FROM teams WHERE id = ?', [
    challenge.challenger_team_id,
  ]);
  const teamB = await one<{ id: string; name: string }>('SELECT id, name FROM teams WHERE id = ?', [
    challenge.opponent_team_id,
  ]);
  const members = (await all<{ player_id: string }>(
    'SELECT player_id FROM team_members WHERE team_id IN (?, ?)',
    [challenge.challenger_team_id, challenge.opponent_team_id],
  )).map((row) => row.player_id);
  return {
    title: `${teamA?.name ?? 'Team A'} vs ${teamB?.name ?? 'Team B'} - ${sportName}`,
    participantIds: members,
    sideALabel: teamA?.name ?? 'Team A',
    sideBLabel: teamB?.name ?? 'Team B',
    teamAId: teamA?.id ?? null,
    teamBId: teamB?.id ?? null,
    venueName: null,
  };
}

export interface ScheduledMatch {
  matchId: string;
  facultyUserId: string | null;
  bookingId: string | null;
}

export async function createMatchFromChallenge(challenge: ChallengeRow): Promise<ScheduledMatch> {
  if (challenge.status !== 'PENDING') throw conflict('This challenge is no longer pending.');
  const info = await challengeParties(challenge);
  const scheduledAt = `${challenge.proposed_date}T${challenge.proposed_time}:00`;

  let venueName = 'Venue to be confirmed';
  let ownerUserId: string | null = null;
  if (challenge.court_id) {
    const court = await one<Record<string, unknown>>(
      `SELECT c.id, c.name, c.price_per_hour, g.name AS ground_name, g.organisation_id
       FROM courts c
       JOIN facilities f ON f.id = c.facility_id
       JOIN grounds g ON g.id = f.ground_id
       WHERE c.id = ?`,
      [challenge.court_id],
    );
    if (court) {
      venueName = `${court.ground_name} - ${court.name}`;
      ownerUserId =
        (await one<{ owner_user_id: string }>('SELECT owner_user_id FROM organisations WHERE id = ?', [
          court.organisation_id as string,
        ]))?.owner_user_id ?? null;
    }
  }

  const matchId = id('mat');
  await run(
    `INSERT INTO matches (id, challenge_id, sport_id, type, title, scheduled_at, court_id, facility_name, venue_text, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'SCHEDULED', ?, ?)`,
    [
      matchId,
      challenge.id,
      challenge.sport_id,
      challenge.type,
      info.title,
      scheduledAt,
      challenge.court_id ?? null,
      venueName,
      challenge.message ?? null,
      nowIso(),
      nowIso(),
    ],
  );

  const facultyUserId = await pickFaculty(challenge.sport_id, scheduledAt);
  if (facultyUserId) {
    await run(
      `INSERT INTO faculty_assignments (id, match_id, faculty_user_id, status, assigned_at, created_by)
       VALUES (?, ?, ?, 'ASSIGNED', ?, ?)`,
      [id('fas'), matchId, facultyUserId, nowIso(), challenge.challenger_id],
    );
    await notify({
      userId: facultyUserId,
      type: 'FACULTY_ASSIGNED',
      title: 'New match assigned to you',
      body: info.title,
      link: `/faculty/matches/${matchId}`,
    });
  }

  // A match that uses a paid court creates a booking request for the owner.
  let bookingId: string | null = null;
  if (challenge.court_id) {
    const court = await one<{ price_per_hour: number }>('SELECT price_per_hour FROM courts WHERE id = ?', [
      challenge.court_id,
    ]);
    const slot = await one<{ id: string }>(
      'SELECT id FROM booking_slots WHERE court_id = ? AND slot_date = ? AND status = ? LIMIT 1',
      [challenge.court_id, challenge.proposed_date, 'AVAILABLE'],
    );
    if (slot) {
      try {
      bookingId = id('bkg');
      await run(
        `INSERT INTO bookings (id, slot_id, player_id, purpose, status, amount, match_id, note, created_at, updated_at)
         VALUES (?, ?, ?, 'MATCH', 'PENDING', ?, ?, ?, ?, ?)`,
        [
          bookingId,
          slot.id,
          challenge.challenger_id,
          court?.price_per_hour ?? 0,
          matchId,
          `Match booking: ${info.title}`,
          nowIso(),
          nowIso(),
        ],
      );
      await run('UPDATE matches SET booking_id = ? WHERE id = ?', [bookingId, matchId]);
      await run(
        `INSERT INTO payments (id, booking_id, amount, method, status, created_at)
         VALUES (?, ?, ?, 'MOCK', 'PENDING', ?)`,
        [id('pay'), bookingId, court?.price_per_hour ?? 0, nowIso()],
      );
      } catch {
        // The court was taken meanwhile. The match still goes ahead; the owner can re-assign a court.
        bookingId = null;
      }
      if (ownerUserId && bookingId) {
        await notify({
          userId: ownerUserId,
          type: 'BOOKING_CREATED',
          title: 'Match booking request',
          body: `${info.title} at ${venueName}`,
          link: '/owner/bookings',
        });
      }
    }
  }

  await run('UPDATE challenges SET status = ?, responded_at = ? WHERE id = ?', ['SCHEDULED', nowIso(), challenge.id]);

  await notifyMany(info.participantIds, {
    type: 'CHALLENGE_ACCEPTED',
    title: 'Match scheduled',
    body: info.title,
    link: `/player/matches/${matchId}`,
  });

  return { matchId, facultyUserId, bookingId };
}

export async function applyVerifiedResult(matchId: string): Promise<void> {
  const match = await one<Record<string, unknown>>('SELECT * FROM matches WHERE id = ?', [matchId]);
  if (!match) throw conflict('Match not found.');
  const score = await one<Record<string, unknown>>(
    'SELECT * FROM match_scores WHERE match_id = ? ORDER BY created_at DESC LIMIT 1',
    [matchId],
  );
  if (!score) throw conflict('Record a score before verifying the result.');

  const challenge = await one<ChallengeRow>('SELECT * FROM challenges WHERE id = ?', [match.challenge_id]);
  if (!challenge) return;
  const info = await challengeParties(challenge);
  const sportId = challenge.sport_id;

  const sideAWon = score.winner_side === 'A';
  const sideBWon = score.winner_side === 'B';
  const draw = score.winner_side === 'DRAW';

  if (challenge.type === 'INDIVIDUAL') {
    const a = challenge.challenger_id;
    const b = challenge.opponent_id!;
    await ensureRanking('PLAYER', a, sportId);
    await ensureRanking('PLAYER', b, sportId);
    await applyOutcome('PLAYER', a, sportId, draw ? 'DRAW' : sideAWon ? 'WIN' : 'LOSS');
    await applyOutcome('PLAYER', b, sportId, draw ? 'DRAW' : sideBWon ? 'WIN' : 'LOSS');
    await run(
      `UPDATE player_profiles SET matches_played = matches_played + 1,
         wins = wins + ?, losses = losses + ?, draws = draws + ? WHERE user_id = ?`,
      [sideAWon ? 1 : 0, sideBWon ? 1 : 0, draw ? 1 : 0, a],
    );
    await run(
      `UPDATE player_profiles SET matches_played = matches_played + 1,
         wins = wins + ?, losses = losses + ?, draws = draws + ? WHERE user_id = ?`,
      [sideBWon ? 1 : 0, sideAWon ? 1 : 0, draw ? 1 : 0, b],
    );
  } else {
    const teamA = challenge.challenger_team_id!;
    const teamB = challenge.opponent_team_id!;
    await ensureRanking('TEAM', teamA, sportId);
    await ensureRanking('TEAM', teamB, sportId);
    await applyOutcome('TEAM', teamA, sportId, draw ? 'DRAW' : sideAWon ? 'WIN' : 'LOSS');
    await applyOutcome('TEAM', teamB, sportId, draw ? 'DRAW' : sideBWon ? 'WIN' : 'LOSS');
  }

  await run('UPDATE matches SET status = ?, result_summary = ?, updated_at = ? WHERE id = ?', [
    'VERIFIED',
    `${info.sideALabel} ${score.side_a_score} - ${score.side_b_score} ${info.sideBLabel}`,
    nowIso(),
    matchId,
  ]);
  await run('UPDATE challenges SET status = ? WHERE id = ?', ['COMPLETED', challenge.id]);
  await run(`UPDATE rankings SET updated_at = ? WHERE sport_id = ?`, [nowIso(), sportId]);

  await notifyMany(info.participantIds, {
    type: 'RANKING_UPDATED',
    title: 'Result verified and rankings updated',
    body: info.title,
    link: `/player/matches/${matchId}`,
  });
}
