import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { sql } from 'drizzle-orm';
import { isDashboardOrigin } from './lib/browserSession.js';
import { createDb } from './lib/db.js';
import { adminRoutes } from './routes/admin.js';
import { aiRoutes } from './routes/ai.js';
import { slackSettingsRoutes } from './routes/slackSettings.js';
import { slackActions } from './routes/slackActions.js';
import { authRoutes } from './routes/auth.js';
import { cdnRoutes } from './routes/cdn.js';
import {
  projectEditSessionRoutes,
  publicEditSessionRoutes,
} from './routes/editSessions.js';
import { experimentRoutes } from './routes/experiments.js';
import { glossaryRoutes } from './routes/glossary.js';
import { memberRoutes } from './routes/members.js';
import { projectRoutes, syncRoutes } from './routes/projects.js';
import { qaRoutes } from './routes/qa.js';
import { releaseRoutes } from './routes/releases.js';
import { telemetryRoutes } from './routes/telemetry.js';
import type { Env } from './types.js';

const app = new Hono<{ Bindings: Env }>();

/**
 * Resolves allowed CORS origin for privileged dashboard/auth/admin routes.
 * Permits the configured `DASHBOARD_URL` and localhost/127.0.0.1 for local dev.
 */
export function resolveDashboardCorsOrigin(
  origin: string,
  dashboardUrl?: string
): string | null {
  if (!origin) return null;
  try {
    const parsed = new URL(origin);
    if (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return origin;
    }
    if (dashboardUrl) {
      const allowed = new URL(dashboardUrl);
      if (parsed.origin === allowed.origin) {
        return origin;
      }
    }
  } catch {
    return null;
  }
  return null;
}

// Baseline security headers on all API responses
app.use('*', async (c, next) => {
  await next();
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  c.header('X-Frame-Options', 'DENY');
});

// Public SDK / CDN / In-Context Edit endpoints legitimately accept cross-origin customer apps
app.use('/cdn/*', cors());
app.use('/api/v1/sdk/*', cors());
app.use('/api/v1/edit-sessions/*', cors());

// Privileged dashboard/auth/admin endpoints restrict CORS to the dashboard origin (+ localhost)
const dashboardCors = cors({
  origin: (origin, c) => {
    const dashboard = (c.env as Env | undefined)?.DASHBOARD_URL;
    if (isDashboardOrigin(origin, dashboard)) {
      c.header('Access-Control-Allow-Credentials', 'true');
      // Reuse the preflight only. Cookie and membership checks still run on each request.
      if (c.req.method === 'OPTIONS') c.header('Access-Control-Max-Age', '600');
    }
    return resolveDashboardCorsOrigin(origin, dashboard);
  },
});
app.use('/api/v1/projects/*', dashboardCors);
app.use('/api/v1/admin/*', dashboardCors);
app.use('/api/v1/auth/*', dashboardCors);

app.get('/health', (c) =>
  c.json({
    ok: true,
    service: 'lingopulse-api',
    runtime: 'cloudflare-workers',
  })
);

app.get('/health/db', async (c) => {
  try {
    const db = createDb(c.env.DATABASE_URL);
    const result = await db.execute(
      sql`SELECT count(*)::int AS table_count FROM information_schema.tables WHERE table_schema = 'public'`
    );
    const row = result.rows[0] as { table_count?: number } | undefined;
    return c.json({
      ok: true,
      db: 'neon-postgres',
      tableCount: row?.table_count ?? 0,
    });
  } catch (err) {
    console.error('DB health check failed:', err);
    return c.json({ ok: false, error: 'Database unreachable' }, 503);
  }
});

app.route('/cdn', cdnRoutes);
app.route('/api/v1/auth', authRoutes);
app.route('/api/v1/slack', slackActions);
app.route('/api/v1/admin', adminRoutes);
app.route('/api/v1/sdk', telemetryRoutes);
// Match the four opt-in sync handlers before the management-only wildcard.
app.route('/api/v1/projects', syncRoutes);
app.route('/api/v1/projects', slackSettingsRoutes);
app.route('/api/v1/projects', projectRoutes);
app.route('/api/v1/projects', releaseRoutes);
app.route('/api/v1/projects', glossaryRoutes);
app.route('/api/v1/projects', aiRoutes);
app.route('/api/v1/projects', qaRoutes);
app.route('/api/v1/projects', experimentRoutes);
app.route('/api/v1/projects', memberRoutes);
app.route('/api/v1/projects', projectEditSessionRoutes);
app.route('/api/v1/edit-sessions', publicEditSessionRoutes);

export default app;
