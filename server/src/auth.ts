import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import type { NextFunction, Request, Response } from 'express';
import { all, one, run } from './db.js';
import { config } from './env.js';
import { forbidden, id, nowIso, tooMany, unauthorized } from './http.js';

export type Role = 'PLAYER' | 'FACULTY' | 'OWNER' | 'ADMIN';

export interface AuthUser {
  id: string;
  role: Role;
  fullName: string;
  email?: string | null;
  mobile?: string | null;
  playerId?: string | null;
  facultyId?: string | null;
  organisationId?: string | null;
  status: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, 10);
}

export async function checkPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

export function signToken(user: { id: string; role: Role }): string {
  return jwt.sign({ sub: user.id, role: user.role }, config.jwtSecret, {
    expiresIn: config.jwtExpiresIn as jwt.SignOptions['expiresIn'],
  });
}

export async function loadUser(userId: string): Promise<AuthUser | undefined> {
  const row = await one<Record<string, unknown>>(
    `SELECT id, role, full_name, email, mobile, player_id, faculty_id, organisation_id, status
     FROM users WHERE id = ?`,
    [userId],
  );
  if (!row) return undefined;
  return {
    id: String(row.id),
    role: row.role as Role,
    fullName: String(row.full_name),
    email: row.email as string | null,
    mobile: row.mobile as string | null,
    playerId: row.player_id as string | null,
    facultyId: row.faculty_id as string | null,
    organisationId: row.organisation_id as string | null,
    status: String(row.status),
  };
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  const header = req.headers.authorization ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) {
    next(unauthorized());
    return;
  }
  try {
    const payload = jwt.verify(token, config.jwtSecret) as { sub: string; role: Role };
    const user = await loadUser(payload.sub);
    if (!user) {
      next(unauthorized('This account no longer exists.'));
      return;
    }
    if (user.status === 'SUSPENDED') {
      next(forbidden('This account is suspended. Contact support.'));
      return;
    }
    req.user = user;
    next();
  } catch {
    next(unauthorized('Your session expired. Sign in again.'));
  }
}

export function requireRole(...roles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(unauthorized());
      return;
    }
    if (!roles.includes(req.user.role)) {
      next(forbidden());
      return;
    }
    next();
  };
}

/** Sliding window rate limit stored in SQLite so a restart does not reset it. */
export async function enforceRateLimit(bucket: string, identifier: string, max: number, windowMinutes: number): Promise<void> {
  const since = new Date(Date.now() - windowMinutes * 60_000).toISOString().replace(/\.\d{3}Z$/, 'Z');
  await run('DELETE FROM rate_limits WHERE created_at < ?', [since]);
  const row = await one<{ count: number }>(
    'SELECT COUNT(*) AS count FROM rate_limits WHERE bucket = ? AND identifier = ? AND created_at >= ?',
    [bucket, identifier, since],
  );
  if (Number(row?.count ?? 0) >= max) throw tooMany();
  await run('INSERT INTO rate_limits (id, bucket, identifier, created_at) VALUES (?, ?, ?, ?)', [
    id('rl'),
    bucket,
    identifier,
    nowIso(),
  ]);
}

export async function audit(
  actor: AuthUser | undefined,
  action: string,
  entityType?: string,
  entityId?: string,
  metadata: Record<string, unknown> = {},
  ip?: string,
): Promise<void> {
  await run(
    `INSERT INTO audit_logs (id, actor_id, actor_role, action, entity_type, entity_id, metadata, ip, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id('aud'),
      actor?.id ?? null,
      actor?.role ?? null,
      action,
      entityType ?? null,
      entityId ?? null,
      JSON.stringify(metadata),
      ip ?? null,
      nowIso(),
    ],
  );
}

export async function facultyForMatch(matchId: string, facultyUserId: string): Promise<boolean> {
  const row = await all('SELECT 1 AS ok FROM faculty_assignments WHERE match_id = ? AND faculty_user_id = ?', [
    matchId,
    facultyUserId,
  ]);
  return row.length > 0;
}
