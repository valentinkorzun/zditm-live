## MODIFIED Requirements

### Requirement: Only the owner starts agent work on issues
An agent SHALL start work on an issue only when it is open and carries the label `agent`. Only
people with write access add that label; no agent adds it. An outsider's issue spends no agent
budget until the owner labels it. The check SHALL be code that runs before the agent, on every
start, including a dispatch by the gate.

The gate SHALL trust the label `agent` on an issue only when the newest event that added it was
made by a person (a `User`, not a Bot) whose repository permission is `admin`, `maintain` or
`write`. A label added by a GitHub App, by `github-actions`, by a deleted account or by a person
with read or triage access, or one whose record the gate could not read, SHALL NOT let the gate
merge, send back, fix or re-run anything for that issue.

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

#### Scenario: Agent pull request for an issue a bot labelled
- **WHEN** an agent pull request closes an open issue whose label `agent` was last added by a Bot
  such as the agents' App or `github-actions`
- **THEN** the gate hands the pull request to the owner with the reason, and does not merge it,
  send it back or start the PR fixer

#### Scenario: The owner adds the label again
- **WHEN** a bot added the label `agent` and the owner later adds it again
- **THEN** the owner's newer event counts and the gate handles the pull request as usual

#### Scenario: Quota-stopped run of an issue a bot labelled
- **WHEN** the issue-worker run of an open issue whose label `agent` a bot added was stopped by the
  z.ai quota
- **THEN** the gate does not re-run it, writes no note on the issue, and logs the reason

#### Scenario: Who added the label cannot be read
- **WHEN** the gate cannot read the issue's label events or the labeller's permission
- **THEN** it treats the label as not added by the owner
