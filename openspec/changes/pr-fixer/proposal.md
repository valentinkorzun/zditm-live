## Why

When the PR reviewer asks for changes, or Verify fails, the gate closes the agent pull request and
the issue-worker does the whole issue again from an empty context. Both send-backs of the MVP so
far were small test defects (#57: a removed URL assertion; #63: a time test on `new Date()`), yet
each cost a full worker run: #56 cost 167 AIC and then 185 AIC for the redo (effort max); #48 cost
119 and then 31 (effort medium). alerty-pl fixes such a pull request in its own branch with a PR
fixer agent instead: on its PR #437 the fixer pushed the reviewer's change for about 50 AIC. On the
z.ai Lite plan (2,000 credits per 5 hours) a redo is the largest avoidable cost of a task.

## What Changes

- New agent workflow **PR fixer** (gh-aw, z.ai GLM-5.4, effort medium like the worker). The gate
  dispatches it with a pull request number and head commit; code prepares the gate's request, the
  reviewer's verdict, the Verify log and the diff before the model starts; the fixer pushes one
  commit to that pull request's branch and writes one comment.
- **The gate no longer closes an agent pull request on a fixable defect.** On "changes" from the
  reviewer, a failed Verify, or a conflict with `main`, the pull request stays open with the
  reviewer's `CHANGES_REQUESTED` review; the gate asks the PR fixer to fix it. The new head goes
  through Verify and the reviewer again, who reads the whole pull request diff at that head; an
  `APPROVED` review of the new head replaces the old verdict, and the gate merges.
- Fix attempts per pull request are bounded and counted by the gate's own comments. When they run
  out, the gate stops and hands the pull request to the owner (label and comment) instead of
  looping.
- Unchanged: a pull request that touches a forbidden path is still closed and sent back to the
  issue-worker (a fix would have to touch the forbidden file); "reject" from the reviewer still
  gives the issue up; the issue-worker's give-up after two closed pull requests stays.
- The fixer wakes the gate itself when it ends (as the worker and reviewer do), because a run the
  gate dispatched with `GITHUB_TOKEN` fires no `workflow_run`.

## Capabilities

### New Capabilities

- `pr-fixer`: the PR fixer agent: when it is started, what it is given, what it may write and
  where, how it ends (a pushed fix or "no fix"), and its bounds (quota, threat detection, one push
  and one comment per run).

### Modified Capabilities

- `agent-pipeline`: fixable defects (reviewer "changes", Verify failure, conflict with `main`) go
  to the PR fixer in the same pull request instead of closing it; only forbidden paths still close
  and send back; fix attempts are bounded and end with the owner; the agent write-target rule also
  covers the fixer.

## Impact

- New: `.github/workflows/pr-fixer.md` and its compiled `.lock.yml`.
- Gate: `scripts/agent-gate/` (`decide.ts`, `plan.ts`, `facts.ts`, `markers.ts`, `run.ts`, scenario
  fixtures), `.github/workflows/agent-pr-gate.yml` (no new trigger: the fixer's push runs CI, whose
  completion already wakes the gate).
- Guards: `scripts/agent-gate/workflows.spec.ts` (fixer target from the dispatch input, never `*`;
  allowed files equal `ALLOWED_PATHS`; quota step identical; effort setting).
- Docs: `AGENTS.md` (agents list), `openspec/specs/agent-pipeline/spec.md` on archive.
- Quota: one more z.ai agent; a fix run is expected to cost well below a full worker run.
