## Coverage Strategy

Specifications remain the source of unit-test requirements. This plan records only additional integration and end-to-end obligations, the acceptance testing envelope, and exceptional human-only obligations.

The change is in the CLI (`packages/cli`), `@archon/paths`, `@archon/plugin-manifest`, the adapters and web console hints, the install scripts, and release docs. Tests cover code and scripts. Docs text, hint wording, and the release workflow patch are static content, and no test reads their wording. Where code builds a URL or picks a hint from data, a test checks the repository and version that went in.

Every test runs through the package's own `test` script (`scripts/package-tests.ts`). A test that mocks a module for the whole process goes in its own file marked `// @archon-test-isolated`. The unit tests the spec scenarios need include `serve.test.ts` (server and web downloads with `0.18.0+codagent.1`, both checksum paths, `%2B` in the URL), `update-check.test.ts`, `telemetry-consent.test.ts`, `plugin-manifest` and `provider.test.ts`, whose `coleam00/Archon` expectations move to the constant.

## Integration Tests

### INTEG-1: first-party plugins from the fork
- Covers: "Providers install from the fork at the running version", "A fork plugin replaces upstream's build of it", "The fork's versions pass Archon's compatibility checks" (the plugin range).
- Boundary: `archon provider add` and `plugin add` run in process against a local git and release fixture.
- Setup: a new isolated spec file beside `workflow-provider-plugin.integration.spec.ts`, reusing `plugin-fixture.ts`. The fixture's routes take the repository from `FORK_REPO` and decode `%2B` in download paths. A tag `v0.18.0+codagent.1` holds `plugins/provider-claude`, whose built provider reports that version in its `initialize` descriptor. `@archon/paths` is mocked to a binary build at `0.18.0+codagent.1`. A second plugin declares `compatibility.archon` of `>=0.11.0`.
- Action: run `provider add claude`; add the plugin with the range; add a plugin from another repository that claims the id `claude`; add one from another repository with a provider id that is not maintained; seed the home with `coleam00/Archon/plugins/provider-claude` and run `provider add claude` again; run `plugin add Codagent-AI/Archon/plugins/forge-github` with no tag, through a `releases/latest` redirect whose location carries `v0.18.0%2Bcodagent.1`.
- Assertions: the fetch is for `Codagent-AI/Archon` at the tag with the `+`; the range check passes; the claim on a maintained id is refused; the community provider installs; upstream's receipt is replaced by the fork's and the install succeeds; the untagged add resolves to `v0.18.0+codagent.1`.
- Execution: the `packages/cli` test script.

### INTEG-2: version output through the CLI entry
- Covers: "The text output names the distribution", "The JSON output has fixed fields", "The aliases behave the same", "Version output works from any directory".
- Boundary: `runCli` in process, in an isolated file, with `@archon/paths/bundled-build` mocked to a binary build and to a source run, capturing standard output and standard error.
- Setup: a temporary directory that is not a git repository and a throwaway Archon home.
- Action: run `version`, `version --json`, `--version --json`, `-V --json`, `-version --json` and a bare `-v`.
- Assertions: standard output of each JSON form is exactly one parseable object with the named fields, the same for every form; the text form has `  Build:` then `  Distribution: codagent`; exit code 0 for all; for a source run `build` is `source` and `version` is the `package.json` version. The existing subprocess test of `version` stays.
- Execution: the `packages/cli` test script.

### INTEG-3: update check against the fork
- Covers: "The update check follows the fork".
- Boundary: `checkForUpdate` in `packages/paths/src/update-check.ts` with `fetch` replaced by a stub.
- Setup: a cache in a temporary home; the stub answers with a release named by each case's latest version.
- Action: run the check for each scenario's running and latest versions.
- Assertions: the right `updateAvailable` for each pair, with `10` above `2`, a plain triple below its first fork release, and no update for `dev` or a prerelease; the only URL requested is under `repos/Codagent-AI/Archon`.
- Execution: `packages/paths/src/update-check.test.ts`.

### INTEG-4: the install scripts
- Covers: "The install script installs from the fork", "The install script's repository matches the constant", "The public copies stay identical", "Windows is not supported in this release".
- Boundary: `scripts/test-install.sh` against `scripts/install.sh` and `scripts/install.ps1`, with its existing stand-ins.
- Setup: the script's existing fixtures.
- Action: run the check as CI runs it; run `assert_repo_matches` on a copy of `install.sh` in the temporary directory with another repository; run `install.ps1` under `pwsh` when it is installed, with and without `-Providers`.
- Assertions: it passes on the real scripts; the changed copy fails; a `VERSION` with and without `v` resolves to the same URL, with the `+` encoded; `install.ps1` exits with an error, downloads nothing and writes nothing.
- Execution: `bun run test:install`, as CI already runs it.

## End-to-End Tests

No new automated end-to-end test is warranted. A real release needs a tag, the workflow edits from the maintainer, and GitHub. The acceptance pass builds a Linux binary in a container, and HUMAN-1 covers the release.

## Acceptance Testing Envelope

- Environments and sandboxes: this checkout and its worktrees; a Linux container (Docker) in which `archon-web.tar.gz` is built as the release workflow builds it and `scripts/build-binaries.sh` builds a single Linux target with `VERSION=0.18.0+codagent.1` in the environment; a throwaway Archon home inside the container. Never compile a binary on the Mac itself (`CONTRIBUTING.md`). The patch is applied to a scratch copy of the workflows, and checked with `actionlint` if it is installed.
- Credentials and secrets: none. The pass never reads or prints a token.
- Authorized effects: building in the container, running the binary there, running the packages' tests and `bun run test:install` on the Mac.
- Off limits: pushing a tag, creating a release, pushing `.github/workflows/` files, the user's own `~/.archon`, the server on port 3090, and any other session's processes.
- Permitted substitutes: none for the build. The download and release steps are not run, and HUMAN-1 covers them.
- Checks in the container: `archon version` and `version --json` show the distribution, the full version and `binary`; a command with no `POSTHOG_API_KEY` leaves no telemetry file in the home; `install.sh` with `VERSION` set prints the fork's URLs before it fails to download.
- Known risk areas: the `+` in a tag, probed on GitHub and passing, but not yet with the real assets; the release workflow's other jobs on a fork tag; a partial mock of `@archon/paths` that hides the new constants.

## Human-Only Testing

### HUMAN-1: the first fork release
- Reason: only the maintainer can push the workflow file edits and a release tag, and only a real release shows how GitHub handles the `+`.
- Prerequisites: the change is implemented and merged; the maintainer has applied `release-workflow.patch` and pushed it; the embedded-bun change has merged; `CHANGELOG.md` has a section for `0.18.0+codagent.1`.
- Instructions: push the tag `v0.18.0+codagent.1` from a commit whose `package.json` says `0.18.0`. When the release finishes, in a fresh Linux container with no `bun`, run `curl -fsSL https://github.com/Codagent-AI/Archon/releases/latest/download/install.sh | bash`, then `archon version --json`, `archon provider add claude`, `archon plugin add Codagent-AI/Archon/plugins/forge-github@v0.18.0+codagent.1` and `archon serve --download-only`. Then run a workflow with a script step from a throwaway repository.
- Required decision or observation: whether the release is final and `releases/latest` points to it; whether `install.sh` is a release asset; whether the install, the providers, the forge plugin and the server download all came from `Codagent-AI/Archon`; whether `archon version --json` shows `"distribution": "codagent"`, `"build": "binary"` and the full version; whether the script step ran with no `bun` on the machine; whether the Docker and Homebrew jobs stayed off and the release notes came from the changelog.

## Coverage Map

| Requirement or journey | INTEG | E2E | HUMAN |
| --- | --- | --- | --- |
| One constant; server download from the fork | — | — | HUMAN-1 |
| Providers install from the fork; maintained ids refused from elsewhere | INTEG-1 | — | HUMAN-1 |
| A fork plugin replaces upstream's build of it | INTEG-1 | — | — |
| Fork releases carry a fork revision in the tag; package.json keeps upstream's version | — | — | HUMAN-1 |
| Fork versions pass range checks and are final releases | INTEG-1 | — | HUMAN-1 |
| The fork sends no usage events by default | — | — | — |
| The version output and its marker | INTEG-2 | — | HUMAN-1 |
| The update check follows the fork | INTEG-3 | — | — |
| The install scripts, the constant check, the public copies, Windows | INTEG-4 | — | HUMAN-1 |
| Install, update and plugin hints name the fork | — | — | — |
| The release workflow accepts the fork's versions | — | — | HUMAN-1 |
