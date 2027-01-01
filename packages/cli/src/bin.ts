#!/usr/bin/env node
import { createRequire } from 'node:module';
import { formatReport, help, run } from './cli.js';

const args = process.argv.slice(2);
const [command] = args;

if (!args.length || (args.length === 1 && command === 'help') || args.includes('--help') || args.includes('-h')) {
  console.log(help);
} else if (args.length === 1 && (command === '--version' || command === '-v' || command === 'version')) {
  const { version } = createRequire(import.meta.url)('../package.json') as { version: string };
  console.log(version);
} else {
  const result = await run(args);
  const secret = process.env.LINGOPULSE_SECRET_KEY;
  const redact = (text: string) => secret && /^sk_[a-zA-Z0-9_-]+$/.test(secret)
    ? text.replaceAll(secret, '[redacted]') : text;
  if (args.includes('--json')) {
    console.log(redact(JSON.stringify(result)));
  } else {
    if (result.command !== 'unknown') console.log(redact(formatReport(result)));
    for (const message of result.errors) console.error(redact(message).replace(/[\x00-\x1f]/g, ' '));
  }
  process.exitCode = result.code;
}
