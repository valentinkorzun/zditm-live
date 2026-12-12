## MODIFIED Requirements

### Requirement: Agent pull requests change allowed paths only
An agent pull request SHALL change only files under `src/`, `messages/`, `tests/`, the file
`project.inlang/settings.json` and `README.md`. No agent pull request SHALL change `AGENTS.md`,
whatever its body or footer says. Build, deploy, CI and dependency files, accepted specs, skills
and every other agent instruction are outside agent reach.

#### Scenario: Pull request touches a forbidden path
- **WHEN** an agent pull request changes a file outside the allowed paths (for example
  `package.json`, `wrangler.jsonc`, `.github/`, `openspec/specs/`, `.claude/` or `AGENTS.md`)
- **THEN** the gate does not merge it and sends the issue back with the list of forbidden files

#### Scenario: Pull request with an agent-coach footer
- **WHEN** an agent pull request whose gh-aw footer names `agent-coach`, even with a real run of
  `agent-coach.lock.yml`, changes `AGENTS.md` and links no issue
- **THEN** the gate closes it with the reason and starts no agent, as for any agent pull request
  without a linked issue

#### Scenario: Path that is not in normal form
- **WHEN** an agent pull request changes a path with a `..` or `.` segment, an empty segment or a
  leading `/` (for example `src/../.github/x.yml`)
- **THEN** the gate treats the path as forbidden
