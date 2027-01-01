import { parseArgs } from 'node:util';
import { ProjectApi } from './api.js';
import { config, configFile, projectId, read, readConfig, save, targets } from './files.js';
import { CliError, ensure } from './messages.js';
import { sync, type FileReport, type Mode } from './sync.js';

export const help = `LingoPulse — sync editable translations (never publishes or deletes keys)

  lingopulse init --project-id <uuid> [--dir ./locales] [--format nested|flat]
  lingopulse pull [--locale en] [--namespace common] [--overwrite]
  lingopulse push [--locale ko] [--namespace common] [--overwrite]
  lingopulse --help       (-h, help)
  lingopulse --version    (-v, version)

Set LINGOPULSE_SECRET_KEY to a CLI read key for init, pull, --check or --dry-run.
Use a CLI write key to push changes. Both keys can read unpublished drafts.
Init also accepts LINGOPULSE_PROJECT_ID. Pull and push use the configured project UUID.
Use --json for machine output. A --dry-run preview can exit 0 with conflicts.
--check exits 2 on differences, including conflicts. --overwrite accepts incoming values.
Apply conflicts and concurrent changes exit 3. Other failures exit 1.
Run from the directory containing lingopulse.config.json.
For CI examples and Secret key migration, see
https://github.com/prove-ability/lingopulse/blob/main/docs/cli-keys.md`;

function options(args: string[]) {
  try {
    const parsed = parseArgs({
      args, allowPositionals: true, tokens: true,
      options: {
        'project-id': { type: 'string' }, dir: { type: 'string' }, format: { type: 'string' },
        locale: { type: 'string' }, namespace: { type: 'string' }, overwrite: { type: 'boolean' },
        'dry-run': { type: 'boolean' }, check: { type: 'boolean' }, json: { type: 'boolean' },
      },
    });
    // Accidentally passing two locale filters must never silently select just the last.
    const flags = parsed.tokens.filter((t) => t.kind === 'option').map((t) => t.name);
    ensure(new Set(flags).size === flags.length, 'Duplicate flag.');
    ensure(parsed.positionals.length === 1, 'Expected one command.');
    return { command: parsed.positionals[0], flags, ...parsed.values };
  } catch {
    throw new CliError('Invalid command or options. Run lingopulse --help.');
  }
}

export async function run(
  args: string[], root = process.cwd(), env: NodeJS.ProcessEnv = process.env, request = fetch,
) {
  const files: FileReport[] = [];
  const errors: string[] = [];
  let command = 'unknown';
  let mode: Mode = 'apply';
  let code = 0;
  try {
    const opts = options(args);
    const action = opts.command;
    ensure(action === 'init' || action === 'pull' || action === 'push', 'Expected init, pull or push.');
    command = action;
    const secret = env.LINGOPULSE_SECRET_KEY ?? '';
    if (action === 'init') {
      ensure(opts.flags.every((f) => ['project-id', 'dir', 'format', 'json'].includes(f)), 'Invalid init flags.');
      ensure(await read(root, configFile) === undefined, configFile + ' already exists. No changes made.');
      const id = projectId(opts['project-id'] ?? env.LINGOPULSE_PROJECT_ID);
      const { locales, namespaces } = await new ProjectApi(id, secret, request).overview();
      const dir = (opts.dir ?? './locales').replace(/\\/g, '/').replace(/\/$/, '');
      const cfg = config({
        version: 1, projectId: id, locales, namespaces: namespaces.length ? namespaces : ['common'],
        path: dir + '/{locale}/{namespace}.json', format: opts.format ?? 'nested',
      });
      targets(cfg);
      await save(root, configFile, undefined, JSON.stringify(cfg, null, 2) + '\n');
    } else {
      ensure(!opts.flags.some((f) => ['project-id', 'dir', 'format'].includes(f)), 'Use init flags only with init.');
      ensure(!(opts['dry-run'] && opts.check), 'Choose either --check or --dry-run.');
      mode = opts.check ? 'check' : opts['dry-run'] ? 'dry-run' : 'apply';
      const cfg = await readConfig(root);
      code = await sync(root, new ProjectApi(cfg.projectId, secret, request), cfg, {
        direction: action, locale: opts.locale, namespace: opts.namespace,
        overwrite: !!opts.overwrite, mode,
      }, files);
    }
  } catch (error) {
    code = error instanceof CliError ? error.code : 1;
    errors.push(error instanceof CliError ? error.message : 'Operation failed. Check file paths and permissions.');
  }
  const counts = { add: 0, update: 0, conflict: 0, kept: 0 };
  for (const f of files) {
    counts.add += f.add.length;
    counts.update += f.update.length;
    counts.conflict += f.conflict.length;
    counts.kept += f.kept;
  }
  return { command, mode, counts, files, errors, code };
}

export function formatReport(report: Awaited<ReturnType<typeof run>>) {
  if (report.command === 'init' && !report.code) return 'Created ' + configFile;
  const lines = [report.command + ' (' + report.mode + ')'];
  for (const file of report.files) {
    lines.push(file.file + ' [' + file.status + '] +' + file.add.length +
      ' ~' + file.update.length + ' conflicts: ' + file.conflict.length + ' kept: ' + file.kept);
    for (const kind of ['conflict', 'add', 'update'] as const) {
      if (kind !== 'conflict' && report.mode === 'apply') continue;
      for (const key of file[kind]) lines.push('  ' + kind + ' ' + JSON.stringify(key));
    }
  }
  return lines.join('\n');
}
