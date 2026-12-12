## 0. Owner decisions

- [x] 0.1 Real issue-worker in the cloud with staged writes; graders code + judge + cost; tasks
  #45, #46, #48; first experiment learned rules on vs off, 2 repeats (owner, 2026-12-12).
- [x] 0.2 Open questions answered (owner, 2026-12-12): the interface contract goes into the task
  text, the same for both variants; the judge runs on the first repeat only in the first
  experiment; the eval's quota limit is 60%, as the coach's.

## 1. Prove the platform (stop and ask the owner if any task fails)

- [ ] 1.1 On the pinned gh-aw setup SHA, read `create_pull_request`'s handler and prove that
  staged mode writes nothing to GitHub and that the `agent` artifact still holds `aw-*.patch`;
  quote the lines in design.md
- [ ] 1.2 Prove that gh-aw v1.4.8 can import one prompt body into two workflows (or fall back to a
  guard test that the bodies match), with `gh aw compile --no-check-update`
- [ ] 1.3 Prove from the compiled lock that a code step can check out the base commit and overlay
  `.claude/` and `AGENTS.md` from `main` after gh-aw's own checkout and restore steps, before the
  agent starts

## 2. Task set and variants

- [ ] 2.1 `evals/tasks/{grouping,search,departure-time}/`: `task.json` (issue, PR, base, merge,
  hidden files, contract) and `task.md` (issue body plus the interface contract)
- [ ] 2.2 `evals/variants/rules-on.json` and `rules-off.json`
- [ ] 2.3 Tests under `scripts/`: every task's base and merge commits exist, its hidden files exist
  at the merge and not at the base, and nothing under `evals/` is an agent path

## 3. Eval and judge workflows

- [ ] 3.1 `agent-eval.md`: dispatch-only (`task`, `variant`), the worker's engine, tools, network,
  effort and timeout, shared prompt, all safe outputs staged, no App token, no `wake_gate`,
  concurrency `agent-eval`, quota step at 60%
- [ ] 3.2 The base-commit checkout and environment overlay step, and the grade job (verify, then
  hidden tests; `grade.json` and a job summary)
- [ ] 3.3 `agent-eval-judge.md`: the reviewer's prompt on the patch from an eval run's artifact,
  staged verdict, quota step at 60%
- [ ] 3.4 Guard tests in `workflows.spec.ts`: no write target, no `wake_gate`, no App token, staged
  outputs, quota limits registered in `QUOTA_LIMITS`; compile both locks

## 4. Runner and report

- [ ] 4.1 `scripts/evals/run.ts`: dispatch one run at a time, wait, dispatch the judge, download
  artifacts, accept `--tasks/--variants/--repeats`, refuse the weekday peak
- [ ] 4.2 Report writer: one row per run (verify, hidden tests, judge, AIC, time, turns, refused
  commands, verify launches, run link), a summary per variant, the run count stated; unit tests on
  recorded artifacts

## 5. First experiment (after the weekly z.ai reset, off-peak)

- [ ] 5.1 One repeat of both variants (6 runs); the owner decides whether to run the second
- [ ] 5.2 Second repeat (6 runs) and the report in `evals/results/`
