/**
 * Install a `forge`, `provider` or `chat` plugin: its executable and any companion
 * files its manifest declares come from the release assets, are checked against the
 * release's checksums.txt and land in the plugins directory beside its receipt.
 */
import { FORK_REPO, UPSTREAM_REPO } from '@archon/paths/distribution';
import { createHash } from 'node:crypto';
import { chmod, mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import {
  isMaintainedProviderPlugin,
  maintainedProviderPluginId,
  pluginCompanionAsset,
  pluginInstalledFiles,
  pluginReleaseAsset,
  isBinaryReceipt,
  isProviderReceipt,
  isChatReceipt,
  pluginReceiptSchema,
  type ProviderManifest,
  type PluginReceipt,
} from '@archon/plugin-manifest';
import {
  receiptPath,
  RECEIPT_FILE,
  isOlderMaintainedProviderReceipt,
  type BrokenReceipt,
} from '@archon/plugin-manifest/store';
import { inspectProviderPlugin } from '@archon/core/providers/inspect-provider-plugin';
import { processProviderRegistration } from '@archon/core/providers/process-registration';
import {
  assertProviderRegistrationAllowed,
  isMaintainedProvider,
  MAINTAINED_PROVIDER_IDS,
  providerVersionMismatchMessage,
} from '@archon/provider-contract';
import { PROVIDER_PLUGIN_PROTOCOL } from '@archon/provider-contract/plugin/wire';
import type { ProviderPluginDescriptor } from '@archon/provider-contract/plugin';
import {
  RESERVED_CHAT_PLATFORMS,
  type ChatPluginDescriptor,
} from '@archon/chat-contract/descriptor';
import { getRegisteredProviders, maintainedDescriptors } from '@archon/providers';
import { bunTarget } from '@archon/paths/release-asset';
import type { PluginRef, ResolvedBinarySource } from './plugin-source';
import { downloadVerifiedAsset, githubRelease } from '../utils/github-release';
import { inspectChatPlugin } from '@archon/core/platforms/inspect-chat-plugin';
import { publishPlugin } from './publish-plugin';
import { removeUnlocked } from './unlocked-file';
import {
  assertCompatible,
  brokenReceiptNote,
  pathExists,
  stagingName,
  type PluginEnvironment,
} from './plugin-common';

async function inspectInstallableProvider(
  stagedBinary: string,
  manifest: ProviderManifest,
  receipts: readonly PluginReceipt[],
  id: string,
  version: string
): Promise<ProviderPluginDescriptor> {
  const descriptor = await inspectProviderPlugin(stagedBinary);
  if (manifest.executable !== `archon-provider-${descriptor.id}`) {
    throw new Error(`Provider plugin ${id}: descriptor id must match ${manifest.executable}`);
  }
  const providerId = descriptor.id;
  const maintained = isMaintainedProvider(providerId);
  if (maintained && !isMaintainedProviderPlugin(id, providerId)) {
    throw new Error(
      `Provider '${descriptor.id}' installs only from ${maintainedProviderPluginId(providerId)}. Nothing was installed.`
    );
  }
  if (maintained && descriptor.version !== version) {
    throw new Error(providerVersionMismatchMessage(descriptor.id, descriptor.version, version));
  }
  const registration = processProviderRegistration(descriptor, [stagedBinary]);
  // Maintained ids stay reserved whether this host runs them from source or from receipts.
  const reserved = MAINTAINED_PROVIDER_IDS.filter(entry => entry !== descriptor.id).map(entry =>
    processProviderRegistration(maintainedDescriptors[entry], [stagedBinary])
  );
  const installed = receipts.filter(isProviderReceipt).filter(receipt => receipt.id !== id);
  const registrations = [
    ...getRegisteredProviders().filter(provider => !isMaintainedProvider(provider.id)),
    ...reserved,
    ...installed.map(receipt => processProviderRegistration(receipt.descriptor, [stagedBinary])),
  ];
  assertProviderRegistrationAllowed(registration, registrations);
  return descriptor;
}

async function inspectInstallableChat(
  stagedBinary: string,
  receipts: readonly PluginReceipt[],
  id: string
): Promise<ChatPluginDescriptor> {
  const descriptor = await inspectChatPlugin(stagedBinary);
  const owner =
    RESERVED_CHAT_PLATFORMS.get(descriptor.id) ??
    receipts.find(
      receipt =>
        isChatReceipt(receipt) && receipt.id !== id && receipt.descriptor.id === descriptor.id
    )?.id;
  if (owner) throw new Error(`Chat platform ${descriptor.id}: ${id} collides with ${owner}`);
  return descriptor;
}

interface BinaryPluginArtifact {
  /** The file it installs as in the plugins directory. */
  path: string;
  bytes: Uint8Array;
  sha256: string;
  label: string;
  digestSource: string;
}

/** The plugin's executable for this platform and each companion file, from the release. */
export async function downloadBinary(
  ref: PluginRef,
  source: ResolvedBinarySource,
  env: PluginEnvironment
): Promise<BinaryPluginArtifact[]> {
  const { tag, manifest } = source;
  const platform = env.platform ?? process.platform;
  const release = githubRelease(`${ref.owner}/${ref.repo}`, tag, env.githubUrl);
  const [executableFile, ...companions] = pluginInstalledFiles(manifest, platform);
  const files: [path: string, asset: string][] = [
    [
      executableFile,
      pluginReleaseAsset(manifest.executable, bunTarget(platform, env.arch ?? process.arch)),
    ],
    ...companions.map((file): [string, string] => [
      file,
      pluginCompanionAsset(manifest.executable, file),
    ]),
  ];
  const artifacts: BinaryPluginArtifact[] = [];
  for (const [path, asset] of files) {
    // Verified against checksums.txt already; the digest is what the receipt records.
    const bytes = await downloadVerifiedAsset(release, asset);
    artifacts.push({
      path,
      bytes,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      label: asset,
      digestSource: `checksums.txt of release ${tag}`,
    });
  }
  return artifacts;
}

function upstreamCounterpart(id: string): string | undefined {
  const [owner, repo, plugins, name, ...rest] = id.toLowerCase().split('/');
  if (
    `${owner}/${repo}` === FORK_REPO.toLowerCase() &&
    plugins === 'plugins' &&
    name &&
    rest.length === 0
  ) {
    return `${UPSTREAM_REPO.toLowerCase()}/plugins/${name}`;
  }
  return undefined;
}

export function olderProviderUpgrade(
  id: string,
  fileName: string,
  broken: readonly BrokenReceipt[]
): BrokenReceipt | undefined {
  const stockId = upstreamCounterpart(id);
  const owner = broken.find(
    entry =>
      (entry.id === id || entry.id.toLowerCase() === stockId) &&
      isOlderMaintainedProviderReceipt(entry.incompatibleProviderReceipt, fileName)
  );
  if (!owner) return undefined;
  const unambiguous = broken.every(entry => {
    if (entry === owner) return true;
    const peer = entry.incompatibleProviderReceipt;
    return (
      peer !== undefined &&
      peer.descriptor.protocol < PROVIDER_PLUGIN_PROTOCOL &&
      !peer.files.some(file => file.path.toLowerCase() === fileName.toLowerCase())
    );
  });
  return unambiguous ? owner : undefined;
}

export function olderStockProviderUpgrade(
  ref: PluginRef,
  platform: NodeJS.Platform,
  broken: readonly BrokenReceipt[]
): BrokenReceipt | undefined {
  const stockId = upstreamCounterpart(ref.id);
  const stock = broken.find(entry => entry.id.toLowerCase() === stockId);
  const executable = stock?.incompatibleProviderReceipt?.manifest.executable;
  if (!executable) return undefined;
  const fileName = executable + (platform === 'win32' ? '.exe' : '');
  return olderProviderUpgrade(ref.id, fileName, broken) === stock ? stock : undefined;
}

/** Resolve a stock install we can replace, or refuse another owner's target. */
async function assertTargetClaimable(
  ref: PluginRef,
  fileName: string,
  target: string,
  receipts: readonly PluginReceipt[],
  broken: readonly BrokenReceipt[],
  oldProvider: BrokenReceipt | undefined
): Promise<PluginReceipt | undefined> {
  const upstreamId = upstreamCounterpart(ref.id);
  const owners = receipts.filter(
    receipt => isBinaryReceipt(receipt) && receipt.files.some(f => f.path === fileName)
  );
  const stock = owners.find(owner => owner.id.toLowerCase() === upstreamId);
  const competingOwner = owners.find(owner => owner.id !== ref.id && owner !== stock);
  if (competingOwner) {
    throw new Error(
      `${target} belongs to ${competingOwner.id}. Remove it first: archon plugin remove ${competingOwner.id}`
    );
  }
  if (oldProvider) {
    const competingOwner = receipts.find(
      receipt =>
        receipt.id !== ref.id &&
        isBinaryReceipt(receipt) &&
        receipt.files.some(file => file.path.toLowerCase() === fileName.toLowerCase())
    );
    if (competingOwner) {
      throw new Error(
        `${target} belongs to ${competingOwner.id}. Remove it first: archon plugin remove ${competingOwner.id}`
      );
    }
    return undefined;
  }
  if (owners.length || !(await pathExists(target))) return stock;
  // Preserve sole broken-self repair when no other receipt could own the target.
  // The target is inside pluginsDir: executable names cannot contain separators.
  const others = broken.filter(entry => entry.id !== ref.id);
  if (others.length > 0) {
    throw new Error(
      `${target} exists and may belong to a plugin whose receipt cannot be read, so nothing was installed. Delete ${target} by hand if no plugin owns it, or repair first:\n${others.map(brokenReceiptNote).join('\n')}`
    );
  }
  if (!broken.some(entry => entry.id === ref.id)) {
    throw new Error(
      `${target} exists but was not installed by archon plugin. Move or delete it, then retry.`
    );
  }
  return undefined;
}

/** The artifact's sha256, once it matches the digest its source published. */
function verifiedDigest({ bytes, sha256, label, digestSource }: BinaryPluginArtifact): string {
  const digest = createHash('sha256').update(bytes).digest('hex');
  if (digest !== sha256) {
    throw new Error(
      `${label} does not match ${digestSource} (expected ${sha256}, got ${digest}). Nothing was installed.`
    );
  }
  return digest;
}

/** The descriptor a staged provider or chat executable reports, checked against what is installed. */
async function inspectStagedBinary(
  stagedBinary: string,
  manifest: ResolvedBinarySource['manifest'],
  receipts: readonly PluginReceipt[],
  id: string,
  archonVersion: string
): Promise<ProviderPluginDescriptor | ChatPluginDescriptor | undefined> {
  if (manifest.kind === 'provider') {
    return inspectInstallableProvider(stagedBinary, manifest, receipts, id, archonVersion);
  }
  if (manifest.kind === 'chat') return inspectInstallableChat(stagedBinary, receipts, id);
  return undefined;
}

/** Remove what a failed install staged without replacing the reason it failed. */
async function removeStaged(paths: readonly string[]): Promise<void> {
  for (const staged of paths) {
    try {
      await removeUnlocked(staged);
    } catch (cleanup) {
      console.warn(`Could not remove ${staged}: ${(cleanup as Error).message}`);
    }
  }
}

export async function installBinaryPlugin(
  ref: PluginRef,
  source: ResolvedBinarySource,
  receipts: PluginReceipt[],
  broken: readonly BrokenReceipt[],
  previous: PluginReceipt | undefined,
  env: PluginEnvironment,
  acquire: () => Promise<BinaryPluginArtifact[]>,
  expectedChatDescriptor?: ChatPluginDescriptor
): Promise<void> {
  const { tag, commit, manifest } = source;
  assertCompatible(`${ref.id}@${tag}`, manifest, env.archonVersion);
  const platform = env.platform ?? process.platform;
  // The executable first, then the manifest's companion files.
  const files = pluginInstalledFiles(manifest, platform);
  const [executable, ...companions] = files;
  const target = join(env.pluginsDir, executable);
  const oldProvider =
    source.kind === 'provider' ? olderProviderUpgrade(ref.id, executable, broken) : undefined;
  const upstream = await assertTargetClaimable(
    ref,
    executable,
    target,
    receipts,
    broken,
    oldProvider
  );
  // Ownership validation admits only the target executable for a legacy stock receipt.
  const oldStock = oldProvider?.id === ref.id ? undefined : oldProvider;
  // A broken receipt's repair allowances cover the executable it was written for. An
  // existing companion is replaced only when a readable receipt of this plugin owns it,
  // so a file copied in by hand is refused rather than overwritten.
  for (const file of companions) {
    await assertTargetClaimable(ref, file, join(env.pluginsDir, file), receipts, [], undefined);
  }

  const artifacts = await acquire();
  const acquired = artifacts.map(artifact => artifact.path);
  if (!isDeepStrictEqual(acquired, files)) {
    throw new Error(
      `${ref.id}: got ${acquired.join(', ')} but its manifest installs ${files.join(', ')}. Nothing was installed.`
    );
  }
  const digests = artifacts.map(verifiedDigest);

  const receiptFile = receiptPath(env.pluginsDir, ref.id);
  const staged = files.map(file => ({
    from: join(env.pluginsDir, stagingName(file)),
    to: join(env.pluginsDir, file),
  }));
  const stagedBinary = staged[0].from;
  const stagedReceipt = join(dirname(receiptFile), stagingName(RECEIPT_FILE));
  await mkdir(dirname(receiptFile), { recursive: true });
  try {
    for (const [index, artifact] of artifacts.entries()) {
      await writeFile(staged[index].from, artifact.bytes);
    }
    await chmod(stagedBinary, 0o755);
    const descriptor = await inspectStagedBinary(
      stagedBinary,
      manifest,
      receipts.filter(receipt => receipt !== upstream),
      ref.id,
      env.archonVersion
    );
    if (expectedChatDescriptor && !isDeepStrictEqual(descriptor, expectedChatDescriptor)) {
      throw new Error(`Chat plugin ${ref.id}: initialized descriptor does not match image receipt`);
    }
    const receipt = pluginReceiptSchema.parse({
      schemaVersion: 1,
      id: ref.id,
      manifest,
      tag,
      commit,
      installedAt: new Date().toISOString(),
      files: files.map((path, index) => ({ path, sha256: digests[index] })),
      ...(descriptor ? { descriptor } : {}),
    });
    await writeFile(stagedReceipt, `${JSON.stringify(receipt, null, 2)}\n`);
    await publishPlugin({
      stagedReceipt,
      receiptFile,
      staged,
      previousFiles: [
        ...[previous, upstream].flatMap(receipt =>
          receipt && isBinaryReceipt(receipt)
            ? receipt.files.map(file => join(env.pluginsDir, file.path))
            : []
        ),
        ...(upstream ? [receiptPath(env.pluginsDir, upstream.id)] : []),
        ...(oldStock ? [target, oldStock.file] : []),
      ],
    });
  } catch (error) {
    // Cleanup runs only on failure: success renamed every staged file away.
    await removeStaged([...staged.map(file => file.from), stagedReceipt]);
    throw error;
  }

  const from = `github.com/${ref.owner}/${ref.repo} ${tag} (commit ${commit})`;
  console.log(
    previous
      ? `Updated ${ref.id}: ${previous.tag} (commit ${previous.commit}) -> ${from}`
      : `Installed ${ref.id} from ${from}`
  );
  for (const [index, file] of staged.entries()) {
    console.log(`  ${file.to}  sha256 ${digests[index]}`);
  }
  console.log(`  This runs code published by ${ref.owner}.`);
}
