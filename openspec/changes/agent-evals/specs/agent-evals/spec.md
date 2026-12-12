## Purpose

How a change to the code-writing agent's environment (rules, skills, prompt, effort, model) is
measured before it is trusted: the real issue-worker runs on fixed, already-solved tasks in
isolation, and code, a judge and cost grade the result.

## ADDED Requirements

### Requirement: Eval tasks are fixed, solved and carry hidden tests
The repository SHALL keep each eval task as a definition outside the agent paths
(`scripts/agent-gate/paths.ts` `ALLOWED_PATHS`). A task SHALL name its source issue and accepted
pull request, the base commit (the parent of that pull request's merge), the task text the agent
reads, a short interface contract (file paths, exported names and message keys the hidden tests
need, the same for every variant), and the hidden test files taken from the accepted pull request.
The agent SHALL NOT see the hidden tests during an eval run.

#### Scenario: A task definition is checked
- **WHEN** the tests run
- **THEN** every eval task names an existing base commit, its hidden test files exist in the
  accepted pull request's merge commit, and no task file lies under an agent path

#### Scenario: The agent works on a task
- **WHEN** an eval run starts for a task
- **THEN** the agent's checkout is the task's base commit without the hidden test files, and the
  agent reads the task text and the interface contract only

### Requirement: An eval run cannot write to GitHub or start the pipeline
An eval run SHALL use the same issue-worker sandbox, prompt, skills, model, effort and limits as
production, except the parts a variant changes. Every GitHub write the agent requests SHALL be
staged (kept as a record, not carried out): no pull request, comment, label, issue or branch
change. An eval run SHALL NOT dispatch or wake the Agent PR gate, SHALL NOT read or change MVP
issues or agent pull requests, and SHALL be started only by the owner's manual dispatch.

#### Scenario: The agent asks to open a pull request
- **WHEN** the agent in an eval run requests a pull request
- **THEN** no pull request is created, and the requested patch is kept as a run artifact

#### Scenario: An eval run ends
- **WHEN** an eval run finishes, fails or is skipped
- **THEN** no Agent PR gate run starts because of it

#### Scenario: Staged writes are not available
- **WHEN** the pinned gh-aw version cannot stage every write the eval workflow allows
- **THEN** the eval workflow is not added, and the owner chooses another approach

### Requirement: Eval runs respect the z.ai quota
An eval run SHALL check the z.ai quota before its agent starts, with its own limit that leaves room
for production agents, and SHALL skip, not fail, when the limit is reached.

#### Scenario: The quota is fuller than the eval limit
- **WHEN** the fullest z.ai limit is at or above the eval workflow's limit
- **THEN** the run skips before the agent starts and names the reset time

### Requirement: Code, a judge and cost grade each run
Each eval run SHALL be graded by: code (`npm run verify` on the base commit plus the agent's
patch, then the hidden tests on top of that); a judge (the PR reviewer's verdict on the same patch,
as if it were a first review); and cost (AI credits, wall time, model turns, refused sandbox
commands and `npm run verify` launches, read from the run's artifacts and logs). Code grading
SHALL run without a model.

#### Scenario: The patch passes its own tests but not the hidden tests
- **WHEN** verify passes on the agent's patch and a hidden test fails
- **THEN** the run is graded verify pass, hidden fail, and the failing test names are recorded

#### Scenario: The agent opens no pull request
- **WHEN** the agent ends with noop or no patch
- **THEN** the run is graded as no patch, with cost still recorded

### Requirement: Variants change one thing and repeat
An experiment SHALL name its variants and state exactly what each one changes; everything else
SHALL be equal across variants. Each task and variant SHALL run at least twice. An experiment
SHALL allow running a subset of its runs.

#### Scenario: Learned rules on and off
- **WHEN** the first experiment runs
- **THEN** its two variants differ only in the AGENTS.md learned block (the coach's rules present
  or emptied), with the same prompt, skills, timeout, model and effort

### Requirement: Results are recorded where agents cannot edit them
Each experiment SHALL produce a markdown report outside the agent paths, with one row per task,
variant and repeat (verify, hidden tests, judge verdict, AI credits, wall time, turns, run link)
and a summary per variant. The report SHALL state the number of runs and SHALL NOT claim an effect
the sample cannot show.

#### Scenario: An agent pull request edits a result
- **WHEN** an agent pull request changes a file in the results folder
- **THEN** the gate treats the file as forbidden
