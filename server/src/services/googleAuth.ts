import { createPublicKey, type JsonWebKey } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { config } from '../env.js';
import { badRequest, HttpError } from '../http.js';

export interface GoogleProfile {
  email: string;
  name: string;
  picture: string | null;
}

type GoogleKey = JsonWebKey & { kid?: string };

let cachedKeys: { keys: GoogleKey[]; expiresAt: number } | null = null;

async function googleKeys(): Promise<GoogleKey[]> {
  if (cachedKeys && cachedKeys.expiresAt > Date.now()) return cachedKeys.keys;
  const response = await fetch('https://www.googleapis.com/oauth2/v3/certs');
  if (!response.ok) throw new Error(`Google certs returned ${response.status}`);
  const body = (await response.json()) as { keys: GoogleKey[] };
  cachedKeys = { keys: body.keys, expiresAt: Date.now() + 60 * 60 * 1000 };
  return body.keys;
}

/**
 * Checks the ID token from the "Continue with Google" button.
 * The token must be signed by Google and issued for this app's client ID.
 */
export async function verifyGoogleIdToken(credential: string): Promise<GoogleProfile> {
  if (!config.googleClientId) {
    throw badRequest('Google sign-in is not set up yet. Set GOOGLE_CLIENT_ID on the server.');
  }
  try {
    const header = jwt.decode(credential, { complete: true })?.header as { kid?: string } | undefined;
    const keys = await googleKeys();
    const jwk = keys.find((key) => key.kid === header?.kid);
    if (!jwk) throw new Error('No matching Google key');
    const payload = jwt.verify(credential, createPublicKey({ key: jwk, format: 'jwk' }), {
      algorithms: ['RS256'],
      audience: config.googleClientId,
      issuer: ['accounts.google.com', 'https://accounts.google.com'],
    }) as jwt.JwtPayload;

    const email = typeof payload.email === 'string' ? payload.email.toLowerCase() : '';
    const verified = payload.email_verified === true || payload.email_verified === 'true';
    if (!email || !verified) throw new Error('Google email is not verified');
    // Google sometimes sends no name, and the email prefix can be empty or one character.
    const givenName = typeof payload.name === 'string' ? payload.name.trim() : '';
    const emailName = email.split('@')[0]?.trim() ?? '';
    const candidate = givenName.length >= 2 ? givenName : emailName.length >= 2 ? emailName : 'Google User';
    const name = candidate.slice(0, 80);
    const picture = typeof payload.picture === 'string' ? payload.picture : null;
    return { email, name, picture };
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw badRequest('Google sign-in failed. Try again.');
  }
}
