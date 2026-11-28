## Coverage Strategy

Specifications remain the source of unit-test requirements. This plan records only additional
integration and end-to-end obligations, the acceptance testing envelope, and exceptional human-only
obligations.

Every obligation below uses engine-owned fixtures: temp packs written by the test itself, never a
bundled or Codagent pack workflow (`AGENTS.md`, Tests and validation). Temp trees are removed with
`removeTempTree` or `trackTempRoots` from `@archon/paths/test-utils`. Tests run through
`bun run test <path>` and `bun run check:changed`, never `bun test` from the repository root. Paths
are under `packages/workflows/src/` unless stated otherwise.

## Integration Tests

### INTEG-1: A composed workflow flattens to its hand-inlined twin
- Covers: block-session-inputs (what a caller may pass; resolved source validated; behaves as if
  inlined; workflows without session inputs unchanged).
- Boundary: real filesystem discovery (`discoverWorkflows`), then pack loading, `parseWorkflow`,
  include expansion and flattened validation, working together.
- Setup: a temp pack on disk with:
  - a caller workflow that has a session-producing node `audit`;
  - block `outer`, declaring session input `implementor`, which includes block `inner` with
    `implementor: $INPUTS.implementor`;
  - block `inner`, whose node resumes `$INPUTS.implementor`;
  - a second include passed an include id, and a third passed an include whose block has no
    `returns:`;
  - a block included inside a `loop_group` body and passed an enclosing ancestor;
  - a block in a `loop_group` body passed a node of that same body;
  - a block in a `loop_group` body that passes its session input through to a block in a nested
    `loop_group` body, one and two loops deep;
  - a block whose own `loop_group` body resumes its session input.

  The same pack holds a hand-inlined twin of the caller, plus an existing-style composed workflow
  with no session inputs.
- Action: discover the pack.
- Assertions:
  - The caller and its twin have identical flattened `context.resume` values, `depends_on` edges and
    node ids (apart from the namespace prefix).
  - The workflow without session inputs flattens exactly as it did before the change. Compare
    against a stored expected graph.
  - No session-input name appears in any node's composed inputs.
- Execution: a new `include-expander.session-inputs.test.ts`, or a discovery test beside
  `workflow-discovery.test.ts`. Part of `bun run check:changed`.

### INTEG-2: A resumed block session behaves as the hand-inlined resume at run time
- Covers: block-session-inputs (behaves as if inlined, including two blocks in sequence,
  pass-through, the loop-body shapes of INTEG-1, and run resume).
- Boundary: the DAG executor's named-session selection (`dag/nodes/agent/dispatch.ts`
  `selectNamedSession`) and the provider call options (`agent.ts` `sessionQueryOptions`), running on
  a graph produced by real expansion.
- Setup: the INTEG-1 caller and twin, run with the agent sessions harness
  (`dag/nodes/agent/__tests__/sessions-*.ts`: `mockSendQueryDag`, `mockProviderRegistry`,
  `withProviderCapabilities`).
- Action: run both workflows to completion. Then run the caller again, interrupt it after a block's
  resuming node completes, and resume it.
- Assertions:
  - Both runs make the same ordered provider calls, with the same session options (resume session and
    `forkSession`) for each corresponding node, including both blocks in sequence and every loop
    iteration.
  - The resumed run's later resuming nodes get the session values an uninterrupted run gets.
  - The assertions compare the twins and never name which turns a node sees, so the test passes on
    upstream, which forks the source's own session, and on the fork, which continues the chain.
- Execution: a new sessions registration file beside `sessions-named-forks.ts`, driven from the
  agent sessions test entry.

### INTEG-3: A workflow with a session input is refused at every start path
- Covers: block-session-inputs (runs only when included).
- Boundary: the start paths wired to the two input gates:
  - CLI `workflow run` admission (`packages/cli/src/commands/workflow-run-admission.ts`);
  - CLI dry run (`packages/cli/src/commands/workflow-dry-run.ts`);
  - the fixture runner (`fixture-runner.ts`);
  - trigger binding (`packages/core/src/workflows/binding-workflow.ts`);
  - dispatch gates (`packages/core/src/orchestrator/dispatch/gates.ts`);
  - the chat tool (`packages/core/src/orchestrator/chat-tools.ts` `invoke_workflow`);
  - a direct engine submission (`in-process-engine.ts` `submit`, reaching `run-dispatch.ts`
    `refuseInvalidDispatch`);
  - `workflow:` child spawn (`child-runs.ts`, `resolveCallerInputs`).
- Setup: a temp pack with block `review-cycle` declaring session input `implementor`, a second block
  whose session input no node uses, a fixture file that targets `review-cycle`, and a parent whose
  `workflow:` node names it. Each path uses its
  existing test harness, with a store that records node starts.
- Action: start `review-cycle` through each path.
- Assertions:
  - Each path refuses on its own channel, with a message that names `implementor` and says the
    workflow must be included: the CLI paths and the trigger binding's `resolveBindingInputs` throw
    `WorkflowInputContractError`, and `startedWorkflowInputProblems` returns the message; child runs,
    dispatch gates, the chat tool and the fixture runner return a refusal result; the direct engine
    submission is refused for both blocks.
  - The fixture runner fails the `review-cycle` fixture with that message both when the run names
    `review-cycle` and when it names no workflow. A pack copy without that fixture reports the
    existing "No fixtures found" error when `review-cycle` is named.
  - No node starts, and no provider is called.
  - `archon validate workflows` on the same pack reports no error for the session input.
- Execution: one case per path, added to that path's existing test file in `@archon/workflows`,
  `@archon/cli` or `@archon/core`. The direct submission case goes beside the in-process engine's
  tests.

### INTEG-4: The session-provider check runs on the flattened graph
- Covers: block-session-inputs (session providers checked on the flattened graph, including a
  same-file resume of an include).
- Boundary: discovery and expansion with a real `ProviderRegistry` (`registerBuiltinProviders`), plus
  a registered provider without `sessionFork`.
- Setup: temp packs where the session source and the block's resuming node declare different
  providers; where the source's provider lacks `sessionFork`; and where a same-file
  `context.resume: audit` names an include whose returned node uses another provider.
- Action: discover each pack.
- Assertions: each including workflow fails to load with an error naming the resuming node, the
  source and the providers. An identical pack with matching providers loads.
- Execution: beside `loader/session-resume.test.ts`, using its `withRegistry` and
  `registerNoResumeProvider` helpers.

### INTEG-5: Named schemas behave the same in every loading path
- Covers: shared-output-schemas (naming a schema; behaves exactly like inline; invalid names;
  unused broken file warns; requires a pack; every loading path agrees).
- Boundary: pack discovery, `archon validate workflows`, and `archon workflow types`
  (`output-types.ts`), on both a pack target and a single workflow file inside a pack, reading real
  files from `.shared/schemas/`.
- Setup:
  - a temp pack whose blocks name `implementor-result` and `check`, plus an inline twin of each;
  - variants with a missing file, a file holding a list, a file with only `.yml`, a name containing
    a path, an unused invalid file, an unreadable `.shared/schemas/` folder and an unreadable named
    file (`chmod 000`, skipped on Windows);
  - a legacy (non-pack) workflow that names a schema;
  - for `archon workflow types`, a single file under the discovery root whose workflow fails
    discovery, and a single file outside the root inside an unambiguous pack.
- Action: discover, validate, and generate types for each. Save the named-schema workflow through the
  server's workflow file route (`packages/server/src/routes/workflow-files.ts`).
- Assertions:
  - The named and inline workflows have equal `output_format` mappings.
  - They get the same strict field-reference errors for an unknown field.
  - Their generated types are identical.
  - Each invalid variant fails to load with an error naming the expected path or file.
  - The unreadable folder fails every workflow of the pack with an error naming the folder and its
    cause.
  - The unused invalid file fails no workflow, and each workflow of the pack carries one warning
    naming it.
  - The legacy workflow fails with the packaged-workflow error.
  - `archon workflow types` reports the discovery error for the failing file, and resolves the schema
    for the file outside the root.
  - The server save accepts the named schema, exactly as discovery does.
- Execution: `loader.test.ts`, `output-types.test.ts` (`writePackWorkflow`), a discovery test, and
  the server's workflow-files route tests.

### INTEG-6: Bundled packs resolve shared schemas and commands identically from source and binary
- Covers: shared-output-schemas (every loading path agrees, binary scenario) and
  shared-block-commands (every way of resolving agrees, binary scenario).
- Boundary: the bundle inventory (`defaults/bundle-inventory.ts`), bundled discovery
  (`workflow-discovery/scopes.ts`), binary-mode resolution, bundled capture
  (`workflow-source/bundled-scope.ts`), and bundled signatures (`telemetry-shape.ts`).
- Setup: a fake bundle (`test-fake-bundle.ts` `writeFakeBundle`) whose pack has
  `.shared/schemas/check.yaml` and `.shared/commands/repair-push.md`, and a block that names both.
  Binary mode uses the isolated `mock.module('./defaults/bundled-defaults', …)` pattern from
  `load-command-prompt-bundled.test.ts`, extended with `BUNDLED_SCRIPT_PACKS`.
- Action: collect bundle sources; load the pack from source and in binary mode; capture both; compute
  bundled signatures; validate it.
- Assertions:
  - The inventory includes both shared files.
  - Source and binary loads give equal `output_format` and prompt text.
  - Source and binary captures are byte-identical (`bundle-conformance.test.ts`).
  - Signature computation succeeds with the shared command.
  - Validation reports no missing command.
- Execution: `defaults/bundle-inventory.test.ts`, `bundle-conformance.test.ts` and
  `load-command-prompt-bundled.test.ts`. The bundled tests are `@archon-test-isolated`.

### INTEG-7: A resumed run reads the captured schema and command
- Covers: shared-output-schemas and shared-block-commands (a file changes during a run).
- Boundary: run source capture (`workflow-source/capture.ts`) and resume re-discovery from the
  capture (`run-source.ts`).
- Setup: a temp project pack with a block naming `.shared/schemas/check.yaml` and running shared
  command `repair-push`, a mock provider, and a gate node that pauses the run.
- Action: start the run until it pauses, edit both shared files on disk, then resume the run.
- Assertions:
  - After the resume, the node's structured-output schema and prompt equal the originals, not the
    edits.
  - Deleting the block's own captured command file before the resume, with a shared command of the
    same name present, makes the resume fail the capture's integrity check
    (`WorkflowSourceIntegrityError`), as today. The shared command is not used.
  - At the `dag/node-source.ts` boundary, with the own file listed in the run's verified files and
    absent from disk, loading the command raises `RunSourceUnreadableError`, the existing recoverable
    release rather than a node failure. The shared command is not used.
- Execution: beside the existing run-resume and workflow-source capture tests (`run-resume.test.ts`,
  `workflow-source.test.ts`).

### INTEG-8: Discovery, run-time loading and the validator resolve packaged commands alike
- Covers: shared-block-commands (falls back to shared commands; fails clearly; every way of resolving
  agrees; legacy lookup unchanged).
- Boundary: `workflow-discovery/command-scan.ts`, `load-command-prompt.ts` and
  `validator/commands.ts`, through the shared resolver, against real files.
- Setup: temp packs covering:
  - only the shared command;
  - both the own command and the shared command;
  - a `loop.command` resolved from `.shared/commands/`;
  - an empty own command alongside a non-empty shared one;
  - an unreadable own command (`chmod 000`, skipped on Windows);
  - neither file;
  - a legacy workflow using a repository command.
- Action: for each, include the block from a caller, resolve the command through discovery, load
  its prompt at run time, and validate the pack.
- Assertions:
  - All three sites agree on the resolved file.
  - The own file wins with no warning.
  - Empty and unreadable own files are errors, and the shared file is not used.
  - The not-found error names both paths. It is raised where a missing command is raised today: at
    load for an included `command:`; in validation and at turn start for a top-level `command:` and a
    `loop.command:`.
  - The legacy workflow resolves as before.
- Execution: `workflow-discovery-command-scan.test.ts`, `load-command-prompt.test.ts`, and a validator
  case, using temp packs in the style of `script-discovery-shared.test.ts`.

## End-to-End Tests

### E2E-1: A composed pack passes `archon workflow test`, and its session-input block is refused alone
- Covers: the operator journey across all three capabilities: a caller and blocks using a session
  input, a named schema and a shared command, tested through the public fixture command.
- Surface: the `archon workflow test` CLI command, called in-process (no subprocess).
- Setup: a temp project with a pack holding:
  - a caller workflow;
  - block `review-cycle`, declaring session input `implementor`, naming a shared schema, and using
    shared command `repair-push`;
  - `.shared/schemas/` and `.shared/commands/` files;
  - a fixture file for the caller that stubs its AI nodes and pins the expected node order;
  - a fixture file that targets `review-cycle` itself.

  Scratch `ARCHON_HOME`.
- Journey: run `archon workflow test` on the caller, then on `review-cycle` alone, then with no
  workflow named.
- Assertions:
  - The caller's fixture passes, with the expected node ids and order.
  - Running `review-cycle` alone is refused before any node runs, with an error naming
    `implementor`.
  - The run with no workflow named passes the caller's fixture and fails the `review-cycle` fixture
    with the same error.
- Execution: beside the existing `workflow test` command tests in `@archon/cli`. Part of
  `bun run check:changed`.

## Acceptance Testing Envelope

- Environments and sandboxes:
  - Paul's Mac.
  - A scratch `ARCHON_HOME` and scratch temp projects created by the pass.
  - The implementation branch, based on the fork's `dev`, and its PR's CI.
  - No compiled binary on the Mac (`CONTRIBUTING.md`). Prove bundle parity locally with the isolated
    binary-mode and bundle-conformance tests. Take compiled-binary evidence from CI's `serve-binary`
    job, on Linux and Windows, on the implementation PR. If that job did not run or did not pass,
    report the gap.
  - A scratch copy of the agent-workflows Codagent pack (`factory-workflows/archon`). Rewrite one
    review cycle in it as a session-input block that names shared schemas and shared commands, then
    run the pack's dry-run fixtures with `archon workflow test`. Fixtures pinned to the old node ids
    may be renamed to `<includeId>__<node>` in the scratch copy only. This is a smoke check. The
    full refactored pack is verified separately, by the pack's maintainer, against the
    implementation branch.
- Credentials and secrets: the existing Claude Code login on the Mac, used through the Claude Agent
  SDK provider. No other credentials are needed.
- Authorized effects:
  - Up to $2 of live agent spend in total, on the cheapest Claude model. Use it for a few short real
    runs of a tiny composed workflow and its hand-inlined twin: a caller AI node, then a block whose
    node continues the caller's session through a session input. Confirm the block's turn sees the
    same conversation as the twin's.
  - Stop before exceeding the cap.
  - Delete the scratch `ARCHON_HOME`, scratch projects and the scratch pack copy afterwards.
- Off limits:
  - Paul's running `archon serve` (port 3090) and its database.
  - The real `~/.archon` home, workspaces and runs.
  - The real agent-workflows checkout: read only.
  - Any configured live database DSN.
  - Pushing, committing to `main` or `dev`, and opening or commenting on GitHub issues or PRs.
  - Any run on a provider other than Claude.
  - Compiling a binary locally (`bun build --compile`, `scripts/build-binaries.sh`).
- Permitted substitutes:
  - If the live run cannot start (for example the login is unavailable), use the mock-provider
    sessions harness and report that a real provider session remained unproven.
- Known risk areas:
  - Multi-level composition has failed before at run time while each level worked alone (see
    `include/output-refs.ts` on boundaries renamed two levels out). Probe deep pass-through and
    blocks inside `loop_group` bodies.
  - Source and binary bundles have drifted before. Probe shared files in both.
  - Windows path joining was recently fixed for artifact pages. Watch the new `.shared/` path joins.
  - Named resume behaves differently in the fork and upstream. A block must match its inline twin
    in either, so compare twins rather than expecting particular turns.
  - Accepted limitations:
    - a flattened provider pair unknown until run time is caught only by the run-time guard;
    - errors after flattening name the namespaced node rather than the session-input name;
    - a block's own command silently shadows a shared one.

## Human-Only Testing

None.

## Coverage Map

| Requirement or journey | INTEG | E2E | HUMAN |
| --- | --- | --- | --- |
| block-session-inputs: What a caller may pass for a session input | INTEG-1 | E2E-1 | — |
| block-session-inputs: The resolved session source is validated at load | INTEG-1 | — | — |
| block-session-inputs: Session providers are checked on the flattened graph | INTEG-4 | — | — |
| block-session-inputs: A resumed session behaves as if the block were inlined | INTEG-1, INTEG-2 | — | — |
| block-session-inputs: A workflow with a session input runs only when included | INTEG-3 | E2E-1 | — |
| block-session-inputs: Workflows without session inputs are unchanged | INTEG-1 | — | — |
| shared-output-schemas: Naming a shared output schema | INTEG-5 | E2E-1 | — |
| shared-output-schemas: A named schema behaves exactly like the same schema inline | INTEG-5 | — | — |
| shared-output-schemas: Invalid schema names fail at load | INTEG-5 | — | — |
| shared-output-schemas: An unused broken schema file is a warning | INTEG-5 | — | — |
| shared-output-schemas: An unreadable schema folder or file fails clearly | INTEG-5 | — | — |
| shared-output-schemas: Named schemas require a pack | INTEG-5 | — | — |
| shared-output-schemas: Every way of loading a workflow resolves names the same way | INTEG-5, INTEG-6, INTEG-7 | — | — |
| shared-block-commands: A packaged workflow's command falls back to the pack's shared commands | INTEG-8 | E2E-1 | — |
| shared-block-commands: A command that cannot be resolved fails clearly | INTEG-8 | — | — |
| shared-block-commands: Every way of resolving a command agrees | INTEG-6, INTEG-7, INTEG-8 | — | — |
| shared-block-commands: Workflows outside a pack keep their command lookup | INTEG-8 | — | — |
