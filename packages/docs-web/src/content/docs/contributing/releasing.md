---
title: Releasing
description: How to create a new release of the Archon CLI — version management, release process, and troubleshooting.
category: contributing
area: infra
audience: [developer]
status: current
sidebar:
  order: 3
---

This guide covers how to create a new release of the Archon CLI.

## Fork versions

The root and workspace manifests track the upstream version. The fork revision
lives in the release tag as `v<major>.<minor>.<patch>+codagent.<N>`. Start at
`1` for each upstream triple and increment the highest fork revision on that
triple by one. For example, the first two releases based on upstream
`0.18.0` use `v0.18.0+codagent.1` and `v0.18.0+codagent.2`.

The build embeds the tag without its leading `v`. A source build reports the
manifest version. Both report the `codagent` distribution. When ordering
releases, compare major, minor, patch, and then fork revision as numbers,
with an unsuffixed source version counting as revision zero. Plugin
compatibility ranges follow the upstream triple because SemVer ignores build
metadata when evaluating precedence.

## Publish

Before tagging, add a `CHANGELOG.md` section headed with the exact version
without its leading `v`, for example `## [0.18.0+codagent.1]`. Apply the
fork release workflow patch before the first release. Run the repository's
pre-release validation and merge the changelog to `dev`. The fork's `main` is
upstream's old release branch and is not used. Tag the merge commit on `dev`
with the chosen fork tag and push the tag.

The workflow checks the tag against the root manifest before building. It
publishes macOS and Linux binaries, matching server and web assets, plugin
binaries, checksums, and the install script to
[the fork's releases](https://github.com/Codagent-AI/Archon/releases).
The fork publishes these versions as final releases.

To check a release before tagging it, dispatch the workflow with the `version`
input and `dry-run` set. It builds every published binary with
`scripts/build-binaries.sh`, runs the release smoke tests
(`scripts/smoke-release-binaries.ts`) on the Linux ones, and publishes nothing.
The macOS binaries are cross-compiled on Linux and are not run.

## Verify the release

In a clean macOS or Linux environment, install from the release asset:

```bash
curl -fsSL https://github.com/Codagent-AI/Archon/releases/latest/download/install.sh | bash
archon version --json
```

Confirm `distribution` is `codagent`, `build` is `binary`, and `version`
matches the tag without its leading `v`. Confirm the downloads resolve to the
fork and the release includes `install.sh` and `checksums.txt`.

For local binary builds, see [CONTRIBUTING.md](https://github.com/Codagent-AI/Archon/blob/dev/CONTRIBUTING.md).

## Troubleshooting

### Build Fails on GitHub Actions

Check the Actions tab for specific errors. Common issues:
- Dependency installation failure: Check `bun.lock` is committed
- Type errors: Run `bun run type-check` locally first

### Install Script Fails

The install script requires:
- `curl` for downloading
- `sha256sum` or `shasum` for verification
- Write access to `/usr/local/bin`, a `~/.local/bin` or `~/bin` on `PATH`, `sudo` from a terminal, or a custom `INSTALL_DIR`

### Checksums Don't Match

If users report checksum failures:
1. Check the release artifacts are complete
2. Verify checksums.txt was generated correctly
3. Ensure binaries weren't modified after checksum generation
