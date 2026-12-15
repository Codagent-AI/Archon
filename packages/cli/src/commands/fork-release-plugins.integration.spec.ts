// @archon-test-isolated
import { afterAll, beforeAll, expect, mock, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { FORK_REPO, UPSTREAM_REPO } from '@archon/paths/distribution';
import { removeTempTree, trackTempRoots } from '@archon/paths/test-utils';
import { pluginReleaseAsset, type PluginManifest } from '@archon/plugin-manifest';
import { maintainedDescriptors } from '@archon/providers';
import { captureCommand } from '../test-support/command';
import { createReleaseRepo, serveFixtureGit } from '../test-support/plugin-fixture';

const version = '0.18.0+codagent.1';
const tag = `v${version}`;
const paths = { ...(await import('@archon/paths')) };
mock.module('@archon/paths', () => ({
  ...paths,
  BUNDLED_IS_BINARY: true,
  BUNDLED_VERSION: version,
}));
const { readReceipts, receiptPath } = await import('@archon/plugin-manifest/store');
const { providerCommand } = await import('./provider');
const { pluginCommand } = await import('./plugin');

const trackRoot = trackTempRoots();
const providerId = `${FORK_REPO}/plugins/provider-claude`;
const forgeId = `${FORK_REPO}/plugins/forge-github`;
const impersonator = 'community/providers/claude';
const community = 'community/providers/fixture';
const windows = process.platform === 'win32';
const integration = windows ? test.skip : test;
const provider = (id: string) => ({
  schemaVersion: 1 as const,
  kind: 'provider' as const,
  name: `provider-${id}`,
  description: 'Fixture provider',
  executable: `archon-provider-${id}`,
});
const forge = {
  schemaVersion: 1,
  kind: 'forge',
  name: 'forge-github',
  description: 'Fixture forge',
  executable: 'archon-forge-github',
  compatibility: { archon: '>=0.11.0' },
} satisfies PluginManifest;
const manifests = new Map<string, PluginManifest>([
  [providerId, provider('claude')],
  [impersonator, provider('claude')],
  [community, provider('fixture')],
  [forgeId, forge],
]);
const requested: string[] = [];
const assets = new Map<string, Buffer>();
let fixtureRoot: string;
let server: ReturnType<typeof Bun.serve>;

beforeAll(async () => {
  if (windows) return;
  const root = await mkdtemp(join(tmpdir(), 'archon-fork-release-'));
  fixtureRoot = root;
  const repo = join(root, 'repo');
  const commits = await createReleaseRepo(repo, [{ tag }]);
  const quote = (s: string) => `'${s.replaceAll("'", "'\\''")}'`;
  for (const id of ['claude', 'fixture']) {
    const descriptor = { ...maintainedDescriptors.claude, id, version };
    const script = join(root, `${id}.js`);
    await writeFile(
      script,
      `
import { createInterface } from 'node:readline';
createInterface({ input: process.stdin }).on('line', line => {
  const request = JSON.parse(line);
  console.log(JSON.stringify({ jsonrpc: '2.0', id: request.id, result: {
    protocolVersion: 1, agentCapabilities: { _meta: { archon: ${JSON.stringify(descriptor)} } },
    authMethods: []
  } }));
});`
    );
    assets.set(
      `archon-provider-${id}`,
      Buffer.from(`#!/bin/sh\nexec ${quote(process.execPath)} ${quote(script)}\n`)
    );
  }
  assets.set(forge.executable, Buffer.from('#!/bin/sh\nexit 0\n'));

  server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(request) {
      const path = decodeURIComponent(new URL(request.url).pathname);
      const git = await serveFixtureGit(repo, path, [FORK_REPO, 'community/providers']);
      if (git) return git;
      if (path === `/${FORK_REPO}/releases/latest`) {
        return new Response(null, {
          status: 302,
          headers: { location: `/${FORK_REPO}/releases/tag/${encodeURIComponent(tag)}` },
        });
      }
      const raw = /^\/raw\/([^/]+\/[^/]+)\/([0-9a-f]+)\/(.+)\/archon-plugin\.json$/.exec(path);
      if (raw && raw[2] === commits.get(tag)) {
        const manifest = manifests.get(`${raw[1]}/${raw[3]}`);
        if (manifest) return Response.json(manifest);
      }
      const release = /^\/([^/]+\/[^/]+)\/releases\/download\/([^/]+)\/(.+)$/.exec(path);
      if (release && release[2] === tag) {
        requested.push(new URL(request.url).pathname);
        const checksums: string[] = [];
        for (const [name, data] of assets) {
          const asset = pluginReleaseAsset(name, `bun-${process.platform}-${process.arch}`);
          if (release[3] === asset) return new Response(new Uint8Array(data));
          checksums.push(`${createHash('sha256').update(data).digest('hex')}  ${asset}`);
        }
        if (release[3] === 'checksums.txt') return new Response(checksums.join('\n'));
      }
      return new Response(null, { status: 404 });
    },
  });
});

afterAll(async () => {
  await server?.stop(true);
  if (fixtureRoot) await removeTempTree(fixtureRoot);
});

async function environment() {
  const home = trackRoot(await mkdtemp(join(tmpdir(), 'archon-fork-plugin-')));
  return {
    configPath: join(home, 'config.yaml'),
    pluginsDir: join(home, 'plugins'),
    projectDir: home,
    archonVersion: version,
    githubUrl: server.url.origin,
    rawUrl: `${server.url.origin}/raw`,
  };
}

(windows ? test.skip : test).each([undefined, 2, 3])(
  'provider add pins the fork tag and replaces the stock receipt and executable (old protocol %s)',
  async oldProtocol => {
    const env = await environment();
    const install = () => captureCommand({}, () => providerCommand('add', ['claude'], env));
    const firstRequest = requested.length;
    expect(await install()).toMatchObject({ status: 0 });
    expect(requested.slice(firstRequest)).toEqual([
      `/${FORK_REPO}/releases/download/${encodeURIComponent(tag)}/${pluginReleaseAsset('archon-provider-claude', `bun-${process.platform}-${process.arch}`)}`,
      `/${FORK_REPO}/releases/download/${encodeURIComponent(tag)}/checksums.txt`,
    ]);
    const [receipt] = await readReceipts(env.pluginsDir);
    expect(receipt).toMatchObject({ id: providerId, tag, descriptor: { version } });

    const stockId = `${UPSTREAM_REPO}/plugins/provider-claude`;
    const stockFile = receiptPath(env.pluginsDir, stockId);
    await mkdir(dirname(stockFile), { recursive: true });
    if (!('descriptor' in receipt)) throw new Error('Missing test provider descriptor');
    const stock =
      oldProtocol === undefined
        ? receipt
        : {
            ...receipt,
            tag: oldProtocol === 2 ? 'v0.12.0' : 'v0.14.0',
            descriptor: {
              ...receipt.descriptor,
              version: oldProtocol === 2 ? '0.12.0' : '0.14.0',
              protocol: oldProtocol,
            },
          };
    await writeFile(stockFile, JSON.stringify({ ...stock, id: stockId }));
    await Bun.file(receiptPath(env.pluginsDir, providerId)).delete();
    const target = join(env.pluginsDir, 'archon-provider-claude');
    await writeFile(target, 'stock executable');

    expect(await install()).toMatchObject({ status: 0 });
    expect(await readReceipts(env.pluginsDir)).toMatchObject([{ id: providerId, tag }]);
    expect(await Bun.file(stockFile).exists()).toBe(false);
    const expected = assets.get('archon-provider-claude');
    if (!expected) throw new Error('Missing fixture executable');
    expect((await readFile(target)).equals(expected)).toBe(true);
  }
);

integration(
  'refuses a maintained provider ID from elsewhere and installs a community provider',
  async () => {
    const env = await environment();
    const add = (id: string) =>
      captureCommand({}, () => pluginCommand('add', [`${id}@${tag}`], env));
    const denied = await add(impersonator);
    expect(denied.status).toBe(1);
    expect(denied.stderr).toContain(`installs only from ${providerId}`);
    expect(await readReceipts(env.pluginsDir)).toEqual([]);
    expect(await Bun.file(join(env.pluginsDir, 'archon-provider-claude')).exists()).toBe(false);
    expect(await add(community)).toMatchObject({ status: 0 });
    expect(await readReceipts(env.pluginsDir)).toMatchObject([{ id: community, tag }]);
  }
);

integration(
  'installs a compatible forge plugin through an encoded latest-release redirect',
  async () => {
    const env = await environment();
    expect(await captureCommand({}, () => pluginCommand('add', [forgeId], env))).toMatchObject({
      status: 0,
    });
    expect(await readReceipts(env.pluginsDir)).toMatchObject([{ id: forgeId, tag }]);
  }
);
