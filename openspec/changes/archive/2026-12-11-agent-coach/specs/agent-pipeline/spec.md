## MODIFIED Requirements

### Requirement: Agent pull requests change allowed paths only
An agent pull request SHALL change only files under `src/`, `messages/`, `tests/`, the file
`project.inlang/settings.json` and `README.md`. A pull request the gate proved came from the
agent-coach SHALL change only files under `tests/` and `AGENTS.md`, and `AGENTS.md` only inside its
learned block (capability `agent-coach`). Build, deploy, CI and dependency files, accepted specs,
skills and every other agent instruction are outside agent reach.

#### Scenario: Pull request touches a forbidden path
- **WHEN** an agent pull request changes a file outside the allowed paths (for example
  `package.json`, `wrangler.jsonc`, `.github/`, `openspec/specs/`, `.claude/`, or `AGENTS.md` when
  the gate did not prove the pull request came from the coach)
- **THEN** the gate does not merge it and sends the issue back with the list of forbidden files

#### Scenario: Coach pull request outside its paths
- **WHEN** a pull request the gate proved came from the coach changes a file outside `tests/` and
  `AGENTS.md`
- **THEN** the gate closes it with the list of forbidden files and starts no agent

#### Scenario: Path that is not in normal form
- **WHEN** an agent pull request changes a path with a `..` or `.` segment, an empty segment or a
  leading `/` (for example `src/../.github/x.yml`)
- **THEN** the gate treats the path as forbidden
