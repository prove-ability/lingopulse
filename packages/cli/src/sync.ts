import { extractPlaceholders, type MessageMap } from '@lingopulse/core';
import { type ProjectApi, type Change, type Source } from './api.js';
import { read, save, targets, type Config, type Target } from './files.js';
import { CliError, ensure, messages, parseJson, serialize } from './messages.js';

export type Mode = 'dry-run' | 'check' | 'apply';
export interface Options {
  direction: 'pull' | 'push';
  locale?: string;
  namespace?: string;
  overwrite: boolean;
  mode: Mode;
}

export interface FileReport {
  file: string;
  status: 'pending' | 'unchanged' | 'applied' | 'failed';
  add: string[];
  update: string[];
  conflict: string[];
  kept: number;
}

interface Plan {
  target: Target;
  report: FileReport;
  before?: string;
  output?: string;
  changes: Change[];
}

function diff(from: MessageMap, to: MessageMap, overwrite: boolean, report: FileReport) {
  const changes: Change[] = [];
  for (const key of Object.keys(from).sort()) {
    const value = from[key]!;
    const expected = Object.hasOwn(to, key) ? to[key]! : null;
    if (expected === value) continue;
    if (expected === null) report.add.push(key);
    else if (overwrite) report.update.push(key);
    else report.conflict.push(key);
    changes.push({ key, expected, value });
  }
  report.kept = Object.keys(to).length - report.update.length - report.conflict.length;
  if (!changes.length) report.status = 'unchanged';
  return changes;
}

// Keep double-brace i18next variables distinct from SDK tokens, as in the free JSON checker.
// A Korean particle selector by itself does not render the supplied variable.
function visibleTokens(text: string) {
  const found = new Set<string>();
  const plain = text.replace(/\{\{([^{}]+)\}\}/g, (_, body: string) => {
    const name = body.split(',', 1)[0]?.trim().replace(/^-\s*/, '');
    if (name) found.add('{{' + name + '}}');
    return ' ';
  }).replace(/\{\w+\|[^:{}|/]+\/[^:{}|/]+\}/g, ' ');
  for (const name of extractPlaceholders(plain)) found.add('{' + name + '}');
  return found;
}

async function validatePush(api: ProjectApi, plans: Plan[], defaultLocale: string) {
  const namespaces = new Set(plans.filter((p) => p.changes.length).map((p) => p.target.namespace));
  for (const namespace of namespaces) {
    const remote = await api.strings(namespace);
    const touched = new Map<string, Source>();
    for (const { changes, target } of plans) {
      if (target.namespace !== namespace) continue;
      for (const { key, expected, value } of changes) {
        const source = touched.get(key) ?? remote.get(key) ?? { values: new Map(), placeholders: [] };
        if ((source.values.get(target.locale) ?? null) !== expected) {
          throw new CliError(target.file + ': remote changed during comparison. Retry.', 3);
        }
        source.values.set(target.locale, value);
        if (target.locale === defaultLocale) source.placeholders = extractPlaceholders(value);
        touched.set(key, source);
      }
    }
    for (const [key, source] of touched) {
      const name = namespace + ':' + key;
      const original = source.values.get(defaultLocale);
      ensure(original !== undefined, name + ': provide the source translation (' + defaultLocale + ') first.');
      const required = new Set([...source.placeholders, ...extractPlaceholders(original)]);
      const visible = visibleTokens(original);
      for (const [locale, value] of source.values) {
        const actual = extractPlaceholders(value);
        const missing = [...required].filter((token) => !actual.includes(token));
        const rendered = visibleTokens(value);
        if (missing.some((t) => rendered.has('{{' + t + '}}'))) {
          throw new CliError(name + ' [' + locale + '] release QA requires matching placeholder syntax: ' +
            missing.join(', ') + '. Check spacing and i18next formatting.');
        }
        ensure(!missing.length, name + ' [' + locale + '] missing placeholders: ' + missing.join(', '));
        const lost = [...visible].filter((token) => !rendered.has(token));
        ensure(!lost.length, name + ' [' + locale + '] missing placeholders: ' + lost.join(', '));
      }
    }
  }
}

export async function sync(
  root: string, api: ProjectApi, cfg: Config, options: Options, files: FileReport[],
) {
  const pull = options.direction === 'pull';
  const selected = targets(cfg).filter((target) =>
    (options.locale === undefined || options.locale === target.locale) &&
    (options.namespace === undefined || options.namespace === target.namespace));
  ensure(selected.length, 'No matching locale or namespace in config.');
  const project = await api.overview();
  const first = (target: Target) => Number(target.locale === project.defaultLocale);
  selected.sort((a, b) => first(b) - first(a));
  const plans: Plan[] = [];
  for (const target of selected) {
    const { file, locale, namespace } = target;
    ensure(project.locales.includes(locale), 'Unsupported locale: ' + locale);
    ensure(!pull || project.namespaces.includes(namespace), 'Unknown namespace: ' + namespace);
    const before = await read(root, file);
    ensure(pull || before !== undefined, 'Missing input file: ' + file);
    const local = before === undefined ? {} : messages(parseJson(before, file), cfg.format, file);
    const remote = await api.export(target);
    const report: FileReport = { file, status: 'pending', add: [], update: [], conflict: [], kept: 0 };
    files.push(report);
    const changes = pull ? diff(remote, local, options.overwrite, report)
      : diff(local, remote, options.overwrite, report);
    const output = pull && changes.length ? serialize({ ...local, ...remote }, cfg.format, file) : undefined;
    plans.push({ target, before, output, changes, report });
  }

  if (options.mode === 'apply' && files.some((f) => f.conflict.length)) {
    throw new CliError('Conflicting values. Review --dry-run before using --overwrite.', 3);
  }
  if (!pull) await validatePush(api, plans, project.defaultLocale);
  if (options.mode !== 'apply') {
    return options.mode === 'check' && plans.some((p) => p.changes.length) ? 2 : 0;
  }

  // No writes before all selected files pass the preflight above.
  for (const { report, target, before, changes, output } of plans) {
    if (!changes.length) continue;
    try {
      if (pull) await save(root, target.file, before, output!);
      else {
        if (await read(root, target.file) !== before) {
          throw new CliError('File changed while syncing: ' + target.file, 3);
        }
        await api.upload(target, changes);
      }
      report.status = 'applied';
    } catch (error) {
      report.status = 'failed';
      throw error;
    }
  }
  return 0;
}
