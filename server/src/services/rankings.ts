import { all, one, run } from '../db.js';
import { id, nowIso } from '../http.js';

export interface RankingRow {
  id: string;
  subject_type: 'PLAYER' | 'TEAM';
  subject_id: string;
  sport_id: string;
  points: number;
  wins: number;
  losses: number;
  draws: number;
  matches_played: number;
  rank_position: number;
  updated_at: string;
}

const START_POINTS = 1000;
const WIN = 30;
const DRAW = 10;
const LOSS = -10;
const FLOOR = 800;

export async function ensureRanking(
  subjectType: 'PLAYER' | 'TEAM',
  subjectId: string,
  sportId: string,
): Promise<RankingRow> {
  const existing = await one<RankingRow>(
    'SELECT * FROM rankings WHERE subject_type = ? AND subject_id = ? AND sport_id = ?',
    [subjectType, subjectId, sportId],
  );
  if (existing) return existing;
  const rankingId = id('rnk');
  await run(
    `INSERT INTO rankings (id, subject_type, subject_id, sport_id, points, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [rankingId, subjectType, subjectId, sportId, START_POINTS, nowIso()],
  );
  return (await one<RankingRow>('SELECT * FROM rankings WHERE id = ?', [rankingId]))!;
}

export type Outcome = 'WIN' | 'LOSS' | 'DRAW';

export async function applyOutcome(
  subjectType: 'PLAYER' | 'TEAM',
  subjectId: string,
  sportId: string,
  outcome: Outcome,
): Promise<RankingRow> {
  const current = await ensureRanking(subjectType, subjectId, sportId);
  const delta = outcome === 'WIN' ? WIN : outcome === 'DRAW' ? DRAW : LOSS;
  const points = Math.max(FLOOR, current.points + delta);
  await run(
    `UPDATE rankings SET points = ?, wins = ?, losses = ?, draws = ?, matches_played = ?, updated_at = ?
     WHERE id = ?`,
    [
      points,
      current.wins + (outcome === 'WIN' ? 1 : 0),
      current.losses + (outcome === 'LOSS' ? 1 : 0),
      current.draws + (outcome === 'DRAW' ? 1 : 0),
      current.matches_played + 1,
      nowIso(),
      current.id,
    ],
  );
  await recomputePositions(sportId);
  return (await one<RankingRow>('SELECT * FROM rankings WHERE id = ?', [current.id]))!;
}

export async function recomputePositions(sportId: string): Promise<void> {
  const rows = await all<RankingRow>(
    `SELECT * FROM rankings WHERE sport_id = ? ORDER BY points DESC, wins DESC, updated_at ASC`,
    [sportId],
  );
  for (const [index, row] of rows.entries()) {
    await run('UPDATE rankings SET rank_position = ? WHERE id = ?', [index + 1, row.id]);
  }
}

export async function topRankings(sportId?: string, limit = 20): Promise<Array<RankingRow & { name: string; avatar_url: string | null }>> {
  const params: unknown[] = [];
  let where = '';
  if (sportId) {
    where = 'WHERE r.sport_id = ?';
    params.push(sportId);
  }
  params.push(limit);
  return all(
    `SELECT r.*,
        CASE WHEN r.subject_type = 'PLAYER' THEN u.full_name ELSE t.name END AS name,
        CASE WHEN r.subject_type = 'PLAYER' THEN u.avatar_url ELSE t.logo_url END AS avatar_url
     FROM rankings r
     LEFT JOIN users u ON r.subject_type = 'PLAYER' AND u.id = r.subject_id
     LEFT JOIN teams t ON r.subject_type = 'TEAM' AND t.id = r.subject_id
     ${where}
     ORDER BY r.sport_id, r.points DESC, r.wins DESC
     LIMIT ?`,
    params,
  );
}
