# agent-coach Specification

## Purpose

How the agent team learns from its own runs: project skills that only the owner changes, a weekly
coach that proposes checks and rules from the runs it reads, and the gate rules that bound what a
coach proposal can change and leave its merge to the owner.

## Requirements

### Requirement: Project skills are owner-only and point to real files
The repository SHALL keep agent skills under `.claude/skills/`, where the agents' Claude Code loads
them with no network fetch. Agent pull requests SHALL NOT change any file under `.claude/`. Every
repository path a skill names SHALL exist.

#### Scenario: Agent pull request edits a skill
- **WHEN** an agent pull request, the coach's included, changes a file under `.claude/`
- **THEN** the gate does not merge it and treats the file as forbidden

#### Scenario: Skill points to a file that was moved
- **WHEN** a skill names a repository path that does not exist
- **THEN** the tests fail and name the skill and the missing path

#### Scenario: Issue-worker writes tests
- **WHEN** the issue-worker starts on an issue that needs tests
- **THEN** the testing skill is available to it without any network fetch

### Requirement: The coach proposes from evidence and never merges
A coach agent SHALL run weekly and on manual dispatch. It SHALL read the agent runs, agent pull
requests and gate decisions of the last 7 days, and SHALL propose a change only for a problem seen at
least twice. It SHALL propose a check in `tests/` when code can catch the problem, and a learned rule
only when the problem needs judgement. Each learned rule SHALL name its evidence. The coach SHALL
open at most one pull request per run, changing only `tests/**` and `AGENTS.md`, or report that
nothing is needed. The coach SHALL NOT change skills; it MAY suggest skill text in its pull request
body for the owner.

#### Scenario: A problem repeats
- **WHEN** the same agent failure appears in two or more runs or pull requests of the week
- **THEN** the coach opens one pull request with a check for it or, if code cannot catch it, a
  learned rule that names those runs or pull requests

#### Scenario: Nothing repeats
- **WHEN** no problem appears twice in the week
- **THEN** the coach opens no pull request and reports `noop`

#### Scenario: Job logs and bot comments are hidden from the coach's tools
- **WHEN** the coach runs
- **THEN** before the agent starts, code reads the failed, timed-out and cancelled jobs of the
  week's agent and CI runs, and the comments on the week's `agent` and `ci` issues and pull
  requests, with the job token, and gives them to the coach in bounded files marked as untrusted
  data, without lowering the integrity filter of the coach's own tools

### Requirement: The gate proves a coach pull request's origin from GitHub facts
The gate SHALL treat an agent pull request as the coach's only when both hold:
- the gh-aw footer at the end of the body names the workflow `agent-coach` consistently, and
  nothing but gh-aw markers follows it;
- the run id in that footer is, by the GitHub Actions API, a run of
  `.github/workflows/agent-coach.lock.yml` in this repository.

The title, the labels and any other text the agent writes SHALL count for nothing.

#### Scenario: Coach pull request
- **WHEN** an agent pull request ends with an `agent-coach` footer whose run id the Actions API
  reports as a run of `agent-coach.lock.yml` in this repository
- **THEN** the gate handles it as a coach pull request

#### Scenario: Issue-worker forges the coach footer
- **WHEN** an issue-worker pull request body contains text copying the coach's footer
- **THEN** the real footer gh-aw appends last names `issue-worker`, and the gate does not treat it
  as a coach pull request

#### Scenario: Footer names a run of another workflow
- **WHEN** the footer names `agent-coach` but its run id belongs to another workflow or another
  repository, or does not exist
- **THEN** the gate does not treat it as a coach pull request, and any change to `AGENTS.md` is
  forbidden

### Requirement: Only a proven coach pull request changes AGENTS.md, inside the learned block
An agent pull request SHALL change `AGENTS.md` only if the gate proved it came from the coach. Such
a pull request SHALL change `AGENTS.md` only between `<!-- learned:start -->` and
`<!-- learned:end -->`. The gate SHALL check, comparing the file on the base and on the head:
- everything outside the block is byte-identical;
- each marker appears exactly once;
- the block holds at most 20 rules;
- at most 3 rule edits: adding or removing a rule is one edit, and a changed rule counts as two (its
  old text goes and its new text comes), because rules carry no id to pair the two;
- every added or changed rule ends with its evidence in brackets naming a run, a pull request or an
  issue.

#### Scenario: Issue-worker changes AGENTS.md
- **WHEN** an agent pull request not proven to be the coach's changes `AGENTS.md`
- **THEN** the gate treats `AGENTS.md` as a forbidden file

#### Scenario: Coach edits outside the block
- **WHEN** a coach pull request changes a line of `AGENTS.md` outside the learned block, or removes
  or duplicates a marker
- **THEN** the gate closes it with the reason

#### Scenario: Coach changes too much at once
- **WHEN** a coach pull request makes more than 3 rule edits (for example, changes two rules), or
  leaves more than 20 rules in the block
- **THEN** the gate closes it with the reason

#### Scenario: Rule without evidence
- **WHEN** an added or changed rule does not end with bracketed evidence such as `[run 123]`,
  `[PR #7]` or `[issue #14]`
- **THEN** the gate closes it with the reason

### Requirement: The owner merges coach pull requests
The gate SHALL NOT merge a coach pull request. When a coach pull request passes the origin, path and
learned-block checks and Verify passed on its head, the gate SHALL tell the owner once, on that pull
request, that it waits for them. When it fails any of them, or Verify fails, the gate SHALL close it
with the reason and start no agent. A coach
pull request links no issue, and the gate SHALL NOT require one.

#### Scenario: Coach pull request passes every check
- **WHEN** a proven coach pull request changes only allowed paths, its `AGENTS.md` edit stays in
  bounds, and Verify passed on its head
- **THEN** the gate comments once that it waits for the owner and never merges it

#### Scenario: Coach pull request fails a check
- **WHEN** a proven coach pull request changes a forbidden path, breaks a learned-block bound, or
  Verify fails on its head
- **THEN** the gate closes it with the reason and dispatches no agent
