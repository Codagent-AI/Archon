# Proposal

## Why

The Codagent fork of Archon has no release of its own. A fork binary still downloads its server and web UI from upstream, `archon provider add` installs upstream's providers, the install script and its hints point at upstream, and telemetry goes to upstream's analytics project. The fork's version, 0.18.0, is also upstream's number, and nothing in `archon version` tells the two apart. The Codagent setup plugin (`codagent:setup` in agent-workflows, defined as `add-codagent-setup-plugin`) has to install the fork's pre-built binary, block a stock Archon, and check a minimum version. It cannot do that until the fork has a release it can install, a version it can compare, and a marker it can read.

This is the first release of the fork, presented as a preview. It supports macOS and Linux.

## What Changes

- **One constant names the fork's repository,** `Codagent-AI/Archon`, in a small leaf module of `@archon/paths`. The server and web UI download in `archon serve`, the first-party plugin source in `@archon/plugin-manifest`, the update check, and the plugin install hints use it, in place of the separate `coleam00/Archon` strings.
- **First-party plugins come from the fork.** `archon provider add` installs the maintained providers from the fork at the tag `v<running version>`, so an installed provider matches the CLI. The forge and Slack plugin hints name the fork too. A fork plugin replaces upstream's build of the same first-party plugin, so a home that had stock Archon's providers can switch to the fork.
- **The fork's release versions are `<upstream version>+codagent.<N>`,** for example `0.18.0+codagent.1`, and its release tags are `v` plus that version. The fork merges upstream regularly, so the number says which upstream release it is built on, and the suffix says it is not upstream's. The suffix lives only in the tag: `package.json` keeps upstream's version, so upstream's release commits merge without conflicts, and the release build bakes the tag's version into the binary, as it already does. Build metadata after `+` is ignored by semver ordering, so a plugin's `compatibility.archon` range such as `>=0.11.0` accepts it and the release workflow does not mark it a prerelease. Scripts compare the fork revision `N` themselves.
- **`archon version` carries a marker** and **`archon version --json`** is new. Both say the distribution is `codagent`, whether the build is a binary or a source build, and the version.
- **The fork sends no usage events by default.** It ships no embedded analytics key, so telemetry is off unless a user sets `POSTHOG_API_KEY`. Upstream's project gets no fork data.
- **`scripts/install.sh` installs from the fork's releases,** for macOS and Linux. It is the route the setup plugin uses. Each release carries it as an asset, so `https://github.com/Codagent-AI/Archon/releases/latest/download/install.sh` always matches the latest release, and every hint uses that URL. `scripts/install.ps1` stops with a message that this release has no Windows build. The public copies of both scripts in `packages/docs-web/public/` stay identical to them.
- **The update check follows the fork.** `packages/paths/src/update-check.ts` asks the fork's latest release, not upstream's, and compares fork versions correctly (its comparison turns `0+codagent` into `NaN` today). The CLI update notice and the web console's update banner name the fork's install script and releases.
- **Hints and docs name the fork:** the update note in `archon setup`, the plugin hints in the CLI and adapters, the CLI help and reference for `version --json`, the README install line, and the installation, updating and telemetry pages.
- **Release workflow edits are written for the maintainer to apply.** The change cannot push `.github/workflows/` files. It delivers them as a patch in the pull request description (see the design). The patch also stops the Docker image publication for fork tags, attaches `install.sh` to the release, and checks that the tag matches `package.json`.

## Capabilities

### New Capabilities
- `fork-distribution`: where a fork binary downloads from, where first-party plugins install from, how the fork's releases are versioned and tagged, what the install script installs, and that the fork sends no usage events by default.
- `version-output`: what `archon version` and `archon version --json` print, including the fork marker and build kind.

### Modified Capabilities

None.

## High-Level Approach

- **One source for the repository name.** Code takes the repository from the constant. The shell and PowerShell scripts cannot import it, so `scripts/test-install.sh`, which already checks the script against the provider list, also checks the script's repository against the constant.
- **The suffix only in the tag.** `package.json` follows upstream. A release tag adds `+codagent.<N>`, the release build bakes it in, and the release workflow checks that the tag's numbers match `package.json`. A source build reports upstream's number with the `codagent` marker.
- **A stable, small marker.** The text output gains one `Distribution:` line beside the existing `Build:` line. The JSON has fixed field names. A script reads the JSON.
- **Only what the setup plugin needs for v0.1.** macOS and Linux, one install route, no Homebrew tap, no Windows build, no Docker image, no telemetry.

## Out of Scope

- A Homebrew tap and `homebrew/archon.rb`. The inherited `update-homebrew` job and its secret are not used for v0.1.
- A Windows build and `install.ps1` support.
- The Docker image. The workflow patch turns its publication off for fork tags.
- A Codagent analytics project. A later release can embed its key.
- Counting fork tags as releases for the schema upgrade baselines. `scripts/release-tags.ts` is unchanged for v0.1, and the first fork release is compared against upstream's tags only. A later change adds fork tags once the fork has a schema of its own.
- A fork revision floor in a plugin's `compatibility.archon`. Ranges accept upstream versions only.
- The embedded-bun change stays a separate pull request. This change does not depend on it, but the first release is not usable by the setup plugin until it has merged, because the pack's script steps need it. HUMAN-1 checks it.
- Updating the fork's page in agent-workflows (`docs/archon-fork.md`) and the setup plugin's minimum Archon version. Both follow the first release.
- The release process itself: the changelog, the release skill and the tag. A person tags the first release after this lands.
- The Codagent pack, its install, and the setup plugin.

## Impact

- `packages/paths`: a new leaf module with the constants, exposed through the `@archon/paths/distribution` subpath; `update-check.ts`; `telemetry-consent.ts`.
- `packages/cli/src/commands/serve.ts`, `version.ts`, `setup.ts`, `setup-platforms.ts`, `plugin-source.ts`, `plugin-binary.ts`, `image-chat-plugin.ts`; `packages/cli/src/help-table/` and `help.test.ts`; `packages/cli/src/run-cli.ts` and `routes/commands.ts`.
- `packages/plugin-manifest/src/index.ts` and the code and tests that use `FIRST_PARTY_PLUGIN_REPO`.
- `packages/adapters/src/retired-adapters.ts` and `forge/github/operations.ts`; `packages/web/src/experiments/console/components/UpdateBanner.tsx`.
- `scripts/install.sh`, `scripts/install.ps1`, their copies in `packages/docs-web/public/`, and `scripts/test-install.sh`.
- `README.md`, `CHANGELOG.md`, and `packages/docs-web` pages that name the upstream repository for install, update, plugins and telemetry, and `reference/cli.md`.
- Needs, from the maintainer: the release workflow edits applied and pushed, and the first release tagged.
