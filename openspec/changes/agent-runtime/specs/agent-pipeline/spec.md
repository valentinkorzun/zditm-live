## Purpose

How an issue in zditm-live becomes a merged pull request with no human in the loop: who may start
an agent, what an agent pull request may change, and when it is merged, sent back or given up.

## ADDED Requirements

### Requirement: Only the owner starts agent work on issues
An agent SHALL start work on an issue only when it carries the label `agent`. Labels can be added
only by people with write access and by the agents' own App (ci-doctor), so an outsider's issue
spends no agent budget until the owner labels it.

#### Scenario: Owner labels an issue
- **WHEN** the owner adds the label `agent` to an open issue
- **THEN** the issue-worker starts on that issue

#### Scenario: Issue without the label
- **WHEN** someone opens an issue without the label `agent`
- **THEN** no agent runs for it

### Requirement: Issue-worker ends every issue it takes
For an issue it takes, the issue-worker SHALL either open a pull request that references the issue
with `Closes #<number>`, or close the issue with a comment that gives the reason.

#### Scenario: Fixable issue
- **WHEN** the issue-worker takes an issue it can fix
- **THEN** it opens a pull request labelled `agent` whose body contains `Closes #<number>`

#### Scenario: Issue that needs no code change
- **WHEN** the issue-worker finds the issue invalid, a duplicate, or already fixed
- **THEN** it closes the issue with a comment that gives the reason

### Requirement: Agent pull requests change allowed paths only
An agent pull request SHALL change only files under `src/`, `messages/`, `tests/`, the file
`project.inlang/settings.json` and `README.md`. Build, deploy, CI and dependency files, accepted
specs and agent instructions are outside agent reach.

#### Scenario: Pull request touches a forbidden path
- **WHEN** an agent pull request changes a file outside the allowed paths (for example
  `package.json`, `wrangler.jsonc`, `.github/`, `openspec/specs/` or `AGENTS.md`)
- **THEN** the gate does not merge it and sends the issue back with the list of forbidden files

### Requirement: Every agent pull request is checked by CI
CI (Verify) SHALL run on every agent pull request head, the same as on a human pull request.

#### Scenario: Agent opens a pull request
- **WHEN** the issue-worker opens a pull request
- **THEN** Verify runs on its head commit

### Requirement: Reviewer gives one verdict per head commit
After Verify passes on an agent pull request head, the reviewer SHALL post exactly one verdict for
that head commit: approve, changes (a fixable defect) or reject (wrong on substance), with the
reason and the commit it read.

#### Scenario: Verify passes on a new head
- **WHEN** Verify passes on an agent pull request head that has no verdict yet
- **THEN** the reviewer posts one verdict naming that head commit

#### Scenario: Head changes after a verdict
- **WHEN** the head of the pull request moves to a new commit
- **THEN** the earlier verdict does not count for the new head

### Requirement: Gate merges only fully checked agent pull requests
The gate SHALL merge an agent pull request only when all hold for its current head: it changes
allowed paths only, Verify passed, the branch is up to date with `main`, and the reviewer approved
that head. The gate SHALL NOT merge pull requests that people opened.

#### Scenario: All checks hold
- **WHEN** an agent pull request changes allowed paths only, Verify passed on its head, it is up to
  date with `main`, and the reviewer approved its head
- **THEN** the gate merges it and the linked issue closes

#### Scenario: Approval for an older head
- **WHEN** the reviewer approved an earlier commit but not the current head
- **THEN** the gate does not merge and waits for a verdict on the current head

#### Scenario: Branch behind main
- **WHEN** every other check holds but the branch is behind `main`
- **THEN** the gate updates the branch, Verify runs again, and the gate decides on the new head

#### Scenario: Human pull request
- **WHEN** a pull request was opened by a person
- **THEN** the gate leaves it alone

### Requirement: Failed agent pull requests go back to the issue-worker
When Verify fails on an agent pull request head, the reviewer asks for changes, the pull request
changes a forbidden path, or it conflicts with `main`, the gate SHALL close the pull request,
comment the reason on the linked issue, and start the issue-worker on that issue again.

#### Scenario: Conflict with main
- **WHEN** an agent pull request conflicts with `main`
- **THEN** the gate closes it, posts "conflicts with main" on the issue, and the issue-worker takes
  the issue again from the current `main`

#### Scenario: Reviewer asks for changes
- **WHEN** the reviewer's verdict on the current head is "changes"
- **THEN** the gate closes the pull request, posts the reviewer's reason on the issue, and the
  issue-worker takes the issue again

#### Scenario: Verify fails
- **WHEN** Verify fails on the current head of an agent pull request
- **THEN** the gate closes the pull request, posts a link to the failed run on the issue, and the
  issue-worker takes the issue again

### Requirement: Agents give up instead of looping
An issue SHALL be given up, labelled `agent-gave-up` and closed with a summary, when the reviewer
rejects its pull request, or when two of its agent pull requests were closed unmerged.

#### Scenario: Reviewer rejects
- **WHEN** the reviewer's verdict on an agent pull request is "reject"
- **THEN** the gate closes the pull request, and the linked issue is labelled `agent-gave-up` and
  closed with the reason

#### Scenario: Second pull request closed
- **WHEN** the gate closes the second unmerged agent pull request of one issue
- **THEN** no third attempt starts, and the issue is labelled `agent-gave-up` and closed with a
  summary of both attempts

### Requirement: Gate stops restarting a refused reviewer
The gate SHALL NOT dispatch the PR reviewer while it counts as refused: its last two runs each
failed in under 8 minutes, and the newer ended less than an hour ago. An hour after that failure
the gate SHALL dispatch it again.

#### Scenario: Provider refuses the reviewer
- **WHEN** an agent PR has no verdict on its head, and the last two PR reviewer runs each failed
  in under 8 minutes, the newer 20 minutes ago
- **THEN** the gate does not dispatch the reviewer and reports when it will try again

#### Scenario: An hour has passed
- **WHEN** the same two failures exist, but the newer ended more than an hour ago
- **THEN** the gate dispatches the reviewer

#### Scenario: A slow failure
- **WHEN** one of the last two PR reviewer runs failed after more than 8 minutes
- **THEN** the reviewer does not count as refused, and the gate dispatches it

### Requirement: CI failures on main become agent work
When CI fails on `main`, an agent SHALL file one issue per distinct cause, with the evidence and
the suggested fix, labelled `agent`, and start the issue-worker on it.

#### Scenario: CI fails on main
- **WHEN** a CI run on `main` fails
- **THEN** an issue labelled `agent` appears with a link to the failed run and the cause, and the
  issue-worker starts on it

#### Scenario: Same cause already reported
- **WHEN** CI fails on `main` for a cause that an open issue already describes
- **THEN** no second issue is filed for it
