## ADDED Requirements

### Requirement: Agents reach only what their job needs

The PR reviewer SHALL run only read-only commands that cannot start another command. No step that
runs on the runner outside the agent's sandbox SHALL run code from an agent's branch. The agents
that read GitHub through gh-aw's tools (the issue-worker, the PR fixer and ci-doctor) SHALL read only
this repository, with the guard fixed in the compiled workflow rather than chosen at run time.

#### Scenario: The reviewer cannot run an arbitrary command

- **WHEN** the PR reviewer's allowed commands are read from its workflow and lock
- **THEN** they are `cat`, `ls`, `grep`, `head` and `wc` only, and `find` is not among them

#### Scenario: The fixer installs from main before it checks out the agent's branch

- **WHEN** the PR fixer's compiled job runs its steps before the agent
- **THEN** `npm ci` and the Chromium install run before the step that checks out the agent's branch
- **AND** after that step no step runs `npm`, `npx` or a repository script, except gh-aw's pinned
  global install of the agent CLI, which ignores the project's `.npmrc`

#### Scenario: An agent cannot read another repository

- **WHEN** the issue-worker, the PR fixer or ci-doctor is compiled
- **THEN** its GitHub guard allows `valentinkorzun/zditm-live` only, at `min-integrity: approved`,
  written into the lock

### Requirement: A workflow's declared checks are the checks it runs

Every hand-written workflow SHALL use actions pinned to a commit SHA, with the version in a
comment. A safe-output check declared in a workflow's source SHALL appear in its compiled handler
configuration; a check the compiler drops SHALL NOT be left in the source.

#### Scenario: CI uses actions by commit

- **WHEN** a hand-written workflow under `.github/workflows/` is read
- **THEN** every `uses:` names a 40-hex commit SHA followed by a version comment

#### Scenario: A dropped label check fails the tests

- **WHEN** a workflow declares `required-labels` for a safe output that its lock does not carry
- **THEN** the workflow tests fail

### Requirement: Only the owner labels an issue for the agents

No issue template and no agent's safe output SHALL add the label `agent` to an issue. Only the
issue-worker's pull request carries `agent`, so the gate takes it.

#### Scenario: A template that adds the label is caught

- **WHEN** an issue template under `.github/ISSUE_TEMPLATE/` adds the label `agent`
- **THEN** the workflow tests fail

#### Scenario: An agent's issue output cannot add the label

- **WHEN** the compiled safe outputs of the agent workflows are read
- **THEN** none but the issue-worker's `create_pull_request` lists `agent` among its labels
