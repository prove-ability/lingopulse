/**
 * Short-lived HMAC-SHA256 signed edit-session tokens (Web Crypto native, zero deps).
 *
 * Security invariant:
 * Customer web apps MUST NEVER receive `sk_*` or `ADMIN_BOOTSTRAP_TOKEN`.
 * Instead, the dashboard issues a 30-minute signed token scoped to a single `projectId`,
 * which allows only `PUT /api/v1/edit-sessions/strings` for that project.
 */

export interface EditSessionPayload {
  projectId: string;
  /** Optional origin restriction (e.g. "http://127.0.0.1:5174") */
  allowedOrigin?: string;
  iat: number;
  exp: number;
}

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

export async function signEditSessionToken(
  params: { projectId: string; allowedOrigin?: string; ttlSeconds?: number; nowMs?: number },
  secret: string
): Promise<{ token: string; expiresAt: string }> {
  if (!secret || secret.length < 16) {
    throw new Error('EDIT_SESSION_SECRET must be at least 16 characters');
  }

  const nowSec = Math.floor((params.nowMs ?? Date.now()) / 1000);
  const ttl = params.ttlSeconds ?? 30 * 60;
  const payload: EditSessionPayload = {
    projectId: params.projectId,
    allowedOrigin: params.allowedOrigin,
    iat: nowSec,
    exp: nowSec + ttl,
  };

  const payloadEncoded = toBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
  const key = await importHmacKey(secret);
  const sigBuffer = await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(payloadEncoded)
  );
  const sigEncoded = toBase64Url(new Uint8Array(sigBuffer));

  return {
    token: `${payloadEncoded}.${sigEncoded}`,
    expiresAt: new Date(payload.exp * 1000).toISOString(),
  };
}

export async function verifyEditSessionToken(
  token: string,
  secret: string,
  nowMs = Date.now()
): Promise<EditSessionPayload | null> {
  try {
    if (!token || !secret) return null;
    const parts = token.split('.');
    if (parts.length !== 2) return null;

    const [payloadEncoded, sigEncoded] = parts;
    if (!payloadEncoded || !sigEncoded) return null;

    const key = await importHmacKey(secret);
    const sigBytes = fromBase64Url(sigEncoded);
    const valid = await crypto.subtle.verify(
      'HMAC',
      key,
      sigBytes.buffer.slice(sigBytes.byteOffset, sigBytes.byteOffset + sigBytes.byteLength) as ArrayBuffer,
      new TextEncoder().encode(payloadEncoded)
    );
    if (!valid) return null;

    const json = new TextDecoder().decode(fromBase64Url(payloadEncoded));
    const payload = JSON.parse(json) as EditSessionPayload;
    if (!payload.projectId || typeof payload.exp !== 'number') return null;

    const nowSec = Math.floor(nowMs / 1000);
    if (nowSec >= payload.exp) return null;

    return payload;
  } catch {
    return null;
  }
}
