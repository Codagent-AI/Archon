# version-output Specification

## Purpose
Defines what `archon version` prints, so a person, or a script that installs or checks Archon, can tell the Codagent fork from stock Archon and a binary from a source build, and can read the version.

## Requirements

### Requirement: The text output names the distribution
`archon version` SHALL print the version and SHALL print a `  Distribution: codagent` line, indented like the other detail lines, directly after the `  Build:` line.

#### Scenario: A fork binary
- **WHEN** a fork binary at `0.18.0+codagent.1` runs `archon version`
- **THEN** the output begins `Archon CLI v0.18.0+codagent.1` and has the lines `  Build: binary` and `  Distribution: codagent`, in that order

### Requirement: The JSON output has fixed fields
`archon version --json` SHALL print one JSON object on standard output and nothing else, with no log lines. The object SHALL hold `version` (string), `distribution` (`codagent`), `build` (`binary` or `source`), `platform`, `arch`, and `commit` (the short commit SHA, a string) when the commit is known. These field names SHALL NOT change.

#### Scenario: A binary
- **WHEN** a fork binary runs `archon version --json`
- **THEN** the output is a JSON object with `"distribution": "codagent"` and `"build": "binary"`

#### Scenario: A source build
- **WHEN** Archon runs from source and the person runs `archon version --json`
- **THEN** `build` is `source` and `version` is the `package.json` version

#### Scenario: No commit known
- **WHEN** no commit is known
- **THEN** the object has no `commit` field

### Requirement: The aliases behave the same
The version flags `--version`, `-V` and `-version` SHALL accept `--json` and print the same output as `archon version` with the same arguments. A bare `-v`, alone, SHALL print the same as `archon version`, as today.

#### Scenario: An alias with JSON
- **WHEN** a person runs `archon --version --json` or `archon -V --json`
- **THEN** the output is the same as `archon version --json`

### Requirement: Version output works from any directory
The version output SHALL NOT need a git repository or a database, as today.

#### Scenario: Outside a repository
- **WHEN** `archon version --json` runs from a directory that is not a git repository
- **THEN** it prints the object and exits with 0
