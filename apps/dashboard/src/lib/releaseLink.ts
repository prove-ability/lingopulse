import type { EnvironmentName } from '@lingopulse/core';

export interface ReleaseLink {
  project: string;
  env: EnvironmentName;
  request: string;
}

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

// A notification only names a target. It cannot specify a host, session or action.
export function parseReleaseLink(search: string): ReleaseLink | 'invalid' | null {
  const params = new URLSearchParams(search);
  if (!params.has('request')) return null;
  const project = params.get('project');
  const env = params.get('env');
  const request = params.get('request');
  if (['project', 'env', 'request'].some(key => params.getAll(key).length !== 1) ||
      !project || !request || !uuid.test(project) || !uuid.test(request) ||
      !(env === 'prod' || env === 'staging' || env === 'dev')) return 'invalid';
  return { project: project.toLowerCase(), env, request: request.toLowerCase() };
}

// The Google callback returns to a path without query parameters. Store only
// these three validated fields in this tab during the provider redirect.
export function releaseSearch({ project, env, request }: ReleaseLink) {
  return '?' + new URLSearchParams({ project, env, request });
}
