## Purpose

The PR fixer repairs an open agent pull request in its own branch when the gate finds a fixable
defect, so that a small defect costs one small commit instead of a new pull request from scratch.

## ADDED Requirements

### Requirement: The PR fixer runs only when the gate asks for it
The PR fixer SHALL be started only by the gate's dispatch, with the number of an open agent pull
request and the head commit the request is for. A run whose pull request is closed, is not an
agent pull request, or whose head is no longer the dispatched commit SHALL end without writing
anything.

#### Scenario: Gate asks for a fix
- **WHEN** the gate dispatches the PR fixer for agent pull request #A at head H, and #A is open with
  head H
- **THEN** the fixer works on #A at head H

#### Scenario: Head moved before the fixer starts
- **WHEN** the head of #A is no longer H when the fixer starts
- **THEN** the fixer writes nothing and ends, and the gate decides again on the new head

### Requirement: The PR fixer is given its input before the model starts
Before the model starts, code SHALL prepare the gate's request for this head (the reason, and the
end of the failed Verify log when Verify failed), the reviewer's newest verdict for this head, the
pull request's metadata and its diff against `main`, and check out the pull request branch at the
dispatched head. The fixer SHALL NOT need to read GitHub to learn what to fix.

#### Scenario: Reviewer asked for changes
- **WHEN** the fix request comes from the reviewer's "changes" verdict
- **THEN** the fixer's input holds that review's text, even though GitHub's integrity filter would
  hide a bot's review from the model's own GitHub reads

### Requirement: The PR fixer pushes only to the pull request it was started for
The fixer's push target SHALL be the pull request number of its dispatch, set by code, never chosen
by the model. Its push SHALL change only paths an agent pull request may change, at most one push
and one comment per run. Pushes SHALL run CI as any agent commit does.

#### Scenario: Fixer tries to push to another pull request
- **WHEN** the fixer, started for #A, asks to push to #B
- **THEN** nothing is pushed to #B

#### Scenario: Fix touches a forbidden path
- **WHEN** the fixer's commit changes a path outside the agent paths
- **THEN** the push is refused and nothing reaches the branch

### Requirement: The PR fixer ends with a fix or a "no fix"
Every fixer run that works on a pull request SHALL end in exactly one of: one commit pushed to the
pull request branch with one comment naming the head it fixed, the cause and the change; or no push
and one comment "no fix" naming the head and why the defect cannot be fixed in this branch without
changing the pull request's purpose. The fixer SHALL NOT make a check pass by weakening it: no
deleted or loosened assertion, no skipped test, no removed test.

#### Scenario: Fixable defect
- **WHEN** the reviewer asked for a missing assertion in a test
- **THEN** the fixer pushes one commit that adds it and comments the head, the cause and the change

#### Scenario: Not fixable here
- **WHEN** the reviewer's reason is about the pull request's purpose, not a defect
- **THEN** the fixer pushes nothing and comments "no fix" with the reason

### Requirement: The PR fixer respects the shared agent bounds
The fixer SHALL skip its run before the model starts when the z.ai quota is at its limit, its
output SHALL pass threat detection before it is published, and it SHALL wake the gate when it ends,
whether it pushed, wrote "no fix", was skipped or failed.

#### Scenario: Quota at the limit
- **WHEN** the z.ai quota is at the fixer's limit
- **THEN** the run is skipped before the model starts and the gate does not count it as an attempt

#### Scenario: Fixer ends
- **WHEN** a fixer run ends in any way
- **THEN** the gate is woken within minutes, without waiting for its schedule
