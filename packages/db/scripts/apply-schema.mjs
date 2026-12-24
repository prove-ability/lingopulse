import fs from 'node:fs';
import path from 'node:path';
import { neon } from '../../../apps/api/node_modules/@neondatabase/serverless/index.mjs';

const root = path.resolve(import.meta.dirname, '../../..');
const envPath = path.join(root, '.env.local');
const schemaPath = path.join(root, 'packages/db/schema.sql');

if (!fs.existsSync(envPath)) {
  throw new Error('Missing .env.local — run `neon deploy` first.');
}

const vars = {};
for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
  const idx = line.indexOf('=');
  if (idx <= 0 || line.trim().startsWith('#')) continue;
  const key = line.slice(0, idx).trim();
  const rawVal = line.slice(idx + 1).trim();
  vars[key] = rawVal.replace(/^['"]|['"]$/g, '');
}

const dbUrl = vars.DATABASE_URL_UNPOOLED || vars.DATABASE_URL;
if (!dbUrl) {
  throw new Error('DATABASE_URL missing in .env.local');
}

// Keep apps/api/.dev.vars in sync for local wrangler dev (gitignored)
if (vars.DATABASE_URL) {
  const devVarsPath = path.join(root, 'apps/api/.dev.vars');
  fs.writeFileSync(devVarsPath, `DATABASE_URL=${vars.DATABASE_URL}\n`, 'utf8');
  console.log('Synced apps/api/.dev.vars (value redacted)');
}

const sql = neon(dbUrl);
const ddl = fs.readFileSync(schemaPath, 'utf8');
const cleaned = ddl
  .split(/\r?\n/)
  .filter((line) => !line.trim().startsWith('--'))
  .join('\n');
const statements = cleaned
  .split(';')
  .map((stmt) => stmt.trim())
  .filter(Boolean);

for (const stmt of statements) {
  await sql(stmt);
}
console.log(`Applied ${statements.length} SQL statements to Neon.`);

const tables = await sql(
  "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name"
);
console.log(`Public tables (${tables.length}): ${tables.map((r) => r.table_name).join(', ')}`);
