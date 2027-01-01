import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, expect, it } from 'vitest';
import pkg from '../package.json';

// Exercise the built npm entry point, including its package-relative version lookup.
const bin = fileURLToPath(new URL('../' + pkg.bin.lingopulse, import.meta.url));
let cwd: string;

beforeEach(() => {
  cwd = mkdtempSync(join(tmpdir(), 'lingopulse-bin-'));
});

afterEach(() => {
  rmSync(cwd, { recursive: true, force: true });
});

function invoke(...args: string[]) {
  const { status, stdout, stderr, error } = spawnSync(process.execPath, [bin, ...args], {
    cwd, encoding: 'utf8', timeout: 5000, env: { SystemRoot: process.env.SystemRoot },
  });
  if (error) throw error;
  return { status, stdout: stdout.trim(), stderr: stderr.trim() };
}

it.each(['--version', '-v', 'version'])('prints the installed version with %s outside the CLI directory', flag => {
  writeFileSync(join(cwd, 'package.json'), '{"version":"99.0.0"}');
  expect(invoke(flag)).toEqual({ status: 0, stdout: pkg.version, stderr: '' });
  expect(readdirSync(cwd)).toEqual(['package.json']);
});

it('shows the same help without credentials or configuration', () => {
  const usage = invoke('--help');
  expect(usage).toEqual({ status: 0, stdout: expect.stringContaining('lingopulse --version'), stderr: '' });
  for (const args of [[], ['help'], ['-h'], ['push', '--help']]) {
    expect(invoke(...args)).toEqual(usage);
  }
  expect(readdirSync(cwd)).toEqual([]);
});

it('reports invalid commands on stderr without a misleading apply report', () => {
  for (const args of [['typo'], ['--typo'], ['help', 'typo'], ['push', '--version'], ['version', 'push']]) {
    expect(invoke(...args)).toEqual({ status: 1, stdout: '', stderr: expect.stringMatching(/.+/) });
  }
  expect(readdirSync(cwd)).toEqual([]);
});

it('preserves the machine-readable error report', () => {
  const result = invoke('typo', '--json');
  expect(result.status).toBe(1);
  expect(result.stderr).toBe('');
  expect(JSON.parse(result.stdout)).toMatchObject({
    code: 1, command: 'unknown', mode: 'apply', errors: [expect.any(String)], files: [],
  });
});
