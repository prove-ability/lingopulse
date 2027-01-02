import type { Context } from 'hono';
import { getCookie } from 'hono/cookie';
import { verifyUserSession } from './session.js';

export const SESSION_HEADER = 'X-LingoPulse-Session';
export const SESSION_COOKIE = '__Host-lp_session';
export const COOKIE_OPTIONS = {
  path: '/', secure: true, httpOnly: true, sameSite: 'Lax',
} as const;

// The localhost exception for non-credentialed development requests must never
// let a different origin read or replace a production user's cookie session.
export function isDashboardOrigin(origin?: string, dashboardUrl?: string): boolean {
  if (!origin || !dashboardUrl) return false;
  try {
    const url = new URL(dashboardUrl);
    return (url.protocol === 'https:' || url.protocol === 'http:') && origin === url.origin;
  } catch {
    return false;
  }
}

export function bearerToken(c: Context): string | null {
  const auth = c.req.header('authorization');
  return auth?.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : null;
}

export async function cookieUser(c: Context, secret?: string) {
  const token = getCookie(c, SESSION_COOKIE);
  return token && secret ? verifyUserSession(token, secret) : null;
}
