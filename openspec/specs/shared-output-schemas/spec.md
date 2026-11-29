# shared-output-schemas Specification

## Purpose
Let the workflows of a pack name an output schema kept in the pack's `.shared/schemas/` folder, so a
schema that several nodes use is written once and behaves exactly as if written inline.

## Requirements

### Requirement: Naming a shared output schema
In a packaged workflow, a node's `output_format` SHALL accept a schema name in place of a mapping.
The name SHALL resolve to the mapping in `<pack>/.shared/schemas/<name>.yaml`. An inline mapping,
including one written through a YAML anchor, SHALL keep working as it does today.

#### Scenario: A node names a shared schema
- **WHEN** a packaged workflow's node has `output_format: implementor-result` and
  `<pack>/.shared/schemas/implementor-result.yaml` holds a schema mapping
- **THEN** the workflow loads and the node's output format is that mapping

#### Scenario: Inline and anchored schemas are unchanged
- **WHEN** a workflow uses inline `output_format` mappings and YAML anchors as it did before this
  change
- **THEN** it loads and runs exactly as before

### Requirement: A named schema behaves exactly like the same schema inline
A node whose `output_format` names a shared schema SHALL behave exactly as the same node with that
schema written inline. That SHALL hold for structured-output validation, provider strict-mode
handling (including Codex strict mode), strict checks of `$node.output.<field>` references, dry runs,
and the types that `archon workflow types` generates. Each node SHALL get its own copy of the loaded
schema, so nothing that applies to one node changes another node's schema.

#### Scenario: Field references are checked against the named schema
- **WHEN** a downstream node reads `$implementor-checklist.output.no_such_field`, and
  `implementor-checklist` names a shared schema that has no `no_such_field` property
- **THEN** the workflow fails to load with the same error the inline schema would give

#### Scenario: Generated types match the inline schema
- **WHEN** an operator runs `archon workflow types` on a workflow whose nodes name shared schemas
- **THEN** the generated types are the same as for the workflow with those schemas written inline

#### Scenario: Several nodes name one schema
- **WHEN** seven nodes across four blocks name `implementor-result`
- **THEN** each node's output format equals the file's mapping, and each node's structured output is
  validated against it independently

### Requirement: Invalid schema names fail at load
A schema name with no `<pack>/.shared/schemas/<name>.yaml` file SHALL be a load error that names the
expected path. A file that is not valid YAML, or that does not hold a mapping, SHALL be a load error
that names the file. A name that is not a valid resource name, such as one containing a path
separator, SHALL be a load error. Only `.yaml` files SHALL be read; a `.yml` or `.json` file of that
name SHALL NOT satisfy the name.

#### Scenario: The schema file is missing
- **WHEN** a node names `output_format: review-output` and the pack has no
  `.shared/schemas/review-output.yaml`
- **THEN** the workflow fails to load with an error naming `.shared/schemas/review-output.yaml`

#### Scenario: The schema file is not a mapping
- **WHEN** `.shared/schemas/check.yaml` holds a list or invalid YAML
- **THEN** every workflow naming `check` fails to load with an error naming that file

#### Scenario: The name contains a path
- **WHEN** a node names `output_format: ../other/check`
- **THEN** the workflow fails to load with an error saying the schema name is invalid

#### Scenario: Only a .yml file exists
- **WHEN** a node names `check` and the pack has `.shared/schemas/check.yml` but no `check.yaml`
- **THEN** the workflow fails to load with the missing-file error naming `check.yaml`

### Requirement: An unused broken schema file is a warning
A schema file in `.shared/schemas/` that is invalid, but that no workflow names, SHALL NOT fail any
workflow. When the pack is discovered, each of its workflows SHALL carry a load warning that names
the file, as it carries warnings about the pack's `.pack/pack.yaml`. Loading a single workflow file,
as `archon workflow types` on one file does, SHALL NOT report it.

#### Scenario: A broken schema file that no workflow names
- **WHEN** `.shared/schemas/old.yaml` is invalid YAML and no workflow names `old`
- **THEN** the pack's workflows load, and each carries a warning naming that file

### Requirement: An unreadable schema folder or file fails clearly
When a pack's `.shared/schemas/` folder exists but cannot be read, every workflow of the pack SHALL
fail to load with a read error that names the folder and its cause. When one schema file cannot be
read, a workflow that names it SHALL fail to load with an error that names the file and its cause.
A pack with no `.shared/schemas/` folder SHALL load as it does today. These rules apply to project
and home packs.

#### Scenario: The schema folder cannot be read
- **WHEN** a pack's `.shared/schemas/` folder exists but reading it fails with a permission error
- **THEN** each of the pack's workflows fails to load with an error naming the folder and the cause

#### Scenario: A named schema file cannot be read
- **WHEN** a node names `check` and `.shared/schemas/check.yaml` cannot be read
- **THEN** the workflow fails to load with an error naming that file and the cause

### Requirement: An unreadable shipped schema stops a source install
A pack bundled with Archon is part of the install. In a source install, an unreadable shipped
schema folder or file SHALL stop Archon from starting with an error naming it, as any other
unreadable shipped file does.

#### Scenario: A shipped schema file cannot be read
- **WHEN** a schema file in a pack bundled with Archon cannot be read in a source install
- **THEN** Archon fails to start with an error naming that file, as it does for any other unreadable
  shipped file

### Requirement: Named schemas require a pack
A workflow that is not part of a pack SHALL NOT resolve a schema name. Naming one SHALL be a load
error saying that named schemas need a packaged workflow.

#### Scenario: A legacy workflow names a schema
- **WHEN** a workflow file outside any pack has `output_format: check`
- **THEN** the workflow fails to load with an error saying named schemas need a packaged workflow

### Requirement: Every way of loading a workflow resolves names the same way
A named schema SHALL resolve identically wherever a packaged workflow is loaded: pack discovery,
bundled packs in both source and binary builds, `archon validate workflows`, and
`archon workflow types` given a single workflow file inside a pack. A run SHALL use the schema files
as they were when the run's source was captured, including when the run is resumed after the files
change.

#### Scenario: A bundled pack in the binary build
- **WHEN** a bundled pack's workflow names a shared schema and runs from the compiled binary
- **THEN** it loads with the same schema as when it runs from source

#### Scenario: Types for a single file
- **WHEN** an operator runs `archon workflow types` on one workflow file inside a pack, and the file
  names a shared schema
- **THEN** the schema resolves from that pack's `.shared/schemas/`

#### Scenario: Types for a single file whose pack fails to load
- **WHEN** an operator runs `archon workflow types` on one workflow file inside a pack, and that
  workflow fails pack discovery
- **THEN** the command reports the discovery error for that workflow

#### Scenario: A schema file changes during a run
- **WHEN** a run starts, `.shared/schemas/check.yaml` is then edited, and the run is resumed
- **THEN** the resumed run uses the schema as it was when the run started

### Requirement: The Web UI builder does not resolve schema names yet
The Web UI's workflow builder SHALL keep parsing a workflow with no pack context. A workflow that
names a shared schema SHALL fail to open there with the packaged-workflow error, so the builder never
rewrites it. Workflows that name no shared schema SHALL behave in the builder as before.

#### Scenario: The Web UI builder opens a workflow that names a schema
- **WHEN** an operator opens a packaged workflow that names a shared schema in the Web UI's workflow
  builder
- **THEN** the builder reports the packaged-workflow error and does not open the workflow for editing
