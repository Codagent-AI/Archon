# fork-distribution Specification

## Purpose
Defines where the Codagent fork of Archon downloads from and installs from, how its releases are versioned and tagged, what its install script installs, and that it sends no usage events by default, so a person or a script can install the fork's pre-built binary.

## Requirements

### Requirement: One constant names the fork's repository
Archon SHALL name the fork's GitHub repository, `Codagent-AI/Archon`, in one constant in `@archon/paths`. The server and web UI download, the source of the first-party plugins, the update check, and the plugin install hints SHALL take the repository from it.

#### Scenario: A server download
- **WHEN** a compiled binary at `0.18.0+codagent.1` downloads the server or the web UI for `archon serve`, with an embedded checksum or with the `checksums.txt` fallback
- **THEN** every download URL is under `https://github.com/Codagent-AI/Archon/releases/download/v0.18.0%2Bcodagent.1/`

### Requirement: Providers install from the fork at the running version
`archon provider add <id>` SHALL install the maintained provider plugin from the fork's repository at the tag `v` plus the running Archon version.

#### Scenario: Adding a provider
- **WHEN** a binary at version `0.18.0+codagent.1` runs `archon provider add claude`
- **THEN** the plugin is fetched from `Codagent-AI/Archon` at the tag `v0.18.0+codagent.1`

#### Scenario: A maintained provider from another source
- **WHEN** a plugin from a repository other than the fork claims the id of a maintained provider
- **THEN** the install is refused, as it is today for any repository other than the first-party one

#### Scenario: A community provider
- **WHEN** a plugin from any repository declares a provider id that is not a maintained one
- **THEN** it installs as it does today

### Requirement: A fork plugin replaces upstream's build of it
When a first-party plugin from the fork, `Codagent-AI/Archon/plugins/<name>`, is installed and its executable is held by upstream's build of the same plugin, `coleam00/Archon/plugins/<name>`, Archon SHALL replace upstream's receipt and executable. A plugin from any other repository SHALL be refused as it is today.

#### Scenario: Switching from stock Archon
- **WHEN** the Archon home holds `coleam00/Archon/plugins/provider-claude` and the fork runs `archon provider add claude`
- **THEN** the fork's provider is installed in its place and the install succeeds

#### Scenario: Another owner
- **WHEN** the executable is held by a plugin from a third repository
- **THEN** the install is refused with today's message

### Requirement: Fork releases carry a fork revision in the tag
Every release of the fork SHALL have a version of the form `<major>.<minor>.<patch>+codagent.<N>`, where the first three numbers are the upstream release it is built on, and `N` is a whole number that starts at 1 and rises by one with each fork release on the same upstream release. Its tag SHALL be `v` plus the version.

#### Scenario: First release
- **WHEN** the fork is first released on upstream 0.18.0
- **THEN** its tag is `v0.18.0+codagent.1`

#### Scenario: A second release on the same upstream
- **WHEN** the fork releases again on upstream 0.18.0
- **THEN** its tag is `v0.18.0+codagent.2`

### Requirement: package.json keeps upstream's version
The root and workspace `package.json` files SHALL keep upstream's version, without the suffix, and a release's three numbers SHALL equal it. A release binary SHALL report the tag's version, and a source build SHALL report the `package.json` version.

#### Scenario: The first release's versions
- **WHEN** the tag `v0.18.0+codagent.1` is released
- **THEN** `package.json` says `0.18.0`, the release binary reports `0.18.0+codagent.1`, and a source build of that commit reports `0.18.0`

### Requirement: The fork's versions pass Archon's compatibility checks
A fork version SHALL satisfy a plugin's `compatibility.archon` range exactly as the upstream version it is built on does, and the release SHALL be published as a final release, not a prerelease.

#### Scenario: A plugin range
- **WHEN** a plugin declares `compatibility.archon` of `>=0.11.0` and the running version is `0.18.0+codagent.1`
- **THEN** the install is accepted

#### Scenario: A final release
- **WHEN** the release workflow publishes the tag `v0.18.0+codagent.1`
- **THEN** the release is not marked a prerelease, so `releases/latest` resolves to it

### Requirement: The fork sends no usage events by default
The fork SHALL ship no embedded analytics key. With no `POSTHOG_API_KEY` set, telemetry SHALL be off, SHALL send no event, SHALL write no telemetry id, and SHALL show no telemetry notice. A user who sets `POSTHOG_API_KEY` to a key SHALL get today's behavior with that key.

#### Scenario: Default
- **WHEN** the fork runs any command with no `POSTHOG_API_KEY` set
- **THEN** no event is sent and no telemetry file is written in the Archon home

#### Scenario: A key is set
- **WHEN** `POSTHOG_API_KEY` holds a key
- **THEN** events go to that key's project as they do today

### Requirement: The install script installs from the fork
`scripts/install.sh` SHALL download the binary, its checksum and the maintained providers from the fork's releases, for macOS and Linux, and SHALL install the latest release unless `VERSION` names one. A `VERSION` SHALL be accepted with or without the leading `v`, and its `+` SHALL be encoded as `%2B` in URLs.

#### Scenario: Latest
- **WHEN** a person runs the install script with no `VERSION`
- **THEN** it downloads the binary for the machine from the fork's latest release and verifies its checksum

#### Scenario: A named version
- **WHEN** `VERSION=0.18.0+codagent.1` or `VERSION=v0.18.0+codagent.1` is set
- **THEN** the script installs that release from the same URLs

#### Scenario: A release asset
- **WHEN** a release is published
- **THEN** `install.sh` is one of its assets, and every command the script prints for installing elsewhere or later uses `https://github.com/Codagent-AI/Archon/releases/latest/download/install.sh`

### Requirement: The install script's repository matches the constant
`scripts/test-install.sh` SHALL fail when the repository named in `scripts/install.sh` differs from the constant in `@archon/paths`.

#### Scenario: Drift
- **WHEN** the script's repository is changed and the constant is not
- **THEN** the check fails

### Requirement: The public copies stay identical
The copies of `scripts/install.sh` and `scripts/install.ps1` in `packages/docs-web/public/` SHALL be identical to the scripts, and `scripts/test-install.sh` SHALL fail when they differ.

#### Scenario: A copy differs
- **WHEN** a public copy differs from its script
- **THEN** the check fails

### Requirement: Windows is not supported in this release
`scripts/install.ps1` and its public copy SHALL stop with a message that this release has no Windows build, and SHALL install nothing, change no `PATH` and write no file, whether run piped or with arguments such as `-Providers`.

#### Scenario: Run on Windows
- **WHEN** a person runs `install.ps1`, with or without `-Providers`
- **THEN** it prints that there is no Windows build and exits with an error

### Requirement: The update check follows the fork
The update check SHALL ask the latest release of the fork's repository. It SHALL read a version as `<triple>` or `<triple>+codagent.<N>`, with a plain triple counting as `N` of 0, and SHALL treat the latest version as newer when its triple is higher, or the triple is equal and `N` is higher, comparing each number as a number. When either version has another form, it SHALL report no update. It SHALL NOT report an upstream release as an update.

#### Scenario: A higher fork revision
- **WHEN** the running version is `0.18.0+codagent.2` and the fork's latest release is `0.18.0+codagent.10`
- **THEN** an update is reported

#### Scenario: A lower or equal revision
- **WHEN** the running version is `0.18.0+codagent.10` and the latest is `0.18.0+codagent.2`
- **THEN** no update is reported

#### Scenario: A higher triple
- **WHEN** the running version is `0.18.0+codagent.3` and the latest is `0.19.0+codagent.1`
- **THEN** an update is reported

#### Scenario: A source build
- **WHEN** the running version is `0.18.0` and the latest is `0.18.0+codagent.1`
- **THEN** an update is reported

#### Scenario: Another form
- **WHEN** the running version is `dev` or `0.19.0-rc.1`
- **THEN** no update is reported

#### Scenario: Upstream is not consulted
- **WHEN** the update check runs
- **THEN** it makes no request to upstream's repository

### Requirement: Install, update and plugin hints name the fork
The CLI update notice, the web console's update banner, the update note in `archon setup`, the plugin hints in the CLI and adapters (forge, Slack, the plugin reference example), the CLI help, and the README and docs pages for installing and updating SHALL name the fork's repository and `https://github.com/Codagent-AI/Archon/releases/latest/download/install.sh`, and SHALL NOT give a Homebrew, Docker or Windows route for the fork.

#### Scenario: The update notice
- **WHEN** an update is available and the CLI prints its notice
- **THEN** the notice gives the fork's install script URL and the fork's release notes, and no Homebrew or PowerShell line

### Requirement: The release workflow accepts the fork's versions
The release workflow's version checks SHALL treat the version as literal text, so a `+` in it is not a pattern character, and SHALL fail when the tag's three numbers differ from the root `package.json` version. Its smoke test SHALL check that the binary reports `Distribution: codagent`. For a fork tag the workflow SHALL attach `install.sh` to the release, SHALL build macOS and Linux only, and SHALL NOT run the Homebrew job or publish a Docker image.

#### Scenario: The smoke test
- **WHEN** the release builds the tag `v0.18.0+codagent.1` from a commit whose `package.json` says `0.18.0`
- **THEN** the binary's version output is matched literally, it names the distribution, and the smoke test passes

#### Scenario: A mismatched tag
- **WHEN** the tag is `v0.19.0+codagent.1` and `package.json` says `0.18.0`
- **THEN** the release fails before it builds

<!-- The change cannot push workflow files. The implementation delivers this requirement as a patch for the maintainer, and the maintainer applies it. -->
