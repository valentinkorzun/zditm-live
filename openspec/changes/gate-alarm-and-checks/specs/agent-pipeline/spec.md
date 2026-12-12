## ADDED Requirements

### Requirement: Gate wakes itself when a known wait ends
When the gate waits for a time it knows (a z.ai quota reset plus its margin, a refused reviewer's
or fixer's retry, the end of a fix request's hour, or a quota-stopped worker run's reset), it SHALL
start the gate timer once per pass for the earliest such time still ahead, capped at 5 hours 50
minutes. The timer SHALL sleep until that time, cancel gate runs queued for more than 15 minutes,
and start the gate. Only the newest alarm SHALL be kept. The gate's schedule SHALL stay as the
backup. The timer SHALL be started by a dispatch only, SHALL have no permission but Actions write,
and SHALL refuse a time that is not an ISO UTC time.

#### Scenario: Reviewer held by the quota
- **WHEN** the gate holds the reviewer until the quota reset plus margin
- **THEN** it posts nothing, dispatches the gate timer for that time, and at that time the gate runs
  and dispatches the reviewer

#### Scenario: Time past the cap
- **WHEN** the earliest known end is more than 5 hours 50 minutes away
- **THEN** the alarm is set for 5 hours 50 minutes from now, and the gate run it starts sets the next

#### Scenario: Gate run with no runner
- **WHEN** a gate run has been queued for more than 15 minutes when the timer fires
- **THEN** the timer cancels it before it starts the gate

#### Scenario: Input that is not a time
- **WHEN** the timer is dispatched with `at` that is not an ISO UTC time
- **THEN** it fails without sleeping and starts nothing

### Requirement: Gate hands what code cannot clear to the owner
The gate SHALL label `agent-needs-owner`, comment, and not merge an agent pull request when any of
these hold:
- its body carries gh-aw's threat-detection marker (engine error or threat detected), or it has the
  label `agentic-threat-detected`;
- GitHub's count of its changed files differs from the files the gate could list, or the count was
  not read;
- it removes or renames a test (a file under `tests/`, or a `*.spec.*` or `*.test.*` script), or it
  removes lines from a file under `tests/config/`.

A forbidden path or bad inlang settings SHALL still send the pull request back first.

#### Scenario: Threat detection did not finish
- **WHEN** an approved agent pull request with Verify green starts with gh-aw's "Threat detection
  engine error" block (`<!-- gh-aw-threat-engine-error -->`), as PR #61 did
- **THEN** the gate hands it to the owner and does not merge it

#### Scenario: File list cut short
- **WHEN** GitHub counts more changed files than the gate's file list holds
- **THEN** the gate hands the pull request to the owner

#### Scenario: Agent deletes a guard test
- **WHEN** an agent pull request removes `tests/config/skills.spec.ts`, renames a spec, or deletes
  lines from a file under `tests/config/`
- **THEN** the gate hands it to the owner, whatever the reviewer said

#### Scenario: Agent adds and edits tests
- **WHEN** an agent pull request adds tests or edits tests outside `tests/config/`
- **THEN** the test check does not hold it

### Requirement: Gate notes worker runs that ended without a pull request
The gate SHALL comment once, on the issue, for the newest issue-worker run of an open `agent` issue
that no open agent pull request closes, when that run:
- is completed;
- opened no pull request;
- will not be re-run (it did not stop on the z.ai quota, or it is on its last attempt).

The comment SHALL name the run. Only the gate's own comments SHALL count for "once".

#### Scenario: Worker gave up
- **WHEN** the newest worker run of an `agent` issue succeeded without a pull request
- **THEN** the gate comments once on the issue with the run's link, and not again on later passes

#### Scenario: Run the gate will re-run
- **WHEN** the newest worker run stopped on the z.ai quota and has attempts left
- **THEN** the gate leaves no note and sets its alarm for the run's reset plus margin
