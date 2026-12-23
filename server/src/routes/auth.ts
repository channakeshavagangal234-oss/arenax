import { Router } from 'express';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { all, one, run, transaction } from '../db.js';
import { config } from '../env.js';
import {
  audit,
  checkPassword,
  enforceRateLimit,
  hashPassword,
  loadUser,
  requireAuth,
  signToken,
  type Role,
} from '../auth.js';
import {
  asyncH,
  badRequest,
  conflict,
  forbidden,
  hashOtp,
  HttpError,
  id,
  isoPlusMinutes,
  makeOtp,
  maskDestination,
  nowIso,
  publicCode,
  unauthorized,
} from '../http.js';
import { notify } from '../notify.js';
import { deliverOtp, type OtpChannel } from '../services/otpDelivery.js';

export const authRouter = Router();

const passwordRule = z
  .string()
  .min(8, 'Use at least 8 characters.')
  .max(72, 'Password is too long.')
  .refine((value) => /[A-Za-z]/.test(value) && /\d/.test(value), 'Use letters and at least one number.');

const mobileRule = z.string().regex(/^\+?[0-9]{10,15}$/, 'Enter a valid mobile number.');

type OtpPurpose = 'REGISTER' | 'RESET' | 'LOGIN' | 'PROFILE';

function otpExpiryIso(): string {
  return isoPlusMinutes(config.otpExpiryMinutes);
}

function otpSecondsLeft(expiresAt: unknown): number {
  return Math.max(0, Math.ceil((new Date(String(expiresAt)).getTime() - Date.now()) / 1000));
}

/** A new code needs a short pause after the last one, so a user cannot spam sends. */
async function enforceOtpCooldown(purpose: OtpPurpose, destination: string): Promise<void> {
  const recent = await one<{ created_at: string }>(
    `SELECT created_at FROM otp_codes WHERE destination = ? AND purpose = ? ORDER BY created_at DESC LIMIT 1`,
    [destination, purpose],
  );
  if (!recent) return;
  const waitMs = new Date(String(recent.created_at)).getTime() + config.otpResendSeconds * 1000 - Date.now();
  if (waitMs > 0) {
    throw new HttpError(429, `Wait ${Math.ceil(waitMs / 1000)} seconds before you ask for a new code.`, 'COOLDOWN');
  }
}

/** Creates a hashed 6 digit code, invalidates older unused codes and sends it to the user. */
async function issueOtp(params: {
  userId: string | null;
  destination: string;
  channel: OtpChannel;
  purpose: OtpPurpose;
}): Promise<{ code: string; expiresAt: string }> {
  await enforceOtpCooldown(params.purpose, params.destination);
  const code = makeOtp();
  const expiresAt = otpExpiryIso();
  if (params.userId) {
    await run(`UPDATE otp_codes SET consumed_at = ? WHERE user_id = ? AND purpose = ? AND consumed_at IS NULL`, [
      nowIso(),
      params.userId,
      params.purpose,
    ]);
  }
  await run(
    `INSERT INTO otp_codes (id, user_id, destination, channel, purpose, code_hash, expires_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [id('otp'), params.userId, params.destination, params.channel, params.purpose, hashOtp(code), expiresAt, nowIso()],
  );
  await deliverOtp({ channel: params.channel, destination: params.destination, code, purpose: params.purpose });
  return { code, expiresAt };
}

/**
 * Checks one stored code. Counts the attempt first, so wrong guesses add up.
 * Returns an error message when the code is not valid.
 */
async function checkStoredOtp(row: Record<string, unknown>, code: string): Promise<string | null> {
  if (row.consumed_at) return 'This code was already used. Request a new one.';
  if (new Date(String(row.expires_at)).getTime() < Date.now()) return 'This code expired. Request a new one.';
  if (Number(row.attempts) >= config.otpMaxAttempts) return 'Too many wrong codes. Request a new one.';
  await run('UPDATE otp_codes SET attempts = attempts + 1 WHERE id = ?', [row.id]);
  if (hashOtp(code) !== row.code_hash) return 'The code is not correct.';
  return null;
}

async function publicUser(userId: string) {
  const row = await one<Record<string, unknown>>(
    `SELECT u.id, u.role, u.full_name, u.email, u.mobile, u.player_id, u.faculty_id,
            u.organisation_id, u.avatar_url, u.status, u.date_of_birth, o.name AS organisation_name, o.org_code
     FROM users u LEFT JOIN organisations o ON o.id = u.organisation_id
     WHERE u.id = ?`,
    [userId],
  );
  if (!row) throw unauthorized();
  return {
    id: row.id,
    role: row.role,
    fullName: row.full_name,
    email: row.email,
    mobile: row.mobile,
    playerId: row.player_id,
    facultyId: row.faculty_id,
    organisationId: row.organisation_id,
    organisationName: row.organisation_name ?? null,
    orgCode: row.org_code ?? null,
    avatarUrl: row.avatar_url,
    status: row.status,
    dateOfBirth: row.date_of_birth,
  };
}

async function checkRoleExtras(
  user: Record<string, unknown>,
  role: Role,
  extras: { facultyId?: string; orgCode?: string },
): Promise<void> {
  if (role === 'FACULTY') {
    if (!extras.facultyId) throw badRequest('Enter your Faculty ID.');
    if (extras.facultyId.trim().toUpperCase() !== String(user.faculty_id ?? '').toUpperCase()) {
      throw forbidden('The Faculty ID does not match this account.');
    }
  }
  if (role === 'OWNER') {
    if (!extras.orgCode) throw badRequest('Enter your Organisation ID.');
    const org = await one<Record<string, unknown>>(
      'SELECT * FROM organisations WHERE owner_user_id = ? AND upper(org_code) = upper(?)',
      [user.id, extras.orgCode.trim()],
    );
    if (!org) throw forbidden('The Organisation ID does not match this account.');
    if (org.status === 'SUSPENDED') throw forbidden('This organisation is suspended.');
  }
}

authRouter.post(
  '/register/start',
  asyncH(async (req, res) => {
    const body = z
      .object({
        fullName: z.string().min(2).max(80),
        dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD.'),
        password: passwordRule,
        channel: z.enum(['EMAIL', 'MOBILE']),
        email: z.string().email().optional().or(z.literal('')),
        mobile: mobileRule.optional().or(z.literal('')),
      })
      .parse(req.body);

    const email = body.channel === 'EMAIL' ? body.email?.toLowerCase() : null;
    const mobile = body.channel === 'MOBILE' ? body.mobile : null;
    if (body.channel === 'EMAIL' && !email) throw badRequest('Enter your email address.');
    if (body.channel === 'MOBILE' && !mobile) throw badRequest('Enter your mobile number.');

    const birth = new Date(body.dateOfBirth);
    const age = (Date.now() - birth.getTime()) / (365.25 * 24 * 3600_000);
    if (Number.isNaN(birth.getTime()) || age < 10 || age > 100) throw badRequest('Check your date of birth.');

    await enforceRateLimit('register', req.ip ?? 'unknown', 8, 60);
    await enforceRateLimit('otp-request', String(email ?? mobile).toLowerCase(), 4, 15);

    if (email && await one('SELECT 1 FROM users WHERE lower(email) = ?', [email])) {
      throw conflict('An account with this email already exists. Sign in instead.');
    }
    if (mobile && await one('SELECT 1 FROM users WHERE mobile = ?', [mobile])) {
      throw conflict('An account with this mobile number already exists. Sign in instead.');
    }

    const passwordHash = await hashPassword(body.password);
    const destination = (email ?? mobile)!;
    const channel: OtpChannel = body.channel;
    const { code, expiresAt } = await issueOtp({ userId: null, destination, channel, purpose: 'REGISTER' });

    const registrationId = id('reg');
    await run(
      `INSERT INTO pending_registrations (id, full_name, date_of_birth, email, mobile, password_hash, channel, code_hash, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        registrationId,
        body.fullName.trim(),
        body.dateOfBirth,
        email,
        mobile,
        passwordHash,
        body.channel,
        hashOtp(code),
        expiresAt,
        nowIso(),
      ],
    );

    res.status(201).json({
      registrationId,
      destination: maskDestination(channel, destination),
      channel,
      message:
        channel === 'EMAIL'
          ? 'OTP has been sent to your registered email address.'
          : 'OTP has been sent to your registered mobile number.',
      expiresInSeconds: config.otpExpiryMinutes * 60,
      resendAfterSeconds: config.otpResendSeconds,
    });
  }),
);

authRouter.post(
  '/register/verify',
  asyncH(async (req, res) => {
    const body = z.object({ registrationId: z.string().min(3), code: z.string().length(6) }).parse(req.body);
    await enforceRateLimit('otp-verify', body.registrationId, 8, 15);

    const pending = await one<Record<string, unknown>>('SELECT * FROM pending_registrations WHERE id = ?', [
      body.registrationId,
    ]);
    if (!pending) throw badRequest('Registration not found. Start again.');
    if (Number(pending.attempts) >= config.otpMaxAttempts) throw badRequest('Too many wrong codes. Start again.');
    if (new Date(String(pending.expires_at)).getTime() < Date.now()) {
      throw badRequest('This code expired. Request a new one.');
    }
    await run('UPDATE pending_registrations SET attempts = attempts + 1 WHERE id = ?', [body.registrationId]);

    if (hashOtp(body.code) !== pending.code_hash) {
      throw badRequest('The code is not correct.');
    }

    const userId = id('usr');
    const playerId = publicCode('AXP');
    const token = await transaction(async () => {
      await run(
        `INSERT INTO users (id, role, full_name, email, mobile, password_hash, date_of_birth, status,
          player_id, email_verified, mobile_verified, created_at, updated_at)
         VALUES (?, 'PLAYER', ?, ?, ?, ?, ?, 'ACTIVE', ?, ?, ?, ?, ?)`,
        [
          userId,
          pending.full_name,
          pending.email,
          pending.mobile,
          pending.password_hash,
          pending.date_of_birth,
          playerId,
          pending.email ? 1 : 0,
          pending.mobile ? 1 : 0,
          nowIso(),
          nowIso(),
        ],
      );
      await run('INSERT INTO player_profiles (user_id, updated_at) VALUES (?, ?)', [userId, nowIso()]);
      await run('DELETE FROM pending_registrations WHERE id = ?', [body.registrationId]);
      await run(
        `UPDATE otp_codes SET consumed_at = ? WHERE purpose = 'REGISTER' AND destination = ? AND consumed_at IS NULL`,
        [nowIso(), String(pending.email ?? pending.mobile)],
      );
      return signToken({ id: userId, role: 'PLAYER' });
    });

    await notify({
      userId,
      type: 'REGISTRATION',
      title: 'Welcome to ArenaX',
      body: `Your player ID is ${playerId}. Pick your sports to get started.`,
      link: '/player',
    });
    await audit({ id: userId, role: 'PLAYER', fullName: String(pending.full_name), status: 'ACTIVE' }, 'REGISTER_PLAYER', 'USER', userId, {}, req.ip);

    res.status(201).json({ token, user: await publicUser(userId) });
  }),
);

authRouter.post(
  '/register/resend',
  asyncH(async (req, res) => {
    const body = z.object({ registrationId: z.string().min(3) }).parse(req.body);
    const pending = await one<Record<string, unknown>>('SELECT * FROM pending_registrations WHERE id = ?', [
      body.registrationId,
    ]);
    if (!pending) throw badRequest('Registration not found. Start again.');
    const destination = String(pending.email ?? pending.mobile);
    await enforceRateLimit('otp-request', destination, 4, 15);
    const { code, expiresAt } = await issueOtp({
      userId: null,
      destination,
      channel: pending.channel as OtpChannel,
      purpose: 'REGISTER',
    });
    await run('UPDATE pending_registrations SET code_hash = ?, expires_at = ?, attempts = 0 WHERE id = ?', [
      hashOtp(code),
      expiresAt,
      body.registrationId,
    ]);
    res.json({
      ok: true,
      destination: maskDestination(pending.channel as OtpChannel, destination),
      expiresInSeconds: config.otpExpiryMinutes * 60,
      resendAfterSeconds: config.otpResendSeconds,
    });
  }),
);

authRouter.post(
  '/login',
  asyncH(async (req, res) => {
    const body = z
      .object({
        identifier: z.string().min(3, 'Enter your email or mobile number.'),
        password: z.string().min(1, 'Enter your password.'),
        role: z.enum(['PLAYER', 'FACULTY', 'OWNER', 'ADMIN']).optional(),
        facultyId: z.string().optional(),
        orgCode: z.string().optional(),
      })
      .parse(req.body);

    const identifier = body.identifier.trim();
    await enforceRateLimit('login', identifier.toLowerCase(), 10, 15);

    const user = await one<Record<string, unknown>>(
      `SELECT * FROM users WHERE lower(email) = lower(?) OR mobile = ? LIMIT 1`,
      [identifier, identifier],
    );
    if (!user) throw unauthorized('Email, mobile number or password is not correct.');
    if (user.status === 'SUSPENDED') throw forbidden('This account is suspended. Contact support.');

    const role = (body.role ?? user.role) as Role;
    if (role !== user.role) {
      throw forbidden(`This account is registered as ${String(user.role).toLowerCase()}.`);
    }

    const ok = await checkPassword(body.password, String(user.password_hash));
    if (!ok) throw unauthorized('Email, mobile number or password is not correct.');

    await checkRoleExtras(user, role, body);

    await run('UPDATE users SET last_login_at = ? WHERE id = ?', [nowIso(), user.id]);
    await audit({ id: String(user.id), role, fullName: String(user.full_name), status: String(user.status) }, 'LOGIN', 'USER', String(user.id), { role }, req.ip);

    res.json({ token: signToken({ id: String(user.id), role }), user: await publicUser(String(user.id)) });
  }),
);

/** Shared by the OTP sign-in request and resend routes. */
async function sendLoginOtp(identifier: string) {
  const channel: OtpChannel = identifier.includes('@') ? 'EMAIL' : 'MOBILE';
  const user =
    channel === 'EMAIL'
      ? await one<Record<string, unknown>>('SELECT id, email, mobile, status FROM users WHERE lower(email) = lower(?)', [
          identifier,
        ])
      : await one<Record<string, unknown>>('SELECT id, email, mobile, status FROM users WHERE mobile = ?', [identifier]);
  const destination =
    channel === 'EMAIL'
      ? (user?.email as string | null | undefined) ?? identifier
      : (user?.mobile as string | null | undefined) ?? identifier;

  if (user && user.status !== 'SUSPENDED') {
    await issueOtp({ userId: String(user.id), destination, channel, purpose: 'LOGIN' });
  }

  // Same answer for every identifier so the response does not reveal whether an account exists.
  return {
    ok: true,
    channel,
    destination: maskDestination(channel, destination),
    message:
      channel === 'EMAIL'
        ? 'OTP has been sent to your registered email address.'
        : 'OTP has been sent to your registered mobile number.',
    expiresInSeconds: config.otpExpiryMinutes * 60,
    resendAfterSeconds: config.otpResendSeconds,
  };
}

authRouter.post(
  '/otp/login/request',
  asyncH(async (req, res) => {
    const body = z.object({ identifier: z.string().min(3).max(120) }).parse(req.body);
    const identifier = body.identifier.trim();
    await enforceRateLimit('otp-request', identifier.toLowerCase(), 4, 15);
    res.json(await sendLoginOtp(identifier));
  }),
);

authRouter.post(
  '/otp/login/resend',
  asyncH(async (req, res) => {
    const body = z.object({ identifier: z.string().min(3).max(120) }).parse(req.body);
    const identifier = body.identifier.trim();
    await enforceRateLimit('otp-request', identifier.toLowerCase(), 4, 15);
    res.json(await sendLoginOtp(identifier));
  }),
);

authRouter.post(
  '/otp/login/verify',
  asyncH(async (req, res) => {
    const body = z
      .object({
        identifier: z.string().min(3).max(120),
        code: z.string().length(6),
        role: z.enum(['PLAYER', 'FACULTY', 'OWNER', 'ADMIN']).optional(),
        facultyId: z.string().optional(),
        orgCode: z.string().optional(),
      })
      .parse(req.body);
    const identifier = body.identifier.trim();
    await enforceRateLimit('otp-login-verify', identifier.toLowerCase(), 8, 15);

    const user = await one<Record<string, unknown>>(
      `SELECT * FROM users WHERE lower(email) = lower(?) OR mobile = ? LIMIT 1`,
      [identifier, identifier],
    );
    if (!user) throw badRequest('The code is not correct.');
    if (user.status === 'SUSPENDED') throw forbidden('This account is suspended. Contact support.');

    const otp = await one<Record<string, unknown>>(
      `SELECT * FROM otp_codes WHERE user_id = ? AND purpose = 'LOGIN'
       ORDER BY created_at DESC LIMIT 1`,
      [user.id],
    );
    if (!otp) throw badRequest('Request a new code.');
    const problem = await checkStoredOtp(otp, body.code);
    if (problem) throw badRequest(problem);
    await run('UPDATE otp_codes SET consumed_at = ? WHERE id = ?', [nowIso(), otp.id]);

    const role = (body.role ?? user.role) as Role;
    if (role !== user.role) {
      throw forbidden(`This account is registered as ${String(user.role).toLowerCase()}.`);
    }
    await checkRoleExtras(user, role, body);

    const channel: OtpChannel = identifier.includes('@') ? 'EMAIL' : 'MOBILE';
    await run(
      channel === 'EMAIL'
        ? 'UPDATE users SET last_login_at = ?, email_verified = 1 WHERE id = ?'
        : 'UPDATE users SET last_login_at = ?, mobile_verified = 1 WHERE id = ?',
      [nowIso(), user.id],
    );
    await audit(
      { id: String(user.id), role, fullName: String(user.full_name), status: String(user.status) },
      'LOGIN_OTP',
      'USER',
      String(user.id),
      { role, channel },
      req.ip,
    );

    res.json({
      token: signToken({ id: String(user.id), role }),
      user: await publicUser(String(user.id)),
      expiresInSeconds: otpSecondsLeft(otp.expires_at),
    });
  }),
);

authRouter.post(
  '/otp/request',
  asyncH(async (req, res) => {
    const body = z.object({ identifier: z.string().min(3) }).parse(req.body);
    const identifier = body.identifier.trim();
    await enforceRateLimit('otp-request', identifier.toLowerCase(), 4, 15);

    const user = await one<Record<string, unknown>>(
      'SELECT id, email, mobile, status FROM users WHERE lower(email) = lower(?) OR mobile = ? LIMIT 1',
      [identifier, identifier],
    );
    if (user && user.status !== 'SUSPENDED') {
      const channel: OtpChannel =
        user.email && String(user.email).toLowerCase() === identifier.toLowerCase() ? 'EMAIL' : 'MOBILE';
      const destination = channel === 'EMAIL' ? String(user.email) : String(user.mobile ?? identifier);
      await issueOtp({ userId: String(user.id), destination, channel, purpose: 'RESET' });
    }
    // Do not reveal whether the account exists. No code is returned in the response.
    res.json({
      ok: true,
      message: 'If that account exists, a 6 digit code was sent.',
      expiresInSeconds: config.otpExpiryMinutes * 60,
      resendAfterSeconds: config.otpResendSeconds,
    });
  }),
);

authRouter.post(
  '/otp/verify',
  asyncH(async (req, res) => {
    const body = z.object({ identifier: z.string().min(3), code: z.string().length(6) }).parse(req.body);
    await enforceRateLimit('otp-verify', body.identifier.toLowerCase(), 8, 15);
    const user = await one<Record<string, unknown>>(
      'SELECT id FROM users WHERE lower(email) = lower(?) OR mobile = ? LIMIT 1',
      [body.identifier.trim(), body.identifier.trim()],
    );
    if (!user) throw badRequest('The code is not correct.');
    const otp = await one<Record<string, unknown>>(
      `SELECT * FROM otp_codes WHERE user_id = ? AND purpose = 'RESET'
       ORDER BY created_at DESC LIMIT 1`,
      [user.id],
    );
    if (!otp) throw badRequest('Request a new code.');
    const problem = await checkStoredOtp(otp, body.code);
    if (problem) throw badRequest(problem);
    await run('UPDATE otp_codes SET consumed_at = ? WHERE id = ?', [nowIso(), otp.id]);

    const resetToken = jwt.sign({ sub: String(user.id), scope: 'reset' }, config.jwtSecret, { expiresIn: '15m' });
    res.json({ resetToken, expiresInSeconds: otpSecondsLeft(otp.expires_at) });
  }),
);

authRouter.post(
  '/password/reset',
  asyncH(async (req, res) => {
    const body = z.object({ resetToken: z.string().min(10), newPassword: passwordRule }).parse(req.body);
    let payload: jwt.JwtPayload;
    try {
      payload = jwt.verify(body.resetToken, config.jwtSecret) as jwt.JwtPayload;
    } catch {
      throw badRequest('This reset link expired. Request a new code.');
    }
    if (payload.scope !== 'reset' || !payload.sub) throw badRequest('This reset link is not valid.');
    const hash = await hashPassword(body.newPassword);
    await run('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?', [hash, nowIso(), payload.sub]);
    await audit(undefined, 'PASSWORD_RESET', 'USER', String(payload.sub), {}, req.ip);
    res.json({ ok: true });
  }),
);

authRouter.post(
  '/password/change',
  requireAuth,
  asyncH(async (req, res) => {
    const body = z
      .object({ currentPassword: z.string().min(1), newPassword: passwordRule })
      .parse(req.body);
    const user = await one<Record<string, unknown>>('SELECT password_hash FROM users WHERE id = ?', [req.user!.id]);
    if (!user) throw unauthorized();
    if (!(await checkPassword(body.currentPassword, String(user.password_hash)))) {
      throw badRequest('Your current password is not correct.');
    }
    const hash = await hashPassword(body.newPassword);
    await run('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?', [hash, nowIso(), req.user!.id]);
    await audit(req.user, 'PASSWORD_CHANGE', 'USER', req.user!.id, {}, req.ip);
    res.json({ ok: true });
  }),
);

authRouter.get('/me', requireAuth, async (req, res) => {
  res.json({ user: await publicUser(req.user!.id) });
});

/**
 * Organisation self-registration. This is the only way an Organisation ID is created
 * without an administrator. The new organisation starts as PENDING until an admin approves.
 */
authRouter.post(
  '/register/organisation',
  asyncH(async (req, res) => {
    const body = z
      .object({
        organisationName: z.string().min(2).max(120),
        fullName: z.string().min(2).max(80),
        email: z.string().email(),
        mobile: mobileRule,
        password: passwordRule,
        address: z.string().max(200).optional().or(z.literal('')),
        city: z.string().max(80).optional().or(z.literal('')),
      })
      .parse(req.body);

    await enforceRateLimit('org-register', req.ip ?? 'unknown', 5, 60);
    const email = body.email.toLowerCase();
    if (await one('SELECT 1 FROM users WHERE lower(email) = ?', [email])) {
      throw conflict('An account with this email already exists.');
    }
    if (await one('SELECT 1 FROM users WHERE mobile = ?', [body.mobile])) {
      throw conflict('An account with this mobile number already exists.');
    }

    const passwordHash = await hashPassword(body.password);
    const userId = id('usr');
    const orgId = id('org');
    const orgCode = publicCode('ORG');

    await transaction(async () => {
      await run(
        `INSERT INTO organisations (id, name, org_code, owner_user_id, contact_email, contact_mobile, address, city, status, created_at)
         VALUES (?, ?, ?, NULL, ?, ?, ?, ?, 'PENDING', ?)`,
        [orgId, body.organisationName.trim(), orgCode, email, body.mobile, body.address || null, body.city || null, nowIso()],
      );
      await run(
        `INSERT INTO users (id, role, full_name, email, mobile, password_hash, status, organisation_id, created_at, updated_at)
         VALUES (?, 'OWNER', ?, ?, ?, ?, 'ACTIVE', ?, ?, ?)`,
        [userId, body.fullName.trim(), email, body.mobile, passwordHash, orgId, nowIso(), nowIso()],
      );
      await run('UPDATE organisations SET owner_user_id = ? WHERE id = ?', [userId, orgId]);
      await run('INSERT INTO organisation_members (id, organisation_id, user_id, role_in_org) VALUES (?, ?, ?, ?)', [
        id('mem'),
        orgId,
        userId,
        'OWNER',
      ]);
    });

    const admins = (await all<{ id: string }>(`SELECT id FROM users WHERE role = 'ADMIN'`)).map((row) => row.id);
    for (const adminId of admins) {
      await notify({
        userId: adminId,
        type: 'SUPPORT_UPDATE',
        title: 'New organisation waiting for approval',
        body: `${body.organisationName} (${orgCode})`,
        link: '/admin/organisations',
      });
    }
    await audit(undefined, 'ORGANISATION_REGISTERED', 'ORGANISATION', orgId, { orgCode }, req.ip);

    res.status(201).json({
      organisationId: orgId,
      orgCode,
      status: 'PENDING',
      user: await publicUser(userId),
      token: signToken({ id: userId, role: 'OWNER' }),
    });
  }),
);

/** Admin: create a faculty account. Faculty cannot self-register. */
authRouter.get('/roles', (_req, res) => {
  res.json({ roles: ['PLAYER', 'FACULTY', 'OWNER', 'ADMIN'] });
});

export async function facultyAccountPayload(userId: string) {
  const row = await one<Record<string, unknown>>('SELECT id, full_name, faculty_id FROM users WHERE id = ?', [userId]);
  return row ? { id: row.id, fullName: row.full_name, facultyId: row.faculty_id } : null;
}

export const authInternals = { HttpError, loadUser };
