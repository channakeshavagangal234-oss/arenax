import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const here = path.dirname(fileURLToPath(import.meta.url));
export const SERVER_ROOT = path.resolve(here, '..');
export const ARENAX_ROOT = path.resolve(SERVER_ROOT, '..');

// Load <arenax>/.env, then <arenax>/server/.env (the later file wins).
dotenv.config({ path: path.join(ARENAX_ROOT, '.env') });
dotenv.config({ path: path.join(SERVER_ROOT, '.env'), override: true });

function str(value: string | undefined, fallback: string): string {
  return value && value.trim() ? value.trim() : fallback;
}

function num(value: string | undefined, fallback: number): number {
  const parsed = Number(str(value, String(fallback)));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function bool(value: string | undefined, fallback = false): boolean {
  if (value === undefined) return fallback;
  return ['1', 'true', 'yes', 'on'].includes(value.toLowerCase());
}

export const config = {
  env: str(process.env.NODE_ENV, 'development'),
  port: num(process.env.PORT, 4000),
  jwtSecret: str(process.env.JWT_SECRET, 'dev-only-secret-change-me'),
  jwtExpiresIn: str(process.env.JWT_EXPIRES_IN, '12h'),
  databaseFile: (() => {
    const file = str(process.env.DATABASE_FILE, './data/arenax.db');
    return path.isAbsolute(file) ? file : path.join(SERVER_ROOT, file);
  })(),
  // Set DATABASE_URL to use PostgreSQL (Supabase). Empty means local SQLite.
  databaseUrl: str(process.env.DATABASE_URL, ''),
  directUrl: str(process.env.DIRECT_URL, ''),
  databaseSsl: bool(process.env.DATABASE_SSL, str(process.env.DATABASE_URL, '').includes('supabase')),
  webOrigin: str(process.env.WEB_ORIGIN, 'http://127.0.0.1:5173'),
  // OTP rules. Codes are hashed, expire after a short time and have a resend cooldown.
  otpExpiryMinutes: num(process.env.OTP_EXPIRY_MINUTES, 5),
  otpResendSeconds: num(process.env.OTP_RESEND_SECONDS, 30),
  otpMaxAttempts: num(process.env.OTP_MAX_ATTEMPTS, 5),
  // OTP delivery providers. Without a provider, development logs the code on the server only.
  // Production refuses to send instead of showing a code anywhere.
  resend: {
    apiKey: str(process.env.RESEND_API_KEY, ''),
    from: str(process.env.EMAIL_FROM, ''),
  },
  sendgrid: {
    apiKey: str(process.env.SENDGRID_API_KEY, ''),
    from: str(process.env.EMAIL_FROM, ''),
  },
  msg91: {
    authKey: str(process.env.MSG91_AUTH_KEY, ''),
    templateId: str(process.env.MSG91_TEMPLATE_ID, ''),
  },
  twilio: {
    accountSid: str(process.env.TWILIO_ACCOUNT_SID, ''),
    authToken: str(process.env.TWILIO_AUTH_TOKEN, ''),
    from: str(process.env.TWILIO_FROM, ''),
    whatsappFrom: str(process.env.TWILIO_WHATSAPP_FROM, ''),
  },
  metaWhatsapp: {
    token: str(process.env.META_WHATSAPP_TOKEN, ''),
    phoneNumberId: str(process.env.META_WHATSAPP_PHONE_NUMBER_ID, ''),
    templateName: str(process.env.META_WHATSAPP_TEMPLATE_NAME, 'arenax_otp'),
  },
  googleMapsApiKey: str(process.env.GOOGLE_MAPS_API_KEY, ''),
  gemini: {
    key: process.env.GEMINI_API_KEY ?? '',
    model: process.env.GEMINI_MODEL ?? 'gemini-2.0-flash',
  },
  groq: {
    key: process.env.GROQ_API_KEY ?? '',
    model: process.env.GROQ_MODEL ?? 'llama-3.3-70b-versatile',
  },
  openrouter: {
    key: process.env.OPENROUTER_API_KEY ?? '',
    model: process.env.OPENROUTER_MODEL ?? 'meta-llama/llama-3.3-70b-instruct:free',
  },
};

export const isProd = config.env === 'production';
