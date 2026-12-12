## 1. Quota reading (TDD)

- [x] 1.1 `scripts/agent-gate/quota.ts`: `parseQuota(answer)` returns `{ percent, resetAt }` from a z.ai
      monitor answer (the highest `TOKENS_LIMIT` percentage and its `nextResetTime`), or `null` for
      an unreadable answer or one with no `TOKENS_LIMIT`; `QUOTA_LIMITS` per workflow (worker 80,
      reviewer 90, CI doctor 70, coach 60). Tests first, red because the module does not exist;
      fixtures in `scripts/agent-gate/fixtures/zai-quota/`

## 2. Quota step in the z.ai workflows (TDD)

- [x] 2.1 Guard and behaviour tests in `scripts/agent-gate/workflows.spec.ts`: every workflow that
      imports `shared/zai.md` has a pre-activation step `zai_quota` whose script is the same in all
      of them except `LIMIT`, its `LIMIT` is `QUOTA_LIMITS[workflow]`, the key comes only through
      `env`, and its top-level `if:` requires `zai_quota_result == 'success'` (the issue-worker:
      and `issue_check_result`). Each workflow's script, run with a fake `curl` printing each 1.1
      fixture, exits 1 with a notice at or over the limit and 0 otherwise or when unreadable, and
      agrees with `parseQuota`. Red: no workflow has the step
- [x] 2.2 Add the step and the `if:` to `issue-worker.md`, `pr-reviewer.md` and `ci-doctor.md`;
      `gh aw compile` (v1.4.8); check that each lock has the step in `pre_activation` and the
      condition on `activation`

## 3. Reviewer hold (TDD)

- [x] 3.1 `decide`: with `quotaHold` set, where it would dispatch the reviewer it waits with that
      reason; every other action is unchanged. Tests first
- [x] 3.2 `facts.ts` and `run.ts`: the gate reads the quota once per pass with `ZAI_KEY` and sets
      `quotaHold` when it is at or over the reviewer's limit; `agent-pr-gate.yml` passes
      `ZAI_KEY: ${{ secrets.ANTHROPIC_API_KEY }}` to the gate step only. A test for the hold text
      and for no hold without a reading. Superseded by group 6: the owner decided the gate never
      holds the key

## 4. Worker re-run (TDD)

- [x] 4.1 `issue-worker.md`: `run-name: "Issue worker #${{ github.event.issue.number ||
      inputs.issue }}"`, and a `wake_gate` job as in `pr-reviewer.md`; guard tests for both (the
      existing `wake_gate` test covers both workflows)
- [x] 4.2 `scripts/agent-gate/retry.ts`: `classifyRun` (quota-skipped, z.ai 429, other) from the
      agent job's conclusion, the pre-activation annotations and the agent log text; tests on real
      log lines from run 48799868941
- [x] 4.3 `pickRerun`: the spec's rule (open `agent` issue with no open agent PR, nothing queued or
      in progress, newest run for the issue quota-skipped or 429, not named in a PR footer,
      `run_attempt` < 3, quota read and below the worker's limit; oldest issue first, one per pass).
      One test per condition, red first. The quota condition is replaced in 6.3
- [x] 4.4 `run.ts`: read the open `agent` issues, the issue-worker runs, and for the newest run of
      each candidate its jobs, annotations and agent log; call `POST /actions/runs/{id}/rerun`.
      The re-run pass runs even when there is no open agent PR. `--dry-run` prints it
- [x] 4.5 `agent-pr-gate.yml`: cron `13,43 * * * *`, with the reason in a comment

## 6. Rework after the owner's answers (TDD)

- [x] 6.1 Guard test in `workflows.spec.ts`: `agent-pr-gate.yml` references no `secrets.` other than
      `AGENTS_APP_PRIVATE_KEY` (its secrets on main) and never `ANTHROPIC_API_KEY`; red on `ZAI_KEY`.
      Then remove `ZAI_KEY`, `readQuota`, the quota field of the gate's facts and `quotaHold` in
      `quota.ts`
- [x] 6.2 `retry.ts`: `resetFromNotice`, `resetFromLog` (z.ai time, UTC+8: run 48799868941's
      `22:45:30` is 14:45:30 UTC) and `resumeAt` (5 hours after the run ended without either).
      Tests first
- [x] 6.3 `pickRerun` takes each candidate's resume time and the time now instead of a quota
      reading; `run.ts` reads the run's end, notices and log for it. Tests first
- [x] 6.4 `pr-reviewer.md`: `run-name: "PR reviewer #${{ inputs.pr }} ${{ inputs.head }}"`; guard
      test first; compile
- [x] 6.5 Review tries (design 5): `facts.ts` subtracts the gate-started reviewer runs of the PR and
      head that the quota skipped, and sets `quotaHold` until the newest one's reset; `run.ts` reads
      the reviewer runs' names, actors, jobs and notices. Tests first
- [x] 6.6 `npm run verify` exits 0; the lock files match `gh aw compile`
- [x] 6.7 A notice time more than 5 hours after the run ended is a stale reading and gives no
      time (5-hour fallback), not a wait until the next day. Test first; `npm run verify` again

## 7. Owner's recommendations (TDD)

- [x] 7.1 `resumeAt`: the reset plus 25 minutes for the notice, the 429 text and the 5-hour
      fallback; a stale notice gives the end of the run plus 30 minutes; the reviewer hold uses the
      same time. Tests first
- [x] 7.2 Marker after a quota skip: `(try N of 2; the previous run was skipped by the z.ai quota)`
      when the newest gate reviewer run for the head was skipped; `isReviewDispatched` still
      matches it. Tests first
- [x] 7.3 `npm run verify` exits 0; the lock files match `gh aw compile`

## 8. z.ai renamed the limit type (TDD, 2026-12-12)

- [x] 8.1 `parseQuota` reads `CREDIT_LIMIT` and `TOKENS_LIMIT`, takes the fullest and counts the
      limits read; `limitTypes` names the types an answer holds, reduced to A-Z, 0-9 and `_`. Tests
      first on fixtures `credit-under.json` (0% and 59%, the owner's answer), `credit-over.json`
      and `unknown-types.json`
- [x] 8.2 The quota step in all four workflows: the same reading, texts without "5-hour" ("fullest
      of N limits", reset time); no reading or a failed request is a `::warning` naming the types,
      and the run goes on. The skip notice still ends with `resets at HH:MM UTC; run skipped`, which
      the gate reads. Script tests first, seen failing on the old script
- [x] 8.3 `npm run verify` exits 0; the lock files match `gh aw compile`

## 9. The reset's date and likely window (TDD, 2026-12-12, design 8)

- [x] 9.1 `quota.ts`: `resetTime` gives `Sat 2026-12-12 15:52` in UTC; `skipNotice` and `goOnLine`
      take the run's now and name `likely the 5-hour limit` (reset up to 5 hours away) or `likely
      the weekly limit` (more), none for a reset that passed. Tests first
- [x] 9.2 `retry.ts`: a dated notice is that instant, stale only when it passed before the run
      ended; the `resets at HH:MM UTC` form is read as before. Tests first
- [x] 9.3 The quota step in all five workflows prints the same texts; the script tests give the
      reference the same moment, and were seen failing on a broken window text and date format
- [x] 9.4 `npm run verify` exits 0; the lock files match `gh aw compile`

## 5. Verify

- [x] 5.1 `npm run verify` exits 0; the lock files match `gh aw compile`
- [ ] 5.2 Live, after merge (the owner's): in the next quota hole, a skipped run shows the notice,
      the gate counts no try for a skipped reviewer run and waits for its reset, and a lost worker run
      is re-run after the reset
