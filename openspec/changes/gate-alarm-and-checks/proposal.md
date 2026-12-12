## Why

The pipeline map of 2026-12-12 (`docs/pipeline-map.md` §4, kept locally) listed the gate-side holes
that were still open after close-h1-h2. Each premise was checked against the code, the run data and
the pinned gh-aw v1.4.8 first (design.md); these are the ones that held:

- **The gate's clock is GitHub's cron, which does not keep time.** The gate's own schedule fired
  once in two days, and that run (48952430254) never got a runner: it held the gate's concurrency
  group from 08:28 to 11:08 UTC on 2026-12-12 until it was cancelled by hand. Every wait with a known
  end (a z.ai quota reset, a refused reviewer or fixer, a fix request's hour, a worker re-run) came
  back only by luck or by hand.
- **M6.** gh-aw opens the PR even when its threat detection crashes. It puts a warning block and
  `<!-- gh-aw-threat-engine-error -->` on top of the body. PR #61 had that block and the label
  `agentic-threat-detected`, and the gate merged it at 00:53:57.
- **M2.** An agent PR may change `tests/**`, so it may delete the test that would fail it. Only the
  reviewer, a model, stood in the way.
- **L5.** `GET pulls/{n}/files` lists at most 3000 files. The path check read only that list.
- **Reliability 4.** A worker run that ends without a PR, and that the quota re-run does not cover,
  leaves nothing on the issue.

## What Changes

- **Alarm.** When the gate's decision is a wait with a known end, it dispatches the new workflow
  `gate-timer.yml` with the earliest such time in the pass. The timer sleeps until then (at most
  5 h 50 min), cancels gate runs queued for over 15 minutes, and dispatches the gate. The cron stays
  as the backup.
- **Owner hand-off.** The gate labels `agent-needs-owner`, comments and never merges an agent PR
  that:
  - carries a gh-aw threat marker or the label `agentic-threat-detected`;
  - has more changed files than GitHub lists;
  - removes or renames a test, or removes lines from `tests/config/`.
- **No-PR note.** The gate comments once on an `agent` issue whose newest worker run ended without a
  PR and will not be re-run.
- **Checked and documented, not changed:**
  - `linkedIssue` (L7): it is already GitHub's own closing references, with exactly one open issue
    labelled `agent`.
  - Removing `agent-needs-owner` wakes nothing (reliability 5): no safe event sees PR labels. The
    alarm, the cron or a hand dispatch picks the PR up.

## Capabilities

### New Capabilities

(none)

### Modified Capabilities

- `agent-pipeline`: the gate wakes itself at known wait ends, hands threat-flagged, test-removing
  and over-long PRs to the owner, and notes worker runs that ended without a PR.

## Impact

- `.github/workflows/gate-timer.yml` (new); comments in `.github/workflows/agent-pr-gate.yml`.
- `scripts/agent-gate/`:
  - `alarm.ts` (new);
  - `facts.ts`, `decide.ts`, `step.ts`, `retry.ts`, `markers.ts` and `run.ts`;
  - specs, including the new `gate-workflows.spec.ts` and `step.spec.ts`;
  - three new gate scenarios.
- Actions minutes: one sleeping job per alarm. The repository is public, so standard GitHub-hosted
  runners cost nothing.
