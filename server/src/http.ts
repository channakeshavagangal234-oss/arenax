import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';

export class HttpError extends Error {
  status: number;
  code: string;
  details?: unknown;

  constructor(status: number, message: string, code = 'ERROR', details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const badRequest = (message: string, details?: unknown) => new HttpError(400, message, 'BAD_REQUEST', details);
export const unauthorized = (message = 'Sign in to continue.') => new HttpError(401, message, 'UNAUTHORIZED');
export const forbidden = (message = 'You do not have access to this action.') => new HttpError(403, message, 'FORBIDDEN');
export const notFound = (message = 'Not found.') => new HttpError(404, message, 'NOT_FOUND');
export const conflict = (message: string, details?: unknown) => new HttpError(409, message, 'CONFLICT', details);
export const tooMany = (message = 'Too many attempts. Try again later.') => new HttpError(429, message, 'RATE_LIMITED');

export function asyncH(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown> | unknown,
) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

export function id(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(8).toString('hex')}`;
}

export function publicCode(prefix: string, length = 6): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i += 1) out += alphabet[bytes[i] % alphabet.length];
  return `${prefix}-${out}`;
}

export function nowIso(): string {
  return new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
}

export function isoPlusMinutes(minutes: number, from = new Date()): string {
  return new Date(from.getTime() + minutes * 60_000).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

export function plusDays(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return date.toISOString().slice(0, 10);
}

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function parseJson<T>(value: unknown, fallback: T): T {
  if (typeof value !== 'string') return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

export function hashOtp(code: string): string {
  return crypto.createHash('sha256').update(code).digest('hex');
}

/** Masks an email or mobile number so a response never shows the full destination. */
export function maskDestination(channel: 'EMAIL' | 'MOBILE', destination: string): string {
  if (channel === 'EMAIL') {
    const [name, domain] = destination.split('@');
    if (!domain) return '***';
    return `${name.slice(0, 1)}***@${domain}`;
  }
  const digits = destination.replace(/\s/g, '');
  return `${digits.slice(0, 3)}******${digits.slice(-2)}`;
}

export function makeOtp(): string {
  return String(crypto.randomInt(100000, 999999));
}

export function errorMiddleware(error: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (error instanceof ZodError) {
    res.status(400).json({
      error: { code: 'VALIDATION', message: error.issues[0]?.message ?? 'Check the input.', fields: error.issues },
    });
    return;
  }
  if (error instanceof HttpError) {
    res.status(error.status).json({ error: { code: error.code, message: error.message, details: error.details } });
    return;
  }
  const message = error instanceof Error ? error.message : 'Unexpected error';
  if (message.includes('UNIQUE constraint failed: bookings.slot_id')) {
    res.status(409).json({ error: { code: 'SLOT_TAKEN', message: 'That slot is already booked. Pick another time.' } });
    return;
  }
  // eslint-disable-next-line no-console
  console.error('[arenax] unhandled error:', error);
  res.status(500).json({ error: { code: 'SERVER_ERROR', message: 'Something went wrong on the server.' } });
}
