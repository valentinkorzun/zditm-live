## 1. Alarm (item 1, reliability 1, 2 and 10)

- [x] 1.1 Tests first:
  - `alarm.spec.ts` (earliest time ahead, cap, nothing for passed times);
  - `decide.spec.ts` (waits carry `until`);
  - `facts.spec.ts` (`wakeTimes` for each known wait);
  - `step.spec.ts` (the re-run pass's reset);
  - the scenario `alarm-reviewer-quota-hold.json`, and `wakeAt` on `worker-429-rerun.json`.

  Each was seen failing on the old code.
- [x] 1.2 `alarm.ts`, `wakeTimes` in `facts.ts`, `until` in `decide.ts`, `wakeAt` in `step.ts`, and
      one timer dispatch per pass in `run.ts`.
- [x] 1.3 `gate-timer.yml`: dispatch only, `actions: write`, group `gate-timer`, input validated in
      `env`, sleep capped at 5 h 50 min, stuck queued gate runs cancelled, the gate dispatched.
      Guarded by `gate-workflows.spec.ts`, which runs the steps with a fake `sleep` and `gh`. It was
      seen failing without the file.
- [x] 1.4 `agent-pr-gate.yml`: the comments name the timer and keep the cron as the backup.

## 2. Owner hand-off (M6, L5, M2)

- [x] 2.1 Tests first:
  - `facts.spec.ts`: PR #7's real body, the threat-detected marker, the label, the file count, and
    removed, renamed and cut tests;
  - `decide.spec.ts`: the order of the checks;
  - the scenarios `pr61-threat-engine-error.json` and `tests-removed.json`.
- [x] 2.2 `threatProblem`, `filesProblem` and `testsProblem` in `facts.ts` and `decide.ts`.
      `changed_files` is added to the recorded scenarios (equal to their file lists).

## 3. Worker run without a PR (reliability 4)

- [x] 3.1 Tests first (`step.spec.ts`): which runs are noted, and once per run id.
- [x] 3.2 `stuckIssues` in `retry.ts`, `noPr` in `rerunStep`, `noPrNotes` and the marker
      `workerNoPr`, and `run.ts` reads the issue's comments and posts the note.

## 4. Checked, documented, not changed

- [x] 4.1 L7 `linkedIssue` (design 5) and reliability 5, label removal (design 7). The second is
      noted in `agent-pr-gate.yml`.

## 5. Verify

- [x] 5.1 `npm run verify` green, and a read-only `run.ts --dry-run` against the live repository.
