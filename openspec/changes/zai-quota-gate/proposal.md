## Why

Every agent runs on one z.ai coding plan, which has a 5-hour token quota for the whole account. On
2026-12-11 four issue-worker runs for issue #14 used it up. The fourth run, 48799868941, worked for
about 7 minutes and then died on 429 [1308] «Usage limit reached for 5 hour», with no PR. Nothing
started the issue again after the reset; the owner had to. An agent should not start when the quota
cannot carry it, and an issue that lost its run to the quota should get a new run once the quota
resets, decided by code and not by a person or a model.

## What Changes

- **Quota step before each z.ai agent.** A pre-activation step in the issue-worker, the PR reviewer
  and the CI doctor reads the account's 5-hour quota from the z.ai monitor API, which spends no
  tokens. It skips the run when the used share is at or above that agent's limit: worker 80,
  reviewer 90, CI doctor 70; the future agent-coach gets 60. It prints the share and the UTC reset
  time. When the quota cannot be read, the run goes on. In the issue-worker it sits beside the
  existing issue check, and the run starts only when both pass.
- **The gate never holds the z.ai key.** It learns about the quota only from GitHub facts of the
  stopped runs: the quota step's notice (`resets at HH:MM UTC`) or the z.ai 429 text in the agent
  log (`reset at …`, z.ai time UTC+8), else 5 hours after the run ended. A guard test keeps any new
  secret out of the gate workflow.
- **A reviewer run skipped by the quota is not a review try.** Reviewer runs carry the PR number and
  head in their run name; the gate does not count a gate-started run for that head that the quota
  skipped, and waits for its reset instead of dispatching again.
- **The gate starts a lost worker run again.** For an open issue labelled `agent` with no open agent
  PR, when the newest issue-worker run for that issue was skipped by the quota step or died on a
  z.ai 429 before it sent a PR, and its reset time has passed, the gate re-runs that run, at most 3
  attempts in all and one run per gate pass. A re-run uses the first run's commit and workflow.
- Issue-worker and PR reviewer runs carry their issue, or their PR and head, in the run name, so the
  gate can tell from GitHub's run list what a run was for.
- The issue-worker wakes the gate when it ends, as the PR reviewer already does.
- The gate's safety-net cron moves off minutes 0 and 30, where GitHub documents that schedules are
  most often delayed.

## Capabilities

### New Capabilities

- `agent-quota`: how the agents and the Agent PR gate use the shared z.ai quota: the per-agent
  quota check before a run, reset times read from the stopped runs, review tries the quota skipped,
  and the re-run of an issue-worker run that the quota stopped.

### Modified Capabilities

None. The gate's behaviour lives in `agent-pipeline`, which is still a delta of the unarchived
change `agent-runtime`; this change adds its quota rules as the new capability `agent-quota`, the
same way `agent-coach` does.

## Impact

- `.github/workflows/issue-worker.md`, `pr-reviewer.md`, `ci-doctor.md` and their lock files: a
  quota step, a combined top-level `if:`, run names, and the worker's gate wake-up job.
- `.github/workflows/agent-pr-gate.yml`: the cron minute changes; no new secret.
- `scripts/agent-gate/`: reset-time and retry modules, the review-try rule in `facts`, and I/O in
  `run.ts`; their tests, and guard tests in `workflows.spec.ts`.
