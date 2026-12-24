/**
 * Computes a SHA-256 hex digest using Web Crypto API (V8 Isolate native).
 */
export async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function shortHash(input: string): Promise<string> {
  const hex = await sha256Hex(input);
  return hex.slice(0, 8);
}
