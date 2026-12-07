## DECIDE-1: Implementation — Existing update caches

- Step: Route update checks to the fork.
- Question: How should a fork CLI handle a fresh cache written by an upstream CLI in the same home?
- Requirement: Updates must come from the fork and must never report an upstream release.
- Decision: Accept cached release URLs only within the fork's release tag path. Fetch from the fork for other cache entries and use a fork release link when its API response omits the link.
- Alternatives: Add the repository to the cache schema, or use a new cache filename.
- Rationale: The cached release URL already identifies its source, so it can disqualify stock entries without adding a stored field. The approved update-check design and CHECK-19 describe the boundary.
- What breaks if wrong: A valid fork cache with an unrecognized link is treated as stale and refreshed. Accepting an upstream cache would show an upstream update.
- Evidence: `check-1.log` and `check-19.log`.

## DECIDE-2: Implementation — Checksum fallback scope

- Step: Route the shared serve download code to the fork.
- Question: Does the checksum-manifest scenario require enabling remote-only server checksums?
- Requirement: Server and web UI asset URLs, including the checksum fallback, must use the fork.
- Decision: Use the fork for both assets and their existing checksum paths. The server still requires its embedded checksum, and the web archive still supports the remote checksum fallback.
- Alternatives: Add remote-only checksum verification for the server as well.
- Rationale: The existing server fails before fetching without its embedded checksum. The approved change redirects release downloads and leaves that guarantee in place.
- What breaks if wrong: A server built without an embedded checksum will still fail before download. Enabling the fallback would instead weaken the existing checksum contract.
- Evidence: `check-2.log`.

## DECIDE-3: Implementation — Stock plugin publication

- Step: Replace a stock first-party executable and receipt.
- Question: When should the stock receipt be removed?
- Requirement: A same-name first-party fork plugin replaces the stock executable and receipt. Other owners are refused.
- Decision: Retire the identified stock receipt in the same publication and rollback path as the executable. Keep the existing refusal when unreadable receipts make ownership ambiguous.
- Alternatives: Delete the stock receipt before probing the replacement, or clean it up after publication succeeds.
- Rationale: The existing publisher backs up prior files and restores them when publication fails. Passing the obsolete receipt through it keeps acquisition and probe failures from stranding the prior install.
- What breaks if wrong: A failed replacement could leave a stock executable without its receipt or leave conflicting receipts for the same executable.
- Evidence: `plugin-current.log`.
- Settled in review round 1. Kept the stock receipt replacement and its rollback behavior.


## DECIDE-4: Implementation — Workflow patch handoff

- Step: Deliver the workflow changes for the maintainer.
- Question: How does the implementation stage supply the PR description when there is no open PR and audit follows this stage?
- Requirement: Preserve the patch beside the change and include it in the PR description.
- Decision: Prepare the complete PR description with the verbatim diff in `pr-description.md` under the run artifacts. Hand that body off with the commit for the subsequent PR stage.
- Alternatives: Open a PR before the independent audit, or leave the description to be reconstructed after the audit.
- Rationale: The prepared body fulfills the patch handoff while the implementation and audit stay in their requested order.
- What breaks if wrong: The PR creator could omit the required workflow patch or the trigger review.
- Evidence: `release-workflow.log` confirms the description contains the exact patch and records the trigger inspection.

## DECIDE-5: Implementation — Workflow lint and YAML anchors

- Step: Validate the release patch on a scratch copy.
- Question: How should actionlint's error on the existing publish workflow YAML alias be handled?
- Requirement: Verify that the patch applies and preserves the existing publish workflow except for the fork tag condition.
- Decision: Run actionlint normally on release.yml. On publish.yml, confirm the same existing alias error on the unpatched file before suppressing that single diagnostic for the patched copy.
- Alternatives: Rewrite the shared upstream YAML anchor in the fork patch.
- Rationale: The alias is outside the fork condition and fails on the unchanged workflow too.
- What breaks if wrong: Suppressing unrelated diagnostics would weaken patch verification. The diagnostic match is limited to the existing alias parser error.
- Evidence: `release-workflow.log`.

## DECIDE-6: Implementation — Inherited Docker Slack bundle

- Step: Move manual first-party installation hints to the fork.
- Question: Should the out-of-scope offline Docker bundle resolve its pinned Slack asset from the fork too?
- Requirement: Fork releases install first-party plugins from the fork, and Docker release work is out of scope.
- Decision: Keep the existing pinned stock Slack bundle identity for the inherited Docker image. Manual Slack install hints use the fork and can replace a stock receipt.
- Alternatives: Point the pinned stock tag and commit at the fork, or change the Dockerfile to pin a fork release.
- Rationale: The Dockerfile pins an already-published upstream asset. The fork will have its first asset only after the maintainer applies the release patch and tags it.
- What breaks if wrong: Existing Docker builds would fetch an unavailable asset, or manual first-party installs would continue directing fork users upstream.
- Evidence: `slack-targeted.log` and `check-20.log`.

## DECIDE-7: Implementation — Explicit telemetry ID resets without a key

- Step: Enforce default-off telemetry across CLI commands.
- Question: Does the no-file guarantee include the administrative ID reset command?
- Requirement: With an unset POSTHOG_API_KEY, running any command must leave the telemetry ID unwritten.
- Decision: Refuse an explicit reset when the key is unset. An operator who wants to rotate the local ID while opted out can run the same command with POSTHOG_API_KEY=off.
- Alternatives: Treat the reset as outside the default no-write guarantee, or disable resets whenever capture is disabled.
- Rationale: The unset-key refusal covers the literal default requirement and preserves explicit local ID rotation with an opt-out value.
- What breaks if wrong: Reset could create an ID on a default install, or an operator could lose the ability to rotate it privately.
- Evidence: `telemetry-cli.log`.
- Settled in review round 1. Kept the no-key reset refusal and the explicit opt-out reset.


## DECIDE-8: Implementation — Distribution constants in partial paths mocks

- Step: Carry the approved barrel export through the repository's mock checks.
- Question: How should legacy partial mocks handle the new distribution exports?
- Requirement: The constants remain available in both the leaf module and the paths barrel, and the mock baseline cannot grow.
- Decision: Spread the side-effect-free distribution module into each affected mock. Keep the existing mock factories' other keys and the baseline.
- Alternatives: Drop the barrel exports, allow new omissions in the baseline, or replace all partial mocks with complete spreads of the paths barrel.
- Rationale: The leaf exports are immutable data. Including them explicitly keeps the prior mock behavior and avoids copying the values or introducing unrelated real implementations.
- What breaks if wrong: The repository check could reject the new API, or tests could start exercising unrelated real I/O.
- Evidence: `tier-2-check-changed.log` identifies the affected mocks. `lint.log` and `mock-targeted-summary.log` record post-fix verification.
- Settled in review round 1. Removed the root re-export and restored the mock-only edits. The distribution subpath still owns the constants, and the fork distribution requirements and operator behavior are unchanged. Evidence is in `review-round-2-leaf-export.log`, `review-round-2-restored-mocks.log`, and `review-round-2-lint.log`.


## DECIDE-9: Audit — Older-protocol stock provider receipts

- Step: Audit of the stock-plugin replacement (CHECK-5).
- Question: Does "upstream's build of the same plugin" include a stock provider receipt that this Archon lists as unavailable because it uses an older provider protocol?
- Requirement: `fork-distribution`, "A fork plugin replaces upstream's build of it"; design, "A user switching from stock Archon must not have to clean the home by hand."
- Decision: Yes. A schema-valid older-protocol receipt for `coleam00/Archon/plugins/provider-<id>` must be replaced, including when several are installed. Malformed or unreadable receipts keep the existing refusal.
- Alternatives: Treat it as an unreadable receipt and require the user to remove the receipt and executable by hand.
- Rationale: Its owner and files are known, so ownership is not ambiguous. Stock v0.12.0 through v0.14.0 wrote protocols 2 and 3, and this build requires 4.
- What breaks if wrong: The fork would remove a stock install the user expected to keep. Leaving it as is makes `install.sh` end with "adding providers failed" on those machines.

## DECIDE-10: Audit — The bundled archon-cli skill is a CLI hint

- Step: Audit of install and plugin hints (CHECK-20).
- Question: Is the skill compiled into the CLI and written by `archon skill add` covered by the hint requirement, although the design's list does not name it?
- Requirement: `fork-distribution`, "Install, update and plugin hints name the fork".
- Decision: Yes. Its install and plugin commands must name the fork and give no Homebrew route. The deprecated bundled SDLC pack's README is left as upstream's.
- Alternatives: Limit the requirement to the files the design lists.
- Rationale: The fork binary ships this text to agents, and following it installs stock Archon or stock plugins.
- What breaks if wrong: Extra fork-only edits to skill files that upstream changes, which can conflict on merges.

## DECIDE-11: Audit — CHANGELOG.md is not required in this change

- Step: Audit of scope.
- Question: The proposal's Impact list names `CHANGELOG.md`, but Out of Scope leaves the changelog to the release process. Must this change edit it?
- Requirement: proposal, "Impact" and "Out of Scope".
- Decision: No. The person tagging the release adds the version section, as `releasing.md` and HUMAN-1 say.
- Alternatives: Require an Unreleased or `0.18.0+codagent.1` entry now.
- Rationale: Out of Scope is the more specific statement.
- What breaks if wrong: A release tagged without the section falls back to GitHub's generated notes.

## DECIDE-12: Audit resolution — Legacy stock receipt ownership

- Step: Resolve findings 1 and 5.
- Question: Which older stock receipts and which case variants may be migrated?
- Requirement: Replace the same first-party stock plugin without manual cleanup while preserving refusal for other owners.
- Decision: Admit a validated older stock provider receipt that owns its single expected executable. Match stock counterpart IDs case-insensitively and use the stored receipt path for retirement. Retain the refusal for unreadable receipts, competing owners, and ambiguous file claims.
- Alternatives: Treat all broken receipts as replaceable, or require the old ID to match the fork's spelling and location.
- Rationale: Stock releases used a different repository and protocols 2 or 3. The existing schema validation and publication rollback establish ownership and preserve the prior files if publication fails.
- What breaks if wrong: Treating unknown claims as safe could overwrite another install. Requiring exact case or a current protocol would still block a stock-to-fork switch.
- Evidence: `audit-targeted.log` and `audit-static-hints.log`.

## DECIDE-13: Acceptance — round 1 — Linux binary build host mount

- Step: Acceptance process-boundary build of the release-style Linux binary.
- Question: Does the failed compile indicate a change defect, or a host/container boundary problem?
- Requirement: The acceptance plan calls for a Linux container build and then runtime version and default-telemetry observations.
- Reading tested: The release build attempt used `oven/bun:1.3.11` with the scratch checkout mounted into the container. Bun 1.3.11 reported `failed to rename /run/host_virtiofs<WORKSPACE>/artifacts/runs/74a23154-bf9f-4054-9e33-a05bc6aa5ae0/.archon/scratch/acceptance-test/repo-retry/.18eed3f64dfd3feb-00000001.bun-build to /root/release-out/archon-server-linux-x64: ENOENT`.
- Alternatives: Attribute the failure to the implementation, or treat the build as unconfirmed and leave the binary checks unexercised.
- Rationale: The failure names Docker Desktop's `/run/host_virtiofs` mount and occurred at Bun's output rename. This does not establish whether the build succeeds on the release workflow's native Ubuntu runner; no product defect is asserted.
- What breaks if wrong: Misattributing a container filesystem limitation as a release regression, or missing a release build failure that only native CI can settle.
- Evidence: `exploration-log.md` and `acceptance-commands/round-1/linux-build-host-mount.log`; acceptance-created scratch clones and fixtures were removed.

## DECIDE-14: Acceptance fix — Round 1 container build environment

- Step: Resolve the round 1 Linux build impediment.
- Question: Can the same product revision reach the Linux binary checks without a change to the build or release specification?
- Requirement: Build the release-style binary in Linux, then observe version text, JSON and default telemetry in the next independent acceptance round.
- Decision: Prepare the local `archon-acceptance-linux:1.4.5` image with Git, and stage a shallow clone, working directory and output on the container filesystem. The release workflow pins Bun 1.4.5. Record the retest in `acceptance-retest-reason.txt`.
- Alternatives: Repeat the host bind-mounted build, or modify the product build to accommodate the host mount.
- Rationale: A one-file Bun 1.3.11 compile reproduced the VirtioFS-to-container rename failure. The prepared image loaded the exact clean revision and compiled and ran a native Linux ARM64 probe on overlayfs. The probes established environment readiness. The next round still needs the actual Archon build.
- What breaks if wrong: Keeping Bun's working directory on the host mount can reproduce the rename failure. A passing minimal probe leaves product compilation and runtime behavior to acceptance.
- Evidence: `acceptance-fix-bun-image.log`, `acceptance-fix-docker-compile-probe.log`, `acceptance-fix-docker-image.log`, and `acceptance-fix-docker-checkout-probe.log`.

## DECIDE-15: Acceptance triage — Round 1 installer and CI

- Step: Triage the rest of the round 1 report.
- Requirement: Preserve the approved fork release URL and leave live evaluation for the published assets.
- Decision: Keep the existing installer, release workflow patch and base revision. The tester reported the expected encoded fork URL and a missing release asset before publication. No CI failure or base conflict was supplied.
- Alternatives: Change the installer to fetch a different asset or merge the base without a reported conflict.
- Rationale: Either action would change the release path or revision without addressing the reported Docker boundary failure. With no product defect found, no new regression test was warranted.
- What breaks if wrong: A release asset that remains missing after publication would prevent installation and needs to be checked against the live release.
- Evidence: `acceptance-findings.md`, `acceptance-round-status.txt`, and the supplied CI report of none.
