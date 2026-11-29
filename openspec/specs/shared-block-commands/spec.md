# shared-block-commands Specification

## Purpose
Let the workflows of a pack share command prompts from the pack's `.shared/commands/` folder, so a
prompt that several blocks use is written once.

## Requirements

### Requirement: A packaged workflow's command falls back to the pack's shared commands
In a packaged workflow, a node's `command:` and a loop's `loop.command:` SHALL resolve to the
workflow's own `commands/<name>.md` when that file exists, and otherwise to
`<pack>/.shared/commands/<name>.md`. The workflow's own file SHALL win, with no warning, so two
workflows of a pack can still use one name for different prompts. Lookup in `.shared/commands/` SHALL
be flat, as in a workflow's own `commands/` folder.

#### Scenario: Only the shared command exists
- **WHEN** a block's node has `command: repair-push`, the block has no `commands/repair-push.md`, and
  the pack has `.shared/commands/repair-push.md`
- **THEN** the node runs the shared command's prompt

#### Scenario: The block has its own command of the same name
- **WHEN** a block has `commands/repair-push.md` and the pack also has
  `.shared/commands/repair-push.md`
- **THEN** the block's node runs the block's own prompt, and no warning is reported

#### Scenario: A loop command
- **WHEN** a block's loop has `loop.command: acceptance-test` and only the pack's
  `.shared/commands/acceptance-test.md` exists
- **THEN** each loop iteration runs the shared command's prompt

### Requirement: A command that cannot be resolved fails clearly
When neither the workflow's own `commands/<name>.md` nor `<pack>/.shared/commands/<name>.md` exists,
the error SHALL name the command and both locations. It SHALL be raised where a missing command is
raised today: at load for an included node's `command:`; for a top-level node's `command:` and for
any `loop.command:`, in `archon validate workflows` and when the node or loop turn starts. An empty
or unreadable own file SHALL be an error at those same points, with no fallback.

#### Scenario: An included command exists in neither place
- **WHEN** an included block's node has `command: repair-push` and neither location has
  `repair-push.md`
- **THEN** the including workflow fails to load with an error naming `repair-push`, the block's
  `commands/repair-push.md` and the pack's `.shared/commands/repair-push.md`

#### Scenario: A loop command exists in neither place
- **WHEN** a block's loop has `loop.command: acceptance-test` and neither location has the file
- **THEN** `archon validate workflows` reports an error naming both locations, and the loop fails
  before its turn starts, as a missing loop command does today

#### Scenario: The block's own command is empty
- **WHEN** a block's `commands/repair-push.md` is empty and the pack has a non-empty
  `.shared/commands/repair-push.md`
- **THEN** the workflow fails with an error saying the block's `repair-push.md` is empty

#### Scenario: The block's own command cannot be read
- **WHEN** a block's `commands/repair-push.md` exists but cannot be read
- **THEN** the workflow fails with an error naming that file, and the shared command is not used

### Requirement: Every way of resolving a command agrees
Workflow discovery, `archon validate workflows`, run-time prompt loading, include expansion, and
bundled packs in both source and binary builds SHALL resolve a packaged command to the same file. A
run SHALL use the command files as they were when the run's source was captured.

#### Scenario: Validation accepts a shared command
- **WHEN** an operator runs `archon validate workflows` on a pack whose block uses a command that
  exists only in `.shared/commands/`
- **THEN** validation reports no missing-command error for it

#### Scenario: A bundled pack in the binary build
- **WHEN** a bundled pack's block uses a shared command and runs from the compiled binary
- **THEN** the node runs the same prompt as when it runs from source

#### Scenario: A captured command is deleted before a resume
- **WHEN** the run's captured copy of the block's `commands/repair-push.md` is deleted, the pack also
  has `.shared/commands/repair-push.md`, and the run is resumed
- **THEN** the resume is refused because the captured source changed, as it is today, and the shared
  command is not used

#### Scenario: A captured command disappears during a run
- **WHEN** the block's captured `commands/repair-push.md` disappears after the run's source was
  verified, and the pack also has `.shared/commands/repair-push.md`
- **THEN** the run reports its source unreadable, as it does today for a lost captured file, and the
  shared command is not used

#### Scenario: A shared command changes during a run
- **WHEN** a run starts, `.shared/commands/repair-push.md` is then edited, and the run is resumed
- **THEN** the resumed run uses the command as it was when the run started

### Requirement: Workflows outside a pack keep their command lookup
A workflow that is not part of a pack SHALL keep its current command lookup: the repository's
commands, then the user's home commands, then bundled commands. A pack's `.shared/commands/` SHALL
NOT be consulted for it.

#### Scenario: A legacy workflow's command
- **WHEN** a workflow file outside any pack has `command: repair-push`
- **THEN** it resolves through the repository, home and bundled command locations as before
