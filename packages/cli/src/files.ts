import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { copyFile, link, lstat, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { CliError, ensure, isObject, parseJson, stringList, validKey, type Format } from './messages.js';

export const configFile = 'lingopulse.config.json';
export interface Config {
  version: 1;
  projectId: string;
  locales: string[];
  namespaces: string[];
  path: string;
  format: Format;
}

export interface Target {
  locale: string;
  namespace: string;
  file: string;
}

export function projectId(value: unknown): string {
  ensure(typeof value === 'string' && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(value),
    'Provide a project UUID, not the SDK slug.');
  return value.toLowerCase();
}

function validSegment(segment: string): boolean {
  return !!segment && !/[. ]$|[\x00-\x1f<>:"\\|?*]/.test(segment) &&
    !/^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(\.|$)/i.test(segment);
}

export function config(value: unknown): Config {
  const invalid = 'Invalid ' + configFile + '. Check version, format, locale and namespace lists.';
  ensure(isObject(value) && value.version === 1 &&
    Object.keys(value).every((k) => ['version', 'projectId', 'locales', 'namespaces', 'path', 'format'].includes(k)) &&
    (value.format === 'nested' || value.format === 'flat') &&
    stringList(value.locales) && value.locales.length &&
    stringList(value.namespaces) && value.namespaces.length &&
    [...value.namespaces, ...value.locales].every((s) =>
      /^[a-z0-9_][a-z0-9_.-]*$/i.test(s) && validKey(s) && validSegment(s)), invalid);
  const path = value.path;
  ensure(typeof path === 'string' && path.endsWith('.json') &&
    path.split('{locale}').length === 2 && path.split('{namespace}').length === 2 &&
    !/[{}]/.test(path.replace('{locale}', '').replace('{namespace}', '')),
    'Use a relative JSON path with one {locale} and one {namespace}.');
  return {
    version: 1, projectId: projectId(value.projectId), format: value.format, path,
    locales: value.locales, namespaces: value.namespaces,
  };
}

export function targets(cfg: Config): Target[] {
  const seen = new Set([configFile]);
  const result: Target[] = [];
  for (const locale of cfg.locales) {
    for (const namespace of cfg.namespaces) {
      const file = cfg.path.replace(/^\.\//, '').replace('{locale}', locale).replace('{namespace}', namespace);
      ensure(file.split('/').every(validSegment), 'Unsafe path. Use relative paths with forward slashes.');
      const normalized = file.normalize('NFC').toLowerCase();
      ensure(!seen.has(normalized), 'Duplicate output path: ' + file);
      seen.add(normalized);
      result.push({ locale, namespace, file });
    }
  }
  return result;
}

async function inspect(root: string, file: string, createParents = false) {
  const segments = file.split('/');
  let path = root;
  for (const [i, part] of segments.entries()) {
    path = join(path, part);
    const parent = i < segments.length - 1;
    let stat = await lstat(path).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
    });
    if (!stat && parent && createParents) {
      await mkdir(path);
      stat = await lstat(path);
    }
    if (!stat) return undefined;
    ensure(!stat.isSymbolicLink() && (parent ? stat.isDirectory() : stat.isFile() && stat.nlink === 1),
      'Unsafe path or link: ' + file);
    if (!parent) return stat;
  }
}

export async function read(root: string, file: string): Promise<string | undefined> {
  if (!(await inspect(root, file))) return undefined;
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
      .decode(await readFile(join(root, file)));
  } catch {
    throw new CliError('Cannot read UTF-8 file: ' + file);
  }
}

export async function readConfig(root: string) {
  const raw = await read(root, configFile);
  ensure(raw !== undefined, 'Run lingopulse init first.');
  return config(parseJson(raw, configFile));
}

export async function save(root: string, file: string, before: string | undefined, after: string) {
  const stat = await inspect(root, file, true);
  const path = join(root, file);
  const conflict = new CliError('File changed while syncing: ' + file, 3);
  const tmp = path + '.' + randomUUID() + '.tmp';
  await writeFile(tmp, after, { flag: 'wx', mode: stat?.mode });
  try {
    if (before === undefined) {
      // Atomically expose the completed new file only if the destination is still absent.
      try {
        await link(tmp, path).catch(async (error: NodeJS.ErrnoException) => {
          // exFAT and some network filesystems lack hard links. Preserve exclusive creation.
          if (!['ENOTSUP', 'EPERM', 'EOPNOTSUPP', 'ENOSYS'].includes(error.code ?? '')) throw error;
          await copyFile(tmp, path, constants.COPYFILE_EXCL);
        });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw conflict;
        throw error;
      }
      return;
    }
    if (await read(root, file) !== before) throw conflict;
    await rename(tmp, path);
  } finally {
    await unlink(tmp).catch(() => {});
  }
}
