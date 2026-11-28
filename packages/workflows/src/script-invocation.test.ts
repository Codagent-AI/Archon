import { expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { trackTempRoots } from '@archon/paths/test-utils';
import { EMBEDDED_BUN_SCRIPT_FLAG } from '@archon/paths/cli-command';
import { scriptInvocation } from './script-invocation';

const track = trackTempRoots();
const artifacts = (): string => track(mkdtempSync(join(tmpdir(), 'archon-script-invocation-')));

test('Bun inline stdin preserves source exactly', () => {
  const code =
    'const message: string = `€ 雪 🦉\r\nsecond line  \t\r\n`;\r\nconsole.log(message);\r\n \t';
  expect(scriptInvocation('bun', { kind: 'inline', code }, [], artifacts()).input).toBe(code);
});

test('Bun isolates inline and named scripts from repository env files', () => {
  const artifactsDir = artifacts();
  const inline = scriptInvocation(
    'bun',
    { kind: 'inline', code: 'console.log(1)' },
    ['ignored'],
    artifactsDir
  );
  expect(inline.args).toEqual(['--no-env-file', expect.stringMatching(/^--preload=/), '-']);
  expect(inline.input).toBe('console.log(1)');
  const preload = inline.args[1].slice('--preload='.length);
  expect(
    scriptInvocation('bun', { kind: 'file', path: '/scripts/job.ts' }, [], artifactsDir)
  ).toEqual({
    command: 'bun',
    args: ['--no-env-file', 'run', `--preload=${preload}`, '/scripts/job.ts'],
  });
});

test('an embedded Bun runs the script in this executable, through argv only', () => {
  const artifactsDir = artifacts();
  const inline = scriptInvocation(
    'bun',
    { kind: 'inline', code: 'console.log(1)' },
    [],
    artifactsDir,
    true
  );
  expect(inline).toEqual({
    command: process.execPath,
    args: [EMBEDDED_BUN_SCRIPT_FLAG, expect.stringMatching(/preload-.*\.ts$/), '-'],
    input: 'console.log(1)',
  });
  const named = scriptInvocation('bun', { kind: 'file', path: '/scripts/job.ts' }, [], artifactsDir, true);
  expect(named).toEqual({
    command: process.execPath,
    args: [EMBEDDED_BUN_SCRIPT_FLAG, inline.args[1], '/scripts/job.ts'],
  });
});

test('uv never runs in the embedded Bun', () => {
  expect(
    scriptInvocation('uv', { kind: 'file', path: '/scripts/job.py' }, [], artifacts(), true).command
  ).toBe('uv');
});

test('uv places dependencies before inline Python or a named script', () => {
  const artifactsDir = artifacts();
  const inline = scriptInvocation(
    'uv',
    { kind: 'inline', code: 'print(1)' },
    ['httpx', 'rich'],
    artifactsDir
  ).args;
  expect(inline.slice(-7)).toEqual([
    '--with',
    'httpx',
    '--with',
    'rich',
    'python',
    '-c',
    'print(1)',
  ]);
  const named = scriptInvocation(
    'uv',
    { kind: 'file', path: '/scripts/job.py' },
    ['httpx'],
    artifactsDir
  ).args;
  expect(named.slice(-3)).toEqual(['--with', 'httpx', '/scripts/job.py']);
});
