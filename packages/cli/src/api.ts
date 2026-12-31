import type { Target } from './files.js';
import { CliError, ensure, isObject, messages, stringList, validKey } from './messages.js';

export interface Change {
  key: string;
  expected: string | null;
  value: string;
}

export interface Source {
  values: Map<string, string>;
  placeholders: string[];
}

export class ProjectApi {
  constructor(
    private id: string,
    private secret: string,
    private request: typeof fetch = fetch,
  ) {
    ensure(/^sk_[a-zA-Z0-9_-]+$/.test(secret), 'Set LINGOPULSE_SECRET_KEY to a CLI read key or a CLI write key for uploads.');
  }

  private async call(route: string, data?: object) {
    const url = 'https://lingopulse-api.proveailab.dev/api/v1/projects/' + this.id + route;
    let response: Response;
    try {
      response = await this.request(url, {
        method: data ? 'POST' : 'GET',
        headers: {
          Authorization: 'Bearer ' + this.secret,
          ...(data && { 'Content-Type': 'application/json' }),
        },
        redirect: 'error',
        signal: AbortSignal.timeout(30_000),
        body: data ? JSON.stringify(data) : undefined,
      });
    } catch {
      throw new CliError('Network error contacting LingoPulse.');
    }
    const body: unknown = await response.json().catch(() => null);
    if (response.status === 409) {
      const keys = isObject(body) && stringList(body.conflicts) ? body.conflicts : [];
      throw new CliError('HTTP 409: changed or archived keys. Review before retrying. ' + keys.join(', '), 3);
    }
    const hint = response.status === 401 ? ' Check the project UUID and whether the key is active.'
      : response.status === 403 && data ? ' Use a CLI write key to push changes.'
      : response.status === 403 ? ' Check the key permissions for this project.'
      : response.status === 404 && data ? ' Server must support /import/checked. No legacy import attempted.'
      : response.status === 422 ? ' Check source translations and placeholders.' : '';
    ensure(response.ok, 'LingoPulse HTTP ' + response.status + '.' + hint);
    ensure(isObject(body) && body.ok === true, 'Invalid LingoPulse response.');
    return body;
  }

  async overview() {
    const { project, namespaces } = await this.call('/overview');
    const invalid = 'Invalid project overview.';
    ensure(isObject(project) && project.id === this.id && stringList(project.supportedLocales) &&
      typeof project.defaultLocale === 'string' && project.supportedLocales.includes(project.defaultLocale) &&
      Array.isArray(namespaces), invalid);
    return {
      locales: project.supportedLocales,
      defaultLocale: project.defaultLocale,
      namespaces: namespaces.map((item) => {
        ensure(isObject(item) && typeof item.name === 'string', invalid);
        return item.name;
      }),
    };
  }

  async export({ locale, namespace, file }: Target) {
    const query = new URLSearchParams({ locale, namespace, format: 'flat' });
    const result = await this.call('/export?' + query);
    ensure(result.locale === locale && result.namespace === namespace && result.format === 'flat',
      'Unexpected export for ' + file);
    return messages(result.messages, 'flat', 'Remote ' + file);
  }

  async strings(namespace: string) {
    const { items } = await this.call('/strings?' + new URLSearchParams({ namespace }));
    const invalid = 'Invalid strings response.';
    const result = new Map<string, Source>();
    ensure(Array.isArray(items), invalid);
    for (const item of items) {
      ensure(isObject(item) && item.namespace === namespace && typeof item.key === 'string' &&
        validKey(item.key) && !result.has(item.key) && isObject(item.translations) &&
        stringList(item.placeholders), invalid);
      const values = new Map<string, string>();
      for (const [locale, entry] of Object.entries(item.translations)) {
        ensure(isObject(entry) && typeof entry.value === 'string', invalid);
        values.set(locale, entry.value);
      }
      result.set(item.key, { values, placeholders: item.placeholders });
    }
    return result;
  }

  async upload(target: Target, changes: Change[]) {
    const { locale, namespace } = target;
    try {
      const { created, updated } = await this.call('/import/checked', { locale, namespace, changes });
      const expected = changes.filter((change) => change.expected === null).length;
      ensure(created === expected && updated === changes.length - expected, 'Unexpected import counts.');
    } catch (error) {
      if (error instanceof CliError && (error.code === 3 || error.message.startsWith('LingoPulse HTTP 4'))) {
        throw error;
      }
      // A disconnected client may have missed a committed write. Never replay it.
      const actual = await this.export(target).catch(() => undefined);
      if (actual && changes.every(({ key, value }) => actual[key] === value)) return;
      throw new CliError('Could not confirm write to ' + target.file + '. Check the project before retrying.');
    }
  }
}
