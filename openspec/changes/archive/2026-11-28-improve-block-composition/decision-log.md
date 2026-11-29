## DECIDE-1: Implementation: read live bundled schemas through the disk catalog

- Step: Implement named schemas for bundled discovery.
- Question: How should live bundled discovery report access failures when bundle inventory traverses .shared/ before loading workflows?
- Requirement: An unreadable schema folder must produce a load error for each workflow of that pack. An unreadable file must fail a workflow that names it, with its path and cause.
- Decision: Let live discovery use the disk schema loader for the schema folder. The build and capture still enumerate its schema files in bundle inventory. Embedded discovery reads the catalog from the embedded inventory.
- Alternatives: Read schema bytes through the installed bundle inventory as outlined in the design. Change inventory to return per-file read outcomes.
- Rationale: Inventory intentionally throws on traversal errors and would abort live discovery before attributing an error to the affected workflows. The disk loader already owns the required folder and file semantics.
- What breaks if wrong: Live discovery could skip or misclassify schemas, or bundle capture could differ from source. CHECK-22 exercises bundle parity and CHECK-19 exercises catalog errors.
- Saved evidence: evidence/bundled-schema-inventory-inspection.log.

## DECIDE-2: Implementation: normalize live bundled shared command line endings

- Step: Review command parity before broader verification.
- Question: Which prompt bytes should a shared command use when its source file has CRLF line endings?
- Requirement: A bundled shared command uses the same prompt in source and binary builds, and the run uses captured bytes.
- Decision: Apply the bundle inventory's CRLF normalization to live reads of bundled shared commands. Leave the project's packaged prompts and existing workflow-local prompt handling on their existing paths.
- Alternatives: Preserve raw checkout bytes in live mode, or change the bundled inventory encoding for every resource.
- Rationale: The inventory already writes normalized text to both embedded records and bundled captures. The shared-command lookup can use those same line endings with no inventory format change.
- What breaks if wrong: A Windows checkout can supply different prompt bytes from an embedded or captured run.
- Saved evidence: evidence/CHECK-22.log.

## DECIDE-3: Verification: isolate the baseline attention fixture

- Step: Diagnose the broader test run after its server attention failures interrupted parallel test groups.
- Question: Does the composition change need a code fix for the extra degraded run reported by the server attention tests?
- Requirement: Run the broader suite once, retest failing and affected cases, and keep changes focused on block composition.
- Decision: Preserve the broad-run failure and reproduce it at origin/dev. Redirect the attention test harness itself to a scratch home for the targeted rerun. Run the affected workflow and server test files separately.
- Alternatives: Change unrelated attention test code, clear the shared temporary directory, or repeat the broader suite.
- Rationale: Both branches failed with the same unexpected run. The test harness overrides ARCHON_HOME with its fixed temporary path. Changing only that harness override for one run made all 26 attention tests pass.
- What breaks if wrong: The original broader-run failure could conceal an affected regression. The per-row checks and affected test files independently exercise the composition changes.
- Saved evidence: evidence/tier-2-check-changed.log, evidence/attention-origin-dev-reproduction.log, evidence/attention-isolated-harness-recheck.log, evidence/affected-workflows-recheck.log, evidence/affected-server-recheck.log.

## DECIDE-4: Audit: how far a server lookup may fail when one pack's schema folder is unreadable

- Step: Check implementation (inspection-only audit).
- Question: The server's by-name lookup now loads every pack's schema catalog and throws on any unreadable one. Does the design's "same status as an unreadable packaged folder" allow lookups for other packs' workflows to fail too?
- Requirement: shared-output-schemas, "An unreadable schema folder or file fails clearly" (every workflow of that pack fails). Design, "Callers without pack context today" (a pack that cannot be read gets the status the route gives an unreadable packaged folder).
- Decision: No. The design sets the status for the affected pack. It does not extend the failure to healthy packs, or to global and bundled names that the project lookup reaches first. Report it as a finding.
- Alternatives: Treat it like today's unreadable pack directory, which fails every by-name lookup in the scope because that pack might hold the name.
- Rationale: With only .shared/schemas unreadable, the pack's workflow folders and YAML can still be listed and read. Discovery keeps the failure inside that pack, and the Web UI must resolve names the same way.
- What breaks if wrong: A fix would isolate the error more than the design intended, and a lookup could skip a broken pack's workflow whose declared name differs from its folder and file stem.

## DECIDE-5: Audit: which discovery errors single-file `workflow types` must report

- Step: Check implementation (inspection-only audit).
- Question: Does "that workflow fails pack discovery" include failures found after pack loading, such as include expansion or named-script validation? Single-file types still generates output for those.
- Requirement: shared-output-schemas, "Types for a single file whose pack fails to load". Design, "Callers without pack context today" (output-types.ts selectFile).
- Decision: It means pack-level load errors. Not reported as a finding.
- Alternatives: Run full discovery, including expansion, before generating types for one file.
- Rationale: The scenario title and the design name pack loading. Types are generated from authored, unexpanded definitions, and this change did not alter that.
- What breaks if wrong: `archon workflow types` succeeds on a file that full discovery rejects for a composition error.

## DECIDE-6: Audit fixes for CHECK-21: associate pack resource errors with their workflow targets

- Step: Resolve the server and single-file type generation findings.
- Question: How should a failed pack context participate in workflow lookup, and how should type generation identify a failed file?
- Requirement: Schema-folder read failures apply to that pack's workflows. Saves report the invalid pack declaration. Single-file types show the target file's own error.
- Decision: Match a pack resource error by the authored workflow name, with filename and folder fallback when the name is unavailable. Preserve the route's 500 status for a matched unreadable schema directory and return a 400 with the declaration error for saves to a pack with invalid settings. Single-file type generation loads the exact folder and filename through the existing pack loader.
- Alternatives: Fail the complete lookup on a pack resource error, or change discovery's public error filenames to encode folder identity.
- Rationale: A broken resource has pack-local ownership, and a type target already supplies its folder. Exact selection preserves existing discovery identifiers and the route's error channels.
- What breaks if wrong: A failed pack could block a healthy workflow, a save could validate with the wrong context, or types could report a sibling's error.
- Saved evidence: evidence/audit-targeted.log, CHECK-21 route and output-types tests.

## DECIDE-7: Before-PR REVIEW-1 contextual validation for existing workflow files

- Step: Resolve the builder validation finding.
- Question: How can the builder validate a draft against its pack while keeping the approved unpackaged validation of pasted YAML?
- Requirement: An existing packaged workflow uses the same named schema for validation and save. A definition submitted without a file cannot name a pack schema.
- Decision: Let POST validation optionally identify an existing file by name and write scope. Reuse save's lookup and pass the resolved pack context into the parser. Let the contextual server check decide whether a named loop output has an acceptable completion field.
- Alternatives: Include schema contents in the client request, or defer the entire validation step to PUT.
- Rationale: File-based lookup uses the server-owned resources and keeps the builder's pre-save issue panel. Calls with no file still follow the unpackaged path.
- What breaks if wrong: Choosing the wrong scope can resolve a home workflow's schema from a project pack, or report that a valid schema requires packaging.
- Saved evidence: evidence/REVIEW-1-targeted.log, packaged file reads and saves, home-pack rename, and named-schema loop validation cases.

## DECIDE-8: Before-PR REVIEW-1 rename packaged workflows in their original file

- Step: Resolve the builder rename finding.
- Question: Should a packaged rename move its folder or keep the file and change the declared workflow name?
- Requirement: A packaged workflow remains associated with its pack and resolves the same resources on edit.
- Decision: Keep the original packaged file path and write the new declared name after checking for a destination conflict. The builder skips its follow-up delete when the server reports an in-place rename. Flat workflows still use the create-then-delete path.
- Alternatives: Move the entire workflow folder or create a new flat workflow and remove the old folder.
- Rationale: Keeping the file path preserves workflow-local files and pack entrypoints that refer to the file. Discovery resolves valid packaged files by their declared name.
- What breaks if wrong: A consumer expecting the folder name to follow the declared name would still see the old path. Moving or deleting the folder can invalidate entrypoint paths or lose workflow-local resources.
- Saved evidence: evidence/REVIEW-1-targeted.log, validates and renames a home pack workflow in its original folder.

## DECIDE-9: Before-PR REVIEW-2 keep Rename available for read-only bundled workflows

- Step: Resolve the bundled rename regression.
- Question: Should Rename on a read-only workflow continue to copy it under a new name, or should the builder remove the action?
- Requirement: Preserve the existing project-copy behavior and the pack-aware rename of editable workflows.
- Decision: Keep Rename available and validate the copy as a new definition. Save it in the project scope without passing an original file to PUT or issuing a DELETE.
- Alternatives: Hide Rename for read-only workflows and add a separate Copy action, or make the server fall back to creating a project file when the rename source is absent.
- Rationale: Copying preserves the existing entry point and the read-only source. Editable workflows still send the original name, so a missing original cannot silently turn into a copy.
- What breaks if wrong: A bundled definition that depends on a named pack schema still cannot be copied into a flat project file. Using a project file's pack context for the copy would incorrectly suggest that the flat destination can resolve that schema.
- Saved evidence: evidence/REVIEW-2-targeted.log, builder rename cases for bundled and project sources and the home-pack rename route case.

## DECIDE-10: Acceptance round 0 — Codagent pack smoke fixture failure

- **Question:** Why does the copied factory pack's `commit-definition/fixtures/already-committed.stubs.yaml` reach `repair-commit-definition` without a stub during the full pack fixture smoke?
- **Requirement:** Acceptance envelope smoke check of a scratch copy of the agent-workflows Codagent pack; the new composition probe itself uses shared schema and command resources.
- **Reading tested:** The retained full-pack output reports `Missing reachable stub for node 'repair-commit-definition'` for the `already-committed` fixture. The fixture declares `exec-code: true`, expects only `commit-definition` and `check-clean-before-implementation`, and does not stub the repair node. The scratch copy was initialized with an empty baseline commit; the fixture runner reports the script executed locally. No captured script output or failure detail establishes why the commit check took the repair branch.
- **Alternatives:** Treat the failure as a product regression; attribute it to the scratch repository setup; leave its cause unconfirmed.
- **Rationale:** The feature's new `fixture-caller` passes independently, while this failure is in the pack's unrelated commit-definition fixture. Available evidence does not prove either a product regression or a setup cause.
- **What breaks if wrong:** A real regression affecting script fixture execution could be dismissed as test setup; alternatively, a scratch-only git-state mismatch could be misreported as a feature defect.
- **Evidence:** `acceptance-commands/round-0/factory-pack-smoke.txt`.
- **Failure excerpt:** `Missing reachable stub for node 'repair-commit-definition'`.
- **Provenance:** `ARCHON_HOME=<scratch>/home bun <worktree>/packages/cli/src/cli.ts workflow test <scratch>/factory-project/.archon/workflows/codagent --cwd <scratch>/factory-project --json`; provider not invoked for this fixture.

## DECIDE-11: Acceptance fix for ACCEPT-1 — seed the scratch caller's HEAD

- Step: Triage the empty-baseline Codagent acceptance failure.
- Question: Can the already-committed fixture pass with the scratch caller initialized to an empty commit?
- Requirement: The fixture expects the change at `tests/data/changes/valid-change` to be tracked in the caller's HEAD. Exec-code fixtures run in a detached checkout of that HEAD through `fixture-runner.ts`'s `withExecWorkspace`.
- Decision: Repair the acceptance setup by supplying the canonical change data in `acceptance-setup/codagent-valid-change.tar`, exported from the agent-workflows revision `ae291a9`. Record the committed seed prerequisite in `acceptance-retest-reason.txt`.
- Alternatives: Stub the repair node, change the engine's HEAD isolation, or keep the scratch caller's baseline empty.
- Rationale: Direct execution of the supplied commit script against a detached empty HEAD returned `ok:false` with a missing git pathspec, which is the workflow's repair condition. The same script against a detached HEAD containing the committed seed returned `ok:true` with `greet-by-name is already committed`. The clean-worktree script then passed. A file left untracked in the caller would still be missing from its detached checkout.
- What breaks if wrong: If the acceptance harness selects a different caller repository or HEAD, the exec-code checkout still lacks the seed and the repair node still becomes reachable. The independent smoke remains unconfirmed until acceptance runs with the repaired setup.
- Saved evidence: `evidence/ACCEPT-1-scratch-seed-reproduction.log` contains both direct script reproductions.


## DECIDE-12: Acceptance round 1 — Retest of ACCEPT-1

- **Step:** Recheck the `already-committed` fixture with the seed committed in the caller HEAD.
- **Question:** Does the previously failing fixture pass when the scratch caller contains the expected tracked change data?
- **Requirement:** The fixture expects the committed change to be visible to the isolated exec-code checkout.
- **Reading tested:** The canonical result `codagent/commit-definition/fixtures/already-committed.stubs.yaml` reports `expect: completed`, `outcome: completed`, `pass: true`, no `nodeFailures`, and no `missingStubs`; the report totals 237 passed and 0 failed.
- **Alternatives:** Keep ACCEPT-1 unresolved; close it for the seeded setup; infer that the whole pack count is 79-equivalent.
- **Rationale:** The specific fixture now passes. The total includes three copied workflow layouts, so only the selected fixture's pass is treated as decisive.
- **What breaks if wrong:** Closing the finding without checking the exact fixture would leave the repair-branch failure unaddressed; treating the duplicated full-run count as unique coverage would overstate the retest.
- **Evidence:** `acceptance-commands/round-1/factory-pack-smoke-seeded.txt`.

## DECIDE-13: Report the resolved packaged command in output-reference errors

- Step: Fix the PR package test failure in `loader/dag-references.test.ts`.
- Question: Which path should discovery show when it reads a packaged command successfully and finds an invalid output reference in its body?
- Requirement: Packaged command resolution prefers the workflow-local file, falls back to the shared file, and reports both search paths when neither exists.
- Decision: Retain the resolved path alongside the command text for reference validation. Show the selected file's pack-relative diagnostic path, prefixed by the pack key, for both disk and embedded resources. Keep the original lookup behavior and the two-path diagnostic for a missing command.
- Alternatives: Expect both paths in the existing test, or always show the workflow-local path.
- Rationale: The command scan already knows exactly which file supplied the invalid reference. Only that file can be edited to correct the reference.
- What breaks if wrong: A pack author could edit an unused shared file when the local command shadows it, or look for a nonexistent local file when the bad reference is in the shared fallback.
- Saved evidence: `evidence/fix-pr-reproduction.log` reproduces the CI assertion. `evidence/fix-pr-targeted.log` records the resolved-file cases and the command fallback and diagnostic regressions.

## DECIDE-14: Operator review: Web UI builder support is out of scope

- Step: Operator review of round 1.
- Question: Should this pull request carry the Web UI builder's support for workflows that use the new features (DECIDE-7, DECIDE-8, DECIDE-9)?
- Requirement: Keep the pull request small and low risk. Make no unnecessary rename or editor changes; at most the minimum needed so the editor does not break.
- Decision: Remove all server and Web UI changes and the server-only `@archon/workflows` package exports. The builder's routes keep parsing with no pack context. Full builder support is out of scope and a future enhancement.
- Alternatives: Keep pack-aware reads only, so the builder opens such workflows but cannot save them. That still needs the read-path changes and a guard against the builder writing a resolved schema back inline.
- Rationale: Only the builder loads a single workflow through these routes. Workflows that use none of the new features behave in the builder exactly as on `dev`. A workflow that names a shared schema fails to open there with the packaged-workflow error, so the builder never saves it and cannot rewrite its references. Discovery, run views and run launches do not use these routes.
- What breaks if wrong: An operator who edits packaged workflows in the builder cannot open one that names a shared schema until builder support lands.
- Saved evidence: The server and Web UI files are identical to `dev`, apart from the regenerated API types, which add only the new `session` input field.

## DECIDE-15: An unreadable shipped schema follows the install-integrity rule

- Step: Operator review of round 1 (orange finding on shipped schemas).
- Question: Should an unreadable schema in a pack bundled with Archon fail only its workflows, instead of stopping startup?
- Requirement: shared-output-schemas, "An unreadable schema folder or file fails clearly".
- Decision: No code change. A source install reads every shipped pack file at startup (`defaults/bundled-data.ts`), and on `dev` any unreadable shipped file already stops startup with an error naming it. Schemas follow the same rule. The spec now says the per-workflow rule applies to project and home packs, and states the rule for shipped packs.
- Alternatives: Make the bundle inventory report per-file read outcomes for schemas only. That would make schemas the one exception to the install-integrity rule and change inventory code the build and capture share.
- Rationale: A shipped pack is part of the install. A binary embeds it, so it cannot become unreadable there. A damaged source install should fail loudly and name the file, as it does today.
- What breaks if wrong: A damaged source install with an unreadable shipped schema fails to start instead of failing only that pack's workflows. No shipped pack uses shared schemas today.
- Saved evidence: Reproduced from source with `archon workflow list`. An unreadable `.shared/schemas/probe.yaml` in the shipped `sdlc` pack exits 1 with `EACCES` naming the file. An unreadable `.shared/probe.md` exits the same way on this branch and on `dev`.
