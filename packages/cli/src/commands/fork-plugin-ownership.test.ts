import { expect, mock, test } from 'bun:test';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FORK_REPO, UPSTREAM_REPO } from '@archon/paths/distribution';
import { trackTempRoots } from '@archon/paths/test-utils';
import type { PluginReceipt } from '@archon/plugin-manifest';
import { installBinaryPlugin } from './plugin-binary';
import type { ResolvedBinarySource } from './plugin-source';
import { parsePluginRef } from './plugin-source';
import { assertCompatible } from './plugin-common';

const trackRoot = trackTempRoots();
const version = '0.18.0+codagent.1';
const forge = {
  schemaVersion: 1,
  kind: 'forge',
  name: 'forge-github',
  description: 'Fixture forge',
  executable: 'archon-forge-github',
} as const;

test.each([
  ['provider-claude', `${UPSTREAM_REPO}/plugins/provider-claude`, true],
  ['forge-github', `${UPSTREAM_REPO}/plugins/forge-github`, true],
  ['chat-slack', `${UPSTREAM_REPO}/plugins/chat-slack`, true],
  ['forge-github', `${UPSTREAM_REPO.toLowerCase()}/plugins/forge-github`, true],
  ['chat-slack', `${UPSTREAM_REPO.toUpperCase()}/plugins/chat-slack`, true],
  ['forge-github', `${UPSTREAM_REPO}/plugins/forge-other`, false],
  ['forge-github', 'third/repo/plugins/forge-github', false],
] as const)('checks %s executable ownership against %s', async (name, owner, claimable) => {
  const root = trackRoot(await mkdtemp(join(tmpdir(), 'archon-ownership-')));
  const source = {
    kind: 'forge',
    manifest: forge,
    tag: `v${version}`,
    commit: 'a'.repeat(40),
  } satisfies ResolvedBinarySource;
  const target = join(root, forge.executable);
  await writeFile(target, 'old binary');
  const receipt = {
    schemaVersion: 1,
    id: owner,
    manifest: forge,
    tag: source.tag,
    commit: source.commit,
    installedAt: new Date(0).toISOString(),
    files: [{ path: forge.executable, sha256: 'b'.repeat(64) }],
  } satisfies PluginReceipt;
  const acquire = mock(async () => {
    throw new Error('fixture acquisition stopped');
  });
  const result = installBinaryPlugin(
    parsePluginRef(`${FORK_REPO.toLowerCase()}/plugins/${name}`),
    source,
    [receipt],
    [],
    undefined,
    { pluginsDir: root, projectDir: root, archonVersion: version, platform: 'linux' },
    acquire
  );
  await expect(result).rejects.toThrow(
    claimable
      ? 'fixture acquisition stopped'
      : `${target} belongs to ${owner}. Remove it first: archon plugin remove ${owner}`
  );
  expect(acquire).toHaveBeenCalledTimes(claimable ? 1 : 0);
  expect(await readFile(target, 'utf8')).toBe('old binary');
});

test.each(['0.18.0', version])('evaluates compatibility ranges against %s', running => {
  expect(() =>
    assertCompatible('forge', { ...forge, compatibility: { archon: '>=0.11.0' } }, running)
  ).not.toThrow();
  expect(() =>
    assertCompatible('forge', { ...forge, compatibility: { archon: '>=0.19.0' } }, running)
  ).toThrow('requires Archon >=0.19.0');
});
