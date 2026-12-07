// @archon-test-isolated
import { afterEach, expect, mock, test } from 'bun:test';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { trackTempRoots } from '@archon/paths/test-utils';
import { captureCli } from '../test-support/command';

const version = '0.18.0+codagent.1';

function mockBuild(binary = true, commit = 'aabbccdd'): void {
  mock.module('@archon/paths/bundled-build', () => ({
    BUNDLED_IS_BINARY: binary,
    BUNDLED_GIT_COMMIT: commit,
    BUNDLED_VERSION: version,
    BUNDLED_WEB_DIST_SHA256: '',
    BUNDLED_SERVER_SHA256: '',
  }));
}
mockBuild();

const trackRoot = trackTempRoots();
const cwd = process.cwd();

afterEach(() => {
  process.chdir(cwd);
  mockBuild();
});

async function isolatedEnv(): Promise<{ ARCHON_HOME: string; DATABASE_URL: string }> {
  const root = trackRoot(await mkdtemp(join(tmpdir(), 'archon-version-')));
  process.chdir(root);
  return { ARCHON_HOME: join(root, 'home'), DATABASE_URL: '' };
}

test('prints the binary text header, build and distribution outside a repository', async () => {
  const env = await isolatedEnv();
  const result = await captureCli(['version'], env);
  expect(result.status).toBe(0);
  expect(result.stdout).toBe(
    `Archon CLI v${version}\n  Platform: ${process.platform}-${process.arch}\n  Build: binary\n  Distribution: codagent\n  Database: sqlite\n  Git commit: aabbccdd\n`
  );
  expect(await captureCli(['-v'], env)).toMatchObject({ status: 0, stdout: result.stdout });
});

test.each(['version', '--version', '-V', '-version'])(
  '%s --json prints only the fixed object and refreshes the binary install record',
  async command => {
    const env = await isolatedEnv();
    const result = await captureCli([command, '--json'], env);
    expect(result).toMatchObject({ status: 0, stderr: '' });
    const expected = {
      version,
      distribution: 'codagent',
      build: 'binary',
      platform: process.platform,
      arch: process.arch,
      commit: 'aabbccdd',
    };
    expect(result.stdout).toBe(`${JSON.stringify(expected, null, 2)}\n`);
    expect(await Bun.file(join(env.ARCHON_HOME, 'install.json')).json()).toMatchObject({
      binary: process.execPath,
      version,
    });
  }
);

test('omits an unknown commit', async () => {
  mockBuild(true, 'unknown');
  const result = await captureCli(['version', '--json'], await isolatedEnv());
  expect(result.status).toBe(0);
  expect(JSON.parse(result.stdout)).not.toHaveProperty('commit');
});

test('reports the manifest version and source build kind', async () => {
  mockBuild(false);
  const env = await isolatedEnv();
  const pkg = JSON.parse(await readFile(join(import.meta.dir, '../../../../package.json'), 'utf8'));
  const result = await captureCli(['version', '--json'], env);
  expect(result.status).toBe(0);
  expect(JSON.parse(result.stdout)).toMatchObject({
    version: pkg.version,
    distribution: 'codagent',
    build: 'source',
  });
  expect((await captureCli(['version'], env)).stdout).toContain(
    '  Build: source (bun)\n  Distribution: codagent\n'
  );
});
