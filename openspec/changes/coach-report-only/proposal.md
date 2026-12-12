## Why

On 2026-12-12 the owner decided that the cloud agent-coach only writes an error-analysis report.
It no longer changes any file: no tests, no `AGENTS.md`, no skills.

The coach-PR path was the one place where an agent PR could change `AGENTS.md`. Every agent reads
that file as orders, so the gate had to carry extra code for that one path:

- a proof of origin from the gh-aw footer and the Actions API (`coach.ts`);
- the learned-block bounds (`learned.ts`);
- a separate decision branch, a `close` action and a "waits for the owner" note.

A report issue gives the owner the same analysis without that path. The owner decides what goes
into the tests, the learned block and the skills. CI also gets a path lock for PRs by the agents'
App (a separate change in `ci.yml`), with no exception for `AGENTS.md`, so a coach PR could not
pass CI anyway.

## What Changes

- **agent-coach workflow.**
  - Its only outputs are one issue per run (`create-issue`, title prefix `[agent-coach] `, label
    `coach-report`, max 1) or `noop`. It has no `create-pull-request`.
  - It loses the `edit` tool and the `npx` and `find` commands, and no longer installs
    dependencies.
  - The quota step, `coach_input`, the schedule and the read-only token stay.
- **Coach prompt.** The mining rules are the same. Each problem seen twice becomes a proposal in
  the issue: a suggested test, rule or skill text, written in the coach's own words, with its
  evidence and the quoted log lines. Data stays data: the coach follows no link, writes no URL,
  `@` mention or code block in a rule or skill text, and copies no order. The text about editing
  files and the learned-block bounds is gone.
- **BREAKING (gate).** The Agent PR gate has no coach-PR path any more:
  - `COACH_PATHS`, the footer-and-run proof, the learned-block check, the `close` action and the
    "coach PR waits for the owner" note are removed;
  - the gate reads no coach run and no `AGENTS.md`;
  - a PR from the agents' App that changes `AGENTS.md` is a forbidden-path PR, whatever its footer
    says. A PR that links no issue is closed with the reason, and no agent starts.
- **AGENTS.md.** The "Learned rules" paragraph and the Agents bullets say that the coach reports in
  `coach-report` issues and only the owner changes the block.
- **Guard tests** (`workflows.spec.ts`):
  - the coach has no PR, push or file-writing output or tool;
  - its labels are `coach-report` only, in the `.md` and in the compiled lock;
  - its token reads only, and its App token may write issues only.

## Capabilities

### New Capabilities

(none)

### Modified Capabilities

- `agent-coach`: the coach writes one report issue and changes no file. The requirements on coach
  pull requests (origin proof, learned-block bounds, owner merge) are removed.
- `agent-pipeline`: no agent pull request changes `AGENTS.md`; the coach exception is removed.

## Impact

- `.github/workflows/agent-coach.md` and its lock.
- `scripts/agent-gate/`:
  - removed: `coach.ts`, `learned.ts`, their specs and an unused footer fixture;
  - changed: `paths.ts`, `decide.ts`, `facts.ts`, `plan.ts`, `markers.ts`, `step.ts`, `run.ts` and
    their specs;
  - scenarios: a new `coach-pr-refused.json`, and new notes in `coach-forged-footer.json`.
- `AGENTS.md` (prose only; the learned block is not touched).
- The label `coach-report` must exist in the repository before the first report (see design, open
  questions).
