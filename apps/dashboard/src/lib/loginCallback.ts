export type GoogleError = 'cancelled' | 'failed';

// Fragments are untrusted. Never display provider text or accept an admin key here.
export function loginCallback(hash: string): { token: string } | { error: GoogleError } | null {
  if (hash.startsWith('#lp_auth_error=')) {
    return { error: hash === '#lp_auth_error=cancelled' ? 'cancelled' : 'failed' };
  }
  if (!hash.startsWith('#lp_token=')) return null;
  const token = new URLSearchParams(hash.slice(1)).get('lp_token') ?? '';
  return /^lp_sess_[\w-]+\.[\w-]+$/.test(token) ? { token } : { error: 'failed' };
}
