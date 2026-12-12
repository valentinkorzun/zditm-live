## ADDED Requirements

### Requirement: Verify refuses agent pull requests outside the allowed paths
The CI Verify check SHALL fail on a pull request opened by the agents App when the pull request
changes any path, including the old path of a rename, outside `src/`, `messages/`, `tests/`, the
file `project.inlang/settings.json` and `README.md`. The list SHALL be written in the CI workflow
itself and SHALL have no exception for `AGENTS.md`. Pull requests opened by people are not checked
by this step.

#### Scenario: Agent pull request changes a skill
- **WHEN** a pull request opened by the agents App changes `.claude/skills/x/SKILL.md`
- **THEN** Verify fails and names the path

#### Scenario: Agent pull request renames a workflow into src
- **WHEN** a pull request opened by the agents App renames `.github/x.yml` to `src/x.yml`
- **THEN** Verify fails and names `.github/x.yml`

#### Scenario: Agent pull request changes AGENTS.md
- **WHEN** a pull request opened by the agents App, the agent-coach included, changes `AGENTS.md`
- **THEN** Verify fails

#### Scenario: Agent pull request stays in its paths
- **WHEN** a pull request opened by the agents App changes only files under `src/`, `messages/` and
  `tests/`
- **THEN** this step passes

#### Scenario: Owner pull request
- **WHEN** a pull request opened by the owner changes `.github/workflows/ci.yml`
- **THEN** this step does not run
