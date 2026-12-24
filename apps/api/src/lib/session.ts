/**
 * Signed dashboard user session tokens (`lp_sess_<payload>.<hmac>`).
 * Uses Web Crypto HMAC-SHA256 (V8 Isolate native, zero external JWT libraries).
 */

export interface UserSessionPayload {
  userId: string;
  email: string;
  name: string;
  iat: number;
  exp: number;
}

const TOKEN_PREFIX = 'lp_sess_';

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

export async function signUserSession(
  user: { userId: string; email: string; name: string },
  secret: string,
  ttlSeconds = 7 * 24 * 60 * 60,
  nowMs = Date.now()
): Promise<{ token: string; expiresAt: string }> {
  if (!secret || secret.length < 16) {
    throw new Error('Session signing secret must be at least 16 characters');
  }
  const nowSec = Math.floor(nowMs / 1000);
  const payload: UserSessionPayload = {
    userId: user.userId,
    email: user.email,
    name: user.name,
    iat: nowSec,
    exp: nowSec + ttlSeconds,
  };
  const encoded = toBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
  const key = await importHmacKey(secret);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(encoded));
  return {
    token: `${TOKEN_PREFIX}${encoded}.${toBase64Url(new Uint8Array(sig))}`,
    expiresAt: new Date(payload.exp * 1000).toISOString(),
  };
}

export async function verifyUserSession(
  token: string,
  secret: string,
  nowMs = Date.now()
): Promise<UserSessionPayload | null> {
  try {
    if (!token.startsWith(TOKEN_PREFIX) || !secret) return null;
    const raw = token.slice(TOKEN_PREFIX.length);
    const parts = raw.split('.');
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
    ) as UserSessionPayload;
    if (!payload.userId || !payload.email || typeof payload.exp !== 'number') return null;

    const nowSec = Math.floor(nowMs / 1000);
    if (nowSec >= payload.exp) return null;

    return payload;
  } catch {
    return null;
  }
}
