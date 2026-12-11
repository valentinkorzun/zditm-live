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
- **The gate holds the reviewer during a quota hole.** The Agent PR gate reads the same quota. While
  the share is at or above the reviewer's limit, it waits instead of dispatching the PR reviewer, so
  a quota hole does not use up a head's two review tries.
- **The gate starts a lost worker run again.** For an open issue labelled `agent` with no open agent
  PR, when the newest issue-worker run for that issue was skipped by the quota step or died on a
  z.ai 429 before it sent a PR, and the quota is below the worker's limit again, the gate re-runs
  that run, at most 3 attempts in all and one run per gate pass.
- Issue-worker runs carry the issue number in their run name, so the gate can tell which issue a run
  was for from GitHub's run list.
- The issue-worker wakes the gate when it ends, as the PR reviewer already does.
- The gate's safety-net cron moves off minutes 0 and 30, where GitHub documents that schedules are
  most often delayed.

## Capabilities

### New Capabilities

- `agent-quota`: how the agents and the Agent PR gate use the shared z.ai quota: the per-agent
  quota check before a run, the gate's reviewer hold, and the re-run of an issue-worker run that the
  quota stopped.

### Modified Capabilities

None. The gate's behaviour lives in `agent-pipeline`, which is still a delta of the unarchived
change `agent-runtime`; this change adds its quota rules as the new capability `agent-quota`, the
same way `agent-coach` does.

## Impact

- `.github/workflows/issue-worker.md`, `pr-reviewer.md`, `ci-doctor.md` and their lock files: a
  quota step, a combined top-level `if:`, the worker's run name and its gate wake-up job.
- `.github/workflows/agent-pr-gate.yml`: the z.ai key reaches the gate step as `ZAI_KEY`, used only to
  read the quota; the cron minute changes.
- `scripts/agent-gate/`: a quota module, a retry module, a reviewer hold in `decide`, and I/O in
  `run.ts`; their tests, and guard tests in `workflows.spec.ts`.
- The z.ai key `ANTHROPIC_API_KEY` is read by one more job, the gate, which runs only code from
  `main`.
