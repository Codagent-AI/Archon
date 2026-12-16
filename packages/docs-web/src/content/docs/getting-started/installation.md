---
title: Installation
description: Install Archon on macOS or Linux.
category: getting-started
audience: [user, operator]
sidebar:
  order: 0
---

## Quick Install

The Codagent preview supports macOS and Linux. The installer asks which of
Claude, Codex and Pi to add and runs `archon provider add` for your selection. See [Providers](#providers).

### macOS / Linux

```bash
curl -fsSL https://github.com/Codagent-AI/Archon/releases/latest/download/install.sh | bash

# Choose providers without the question
curl -fsSL https://github.com/Codagent-AI/Archon/releases/latest/download/install.sh | bash -s -- --providers codex

# Install into a folder you choose
curl -fsSL https://github.com/Codagent-AI/Archon/releases/latest/download/install.sh | INSTALL_DIR="$HOME/.local/bin" bash
```

The installer puts `archon` in `/usr/local/bin` when you can write there without
`sudo`, or when an `archon` is already there. Otherwise it uses `~/.local/bin`
or `~/bin` if that folder is on your `PATH`. With neither, it asks for `sudo`; with no terminal to ask on, it stops and
prints the `INSTALL_DIR` command and the `PATH` line instead. `INSTALL_DIR` is
used exactly as given. Set it on the `bash` side of the pipe. Pin a release by setting
`VERSION` there as well, for example `VERSION=v0.18.0+codagent.1`.

> **x64 compatibility:** Compiled x64 binaries require AVX2. Older Intel/AMD
> hardware and virtual machines that mask AVX2 cannot use the x64 quick install;
> use [From Source](#from-source) instead. ARM64 quick installs are unaffected.

## Providers

Adding a provider connects Archon to your agent CLI or SDK; it does not install that CLI.

A release binary runs only the providers you add. Each one is a separate
executable from the same release, verified against its `checksums.txt` and
recorded under `~/.archon/plugins/`:

```bash
archon provider add codex          # one provider
archon provider add claude codex pi
```

`archon setup` asks the same question and then walks through each provider's
authentication. The installer takes the selection as `--providers` or the `ARCHON_PROVIDERS` environment variable, as a
comma-separated list; an empty value installs none. With no selection and no
terminal to ask on, the installer installs none and prints the command.
Archon never picks a provider for you: a workflow or chat message that needs a
provider you have not installed fails before it starts and names the add
command.

An installed provider must match the CLI version. After upgrading Archon, run
`archon provider add` again for each provider you use; until then those
runs fail with the command to run. Rerunning the quick installer asks again.

Source checkouts run Claude, Codex and Pi from source and need
no install step. They run the GitHub forge plugin from source as well; a release
binary uses the one `archon plugin add Codagent-AI/Archon/plugins/forge-github` installs.

## Using Archon from a GUI or service

The quick installer installs a native, compiled `archon` executable. Each compiled invocation records its absolute
path and version in `<ARCHON_HOME>/install.json`:

```json
{
  "binary": "/usr/local/bin/archon",
  "version": "0.18.0+codagent.1"
}
```

Treat this file as a discovery hint, not executable configuration. An explicit
path configured by the user always wins. Otherwise, read the manifest, require
`binary` to be an absolute executable path, and launch it directly. If the file
is absent or invalid, fall back to the documented platform default or ask the
user to choose a binary. The quick-installer defaults are `/usr/local/bin/archon`
(or `~/.local/bin/archon` or `~/bin/archon`, see [Quick Install](#macos--linux))
on macOS and Linux.

The last compiled Archon invoked updates the record when its path or version
changes. The installer creates it during its final version check. Source and Bun-linked invocations never write it.

The source-install and `bun link` workflow is for terminal development and
requires Bun on `PATH`.

## From Source

```bash
git clone https://github.com/Codagent-AI/Archon
cd Archon
bun install
```

### Prerequisites (Source Install)

- [Bun](https://bun.sh), using the version pinned in `engines.bun` in the repository's root `package.json`
- [GitHub CLI](https://cli.github.com/) (`gh`)
- [Claude Code](https://claude.ai/code) (`claude`), if you use the Claude provider

## Claude Code (Claude provider only)

The Claude provider orchestrates Claude Code; it does not bundle it. If you use
Claude, install Claude Code separately:

```bash
# macOS / Linux
curl -fsSL https://claude.ai/install.sh | bash

```

The installed Claude provider finds Claude Code at the native installer's path (`~/.local/bin/claude`), then on `PATH`, without configuration. Source installs (`bun run`) find it through `node_modules`. For an install that is in neither place, point Archon at it:

```bash
export CLAUDE_BIN_PATH="$(npm root -g)/@anthropic-ai/claude-code/cli.js"
```

Or set it durably in `~/.archon/config.yaml`:

```yaml
assistants:
  claude:
    claudeBinaryPath: /absolute/path/to/claude
```

See [AI Assistants → Claude Code](/getting-started/ai-assistants/#binary-path-configuration-compiled-binaries-only)
for full details and install-layout paths.

## Verify Installation

```bash
archon version
archon doctor     # lists installed providers and diagnoses the ones in use
```

## Next Steps

See [Updating Archon](/getting-started/updating/) for your install method.

- [Why Archon](/getting-started/why-archon/) — Workflows, nodes, commands and isolation
- [Quick Start](/getting-started/quick-start/) — Run your first workflow
- [Configuration](/getting-started/configuration/) — Set up API keys and preferences
