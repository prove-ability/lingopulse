import { Hono } from 'hono';
import type { Env } from '../types.js';

export const cdnRoutes = new Hono<{ Bindings: Env }>();

/**
 * Direct R2 serving endpoint (`/cdn/*`) with ETag / 304 support.
 * Allows instant local & workers.dev OTA testing before attaching a custom R2 domain.
 */
cdnRoutes.get('/*', async (c) => {
  const fullPath = new URL(c.req.url).pathname;
  const objectKey = fullPath.replace(/^\/cdn\/+/, '');
  if (!objectKey || objectKey.includes('..')) {
    return c.json({ ok: false, error: 'Invalid object path' }, 400);
  }

  const object = await c.env.BUNDLES.get(objectKey);
  if (!object) {
    return c.json({ ok: false, error: 'Bundle not found' }, 404);
  }

  const etag = object.httpEtag;
  const ifNoneMatch = c.req.header('if-none-match');
  if (ifNoneMatch && ifNoneMatch === etag) {
    return c.body(null, 304, {
      ETag: etag,
      'Cache-Control':
        object.httpMetadata?.cacheControl ?? 'public, max-age=15, stale-while-revalidate=60',
    });
  }

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set('ETag', etag);
  if (!headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json; charset=utf-8');
  }

  return new Response(object.body, { status: 200, headers });
});
