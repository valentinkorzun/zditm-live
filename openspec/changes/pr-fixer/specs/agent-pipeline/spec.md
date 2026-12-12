## ADDED Requirements

### Requirement: Fixable agent pull requests are fixed in their own branch
When the reviewer's verdict on the current head of an agent pull request is "changes", Verify fails
on it, or it conflicts with `main`, the gate SHALL keep the pull request open, comment a fix
request naming the head, the reason and the attempt number, and start the PR fixer for that pull
request and head. The new head SHALL pass Verify and get a new reviewer verdict on the whole pull
request diff at that head before the gate merges; a verdict on an older head does not count.

#### Scenario: Reviewer asks for changes
- **WHEN** the reviewer's verdict on head H of agent pull request #A is "changes"
- **THEN** #A stays open with the reviewer's `CHANGES_REQUESTED` review, the gate comments a fix
  request for H with the reviewer's reason, and the PR fixer is started for #A at H

#### Scenario: Fix approved
- **WHEN** the fixer pushes head H2 to #A, Verify passes on H2, and the reviewer approves H2 after
  reading the whole diff of #A at H2
- **THEN** the gate merges #A at H2; the `CHANGES_REQUESTED` review of H does not count for H2

#### Scenario: Verify fails
- **WHEN** Verify fails on head H of agent pull request #A
- **THEN** #A stays open, the gate comments a fix request for H with a link to the failed run, and
  the PR fixer is started for #A at H

#### Scenario: Conflict with main
- **WHEN** agent pull request #A conflicts with `main`
- **THEN** #A stays open and the PR fixer is started to merge `main` into its branch and resolve the
  conflict

#### Scenario: Fix request already open
- **WHEN** the gate looks at #A again while its fix request for H has no fixer answer and the fixer
  is running or was dispatched within the last hour
- **THEN** the gate waits and does not dispatch a second fixer for H

### Requirement: Fix attempts are bounded
The gate SHALL ask for at most two fix attempts per agent pull request, counted from its own fix
request comments. When the fixer answers "no fix", or the defect is still there after the last
attempt, the gate SHALL stop working on the pull request, leave it open, label it
`agent-needs-owner`, and comment the reason and the attempts for the owner. A fixer run skipped by
the z.ai quota SHALL NOT count as an attempt.

#### Scenario: Second attempt fails
- **WHEN** the reviewer asks for changes on the head the second fix attempt produced
- **THEN** no third fix is requested, the pull request is labelled `agent-needs-owner`, and the gate
  comments the reason and both attempts

#### Scenario: Fixer says no fix
- **WHEN** the fixer answers "no fix" for the head of #A
- **THEN** the gate labels #A `agent-needs-owner` and comments the fixer's reason

#### Scenario: Owner takes the pull request back
- **WHEN** a pull request is labelled `agent-needs-owner`
- **THEN** the gate neither merges, updates, reviews nor fixes it until the owner removes the label

## MODIFIED Requirements

### Requirement: Failed agent pull requests go back to the issue-worker
When an agent pull request changes a forbidden path, the gate SHALL close the pull request, comment
the reason on the linked issue, and start the issue-worker on that issue again, because a fix in
the same branch would have to change the forbidden file. The linked issue is the one checked as in
"Gate merges only fully checked agent pull requests"; when there is none, the gate closes the pull
request with the reason and starts no agent. Other defects go to the PR fixer ("Fixable agent pull
requests are fixed in their own branch").

#### Scenario: Pull request touches a forbidden path
- **WHEN** an agent pull request changes a file outside the agent paths
- **THEN** the gate closes it, posts the reason on the issue, and the issue-worker takes the issue
  again from the current `main`

#### Scenario: Pull request without a checked linked issue
- **WHEN** an agent pull request has no linked issue the owner labelled
- **THEN** the gate closes it with the reason and starts no agent

### Requirement: Agents act only where they were started
An agent SHALL write only to the issue or pull request its run was started for. The target of each
write is set by code (the trigger event or the dispatch inputs), never chosen by the model.

#### Scenario: Issue-worker is told to act on another issue
- **WHEN** the issue-worker, started for issue #A, tries to close or comment on issue #B
- **THEN** nothing is written to issue #B

#### Scenario: Reviewer is told to judge another pull request
- **WHEN** the PR reviewer, dispatched for pull request #A, tries to review pull request #B
- **THEN** no review is submitted on #B

#### Scenario: PR fixer is told to fix another pull request
- **WHEN** the PR fixer, dispatched for pull request #A, tries to push to or comment on pull request
  #B
- **THEN** nothing is written to #B
