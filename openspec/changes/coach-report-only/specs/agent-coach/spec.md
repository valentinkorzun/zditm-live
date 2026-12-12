## ADDED Requirements

### Requirement: The coach reports in one issue and changes no file
A coach agent SHALL run weekly and on manual dispatch. It SHALL read the agent runs, agent pull
requests and gate decisions of the last 7 days, and SHALL make a proposal only for a problem seen at
least twice. It SHALL propose a test when code can catch the problem, and a learned rule only when
the problem needs judgement; it MAY propose skill text. Each proposal SHALL name its evidence and
quote the lines it comes from, in the coach's own words, with no URL, `@` mention or code block in a
rule or skill text.

The coach SHALL write its proposals in at most one issue per run, titled `[agent-coach] …` and
labelled `coach-report`, or report `noop`. It SHALL NOT open or update a pull request, push a
branch or change any file, and SHALL NOT label anything `agent`. Its job token SHALL only read, and
the token its outputs use SHALL write issues only. Only the owner turns a proposal into a change.

#### Scenario: A problem repeats
- **WHEN** the same agent failure appears in two or more runs or pull requests of the week
- **THEN** the coach writes one `coach-report` issue with a suggested test or, if code cannot catch
  it, a suggested rule, naming those runs or pull requests and quoting the evidence

#### Scenario: Nothing repeats
- **WHEN** no problem appears twice in the week
- **THEN** the coach writes no issue and reports `noop`

#### Scenario: The coach's workflow is changed to write files
- **WHEN** the coach workflow gets a pull request, push or file-writing output or tool, a label
  other than `coach-report`, or a write permission other than issues
- **THEN** the tests fail

#### Scenario: Job logs and bot comments are hidden from the coach's tools
- **WHEN** the coach runs
- **THEN** before the agent starts, code reads the failed, timed-out and cancelled jobs of the
  week's agent and CI runs, and the comments on the week's `agent` and `ci` issues and pull
  requests, with the job token, and gives them to the coach in bounded files marked as untrusted
  data, without lowering the integrity filter of the coach's own tools

## MODIFIED Requirements

### Requirement: Project skills are owner-only and point to real files
The repository SHALL keep agent skills under `.claude/skills/`, where the agents' Claude Code loads
them with no network fetch. Agent pull requests SHALL NOT change any file under `.claude/`. Every
repository path a skill names SHALL exist.

#### Scenario: Agent pull request edits a skill
- **WHEN** an agent pull request changes a file under `.claude/`
- **THEN** the gate does not merge it and treats the file as forbidden

#### Scenario: Skill points to a file that was moved
- **WHEN** a skill names a repository path that does not exist
- **THEN** the tests fail and name the skill and the missing path

#### Scenario: Issue-worker writes tests
- **WHEN** the issue-worker starts on an issue that needs tests
- **THEN** the testing skill is available to it without any network fetch

## REMOVED Requirements

### Requirement: The coach proposes from evidence and never merges
**Reason**: The coach no longer opens a pull request (owner decision, 2026-12-12).
**Migration**: Replaced by "The coach reports in one issue and changes no file".

### Requirement: The gate proves a coach pull request's origin from GitHub facts
**Reason**: With no coach pull requests, nothing needs the proof. A PR that names `agent-coach` in
its footer is handled like any other agent PR.
**Migration**: None. The gate reads no coach run. `coach.ts` is removed.

### Requirement: Only a proven coach pull request changes AGENTS.md, inside the learned block
**Reason**: No agent pull request changes `AGENTS.md` any more; only the owner changes the learned
block.
**Migration**: The coach suggests rules in its `coach-report` issue. `learned.ts` is removed, and
`AGENTS.md` is a forbidden file for every agent PR (capability `agent-pipeline`).

### Requirement: The owner merges coach pull requests
**Reason**: There are no coach pull requests.
**Migration**: None. The gate's `close` action and its "coach PR waits for the owner" note are
removed.
