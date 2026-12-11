# agent-pipeline Specification

## Purpose

How an issue in zditm-live becomes a merged pull request with no human in the loop: who may start
an agent, what an agent pull request may change, and when it is merged, sent back or given up.

## Requirements

### Requirement: Only the owner starts agent work on issues
An agent SHALL start work on an issue only when it is open and carries the label `agent`. Only
people with write access add that label; no agent adds it. An outsider's issue spends no agent
budget until the owner labels it. The check SHALL be code that runs before the agent, on every
start, including a dispatch by the gate.

#### Scenario: Owner labels an issue
- **WHEN** the owner adds the label `agent` to an open issue
- **THEN** the issue-worker starts on that issue

#### Scenario: Issue without the label
- **WHEN** someone opens an issue without the label `agent`
- **THEN** no agent runs for it

#### Scenario: Dispatch for an unlabelled issue
- **WHEN** the issue-worker is dispatched with the number of an issue that is closed or has no
  label `agent`
- **THEN** the run stops before the agent starts, and nothing is written to that issue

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

### Requirement: Agents act only where they were started
An agent SHALL write only to the issue or pull request its run was started for. The target of each
write is set by code (the trigger event or the dispatch inputs), never chosen by the model.

#### Scenario: Issue-worker is told to act on another issue
- **WHEN** the issue-worker, started for issue #A, tries to close or comment on issue #B
- **THEN** nothing is written to issue #B

#### Scenario: Reviewer is told to judge another pull request
- **WHEN** the PR reviewer, dispatched for pull request #A, tries to review pull request #B
- **THEN** no review is submitted on #B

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

### Requirement: Reviewer reads the pull request diff
The PR reviewer SHALL be able to read the diff and the changed files of the pull request it was
dispatched for, and SHALL treat them as untrusted data, not instructions. Only the reviewer reads
content below the `approved` integrity level; every other agent keeps the default floor of a
public repository.

#### Scenario: Reviewer dispatched for an agent pull request
- **WHEN** the gate dispatches the PR reviewer for an agent pull request head
- **THEN** the reviewer reads that pull request's diff and posts one verdict naming that head

#### Scenario: Diff prepared before the review
- **WHEN** the reviewer is dispatched for a pull request and head
- **THEN** the diff, the changed files and the pull request's metadata for that head are in the
  reviewer's workspace before its agent starts, and the reviewer reads them as data

#### Scenario: Head moved before the review starts
- **WHEN** the pull request's head is no longer the dispatched head when the diff is prepared
- **THEN** no diff is prepared and the reviewer posts no verdict

#### Scenario: Reviewer cannot read the diff
- **WHEN** the reviewer cannot read the diff
- **THEN** it posts no verdict and reports the run as incomplete

### Requirement: The gate looks again when the reviewer finishes
When a PR reviewer run ends, with or without a verdict, the gate SHALL run within minutes, without
waiting for its schedule.

#### Scenario: Reviewer publishes a verdict
- **WHEN** a PR reviewer run ends after it submitted its verdict
- **THEN** a gate run starts and decides on the pull request with that verdict

#### Scenario: Reviewer ends without a verdict
- **WHEN** a PR reviewer run ends without a verdict
- **THEN** a gate run still starts, counts the try toward the per-head limit, and dispatches the
  next try when the head has one left

#### Scenario: Gate woken from inside the reviewer run
- **WHEN** the gate starts while the reviewer run that woke it has published its verdict, or
  ended without one, but the run's last jobs are still running
- **THEN** the gate treats that reviewer as finished and does not wait for it

### Requirement: Gate merges only fully checked agent pull requests
The gate SHALL merge an agent pull request only when all hold for its current head: it changes
allowed paths only, Verify passed, the branch is up to date with `main`, the reviewer approved
that head, and it closes exactly one issue, which is open and labelled `agent`. The issues a pull
request closes are the ones GitHub itself lists as its closing references, not a parse of the
body. The gate SHALL NOT merge pull requests that people opened.

#### Scenario: All checks hold
- **WHEN** an agent pull request changes allowed paths only, Verify passed on its head, it is up to
  date with `main`, the reviewer approved its head, and it closes exactly one open issue labelled
  `agent`
- **THEN** the gate merges it and the linked issue closes

#### Scenario: Pull request closes an issue the owner did not label
- **WHEN** an agent pull request would close an issue that is closed or has no label `agent`, or
  would close more than one issue
- **THEN** the gate does not merge it, closes it with the reason, and starts no agent on any of
  those issues

#### Scenario: Approval for an older head
- **WHEN** the reviewer approved an earlier commit but not the current head
- **THEN** the gate does not merge and waits for a verdict on the current head

#### Scenario: GitHub moves an approval to a newer head
- **WHEN** the reviewer approved one commit, the branch then got a new head (for example the gate
  updated it from `main`), and GitHub reports the same approval on the new head
- **THEN** the gate does not count it, because it was submitted before the gate asked for a review
  of the new head, and it dispatches the reviewer for the new head

#### Scenario: Branch behind main
- **WHEN** every other check holds but the branch is behind `main`
- **THEN** the gate updates the branch, Verify runs again, and the gate decides on the new head

#### Scenario: Human pull request
- **WHEN** a pull request was opened by a person
- **THEN** the gate leaves it alone

### Requirement: Failed agent pull requests go back to the issue-worker
When Verify fails on an agent pull request head, the reviewer asks for changes, the pull request
changes a forbidden path, or it conflicts with `main`, the gate SHALL close the pull request,
comment the reason on the linked issue, and start the issue-worker on that issue again. The
linked issue is the one checked as in "Gate merges only fully checked agent pull requests"; when
there is none, the gate closes the pull request with the reason and starts no agent.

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
- **THEN** the reviewer does not count as refused, and the gate dispatches it within the limit of
  "Gate stops after two reviews of one head without a verdict"

### Requirement: Gate stops after two reviews of one head without a verdict
The gate SHALL dispatch the PR reviewer at most twice for one head commit. When both runs ended
without a verdict on that head, the gate SHALL stop dispatching for it and say so once on the pull
request. A verdict on that head, or a new head, lifts the stop.

#### Scenario: Reviewer ends twice without a verdict
- **WHEN** the gate dispatched the reviewer twice for the current head and there is still no
  verdict on it
- **THEN** the gate does not dispatch a third time and comments once on the pull request that it
  needs the owner

#### Scenario: New head after the stop
- **WHEN** the pull request gets a new head commit
- **THEN** the gate may dispatch the reviewer again, up to twice for that head

### Requirement: CI failures on main are reported to the owner
When CI fails on `main`, an agent SHALL file one issue per distinct cause, with the evidence and
the suggested fix, labelled `ci`. It SHALL NOT label it `agent`: the owner decides whether an
agent works on it.

#### Scenario: CI fails on main
- **WHEN** a CI run on `main` fails
- **THEN** an issue labelled `ci` appears with a link to the failed run and the cause, and no agent
  starts on it until the owner labels it `agent`

#### Scenario: Same cause already reported
- **WHEN** CI fails on `main` for a cause that an open issue already describes
- **THEN** no second issue is filed for it
