/**
 * Google OAuth 2.0 helpers (V8 Isolate native Web Crypto + Fetch, zero external deps).
 *
 * Security invariants:
 * - `state` is HMAC-SHA256 signed with a 10-minute TTL to prevent OAuth CSRF.
 * - `returnUrl` is validated against an explicit origin allowlist to prevent open-redirect token theft.
 * - Only `email_verified === true` Google profiles are accepted.
 */

export interface OAuthStatePayload {
  returnUrl: string;
  nonce: string;
  exp: number;
}

export interface GoogleUserProfile {
  sub: string;
  email: string;
  emailVerified: boolean;
  name: string;
}

const DEFAULT_ALLOWED_ORIGINS = [
  'http://127.0.0.1:5173',
  'http://localhost:5173',
  'https://lingopulse.proveailab.dev',
  'https://lingopulse-dashboard.sudoku.workers.dev',
];

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(input: string): Uint8Array {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const binary = atob(padded + '='.repeat(padLen));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

/**
 * Validates that a post-login redirect URL stays on a trusted dashboard origin.
 */
export function resolveSafeReturnUrl(
  requestedUrl: string | undefined,
  configuredDashboardUrl?: string
): string {
  const allowed = new Set(DEFAULT_ALLOWED_ORIGINS);
  let fallback = 'https://lingopulse-dashboard.sudoku.workers.dev/';

  if (configuredDashboardUrl) {
    try {
      const parsed = new URL(configuredDashboardUrl);
      allowed.add(parsed.origin);
      fallback = parsed.toString();
    } catch {
      // Ignore malformed env var
    }
  }

  if (!requestedUrl) return fallback;
  try {
    const parsed = new URL(requestedUrl);
    if (allowed.has(parsed.origin)) {
      return `${parsed.origin}${parsed.pathname}`;
    }
  } catch {
    // Fall through to safe default
  }
  return fallback;
}

export async function signOAuthState(
  returnUrl: string,
  secret: string,
  ttlSeconds = 600,
  nowMs = Date.now()
): Promise<string> {
  const nonceBytes = new Uint8Array(12);
  crypto.getRandomValues(nonceBytes);
  const payload: OAuthStatePayload = {
    returnUrl,
    nonce: toBase64Url(nonceBytes),
    exp: Math.floor(nowMs / 1000) + ttlSeconds,
  };
  const encoded = toBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
  const key = await importHmacKey(secret);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(encoded));
  return `${encoded}.${toBase64Url(new Uint8Array(sig))}`;
}

export async function verifyOAuthState(
  state: string,
  secret: string,
  nowMs = Date.now()
): Promise<OAuthStatePayload | null> {
  try {
    const parts = state.split('.');
    if (parts.length !== 2) return null;
    const [encoded, sigEncoded] = parts;
    if (!encoded || !sigEncoded) return null;

    const key = await importHmacKey(secret);
    const sigBytes = fromBase64Url(sigEncoded);
    const ok = await crypto.subtle.verify(
      'HMAC',
      key,
      sigBytes.buffer.slice(sigBytes.byteOffset, sigBytes.byteOffset + sigBytes.byteLength) as ArrayBuffer,
      new TextEncoder().encode(encoded)
    );
    if (!ok) return null;

    const payload = JSON.parse(
      new TextDecoder().decode(fromBase64Url(encoded))
    ) as OAuthStatePayload;
    if (!payload.returnUrl || typeof payload.exp !== 'number') return null;
    if (Math.floor(nowMs / 1000) >= payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

export function buildGoogleAuthUrl(params: {
  clientId: string;
  redirectUri: string;
  state: string;
}): string {
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.searchParams.set('client_id', params.clientId);
  url.searchParams.set('redirect_uri', params.redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', 'openid email profile');
  url.searchParams.set('state', params.state);
  url.searchParams.set('prompt', 'select_account');
  return url.toString();
}

export async function exchangeGoogleCodeForProfile(params: {
  code: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  fetchImpl?: typeof fetch;
}): Promise<GoogleUserProfile> {
  const fetchImpl = params.fetchImpl ?? fetch;

  const tokenRes = await fetchImpl('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code: params.code,
      client_id: params.clientId,
      client_secret: params.clientSecret,
      redirect_uri: params.redirectUri,
      grant_type: 'authorization_code',
    }),
  });

  if (!tokenRes.ok) {
    throw new Error(`Google token exchange failed (${tokenRes.status})`);
  }

  const tokenData = (await tokenRes.json()) as { access_token?: string };
  if (!tokenData.access_token) {
    throw new Error('Google token response missing access_token');
  }

  const userRes = await fetchImpl('https://www.googleapis.com/oauth2/v3/userinfo', {
    headers: { Authorization: `Bearer ${tokenData.access_token}` },
  });
  if (!userRes.ok) {
    throw new Error(`Google userinfo fetch failed (${userRes.status})`);
  }

  const profile = (await userRes.json()) as {
    sub?: string;
    email?: string;
    email_verified?: boolean;
    name?: string;
  };
  if (!profile.sub || !profile.email || !profile.email_verified) {
    throw new Error('Verified Google email is required');
  }

  return {
    sub: profile.sub,
    email: profile.email.trim().toLowerCase(),
    emailVerified: Boolean(profile.email_verified),
    name: profile.name?.trim() || profile.email.split('@')[0] || 'User',
  };
}
