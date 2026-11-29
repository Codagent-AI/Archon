## Context

This change adds three composition tools to Archon's workflow language so a large workflow can be
split into readable `include:` blocks: session inputs, named shared schemas, and a shared-commands
fallback. The specifications are `specs/block-session-inputs`, `specs/shared-output-schemas` and
`specs/shared-block-commands`. The motivating consumer is the Codagent pack's `implement-change`
workflow in the agent-workflows repository. That refactor is out of scope here.

All paths below are under `packages/workflows/src/` unless stated otherwise. Line numbers are as of
the fork's `dev` at 50384a797 and are a guide, not a contract. The change is built on the fork's
`dev`. It must not depend on anything that exists only in the fork, so it can later be contributed to
upstream Archon (`coleam00/Archon`) unchanged. That contribution is separate work.

Current state that shapes the design:

- **Include expansion is load-time and inside-out.** `include-expander.ts` `expandOne`
  (~line 205) collapses a workflow's scope onto its nodes (`collapseWorkflowScope`), expands its
  node list, and fully expands each child before inlining it (`include/inline.ts` `inlineInclude`,
  ~line 168). It then re-validates the flattened graph (~line 228: `validateDagStructure`,
  `validateLoopGroupProseCompletion`, `validateTypedOutputOrder`). Every workflow in a scope is also
  expanded as a root, so a block is validated both alone and inside each caller.
- **Inlining a child node** (`include/inline.ts` ~line 394) runs `rewriteNodeOutputRefs` first, then
  `applyInputsMacro`. The rename maps only the child's own top-level ids
  (`inline.ts:337`, `id => childTopLevelIds.has(id) ? prefix + id : id`). Any other string,
  including `$INPUTS.x` and a caller's id, passes through unchanged.
- **`context.resume`** is renamed by a dedicated branch (`include/output-refs.ts:146-148`) that also
  recurses into `loop_group` bodies. The template walker (`template-walker.ts` `SLOT_SPEC`) does not
  list `context.resume`, so `applyInputsMacro` never substitutes into it.
- **A resume naming an include id** is rebound to that include's primary sink (its `returns:` node,
  else its first sink) by `bindIncludeRefs` (`include-expander.ts` ~502-527). That runs on every
  expanded node after inlining, so it also applies to a value substituted into `context.resume`.
- **Resume validation** is `loader/dag-structure.ts` `checkResumeAncestry` (~line 250). It looks a
  source up in `nodesById` or `eligibleResumeSources` and fails with "references unknown node"
  otherwise. `DagContext` (~line 38) carries `enclosingNodes`, `includeAliases`,
  `eligibleResumeSources`, `loopBodyIds` and `commandContents`, but nothing about inputs.
  `checkLoopGroupBody` (~line 451) rebuilds the context for bodies.
- **`parseWorkflow`** (`loader.ts:151`) is synchronous. It parses YAML, then `parseDagNodes`
  (`loader/node-parse.ts:160`) runs `dagNodeSchema.safeParse` per node, then `nodeGraphError`
  (`loader.ts:121`) runs `validateDagStructure` and `validateNodeOutputFormats`. Only after that does
  `parseWorkflowFields` parse `inputs:` (`loader.ts:313`). Its last parameter is
  `pack?: WorkflowPack`, which deliberately holds no path (`schemas/pack-settings.ts:116`).
- **The session-provider check** `sessionResumeProviderError` (`loader/provider-checks.ts:73`) runs
  only per file inside `parseWorkflowFields` (`loader.ts:279`). Neither `expandScope`
  (`workflow-discovery/expand-scope.ts`) nor `expandWorkflowIncludes` has a `ProviderRegistry`.
  After `collapseWorkflowScope`, a node's `provider` is the author's value (its own or its
  workflow's) or undefined. The check reports a mismatch only when both providers are known, and a
  provider without `sessionFork` when either is known. Run-time guards in
  `dag/nodes/agent/dispatch.ts` `selectNamedSession` (~658) refuse the rest.
- **Input specs** are `schemas/workflow.ts` `workflowInputSpecSchema` (non-strict, so an unknown
  `session` key is stripped today). `loader/workflow-fields.ts` `validInputSpecs` (~236-297)
  warns and drops malformed specs, but hard-rejects contradictions through `resultOfContradiction`.
- **Every top-level run start** reaches `utils/workflow-requirements.ts` `resolveInvocationInputs`
  (~line 150): CLI run and dry run, the chat tool (`core/src/orchestrator/chat-tools.ts`
  `invoke_workflow`), dispatch gates, trigger bindings, and the fixture runner
  (`fixture-runner.ts:677`). A `workflow:` child spawn goes through `workflow-inputs.ts`
  `resolveCallerInputs` (~line 127) instead. Each surface reports a refusal on its own channel: the
  CLI throws, while child runs, dispatch gates, the chat tool and the fixture runner return a result.
  The fixture runner reports "No fixtures found" when a named workflow has no fixture. A host can
  also submit a workflow straight to the engine (`in-process-engine.ts` `submit`), which reaches
  `run-dispatch.ts` `refuseInvalidDispatch` (~219) and `resolveRunStartInputs`, but neither gate.
- **Input reads from code.** `exec-input-validation.ts` `validateExecInputTargets` (~143) checks a
  bash or script node's `INPUTS_<NAME>` and script input reads against `declaredInputs` (~154), which
  holds every declared input.
- **Packaged commands** are resolved three times, each building `<workflowDir>/commands/<name>.md`:
  `workflow-discovery/command-scan.ts` `resolvePackagedCommand` (~72-97),
  `load-command-prompt.ts` `loadPackagedCommand` / `readPackagedCommandFile` (~88-160), and
  `validator/commands.ts` `resolvePackagedCommand` (~113-139). They already disagree:
  command-scan does not check for an empty file, the validator only `stat`s and throws on non-ENOENT,
  and the validator's not-found hint prints `Create .archon/commands/<qualified ref>.md`.
  `include/command-prompts.ts` only reads the map command-scan builds. It compiles an included
  node's `command:` and `loop.command:` bodies at expansion (`compileBlockCommand`, ~124). A missing
  included `command:` fails at load. A missing top-level `command:` and a missing `loop.command:`
  fail in the validator and when the node or loop turn starts, which keeps a paused loop
  recoverable.
- **Captured command files.** `dag/node-source.ts` (~60-90) passes the run's verified captured files
  to `loadCommandPrompt`. A verified file that reads ENOENT is a lost capture, raised as
  `RunSourceUnreadableError`, not a missing command.
- **Shared scripts** fall back through registration precedence, not a lookup:
  `script-discovery.ts` `discoverPackScripts` (~294-329) registers `.shared/scripts/` entries under
  each workflow's qualified reference, then lets the workflow's own scripts overwrite them.
- **Bundled packs.** `defaults/bundle-inventory.ts` `isSharedFile` (~118) embeds runtime scripts,
  `.md` files, and the two metrics files from `.shared/`. It drops `.yaml`. Embedded files land in
  `BUNDLED_SCRIPT_PACKS[pack].files[<pack-relative path>]`. Commands are embedded per workflow in
  `BUNDLED_COMMANDS[<qualified ref>]`. `workflow-source/bundled-scope.ts` writes both back into a
  captured tree. `scripts/build-binaries.sh` runs `scripts/generate-bundled-defaults.ts` to inline
  them for the binary.
- **Run source capture** copies whole pack directories, `.shared/` included
  (`workflow-source/tree.ts`, `capture.ts`, `source-pack.ts`). A resumed run re-discovers from the
  capture (`run-source.ts:229`), so it reads captured `.shared/` files.
- **Server parse paths.** `server/src/routes/workflow-files.ts` (~49, 92, 235, 245) and
  `routes/api.workflows.ts` PUT (~439) call `parseWorkflow` with no pack context.
  `POST /api/workflows/validate` (~564) parses pasted YAML that belongs to no file. These paths
  serve only the Web UI's workflow builder, and this change leaves them as they are (see Non-Goals).

## Goals / Non-Goals

**Goals:**
- Implement the three specifications with no change to the run-time executor: the flattened graph
  a composed workflow produces is the graph a hand-inlined file would produce.
- Give each new behavior one owner: one place that resolves session inputs, one that resolves schema
  names, one packaged-command resolver.
- Close the drift found on these paths: the three command resolvers, the bundled parse paths that
  lack pack context, and the per-file-only provider check.
- Depend on nothing fork-only. A block's resumed session is whatever the engine gives the same resume
  written inline, so the change does not depend on how named resume continues a session.

**Non-Goals:**
- Session continuation, ancestry recording or run resume changes. They already read a flattened
  `context.resume` as a plain node id.
- Session inputs across `include:` + `fan_out:`, beyond refusing them.
- A per-block `schemas/` folder, `.json` or `.yml` schema files, `$ref`, or legacy (non-packaged)
  workflow support for named schemas or shared commands.
- Changing how named resume continues a session. Upstream forks the source's own session; the
  fork continues the chain its dependencies left (upstream issues #6470 and #6471). This change
  reuses whichever behavior the engine has.
- Web UI workflow builder support for the new features. The builder's server routes keep parsing
  with no pack context, so the builder cannot open a workflow that names a shared schema; it
  reports that named schemas need a packaged workflow. Workflows that use none of the new features
  behave in the builder exactly as before, and nothing in the builder rewrites a shared reference.
  Opening, saving and renaming such workflows in the builder is a future enhancement. The CLI,
  discovery, the run views and run launches are unaffected; only the builder loads a single file.
  The console's workflow list also still offers a block with a session input as launchable; its
  launch is refused with the include-only error. Leaving such blocks out of that list is part of the
  same future enhancement. The chat orchestrator's workflow list already leaves them out.
- Refactoring the Codagent pack.
- Contributing the change upstream. That follows separately.

## Approach

### 1. Session inputs

**Declaration.** Add `session: z.boolean().optional()` to `workflowInputSpecSchema`. `true` marks a
session input; `false` or absent is an ordinary input. In `validInputSpecs`, add a
`sessionInputContradiction(name, spec)` beside `resultOfContradiction` and return its message the
same way, so a contradiction is a hard load error. It rejects `session: true` with `default`,
`required: false`, `result_of` or `at`. A session spec counts as required wherever required-ness is
read (`resolveDeclaredInputs` in `workflow-inputs.ts`), so a missing session input gets the existing
missing-required error. Add a helper `sessionInputNames(inputs)` in `workflow-inputs.ts` that every
site below uses.

**Parse inputs once, before the graph checks.** In `parseWorkflow`, parse `inputs:` (through
`validInputSpecs`) before `nodeGraphError`, and pass the parsed inputs on to `parseWorkflowFields`
instead of parsing them there. The graph checks and the field checks then read one parsed result,
with no second read of the raw YAML.

**Block validation alone.** Add `sessionInputs?: ReadonlySet<string>` to `DagContext` and `DagScope`
(`loader/dag-structure.ts`, `loader/dag-references.ts`). In `checkResumeAncestry`, when
`parseWholeInputsRef(sourceId)` returns a name:
- the name is in `sessionInputs`: return null, because the source lies outside the block;
- otherwise: return `Node '<id>' context.resume names input '<name>', which is not a session input`.

Forward the field in `checkLoopGroupBody`. Supply it from all three validation sites:
- `parseWorkflow`: from the inputs parsed before `nodeGraphError`;
- `include/inline.ts:179` (`validateDagStructure(child.nodes)`): from `child.inputs`;
- `include-expander.ts` `expandOne`'s flattened validation: from `collapsed.inputs`. A block expanded
  as its own root keeps `$INPUTS.<name>` in `context.resume`. That is valid because the run gate
  below refuses to run it.

**A session input is never read as a value.** Three checks cover every place a value can be read:
- *Workflow-file slots, at parse time.* In `parseWorkflow`, once inputs are parsed, walk every node's
  template slots (`mapNodeTemplateSlots` and `mapNodeTemplateValueSlots`, including `loop_group`
  bodies). The walker skips include directives (`template-walker.ts` `walkLoopGroupBodies`) and
  visits only top-level `with.<key>` values, so also check every include directive's `when:`, at top
  level and in `loop_group` bodies, and walk every `with:` value recursively, as
  `includePassingPackDir` (`loader.ts:476`) does. Fail if any of these mentions
  `$INPUTS.<session name>`. `context.resume` is not a template slot, so it is unaffected. An include
  directive's `with:` values for the child's inputs are checked at expansion.
- *Command bodies, at expansion.* A command file is read only once the block is included, and
  `materializeBlockCommandPrompts` turns a `command:` into an inline prompt before `applyInputsMacro`
  runs, so the command's name is gone by then. Check in `include/command-prompts.ts`
  `compileBlockCommand` instead, where the name is still known, for both `command:` and
  `loop.command:`. When the body mentions `$INPUTS.<name>` and `name` is one of the block's session
  inputs, throw an `IncludeExpansionError` naming the node, the command and the input. Also pass the
  block's session names to `applyInputsMacro` and leave them out of its substitution arguments, so a
  session name is never substituted as text.
- *Reads from code, at load.* In `exec-input-validation.ts`, `validateTargetEnvironmentReads`
  receives the session names. It refuses an `INPUTS_<NAME>` or script input read of a session input
  before it consults the configured environment, with a message saying the input is a session input
  and cannot be read. `validateExecInputTargets` removes session names from `declaredInputs` after it
  merges the pack settings, so a pack setting of the same name cannot make the read valid.

**Substitution.** In `include/inputs-macro.ts` `applyInputsMacro`, add `substituteResume` beside
`substituteBoundaries`. It also recurses into `loop_group` bodies, and must run after the rename, as
the existing order already guarantees. For a node whose `context.resume` is a whole
`$INPUTS.<name>`:
- `name` not supplied: add it to `missing`, which gives the existing missing-input error.
- Otherwise set `context.resume` to the supplied value, which the boundary check below has already
  vetted.

A plain id is then judged by the flattened validation. An include id is rebound by
`bindIncludeRefs` to its `returns:` node, or its first sink when it declares none, as for a same-file
resume. A whole `$INPUTS.<outer>` is substituted again when the enclosing block is inlined one level
further out. There, the outer block's rename namespaces a caller id that belongs to it, as
`include-expander.test.ts:57-71` already relies on.

**Boundary checks.** These need the includer's scope and both blocks' input specs, so they run in
`inlineInclude`, before the child is inlined. Pass the includer's session names and its authored scope
into `inlineInclude`. The authored scope is the same everywhere: every node and include id the author
wrote in the include's own node list and in each enclosing list, before any child is inlined. It
holds no generated `<include>__<node>` id. Whether a scoped id is actually upstream of the resuming
node is left to the flattened `checkResumeAncestry`, which gives the existing "not an upstream
dependency" errors, inside `loop_group` bodies too. For every session input of the child that `with:`
supplies, whether or not the child reads it:
- the value must be a string;
- a whole `$INPUTS.<outer>`: `outer` must be one of the includer's session inputs;
- any other value containing `$`, or a binding directive: throw, saying a session input takes a node
  id, an include id or a session input;
- a plain id: it must be in the authored scope. Otherwise throw, naming the include and the id. This
  refuses generated ids such as `audit__internal`.

For every other child input:
- a whole `$INPUTS.<outer>` where `outer` is a session input: throw, naming both inputs;
- any other value that mentions `$INPUTS.<session name>`: throw.

**No environment export.** In `include/inline.ts` `composedMeta` (~419-431), leave session names out
of `inputs` and `forwarded`. That keeps them out of `INPUTS_<NAME>` (`dag/references.ts`
`inputEnvVars`), the dry-run simulator, and the composed-binding checks.

**Runtime-width refusal.** In `include-expander.ts` `expandComposeFanOut`, right after
`expandTarget` (~line 388) and before the load-time instantiation, throw an `IncludeExpansionError`
when `sessionInputNames(child.inputs)` is non-empty. The error names the fan-out node, the block and
the input. A session input that would be passed out through a fan-out block requires that block to
declare one, so this single check covers nesting. A nested include inside the fan-out block, bound
to a node of that block, is an ordinary in-block resume after the block's own expansion.

**Provider check on the flattened graph.** Add a required `providers: ProviderRegistry` parameter to
`expandWorkflowIncludes`, and thread it from its callers:
- `expandScope`, from `DiscoveryContext.providers`;
- `telemetry-shape.ts`, which already holds a registry;
- the test helpers in `test-utils.ts`.

In `expandOne`, after the flattened structure checks, run
`sessionResumeProviderError(expanded.nodes, undefined, providers)`. The workflow-level provider is
`undefined` because `collapseWorkflowScope` has already stamped it onto the nodes. The function keeps
its rule: a mismatch when both providers are known, a provider without `sessionFork` when either is
known, and nothing otherwise, which leaves that pair to `selectNamedSession` at run time. Its error
names the resuming node, the source and the providers. On the flattened graph it sees session-input
sources and the returned node of a same-file resume of an include id.

**Include-only gate.** Add `includeOnlyRefusal(workflow)` in `workflow-inputs.ts`. It returns an
error message when the workflow declares a session input. Call it at the top of
`resolveInvocationInputs`, which covers every top-level start, the chat tool, the dry run, the
fixture runner and trigger bindings, and at the top of `resolveCallerInputs`, which covers
`workflow:` child spawns. Throw the existing `WorkflowInputContractError`, so each surface reports it
on its existing channel without change. The message names the session input and says the workflow
must be included by another workflow. Also call it in `run-dispatch.ts` `refuseInvalidDispatch`, so a
workflow submitted straight to the engine is refused before any node runs, including one whose
session input no node uses.

The fixture runner applies the gate per fixture. A fixture that targets a session-input workflow
fails with that error, in a run that names the workflow and in a run that names none. A named
session-input workflow with no fixture keeps the existing "No fixtures found" error.

### 2. Named shared schemas

**Loading.** Add `pack-schemas.ts` with:
- `PACK_SHARED_SCHEMAS_PATH = \`${PACK_SHARED_DIRECTORY}/schemas\`` (in `packaged-workflow.ts`, next
  to `PACK_SHARED_SCRIPTS_PATH`).
- `type PackSchemaCatalog = ReadonlyMap<string, PackSchemaEntry>`, where
  `PackSchemaEntry = { schema: Record<string, unknown> } | { error: string }`.
- `parsePackSchemas(files: Iterable<[relativePath: string, text: string]>, label)`. It is
  synchronous and owns all parsing. Only `<name>.yaml` files directly in `.shared/schemas/` count,
  where `name` passes `isValidWorkflowFolderSegment`. Text that is invalid YAML (report line and
  column with the loader's existing YAML-error locator, exported for reuse) or that is not a mapping
  becomes `{ error }` naming the file.
- `loadPackSchemas(packPath, label)`. It is async and reads the directory. A missing directory
  (ENOENT) gives an empty catalog. Any other directory read failure is returned as a pack-level
  `read_error` that keeps its cause; `loadPackWorkflows` then fails every workflow of the pack with
  it, naming the folder. A single file that cannot be read becomes that file's `{ error }` entry,
  naming the file and the cause.

Every pack source feeds `parsePackSchemas`:
- pack discovery: `workflow-discovery/load-dir.ts` `loadPackWorkflows` calls `loadPackSchemas` once
  per pack, beside `loadPackDeclaration`;
- binary bundled packs: the `BUNDLED_SCRIPT_PACKS[pack].files` entries under `.shared/schemas/`;
- live bundled packs: `collectInstalledBundleSources` pack-file entries;
- captured bundled runs: these load through `loadPackWorkflows` from the capture, so they need no
  extra code.

A pack bundled with Archon is part of the install, so the unreadable-folder and unreadable-file
rules above apply to project and home packs. In a source install, Archon reads every shipped pack
file when it starts (`defaults/bundled-data.ts`). An unreadable shipped schema stops startup with an
error naming the file, as any other unreadable shipped file already does. A binary embeds its files,
so they cannot become unreadable.

Whether a broken entry is unused is known only after every workflow of the pack has been parsed.
`resolveNamedSchemas` reports the names it resolved. `loadPackWorkflows` and the two bundled loaders
(`loadEmbeddedWorkflows`, `loadLiveBundle`) then add a warning for each broken entry no workflow
named, in a pass after the pack's workflows are parsed. It goes on each workflow's `parseWarnings`,
the way `loadPackWorkflows` adds `.pack/pack.yaml` declaration warnings (`load-dir.ts:299`). A
single-file parse cannot see its sibling workflows and reports no such warning.

**Parse context.** Replace `parseWorkflow`'s `pack?: WorkflowPack` parameter with
`pack?: PackParseContext`, where `PackParseContext = { pack: WorkflowPack; schemas:
PackSchemaCatalog }`. `WorkflowPack` stays path-free and gains no field, and the catalog never
reaches a run record. Inside `parseWorkflow`, after YAML parsing and before `parseDagNodes`, call
`resolveNamedSchemas(rawNodes, context)`. For every node, including `loop_group` body nodes, whose
`output_format` is a string, it does the following:
- context absent: error `Node '<id>': output_format names schema '<name>', but named schemas need a
  packaged workflow`;
- name invalid: error naming the name;
- entry missing: error naming `.shared/schemas/<name>.yaml`;
- entry with an error: that error;
- otherwise: set `output_format` to `structuredClone(entry.schema)`.

Each node gets its own clone. Today nothing mutates a schema in place (`completed-asks.ts`
shallow-copies), but a clone keeps that from becoming a cross-node hazard. Because names are
replaced before `dagNodeSchema` runs, `output_format` stays `z.record` and its TypeScript type is
unchanged. Every downstream reader sees a mapping: `validateNodeOutputFormats`, the strict field
checks in `loader/dag-references.ts`, `parseReturns`, structured-output validation,
`dag/provider-resolution.ts` (which feeds Codex strict normalization), dry runs, and
`output-types.ts`.

**Callers without pack context today.**
- Export the bundled parse helper from `workflow-discovery/scopes.ts` (`parseBundledWorkflow`),
  building its `PackParseContext` from the embedded or live files. Use it in `telemetry-shape.ts:125`
  and `validator/workflow-targets.ts:24`, which today call `parseWorkflow` with no pack even though
  `BUNDLED_WORKFLOW_OWNERS[key]` names it.
- The server's workflow builder routes are out of scope (see Non-Goals) and stay unchanged.
- In `output-types.ts` `selectFile`, a file under the discovery root that discovery did not return
  failed to load there. Load its containing pack directly (`selectPack` on that folder) and report
  that file's own error, rather than matching discovery errors by file name, which two packs can
  share. For a file outside the root, treat
  the parent of its workflow folder as its pack only when that folder is unambiguously a pack: it
  holds `.pack/pack.yaml` or `.shared/`, it is a source pack, or it carries an `archon-plugin.json`
  marker. Then parse only that file with the pack's `PackParseContext`. Otherwise parse it bare, and a
  named schema fails with the packaged-workflow error.

**Bundling.** Change `isSharedFile` to take the pack-relative path and also accept
`.shared/schemas/*.yaml`. `bundled-scope.ts` already writes every `BUNDLED_SCRIPT_PACKS` file back
into a capture, so binary and source captures stay byte-identical, as `bundle-conformance.test.ts`
asserts.

### 3. Shared block commands

**One resolver.** Add `PACK_SHARED_COMMANDS_PATH` next to `PACK_SHARED_SCRIPTS_PATH`, and
`packaged-command.ts`:

```ts
type PackagedCommandFile =
  | { kind: 'found'; path: string; content: string; shared: boolean }
  | { kind: 'empty'; path: string }
  | { kind: 'unreadable'; path: string; cause: NodeJS.ErrnoException }
  | { kind: 'not_found'; tried: readonly [own: string, shared: string] };

async function resolvePackagedCommandFile(
  roots: WorkflowSourceRoots,
  packaged: PackagedResourceReference,
  verifiedFiles?: ReadonlySet<string>
): Promise<PackagedCommandFile | null>; // null: the pack is not available in these roots
```

Lookup order, with the pack folder from `packDirectory(roots, pack)`:
1. Read `<workflowDir>/commands/<name>.md`. Content: return it (`empty` when whitespace only).
2. ENOENT on a path in `verifiedFiles`: return `unreadable` with that original error. The file is a
   lost capture, so `node-source.ts` raises `RunSourceUnreadableError` as it does today, and the
   shared command is never used in its place.
3. Other ENOENT: read `<packDir>/.shared/commands/<name>.md` and classify it the same way.
4. Any other error at either step: `unreadable`, keeping the cause.
5. Neither file: `not_found` with both paths.

Lookup is flat. In a live binary build, the resolver calls a synchronous helper,
`bundledPackagedCommand(packaged): PackagedCommandFile`, with the same rules: an own
`BUNDLED_COMMANDS[<qualified ref>]` entry wins, and is `empty` when whitespace only; only an absent own
entry falls back to `BUNDLED_SCRIPT_PACKS[pack].files['.shared/commands/<name>.md']`. Both lookups use
`Object.hasOwn`.
Keep each site's existing gates (`loadDefaultCommands`, `bundlesPackagedResources`, `roots.kind`) in
its caller, unchanged.

**Callers adapt the one result:**
- `command-scan.ts`: `found` → content. `empty` and `not_found` become structured entries carrying the
  path or the two tried paths, so `compileBlockCommand` reports an included `command:` at load with
  both locations. `unreadable` → the path-bearing error object. `IncludeCommandContent`
  (`compiled-command.ts`) becomes a tagged union, and `isIncludeCommandReadError` checks the tag
  rather than "any object", so `compileBlockCommand`, `materializeCommandAgent` and compose fan-out's
  `assertFanOutCommandsReadable` tell the cases apart.
- `load-command-prompt.ts`: map to its `LoadCommandResult` reasons (`empty_file`,
  `permission_denied` or `read_error`, `not_found`). The not-found message names both paths. It
  passes the run's `verifiedFiles`.
- `validator/commands.ts`: `found` → the path. Everything else becomes a validation issue. The
  not-found hint names both real locations, replacing `Create .archon/commands/<qualified ref>.md`.
  The validator uses the resolver's content rather than reading the file again, so it also reports an
  empty or unreadable own file.

Where a missing command is reported does not move. An included `command:` fails at load. A top-level
`command:` and a `loop.command:` are reported by the validator and fail when the node or loop turn
starts, which keeps a paused loop recoverable.

`loader/dag-references.ts` `commandFileLabel` describes a packaged command as
`<pack>/<workflow>/commands/<name>.md or <pack>/.shared/commands/<name>.md`.
`telemetry-shape.ts` builds its command map synchronously instead of
`new Map(Object.entries(BUNDLED_COMMANDS))`. A shared command has no `BUNDLED_COMMANDS` key, so it
collects the command names the parsed workflows use (`collectFileBackedCommandNames` over
`rawByName`) and looks each up with `bundledPackagedCommand`. A bundled block that uses a shared
command then computes the same signature.

**Bundling.** `.shared/**/*.md` is already embedded as pack files and written back into captures.
Only the resolver's binary branch is new.

## Decisions

- **Resolve everything at load, nowhere else.** This keeps the constitution's composition lever:
  bodies, references and resources resolve before execution. Only one run-time component changes:
  the input gate, which only refuses. Alternative rejected: resolving session inputs at dispatch.
  That would add a run-time concept and lose load-time errors.
- **Substitute session inputs in `applyInputsMacro`, not in the rename.** The rename must leave
  caller values parent-scoped. The macro already runs after it, already tracks `missing`, and
  already recurses into boundaries. Adding `context.resume` to the template walker instead would
  make it a text surface and expose it to splicing rules that do not fit a graph reference.
- **A dedicated `sessionInputs` field on the DAG context, not a looser resume check.** The block's
  own validation stays exact. Only declared session inputs are external, and an undeclared
  `$INPUTS.x` gets a precise error.
- **Provider registry as a required expander parameter.** An optional parameter would let a caller
  silently skip the check, which `AGENTS.md` forbids. The three callers already hold a registry.
- **Refuse include-only workflows at the two input gates, with the existing error type.** All start
  paths already pass `resolveInvocationInputs` or `resolveCallerInputs`, and each already turns a
  `WorkflowInputContractError` into its own refusal: a thrown CLI error, or a result from child runs,
  dispatch gates, the chat tool and the fixture runner.
- **Vet every session-input value at the include boundary, against the authored scope.** Checking
  only the values a block reads would let a wrong value pass until a later edit uses it. Judging
  against the flattened graph would accept generated ids such as `audit__internal`, which tie the
  caller to the block's internals.
- **Define a block's resume as the inline resume.** The change then depends on no particular named
  session behavior, so the same implementation is correct in the fork, which continues the chain,
  and upstream, which forks the source's own session.
- **Resolve schema names inside `parseWorkflow` with a separate parse context.** That gives every
  caller the same behavior and keeps `output_format`'s type. `WorkflowPack` stays path-free, and the
  catalog stays out of persisted shapes. Alternatives rejected:
  - pre-processing raw YAML in discovery, which misses direct `parseWorkflow` callers and duplicates
    the `loop_group` walk;
  - widening `output_format` to `string | record`, which leaks an unresolved state to every
    consumer.
- **One packaged-command resolver.** Three hand-synced copies that already disagree are a present
  defect (`AGENTS.md`). The shared-scripts approach, registration precedence, was not copied: it
  falls back on "file exists", while the spec needs fallback only on ENOENT, with an empty or
  unreadable own file as an error.
- **No shadowing warning.** A block's own command silently wins over a shared one, matching shared
  scripts.
- **Unused broken schema files warn.** An error would fail workflows that never name the file. Saying
  nothing would hide a broken file.

## Risks / Trade-offs

- **Provider check reach.** A flattened pair whose providers are both unset at load cannot be judged
  until run time. The run-time guard in `selectNamedSession` stays the backstop. This is the same
  coverage a single file gets today.
- **Session semantics differ between upstream and the fork.** Upstream forks the source's own
  session; the fork continues the chain. Because a block's resume is defined as the inline resume,
  both are correct, and tests compare a composed workflow with its hand-inlined twin rather than
  asserting which turns a node sees.
- **The validator now reads command files.** `archon validate workflows` may report empty own
  command files it accepted before. That is the specified behavior, and the run already fails on
  them.
- **Bundle parity.** A new `.shared/` file kind needs every bundle path to agree.
  `bundle-conformance.test.ts` and the binary-mode tests must cover schemas and shared commands.
- **Error message reach.** A session-input error raised after flattening names the namespaced node
  (`<include>__<node>`), which carries the include id but not the session-input name. Accepted as
  sufficient. Threading input provenance into composed metadata would add machinery for wording only.

## Verification

- **Engine-owned fixtures only** (`AGENTS.md`), with no pack workflow:
  - `include-expander.inputs.test.ts`, `include-expander.output-refs.test.ts`,
    `include-expander.loops.test.ts` and `include-expander.fan-out.test.ts`, using
    `include-expander.fixtures.ts` `wf`/`mapOf`, for session-input substitution, pass-through,
    loop bodies and fan-out refusal;
  - `loader/dag-structure.test.ts` and `loader/session-resume.test.ts` for parse-time acceptance and
    the flattened provider check;
  - `workflow-inputs.test.ts` and the fixture-runner and dry-run tests for the include-only gate.
- **Hand-inlined equivalence.** For a composed workflow and its hand-inlined twin, assert identical
  flattened `context.resume` values and identical session options on every provider call. Use the
  `dag/nodes/agent/__tests__/sessions-*.ts` harness (`mockSendQueryDag`, `forkSession`). The
  assertions compare the twins and never name which turns a node sees, so they hold on upstream and
  on the fork.
- **Schemas:**
  - `loader.test.ts` `output_format` cases;
  - `output-types.test.ts` for a pack target and for a single file in a pack;
  - `defaults/bundle-inventory.test.ts` and `bundle-conformance.test.ts` for embedding;
  - a run-resume test showing a captured schema survives an edit.
- **Commands:**
  - `load-command-prompt.test.ts` and `load-command-prompt-bundled.test.ts` (whose mock gains
    `BUNDLED_SCRIPT_PACKS`);
  - `workflow-discovery-command-scan.test.ts`;
  - a validator case;
  - `script-discovery-shared.test.ts`-style temp packs.
- Temp trees use `removeTempTree` or `trackTempRoots` from `@archon/paths/test-utils`. Run tests with
  `bun run test <path>` and `bun run check:changed`, and `bun run build:docs` after changing the docs
  site.
- Never compile a binary on macOS (`CONTRIBUTING.md`). Bundle parity is proved locally by the
  isolated binary-mode and bundle-conformance tests. CI's `serve-binary` job, on Linux and Windows,
  provides the compiled-binary evidence.

## Migration Plan

Additive only. There are no database, persisted-shape or wire changes. Existing workflows load and
run unchanged, with one exception: a same-file resume of an include across mismatched known
providers now fails at load instead of at dispatch.

Documentation ships with the code:
- `packages/docs-web/src/content/docs/reference/workflow-language.md` covers session inputs in the
  include and inputs sections, named `output_format` in Node Fields, and both `.shared/` folders in
  File Location;
- `.archon/workflow-language-constitution.md` gains case-law rows for the session input and the
  named `output_format`.

Keep commits to one capability each, so each capability can later be contributed upstream on its
own.

Rollback is a revert. Nothing persists a session-input or schema-name shape beyond the workflow files
that use them.

## Open Questions

None.
