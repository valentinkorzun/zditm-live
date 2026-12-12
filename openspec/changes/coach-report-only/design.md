## Context

The agent-coach (change agent-coach, hardened by harden-agent-workflows) ran weekly and opened one
PR that changed `tests/**` and the learned block of `AGENTS.md`. To keep that safe, the gate had:

- a proof that the PR came from the coach: the gh-aw footer, and the Actions run it names
  (`coach.ts`);
- `COACH_PATHS` and the learned-block bounds (`learned.ts`);
- `decideCoach` with its own `close` action, and a "waits for the owner" note.

On 2026-12-12 the owner decided that the coach only reports. The owner changes tests, `AGENTS.md`
and skills themselves.

## Goals / Non-Goals

**Goals:**

- The coach changes nothing in the repository; its whole output is one issue, or noop.
- No agent PR can change `AGENTS.md`, whatever it claims to be.
- Less gate code to trust.

**Non-Goals:**

- The owner's local tooling, which turns a report into changes. The owner handles it themselves.
- The CI path lock for App PRs in `ci.yml`, a parallel change.
- Changing how the coach collects its data (`coach_input`), its quota step or its schedule.

## Decisions

### 1. Remove the coach-PR path from the gate, do not keep it dormant

Evidence that the path is dead weight once the coach opens no PRs:

- The coach lock has no `create_pull_request` handler any more, so no coach run can open a PR. A
  PR whose footer names `agent-coach` would be a forgery or a leftover, and neither should get
  more rights than any other agent PR.
- A dormant path would still be live code. Before this change, the scenario
  `coach-pr-refused.json` went into `decideCoach`: the gate proved the PR the coach's from a real
  run id and handled `AGENTS.md` under the coach rules (it closed the PR only because `AGENTS.md`
  was not read). A test with the same files and a green Verify would have reached "waits for the
  owner" with `AGENTS.md` changed.
- The parallel CI lock allows App PRs no `AGENTS.md`, so a dormant gate path could never pass CI.
  Two rules that disagree are worse than one.
- No coach PR is open (checked 2026-12-12), so no PR depends on the old path.

Removed: `coach.ts` and `coach.spec.ts`, `learned.ts` and `learned.spec.ts` (no other user),
`COACH_PATHS`, `PrFacts.coach` and `PrFacts.learnedProblem`, `Raw.coachRun` and `Raw.agentsMd`, the
`close` action, `coachWaits` and `isCoachWaits`, and run.ts's read of the coach run and of
`AGENTS.md`. The PR footer fixture `pr24-issue-worker.json` was only used by `coach.spec.ts`.

Kept:

- `workflowOfBody` was coach-only, so it goes with `coach.ts`.
- The `<!-- learned:start -->` and `<!-- learned:end -->` markers stay in `AGENTS.md` as the
  owner's format. No code reads them now.

A PR from a former coach run now falls into the normal path. It links no issue, so the gate closes
it with the issue reason, comments on the PR and starts no agent (plan.ts: send-back with no
issue). Had it linked an issue, `AGENTS.md` would be a forbidden file.

### 2. One issue, label `coach-report`, `max: 1`, noop when nothing repeats

`create-issue` with `title-prefix: '[agent-coach] '`, `labels: [coach-report]`,
`allowed-labels: [coach-report]` and `max: 1`. Never `agent`: only the owner decides what agents
work on (AGENTS.md, L6 tripwire in `workflows.spec.ts`). `noop` stays, with `report-as-issue: false`.

### 3. `allowed-labels` on create-issue is a request, not a wall (gh-aw v1.4.8)

Read in the source of gh-aw v1.4.8:

- `actions/setup/js/create_issue.cjs` (line ~1004) builds the labels as the configured `labels`
  plus the model's own `labels`, then sanitizes them. It never filters them against
  `allowed_labels`.
- `allowed_labels` is read only by `safe_output_processor.cjs`, which `create_issue` does not use.
- The compiler turns `allowed-labels` into tool-description text: "Only these labels are
  allowed".

So the coach model could still ask for the label `agent` on its report. ci-doctor has the same
gap today. The guard tests pin what this repository controls: the configured labels, and the
compiled handler config. The wall that matters is whether a label added by the agents' App can
start the issue-worker. The worker allows only `github-actions[bot]` among bots (`bots:` in
`issue-worker.md`), and gh-aw's role check runs for the App actor. That was not verified live for
an App-added label here; it is an open question.

### 4. The coach loses `edit`, `npx`, `find` and `npm ci`

With no PR output, an edited file goes nowhere. But `npx vitest` and `find -exec` still run code
from the checkout, inside a job that holds the z.ai key in its proxy. Read-only commands
(`cat`, `ls`, `grep`, `head`, `tail`, `wc`, `jq`, `date`) are all a reporter needs. `coach_input`
imports only Node built-ins, so `npm ci` goes too.

## Risks / Trade-offs

- **Fewer tested suggestions.** The coach no longer runs a suggested test, so a suggestion can be
  wrong. The owner (or their local tooling) runs it before adopting it. Accepted: the owner decided
  reports only.
- **The model can add labels the config does not list** (decision 3). Mitigation: a follow-up
  change can make the issue-worker require that the `agent` label was added by the owner (issue
  events API). That change is out of scope here.
- **A missing `coach-report` label.** GitHub may refuse or silently create a label that does not
  exist. The owner creates it once before the next Sunday run.

## Migration Plan

Merge, then create the label `coach-report` once. The next scheduled run (Sunday 12:05 UTC), or a
manual dispatch, writes the first report. Rollback: revert the PR. The old lock and gate code come
back together.

## Open Questions

- Should the issue-worker check who added `agent` (decision 3), for ci-doctor and the coach alike?
- Does the owner want the old coach-PR text in `openspec/specs/agent-coach/spec.md`'s Purpose
  rewritten at archive time? (The delta below changes the requirements; the Purpose follows when
  the change is archived.)
