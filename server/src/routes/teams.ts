import { Router } from 'express';
import { z } from 'zod';
import { all, one, run, transaction } from '../db.js';
import { audit, requireAuth, requireRole } from '../auth.js';
import { asyncH, conflict, forbidden, id, notFound, nowIso } from '../http.js';
import { notify } from '../notify.js';

export const teamsRouter = Router();

interface TeamRow {
  id: string;
  name: string;
  sport_id: string;
  captain_id: string;
  description: string | null;
  logo_url: string | null;
  city: string | null;
  status: string;
  created_at: string;
}

async function loadTeam(teamId: string): Promise<TeamRow> {
  const team = await one<TeamRow>('SELECT * FROM teams WHERE id = ?', [teamId]);
  if (!team) throw notFound('Team not found.');
  return team;
}

function requireCaptain(team: TeamRow, userId: string) {
  if (team.captain_id !== userId) throw forbidden('Only the team captain can do this.');
}

async function teamDetail(team: TeamRow, viewerId: string) {
  const members = await all<Record<string, unknown>>(
    `SELECT tm.player_id, tm.role, tm.joined_at, u.full_name, u.player_id AS player_code, u.avatar_url, p.skill_level
     FROM team_members tm JOIN users u ON u.id = tm.player_id
     LEFT JOIN player_profiles p ON p.user_id = u.id
     WHERE tm.team_id = ? ORDER BY tm.role, u.full_name`,
    [team.id],
  );
  const sport = await one<{ id: string; name: string; category: string }>('SELECT id, name, category FROM sports WHERE id = ?', [
    team.sport_id,
  ]);
  const ranking = await one<Record<string, unknown>>(
    `SELECT points, wins, losses, draws, matches_played, rank_position FROM rankings
     WHERE subject_type = 'TEAM' AND subject_id = ? AND sport_id = ?`,
    [team.id, team.sport_id],
  );
  return {
    id: team.id,
    name: team.name,
    description: team.description,
    city: team.city,
    logoUrl: team.logo_url,
    status: team.status,
    captainId: team.captain_id,
    captainName: members.find((m) => m.role === 'CAPTAIN')?.full_name ?? null,
    sport,
    members: members.map((m) => ({
      id: m.player_id,
      fullName: m.full_name,
      playerId: m.player_code,
      avatarUrl: m.avatar_url,
      skillLevel: m.skill_level,
      role: m.role,
      joinedAt: m.joined_at,
    })),
    ranking: ranking
      ? {
          points: ranking.points,
          wins: ranking.wins,
          losses: ranking.losses,
          draws: ranking.draws,
          matchesPlayed: ranking.matches_played,
          rankPosition: ranking.rank_position,
        }
      : null,
    viewer: {
      isMember: members.some((m) => m.player_id === viewerId),
      isCaptain: team.captain_id === viewerId,
    },
  };
}

teamsRouter.get(
  '/',
  requireAuth,
  asyncH(async (req, res) => {
    const q = String(req.query.q ?? '').trim().toLowerCase();
    const sport = String(req.query.sport ?? '').trim();
    const params: unknown[] = [];
    let sql = `SELECT t.id, t.name, t.city, t.captain_id, t.logo_url, t.description, t.sport_id,
                 s.name AS sport_name, s.category,
                 (SELECT COUNT(*) FROM team_members tm WHERE tm.team_id = t.id) AS member_count,
                 (SELECT tm.role FROM team_members tm WHERE tm.team_id = t.id AND tm.player_id = ?) AS my_role
               FROM teams t JOIN sports s ON s.id = t.sport_id
               WHERE t.status = 'ACTIVE'`;
    params.push(req.user!.id);
    if (q) {
      sql += ' AND (lower(t.name) LIKE ? OR lower(t.city) LIKE ?)';
      params.push(`%${q}%`, `%${q}%`);
    }
    if (sport) {
      sql += ' AND t.sport_id = ?';
      params.push(sport);
    }
    sql += ' ORDER BY member_count DESC, t.name LIMIT 50';
    res.json({ teams: await all(sql, params) });
  }),
);

teamsRouter.get(
  '/mine',
  requireAuth,
  asyncH(async (req, res) => {
    const teams = await all<Record<string, unknown>>(
      `SELECT t.id, t.name, t.sport_id, s.name AS sport_name, tm.role, t.captain_id,
              (SELECT COUNT(*) FROM team_members m WHERE m.team_id = t.id) AS member_count
       FROM team_members tm JOIN teams t ON t.id = tm.team_id JOIN sports s ON s.id = t.sport_id
       WHERE tm.player_id = ? ORDER BY t.name`,
      [req.user!.id],
    );
    const invites = await all<Record<string, unknown>>(
      `SELECT ti.id, ti.team_id, t.name AS team_name, ti.status, ti.created_at, s.name AS sport_name
       FROM team_invites ti JOIN teams t ON t.id = ti.team_id JOIN sports s ON s.id = t.sport_id
       WHERE ti.player_id = ? AND ti.status = 'PENDING' ORDER BY ti.created_at DESC`,
      [req.user!.id],
    );
    res.json({ teams, invites });
  }),
);

teamsRouter.post(
  '/',
  requireAuth,
  requireRole('PLAYER'),
  asyncH(async (req, res) => {
    const body = z
      .object({
        name: z.string().min(3).max(50),
        sportId: z.string().min(1),
        description: z.string().max(400).optional(),
        city: z.string().max(80).optional(),
      })
      .parse(req.body);
    if (!await one('SELECT 1 FROM sports WHERE id = ?', [body.sportId])) throw notFound('Sport not found.');
    if (await one('SELECT 1 FROM teams WHERE lower(name) = lower(?)', [body.name.trim()])) {
      throw conflict('That team name is taken.');
    }
    const teamId = id('tm');
    await transaction(async () => {
      await run(
        `INSERT INTO teams (id, name, sport_id, captain_id, description, city, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE', ?)`,
        [teamId, body.name.trim(), body.sportId, req.user!.id, body.description ?? null, body.city ?? null, nowIso()],
      );
      await run(`INSERT INTO team_members (id, team_id, player_id, role) VALUES (?, ?, ?, 'CAPTAIN')`, [
        id('tmb'),
        teamId,
        req.user!.id,
      ]);
    });
    await audit(req.user, 'TEAM_CREATED', 'TEAM', teamId, { name: body.name }, req.ip);
    res.status(201).json({ team: await teamDetail((await loadTeam(teamId)), req.user!.id) });
  }),
);

teamsRouter.get(
  '/:id',
  requireAuth,
  asyncH(async (req, res) => {
    res.json({ team: await teamDetail((await loadTeam(req.params.id)), req.user!.id) });
  }),
);

teamsRouter.post(
  '/:id/join',
  requireAuth,
  requireRole('PLAYER'),
  asyncH(async (req, res) => {
    const team = await loadTeam(req.params.id);
    if (team.status !== 'ACTIVE') throw conflict('This team is not active.');
    const existing = await one<{ id: string }>('SELECT id FROM team_members WHERE team_id = ? AND player_id = ?', [
      team.id,
      req.user!.id,
    ]);
    if (existing) throw conflict('You are already a member of this team.');
    await run(`INSERT INTO team_members (id, team_id, player_id, role) VALUES (?, ?, ?, 'MEMBER')`, [
      id('tmb'),
      team.id,
      req.user!.id,
    ]);
    await notify({
      userId: team.captain_id,
      type: 'TEAM_INVITE',
      title: 'New team member',
      body: `${req.user!.fullName} joined ${team.name}`,
      link: `/player/teams/${team.id}`,
    });
    res.status(201).json({ team: await teamDetail(team, req.user!.id) });
  }),
);

teamsRouter.post(
  '/:id/invite',
  requireAuth,
  requireRole('PLAYER'),
  asyncH(async (req, res) => {
    const team = await loadTeam(req.params.id);
    requireCaptain(team, req.user!.id);
    const body = z.object({ playerId: z.string().min(3) }).parse(req.body);
    const target = await one<{ id: string; role: string }>('SELECT id, role FROM users WHERE id = ?', [body.playerId]);
    if (!target || target.role !== 'PLAYER') throw notFound('Player not found.');
    if (await one('SELECT 1 FROM team_members WHERE team_id = ? AND player_id = ?', [team.id, target.id])) {
      throw conflict('This player is already in the team.');
    }
    await run(
      `INSERT INTO team_invites (id, team_id, player_id, invited_by, status, created_at)
       VALUES (?, ?, ?, ?, 'PENDING', ?)
       ON CONFLICT (team_id, player_id) DO UPDATE SET status = 'PENDING', invited_by = excluded.invited_by, created_at = excluded.created_at`,
      [id('tin'), team.id, target.id, req.user!.id, nowIso()],
    );
    await notify({
      userId: target.id,
      type: 'TEAM_INVITE',
      title: `Invitation to join ${team.name}`,
      body: `${req.user!.fullName} invited you.`,
      link: '/player/teams',
    });
    res.status(201).json({ ok: true });
  }),
);

teamsRouter.post(
  '/invites/:inviteId/respond',
  requireAuth,
  requireRole('PLAYER'),
  asyncH(async (req, res) => {
    const body = z.object({ accept: z.boolean() }).parse(req.body);
    const invite = await one<Record<string, unknown>>('SELECT * FROM team_invites WHERE id = ?', [req.params.inviteId]);
    if (!invite) throw notFound('Invitation not found.');
    if (invite.player_id !== req.user!.id) throw forbidden();
    if (invite.status !== 'PENDING') throw conflict('This invitation was already answered.');
    const team = await loadTeam(String(invite.team_id));
    await transaction(async () => {
      await run('UPDATE team_invites SET status = ? WHERE id = ?', [body.accept ? 'ACCEPTED' : 'DECLINED', invite.id]);
      if (body.accept && !await one('SELECT 1 FROM team_members WHERE team_id = ? AND player_id = ?', [team.id, req.user!.id])) {
        await run(`INSERT INTO team_members (id, team_id, player_id, role) VALUES (?, ?, ?, 'MEMBER')`, [
          id('tmb'),
          team.id,
          req.user!.id,
        ]);
      }
    });
    if (body.accept) {
      await notify({
        userId: team.captain_id,
        type: 'TEAM_INVITE',
        title: 'Invitation accepted',
        body: `${req.user!.fullName} joined ${team.name}`,
        link: `/player/teams/${team.id}`,
      });
    }
    res.json({ ok: true });
  }),
);

teamsRouter.post(
  '/:id/captain',
  requireAuth,
  requireRole('PLAYER'),
  asyncH(async (req, res) => {
    const team = await loadTeam(req.params.id);
    requireCaptain(team, req.user!.id);
    const body = z.object({ playerId: z.string().min(3) }).parse(req.body);
    if (!await one('SELECT 1 FROM team_members WHERE team_id = ? AND player_id = ?', [team.id, body.playerId])) {
      throw conflict('The new captain must be a team member.');
    }
    await transaction(async () => {
      await run(`UPDATE team_members SET role = 'MEMBER' WHERE team_id = ? AND role = 'CAPTAIN'`, [team.id]);
      await run(`UPDATE team_members SET role = 'CAPTAIN' WHERE team_id = ? AND player_id = ?`, [team.id, body.playerId]);
      await run('UPDATE teams SET captain_id = ? WHERE id = ?', [body.playerId, team.id]);
    });
    await audit(req.user, 'TEAM_CAPTAIN_CHANGED', 'TEAM', team.id, { newCaptain: body.playerId }, req.ip);
    await notify({ userId: body.playerId, type: 'TEAM_INVITE', title: `You are now captain of ${team.name}`, link: `/player/teams/${team.id}` });
    res.json({ team: await teamDetail((await loadTeam(team.id)), req.user!.id) });
  }),
);

teamsRouter.post(
  '/:id/leave',
  requireAuth,
  requireRole('PLAYER'),
  asyncH(async (req, res) => {
    const team = await loadTeam(req.params.id);
    const membership = await one<{ id: string; role: string }>('SELECT id, role FROM team_members WHERE team_id = ? AND player_id = ?', [
      team.id,
      req.user!.id,
    ]);
    if (!membership) throw conflict('You are not a member of this team.');
    const count = await one<{ count: number }>('SELECT COUNT(*) AS count FROM team_members WHERE team_id = ?', [team.id]);
    if (membership.role === 'CAPTAIN' && Number(count?.count ?? 0) > 1) {
      throw conflict('Hand the captain role to another member before you leave.');
    }
    await transaction(async () => {
      await run('DELETE FROM team_members WHERE id = ?', [membership.id]);
      const left = await one<{ count: number }>('SELECT COUNT(*) AS count FROM team_members WHERE team_id = ?', [team.id]);
      if (Number(left?.count ?? 0) === 0) await run(`UPDATE teams SET status = 'INACTIVE' WHERE id = ?`, [team.id]);
    });
    res.json({ ok: true });
  }),
);

teamsRouter.patch(
  '/:id',
  requireAuth,
  requireRole('PLAYER'),
  asyncH(async (req, res) => {
    const team = await loadTeam(req.params.id);
    requireCaptain(team, req.user!.id);
    const body = z
      .object({
        description: z.string().max(400).nullable().optional(),
        city: z.string().max(80).nullable().optional(),
        logoUrl: z.string().max(500).nullable().optional(),
      })
      .parse(req.body);
    await run('UPDATE teams SET description = COALESCE(?, description), city = COALESCE(?, city), logo_url = ? WHERE id = ?', [
      body.description ?? null,
      body.city ?? null,
      body.logoUrl ?? team.logo_url,
      team.id,
    ]);
    res.json({ team: await teamDetail((await loadTeam(team.id)), req.user!.id) });
  }),
);
