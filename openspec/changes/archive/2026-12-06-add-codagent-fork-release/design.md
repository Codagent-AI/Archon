# Design

## Context

See proposal.md for why. The relevant current state of the fork, at `dev`:

- `packages/cli/src/commands/serve.ts` has `GITHUB_REPO = 'coleam00/Archon'`, which a compiled binary uses to download the server and the web UI.
- `packages/plugin-manifest/src/index.ts` has `FIRST_PARTY_PLUGIN_REPO = 'coleam00/Archon'`. `maintainedProviderPluginId` builds `<repo>/plugins/provider-<id>` from it, and `archon provider add` installs `<that id>@v<running version>`. It imports `releaseAsset` from the leaf subpath `@archon/paths/release-asset`, because many tests mock the `@archon/paths` barrel in part (see the note in `packages/core/src/db/schema-version.ts`).
- `assertTargetClaimable` in `packages/cli/src/commands/plugin-binary.ts` refuses to install over an executable that another plugin's receipt holds. `packages/core/src/providers/load-provider-plugins.ts` skips a maintained provider receipt that is not first-party. A home that had stock Archon's providers therefore blocks the fork's `provider add`, and `install.sh` ends with "adding providers failed".
- The version is the root `package.json` version (0.18.0, upstream's number). `scripts/build-binaries.sh` bakes `VERSION` into `packages/paths/src/bundled-build.ts`, defaulting to `package.json`. The release workflow passes the tag, without its `v`, as `VERSION`. Upstream's release commits bump the version in the root and every workspace `package.json` and in `bun.lock`.
- `archon version` prints `Archon CLI v<version>`, then two-space indented `Platform`, `Build` (`binary` or `source (bun)`), `Database` and `Git commit` lines. It has no JSON form, and nothing says which distribution it is. There are two paths to it. The `version` subcommand goes through `parseCliArgs` to `routes.runVersion()` in `packages/cli/src/routes/commands.ts`, which ignores `ctx.json`. The flags `--version`, `-V`, `-version` and a bare `-v` match `isVersionRequest` in `run-cli.ts`, and `runVersionRequest` skips option parsing and the output policy that silences logs for `--json`. JSON output elsewhere goes through `writeJsonLine` in `packages/cli/src/utils/stdout.ts`.
- Every compiled invocation, `version` included, refreshes `install.json` in the Archon home, which upstream documents for GUI and service tools. The start event is sent unless telemetry is off.
- `packages/paths/src/telemetry-consent.ts` embeds upstream's PostHog write key and uses it unless `POSTHOG_API_KEY` overrides it. An opted-out user gets no telemetry id file.
- A plugin's `compatibility.archon` range is checked with `Bun.semver.satisfies` in `packages/cli/src/commands/plugin-common.ts`. A prerelease version such as `0.18.0-codagent.1` fails a range like `>=0.11.0`. A version with build metadata, such as `0.18.0+codagent.1`, passes, because semver ignores build metadata when it compares. The manifest schema's range pattern rejects `+`.
- `packages/paths/src/update-check.ts` asks `api.github.com/repos/coleam00/Archon/releases/latest`. `isNewerVersion` splits on `.` and maps to `Number`, so `0+codagent` becomes `NaN`. The CLI's update notice is `printUpdateNotice` in `run-cli.ts`, which prints Homebrew, `archon.diy/install` and `install.ps1` lines. The web console's `UpdateBanner.tsx` links to `archon.diy/getting-started/updating/`.
- Other hints name upstream for plugins: `setup-platforms.ts` and `retired-adapters.ts` (Slack), `adapters/src/forge/github/operations.ts` (forge update), `plugin-source.ts` (the reference example), `help-table/examples.ts`, `image-chat-plugin.ts`, `installation.md` and `README.md`.
- `.github/workflows/release.yml` runs on a `v*` tag. It marks a release a prerelease when the version contains `-`, so a `+` form is final. Its smoke test matches the binary's version with `grep -qE "v?${EXPECTED_VERSION}(\s|$)"`, where a `+` is a pattern character. It has an `update-homebrew` job that commits `homebrew/archon.rb` to `dev` with upstream URLs, builds a Windows target, and writes release notes with upstream and Windows install commands. With no `CHANGELOG.md` section for the version, it falls back to GitHub's generated notes. `.github/workflows/publish.yml` also runs on every `v*` tag and publishes a Docker image.
- `scripts/install.sh` has `REPO="coleam00/Archon"` and installs the binary and the maintained providers. Its AVX2 refusal links to upstream's from-source instructions, and `scripts/test-install.sh` checks for the `#from-source` anchor. `scripts/install.ps1` has `$REPO = "coleam00/Archon"`. Both have public copies, `packages/docs-web/public/install` and `packages/docs-web/public/install.ps1`. `scripts/test-install.sh` hard-codes the installer path, checks the scripts' `PROVIDER_IDS` against the code, fails when a public copy differs, always runs `assert_powershell_version_guard` and the `install.ps1` provider id check, and runs `install.ps1` provider selection cases when `pwsh` is installed.
- `scripts/build-binaries.sh` in single-target mode (`TARGET` and `OUTFILE`) refuses to build without `archon-web.tar.gz` in the working directory. `CONTRIBUTING.md` forbids `bun build --compile` on macOS, because it can wedge `syspolicyd` until a reboot.
- `scripts/release-tags.ts` has `isFinalReleaseTag`, which accepts only `v<major>.<minor>.<patch>`. This change leaves it alone (see Decisions).

## Goals / Non-Goals

**Goals:**
- A fork binary and its install script fetch only from the fork, and send nothing to upstream.
- A script can tell the fork from stock Archon, a binary from a source build, and can order two fork versions.
- A machine that had stock Archon can switch to the fork.
- The smallest set of changes for the setup plugin's v0.1.

**Non-Goals:**
- A tap, a Windows build, a Docker image, or release automation beyond what the fork already has.
- Changing how upstream merges are done.

## Approach

**One constant**
- A new leaf module, `packages/paths/src/distribution.ts`, exported as `@archon/paths/distribution` and from the barrel, holds `FORK_REPO = 'Codagent-AI/Archon'`, `UPSTREAM_REPO = 'coleam00/Archon'` and `DISTRIBUTION = 'codagent'`. It has no side effects. `@archon/plugin-manifest` and other packages that tests mock import it by the subpath, as they import `release-asset`.
- `serve.ts`, `plugin-manifest`, `update-check.ts` and the plugin hints take the repository from `FORK_REPO`. `FIRST_PARTY_PLUGIN_REPO` is removed and its uses, including the tests, take the new name.
- Download URLs encode the version with `encodeURIComponent`, so the `+` in a tag becomes `%2B`.

**Replacing upstream's plugins**
- `assertTargetClaimable` lets a fork first-party plugin (`FORK_REPO/plugins/<name>`) take an executable held by `UPSTREAM_REPO/plugins/<name>`. The install replaces upstream's receipt and executable the way `replacePlugin` replaces a receipt of the same id. Any other owner is refused as today. Covers the maintained providers, the forge plugin and the Slack plugin.

**Versions**
- A release version is `<upstream triple>+codagent.<N>`. `package.json` and `sync-versions.sh` follow upstream and are not changed by fork releases, so upstream's release commits merge cleanly. The person who tags a release picks `N`: one more than the highest fork tag on that triple, or 1. The release workflow passes the tag to `build-binaries.sh` as it already does, so the binary reports the full version.
- A source build reports the `package.json` version. The setup plugin compares only the triple for a source build.
- Scripts that order fork versions compare the three numbers, then `N`, as numbers. The rule and the release steps (add a `CHANGELOG.md` section for the version, then tag) are written in `packages/docs-web/src/content/docs/contributing/releasing.md`, where the setup plugin's minimum-version check can point to it.

**Update check**
- `update-check.ts` builds its URL from `FORK_REPO`. `isNewerVersion` parses `<triple>` and `<triple>+codagent.<N>` (a plain triple is `N` of 0) and compares the triple, then `N`, as numbers. Any other form, such as `dev` or a prerelease, reports no update.
- `printUpdateNotice` prints the versions, `curl -fsSL https://github.com/Codagent-AI/Archon/releases/latest/download/install.sh | bash`, and the release notes link. `UpdateBanner.tsx` links to the fork's latest release.

**Version output**
- `versionCommand` takes a `json` option. It prints the existing lines and adds `  Distribution: codagent` after `  Build:`. With `json`, it writes one object with `version`, `distribution`, `build`, `platform`, `arch` and, when known, `commit` (the short SHA string) through `writeJsonLine`, and nothing else. The `Database` line is not in the JSON, since the setup plugin does not need it.
- Both paths pass `json`: `routes.runVersion()` from `ctx.json`, and `runVersionRequest` from a `--json` in the arguments. `runVersionRequest` applies the same output policy as the parsed path, so logs stay off standard output.
- The version paths keep refreshing `install.json` as upstream documents. The setup plugin runs its check with `ARCHON_TELEMETRY_DISABLED=1`, so even a stock Archon sends nothing during setup's read-only checks.
- The help (`help-table/meta.ts`, `options.ts`) lists `version --json`, and `help.test.ts` and `reference/cli.md` follow.

**Telemetry**
- The embedded key is removed. With no `POSTHOG_API_KEY`, consent reports telemetry off for a reason of its own, so no notice is shown, no id is written and no event is sent. A set key works as today. The telemetry docs page says the fork sends nothing by default.

**Install scripts**
- `install.sh` changes its `REPO`, accepts a `VERSION` with or without a leading `v`, and URL-encodes the `+`. `latest` keeps using the `releases/latest/download` form, which resolves to the newest non-prerelease. Its printed hints use the release asset URL. Its AVX2 refusal links to the fork's from-source instructions, keeping the `#from-source` anchor.
- `test-install.sh` gets an `assert_repo_matches <installer>` helper that compares the script's `REPO` with `FORK_REPO`. It passes on `scripts/install.sh` and is shown to fail on a changed copy in its temporary directory.
- `install.ps1` keeps its `param([string]$Providers)` line, prints that this release has no Windows build, and exits with an error before it downloads or changes anything. `test-install.sh` drops `assert_powershell_version_guard`, the `install.ps1` provider id check and the `install.ps1` selection cases, and keeps the mirror check. Where `pwsh` is installed, one case checks the stub exits with an error and writes nothing, with and without `-Providers`.
- The public copies are updated with the scripts.

**Hints and docs**
- The hints listed in Context, the `archon setup` update note, the README install line, and the installation, updating and telemetry pages name the fork and the release asset URL. They drop the Homebrew, Docker and Windows routes for the fork. Links to upstream's general docs, such as the plugin publishing guide, stay. Pages about upstream-only features are not touched.

**The release workflow patch**
- The change cannot push `.github/workflows/` files. The implementation writes the edits as a unified diff, commits it as `release-workflow.patch` in the change's folder, and pastes it in the pull request description, for the maintainer to apply and push. The patch stays in the change folder and is archived with it.
- `release.yml`: fail when the tag's triple differs from the root `package.json` version; match the version in the smoke test as a fixed string, and check `Distribution: codagent` and the `distribution` field of `version --json`; remove the `update-homebrew` job; drop the Windows build target; replace the release-note install commands with the release asset URL and drop the Windows and upstream lines; attach `scripts/install.sh` to the release as `install.sh`.
- `publish.yml`: the `docker` job runs only when the tag has no `+codagent.`, a one-line condition that keeps upstream's file close.
- The implementation checks every other workflow for a tag or release trigger and lists it in the patch notes.

## Decisions

- **`+codagent.N`, not a prerelease and not a separate number.** A prerelease form such as `0.18.0-codagent.1` fails plugin range checks, sorts below `0.18.0`, and is marked a prerelease, so `releases/latest` would skip it. A separate number such as `0.1.0` fails `>=0.11.0` ranges and loses the link to the upstream release. Build metadata passes the checks and keeps both. The cost is that semver ignores `N`, so scripts compare it themselves, and the smoke test must not treat `+` as a pattern.
- **The suffix only in the tag.** In `package.json` it would conflict with every upstream release commit in about 19 files, and Docker image tags reject `+`. The cost is that a source build reports upstream's number, which the `codagent` marker and the build kind make clear.
- **`archon version` keeps upstream's install record write.** Stopping it would break a documented upstream contract and add a fork-only edit to `run-cli.ts`, which upstream changes often. The setup plugin's concern was a usage event before the user approves, and running the check with telemetry off answers it.
- **No telemetry for v0.1.** Sending fork users' events to upstream's project is not ours to do, and the fork has no project of its own yet.
- **First-party plugins from the fork, replacing upstream's.** The fork's release builds them, and two builds of one plugin collide on the executable name. A user switching from stock Archon must not have to clean the home by hand.
- **A marker in both outputs.** The text line is for a quick look and for `grep`. The JSON is the contract for scripts.
- **No Homebrew and no Docker for v0.1.** The setup plugin installs with `install.sh`, which works with no package manager. A tap can come later.
- **Constants in a leaf module, a check for the scripts.** A leaf keeps partial mocks of the barrel working. Shell cannot import it, and a check in `test-install.sh`, which already guards that script, is smaller than generating the script.
- **`install.sh` as a release asset.** The setup plugin needs a URL that always matches the latest release. `releases/latest/download/install.sh` gives that without depending on which branch is the default.
- **Fork tags do not count for the schema baselines yet.** Counting them in `isFinalReleaseTag` would make the schema upgrade check in CI look for a fixture of a release that does not exist until the tag is pushed. The fork has no schema of its own yet, so comparing against upstream's tags is enough for v0.1.
- **Ranges stay upstream-only.** `compatibility.archon` cannot name a fork revision. No plugin needs one yet.

## Risks / Trade-offs

- **GitHub and the `+` in a tag.** Probed on December 6 in a throwaway public repository with the tag `v0.0.1+codagent.1`. The release was final and `releases/latest` resolved to it. Asset downloads worked with `+` and with `%2B`, and through `releases/latest/download`. The `releases/latest` redirect carried a literal `+`, which `latestReleaseTag` accepts. `git ls-remote` and `git fetch` of the tag worked. The first release confirms it for the real assets.
- **The first release needs the embedded-bun change.** The release works without it, but the setup plugin cannot use it until the pack's script steps run on the binary's own bun. HUMAN-1 checks it.
- **The patch depends on the maintainer.** Until the workflow edits are applied, a tagged release fails its smoke test. The change is not done until the first release succeeds.
- **Release notes.** With no `CHANGELOG.md` section, GitHub's generated notes for a first fork tag may list the whole history. The release steps add the section first.
- **The provider plugins must carry the tag.** `archon provider add` fetches `plugins/provider-<id>` at the tag, so the fork's release tag must contain them. They are in the fork's tree, so the tag has them.

## Open Questions

None for this change.
