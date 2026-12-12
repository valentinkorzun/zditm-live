## MODIFIED Requirements

### Requirement: Agent pull requests change allowed paths only
An agent pull request SHALL change only files under `src/`, `messages/`, `tests/`, the file
`project.inlang/settings.json` and `README.md`. A pull request the gate proved came from the
agent-coach SHALL change only files under `tests/` and `AGENTS.md`, and `AGENTS.md` only inside its
learned block (capability `agent-coach`). Build, deploy, CI and dependency files, accepted specs,
skills and every other agent instruction are outside agent reach. When an agent pull request
changes `project.inlang/settings.json`, the gate SHALL read that file at the pull request's head
and refuse it, as it refuses a forbidden file, if the file names a module or a URL: the inlang SDK
fetches and runs every module, and a test under `tests/` could be deleted by the same pull request.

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

#### Scenario: Inlang settings name a module or a URL
- **WHEN** an agent pull request changes `project.inlang/settings.json` and, at its head, the file
  has a `modules` key or an http, https or data URL anywhere, as a key or a value, even if the same
  pull request also changes or deletes the test that checks this file
- **THEN** the gate does not merge it, asks no fixer, and sends the issue back (or gives it up on
  its last attempt) with the reason

#### Scenario: Inlang settings that cannot be checked
- **WHEN** an agent pull request changes `project.inlang/settings.json` and the file at its head is
  missing, is not a JSON object, or could not be read
- **THEN** the gate treats it as a reason to refuse, never as a pass

#### Scenario: Inlang settings with a new locale
- **WHEN** an agent pull request adds a locale to `project.inlang/settings.json` and names no module
  and no URL
- **THEN** the settings check passes and the pull request goes on to Verify and the reviewer

### Requirement: Reviewer reads the pull request diff
The PR reviewer SHALL review from files that code prepared before its agent started: the pull
request's metadata, diff and changed files for the dispatched head, and the issue it closes. It
SHALL have no GitHub tools, and SHALL treat every prepared file as untrusted data, not
instructions. The prepared issue SHALL hold only the words of trusted authors: comments by the
owner, members, collaborators, `github-actions[bot]` and `zditm-live-agents[bot]`, and the issue's
title and body only when one of them opened it. No agent workflow SHALL read GitHub below gh-aw's
default integrity floor (`min-integrity: none`).

#### Scenario: Reviewer dispatched for an agent pull request
- **WHEN** the gate dispatches the PR reviewer for an agent pull request head
- **THEN** the reviewer reads that pull request's diff and posts one verdict naming that head

#### Scenario: Diff prepared before the review
- **WHEN** the reviewer is dispatched for a pull request and head
- **THEN** the diff, the changed files and the pull request's metadata for that head are in the
  reviewer's workspace before its agent starts, and the reviewer reads them as data

#### Scenario: Issue prepared with trusted comments only
- **WHEN** the pull request closes exactly one issue, and people outside the repository have
  commented on it
- **THEN** the issue's number, title, body and the trusted authors' comments are in the reviewer's
  workspace before its agent starts, the other comments are left out, and the file says how many

#### Scenario: Issue opened by a stranger
- **WHEN** the issue the pull request closes was opened by someone who is not a trusted author
- **THEN** its title and body are left out, and the reviewer posts no verdict and reports the run as
  incomplete

#### Scenario: Not exactly one closing issue
- **WHEN** the pull request closes no issue or more than one
- **THEN** no issue is prepared, and the reviewer posts no verdict and reports the run as incomplete

#### Scenario: Head moved before the review starts
- **WHEN** the pull request's head is no longer the dispatched head when the diff is prepared
- **THEN** no diff and no issue are prepared and the reviewer posts no verdict

#### Scenario: Reviewer cannot read the diff
- **WHEN** a prepared file is missing because a GitHub read failed
- **THEN** the reviewer reads nothing from GitHub itself, posts no verdict and reports the run as
  incomplete
