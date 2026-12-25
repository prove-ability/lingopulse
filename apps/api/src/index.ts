import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { sql } from 'drizzle-orm';
import { createDb } from './lib/db.js';
import { adminRoutes } from './routes/admin.js';
import { aiRoutes } from './routes/ai.js';
import { authRoutes } from './routes/auth.js';
import { cdnRoutes } from './routes/cdn.js';
import {
  projectEditSessionRoutes,
  publicEditSessionRoutes,
} from './routes/editSessions.js';
import { experimentRoutes } from './routes/experiments.js';
import { glossaryRoutes } from './routes/glossary.js';
import { memberRoutes } from './routes/members.js';
import { projectRoutes } from './routes/projects.js';
import { qaRoutes } from './routes/qa.js';
import { releaseRoutes } from './routes/releases.js';
import { telemetryRoutes } from './routes/telemetry.js';
import type { Env } from './types.js';

const app = new Hono<{ Bindings: Env }>();

app.use('/cdn/*', cors());
app.use('/api/v1/sdk/*', cors());
app.use('/api/v1/projects/*', cors());
app.use('/api/v1/admin/*', cors());
app.use('/api/v1/auth/*', cors());
app.use('/api/v1/edit-sessions/*', cors());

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
app.route('/api/v1/admin', adminRoutes);
app.route('/api/v1/sdk', telemetryRoutes);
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
