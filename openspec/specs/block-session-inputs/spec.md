# block-session-inputs Specification

## Purpose
Let an included workflow block continue an agent session its caller names, so a block can run steps
in the caller's conversation without copying them inline.

## Requirements

### Requirement: Declaring a session input
A workflow SHALL be able to declare an input with `session: true`. `session: false` SHALL declare an
ordinary input. A session input SHALL always be required. Declaring `session: true` together with
`default`, `required: false`, `result_of` or `at` SHALL be a load error that names the input and the
conflicting key.

#### Scenario: A block declares a session input
- **WHEN** a block declares `inputs: { implementor: { session: true } }`
- **THEN** the block loads and `implementor` is a required input of the block

#### Scenario: A session input declares a default
- **WHEN** a block declares an input with both `session: true` and `default:`
- **THEN** the block fails to load with an error naming the input and `default`

#### Scenario: A session input is declared optional
- **WHEN** a block declares an input with both `session: true` and `required: false`
- **THEN** the block fails to load with an error naming the input and `required`

#### Scenario: session: false is an ordinary input
- **WHEN** a block declares `inputs: { mode: { session: false } }`
- **THEN** `mode` loads and behaves as an ordinary input

### Requirement: A block names a session input only as its resume source
A block SHALL be able to name one of its session inputs as `context: { resume: $INPUTS.<name> }` on
a node that accepts `context.resume`. The block's own validation, including `archon validate
workflows`, SHALL accept that reference as a source outside the block rather than an unknown node.
Naming a non-session input in `context.resume` SHALL be a load error.

#### Scenario: A block resumes its session input
- **WHEN** a block declares session input `implementor` and node `fix-review-findings` has
  `context: { resume: $INPUTS.implementor }`
- **THEN** the block passes validation on its own, with no unknown-node error

#### Scenario: A non-session input is used as a resume source
- **WHEN** a block node has `context: { resume: $INPUTS.mode }` and `mode` is not a session input
- **THEN** the block fails to load with an error saying `mode` is not a session input

### Requirement: An unused session input is warned about
A block that declares a session input no node resumes, and that no include passes on to another
session input, SHALL load with a warning naming that input. The input stays required.

#### Scenario: No node resumes the session input
- **WHEN** a block declares session input `implementor` and no node or include names
  `$INPUTS.implementor`
- **THEN** the block loads with a warning that `implementor` is never resumed

### Requirement: A session input is never read as a value
A session input SHALL NOT be readable as a value anywhere. Naming it in a prompt, a `when:`
(including an `include:` line's), a binding, any value inside a `with:`, a command file's body, a
`loop.command` body, or a bash or script body SHALL be a load error. Reading it through an
`INPUTS_<NAME>` environment variable or a script's input lookup SHALL be a load error, even when an
environment variable or a pack setting has the same name.

#### Scenario: A session input is read in a prompt
- **WHEN** a block node's prompt contains `$INPUTS.implementor` and `implementor` is a session input
- **THEN** the block fails to load with an error saying a session input may be named only in
  `context.resume`

#### Scenario: A session input is read in a command file
- **WHEN** a block node runs a command whose file contains `$INPUTS.implementor`, and `implementor` is
  a session input
- **THEN** the including workflow fails to load with an error naming the command and `implementor`

#### Scenario: A session input is named in an include line's condition
- **WHEN** a block has an `include:` line with `when:` naming `$INPUTS.implementor`, and
  `implementor` is a session input
- **THEN** the block fails to load with an error saying a session input may be named only in
  `context.resume`

#### Scenario: A session input is nested inside a with value
- **WHEN** a block node's `with:` holds `items: ["$INPUTS.implementor"]`, and `implementor` is a
  session input
- **THEN** the block fails to load with the same error

#### Scenario: A script reads a session input from its environment
- **WHEN** a block's script node reads `INPUTS_IMPLEMENTOR`, and `implementor` is a session input,
  even though the configured environment also defines `INPUTS_IMPLEMENTOR`
- **THEN** the block fails to load with an error saying `implementor` is a session input and cannot
  be read

### Requirement: What a caller may pass for a session input
For a session input, a caller's `with:` SHALL accept exactly one of: the id of a node the caller
itself declares in that scope, the id of an include in that scope, or a whole `$INPUTS.<name>` naming
one of the caller's own session inputs. Inside a `loop_group` body, that scope SHALL be what a
same-file `context.resume` could name there. An include id SHALL resolve to the node its block's
`returns:` names, or to its first sink when it declares no `returns:`.

#### Scenario: The caller passes one of its nodes
- **WHEN** a workflow includes a block with `with: { implementor: session-report }` and
  `session-report` is a node in the workflow
- **THEN** the block's resuming node resumes `session-report`

#### Scenario: The caller passes an include id
- **WHEN** a workflow passes `implementor: audit`, and `audit` is an include whose block's `returns:`
  names an AI node
- **THEN** the block's resuming node resumes the node that `audit`'s block returns

#### Scenario: The caller passes an include whose block has no returns
- **WHEN** a workflow passes `implementor: audit`, and `audit`'s block declares no `returns:`
- **THEN** the block's resuming node resumes the first sink of `audit`'s block

#### Scenario: A block passes its own session input through
- **WHEN** block `acceptance` declares session input `implementor` and includes block `review-cycle`
  with `with: { implementor: $INPUTS.implementor }`
- **THEN** `review-cycle`'s resuming node resumes the source that `acceptance`'s caller passed

#### Scenario: A loop body passes a node of the same body
- **WHEN** a block included in a `loop_group` body is passed a node of that same body
- **THEN** the workflow loads, and in each iteration the block's resuming node resumes that
  iteration's run of the node

### Requirement: Other session-input values are refused
Every value a caller supplies for a session input SHALL be checked, whether or not the block uses
it. Any other value, including a `$node.output` reference, a binding directive, a name that matches
no node in the caller's scope, or a node id generated by include expansion, SHALL be a load error.
Passing a caller's session input to a nested non-session input SHALL be a load error. A session
input SHALL NOT be passed in a `workflow:` node's `with:`.

#### Scenario: The caller passes a value that is not a node
- **WHEN** a caller passes `implementor: $session-report.output`
- **THEN** the including workflow fails to load with an error saying a session input takes a node
  id, an include id or a session input

#### Scenario: The caller names a node that does not exist
- **WHEN** a caller passes `implementor: no-such-node`
- **THEN** the including workflow fails to load with an error naming the include and
  `no-such-node`

#### Scenario: The caller names a generated node id
- **WHEN** a caller passes `implementor: audit__internal`, an id that exists only after `audit` is
  expanded
- **THEN** the including workflow fails to load with an error naming the include and
  `audit__internal`

#### Scenario: A session input is passed to a non-session input
- **WHEN** a block includes another block with `with: { mode: $INPUTS.implementor }`, and
  `implementor` is a session input while `mode` is not
- **THEN** the including workflow fails to load with an error naming both inputs

#### Scenario: The caller omits a session input
- **WHEN** a workflow includes a block that declares session input `implementor` and does not pass
  it
- **THEN** the including workflow fails to load with the existing missing-required-input error

### Requirement: The resolved session source is validated at load
After include expansion, the resolved source of every session input SHALL satisfy the same graph
rules as a `context.resume` written in the same file: the source SHALL produce a session (a command,
prompt or loop node) and SHALL be upstream of the resuming node. Each violation SHALL be a load error
that names the include, the resuming block node and the resolved source.

#### Scenario: The source is not upstream of the include
- **WHEN** a caller passes `implementor: session-report` to an include that does not depend,
  directly or transitively, on `session-report`
- **THEN** the including workflow fails to load with an error saying `session-report` is not an
  upstream dependency

#### Scenario: The source does not produce a session
- **WHEN** a caller passes `implementor: setup`, and `setup` is a bash node
- **THEN** the including workflow fails to load with an error saying `setup` is not a
  session-producing node

#### Scenario: An include id returns a node that does not produce a session
- **WHEN** a caller passes `implementor: checklist`, and the block of include `checklist` returns a
  script node
- **THEN** the including workflow fails to load with an error naming `checklist` and the node it
  returns

### Requirement: Session providers are checked on the flattened graph
After include expansion, every resolved session source and its resuming node SHALL be checked for
provider agreement. When both providers are known at load, a mismatch SHALL be a load error. When
either is known, a provider without session forks SHALL be a load error. Otherwise the existing
run-time check SHALL refuse the node. A same-file `context.resume` of an include id SHALL get the same
checks. Each error SHALL name the resuming node and its provider, and the source when known.

#### Scenario: The source runs on a different provider
- **WHEN** the resolved source runs on one provider and the block's resuming node on another, and
  both are set in the workflow files
- **THEN** the including workflow fails to load with an error naming both providers

#### Scenario: A same-file resume of an include crosses providers
- **WHEN** a node in a workflow has `context: { resume: audit }`, `audit` is an include, and the node
  that `audit`'s block returns runs on a different provider from the resuming node
- **THEN** the workflow fails to load, where today it loads and fails when the node runs

#### Scenario: Neither provider is known at load
- **WHEN** neither the source nor the resuming node names a provider in any workflow file
- **THEN** the workflow loads, and a mismatch at run time is refused when the node runs, as today

### Requirement: A resumed session behaves as if the block were inlined
A block node that resumes a session input SHALL receive exactly the session the engine gives a node
with `context: { resume: <source> }` in the same position of a single hand-inlined file, on every
provider. This SHALL hold through nested pass-through, inside `loop_group` bodies, in recorded
session ancestry, and when a run is resumed.

#### Scenario: Equivalent to a hand-inlined resume
- **WHEN** a workflow includes a block whose node resumes session input `implementor`, passed as
  `implementor: audit`
- **THEN** the node resumes the same session, with the same prior turns, as a hand-inlined node with
  `context: { resume: audit }` in the same position

#### Scenario: Two blocks resume one source in sequence
- **WHEN** blocks `review` and `draft-pr` are both passed `implementor: audit`, and `draft-pr` depends
  on `review`
- **THEN** each block's resuming nodes receive the same sessions as their hand-inlined twins

#### Scenario: Pass-through two levels deep
- **WHEN** a workflow passes `implementor: audit` to `acceptance`, which passes
  `implementor: $INPUTS.implementor` to `review-cycle`
- **THEN** `review-cycle`'s resuming node receives the session its hand-inlined twin receives from
  `audit`

#### Scenario: A block inside a loop_group body
- **WHEN** a block included in a `loop_group` body is passed a session source that completes before
  the group starts
- **THEN** each iteration's resuming node receives the session its hand-inlined twin receives in that
  iteration

#### Scenario: Pass-through inside nested loop bodies
- **WHEN** a block in a `loop_group` body passes its session input through to a block in a nested
  `loop_group` body, one or two loops deep
- **THEN** each resuming node receives the session its hand-inlined twin receives

#### Scenario: A block's own loop body resumes the session input
- **WHEN** a block's own `loop_group` body has a node with `context: { resume: $INPUTS.implementor }`
- **THEN** that node receives in each iteration the session its hand-inlined twin receives

#### Scenario: A run is resumed after an interruption
- **WHEN** a run is interrupted after a block's resuming node completes, and the run is resumed
- **THEN** the block's later resuming nodes receive the same sessions as they would have without the
  interruption

### Requirement: A workflow with a session input runs only when included
A workflow that declares a session input SHALL run only as a static `include:` of another workflow.
Every standalone start SHALL be refused before any node runs: a top-level run, a `workflow:` child, a
chat-tool launch, a direct engine submission, a dry run, a trigger binding, and a fixture run. The
error SHALL name the session input and say the workflow must be included. The workflow SHALL stay
discoverable and checked by `archon validate workflows`.

#### Scenario: A top-level run of a block
- **WHEN** an operator runs `archon workflow run` on a workflow that declares session input
  `implementor`
- **THEN** the run is refused before any node runs, with an error naming `implementor` and saying
  the workflow must be included

#### Scenario: A workflow node runs the block as a child
- **WHEN** a `workflow:` node names a workflow that declares a session input
- **THEN** the child is refused before any of its nodes runs, and the error names the session input

#### Scenario: A direct engine submission
- **WHEN** a host submits the block directly to the workflow engine, including a block whose session
  input no node uses
- **THEN** the submission is refused before any node runs, and the error names the session input

#### Scenario: A dry run of the block
- **WHEN** an operator dry-runs the block
- **THEN** the dry run is refused with the same error

#### Scenario: A fixture of the block
- **WHEN** a fixture file targets the block, and `archon workflow test` runs it, with the block named
  or with no workflow named
- **THEN** that fixture fails with the same error, and the block is tested through a workflow that
  includes it

#### Scenario: A block with no fixtures is named in a fixture test
- **WHEN** an operator runs `archon workflow test` on the block, and no fixture targets it
- **THEN** the command reports the existing "No fixtures found" error

#### Scenario: Validating the block
- **WHEN** an operator runs `archon validate workflows` on a pack containing the block
- **THEN** the block's commands, scripts and schemas are checked, and its session input is not
  reported as an error

### Requirement: Session inputs do not cross a runtime-width include
An `include:` with `fan_out:` whose block declares a session input SHALL be a load error. A session
input of a block nested inside a fan-out block SHALL be a load error when it is passed out through the
fan-out block's own inputs. A nested include inside a fan-out block that passes a node of that same
fan-out block SHALL load normally.

#### Scenario: A fan-out include of a session-input block
- **WHEN** a workflow has an `include:` with `fan_out:` whose block declares a session input
- **THEN** the workflow fails to load with an error saying a session input cannot cross a fan-out
  include

#### Scenario: A session source inside the fan-out block
- **WHEN** a fan-out block includes a nested block and passes it the id of a node in the fan-out
  block itself
- **THEN** the workflow loads, and each fan-out instance's nested node resumes that instance's own
  source node

### Requirement: Workflows without session inputs are unchanged
A workflow that uses no session input SHALL load into the same flattened graph and run exactly as it
did before this change, including `context.resume` written in the same file and includes of blocks
that declare no session input. The only exception is the provider check for a same-file resume of an
include id.

#### Scenario: An existing composed workflow
- **WHEN** an existing workflow that includes blocks without session inputs is loaded
- **THEN** its flattened graph, node ids and session behavior are the same as before this change
