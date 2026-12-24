import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { releaseRoutes } from './routes/releases.js';
import { telemetryRoutes } from './routes/telemetry.js';
import type { Env } from './types.js';

const app = new Hono<{ Bindings: Env }>();

app.use('/api/v1/sdk/*', cors());
app.use('/api/v1/projects/*', cors());

app.get('/health', (c) =>
  c.json({
    ok: true,
    service: 'lingopulse-api',
    runtime: 'cloudflare-workers',
  })
);

app.route('/api/v1/sdk', telemetryRoutes);
app.route('/api/v1/projects', releaseRoutes);

export default app;
