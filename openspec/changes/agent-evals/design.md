## Context

See proposal.md for why. The issue-worker (`.github/workflows/issue-worker.md`, gh-aw v1.4.8, setup
pinned at `77d9990…`) starts only on an open issue labelled `agent`, opens a PR as the agents App,
and ends with `wake_gate`, which dispatches the Agent PR gate. None of that may happen in an eval.
The PR reviewer (`pr-reviewer.md`) reviews a real PR at a dispatched head. The z.ai quota step and
its per-workflow limits live in `scripts/agent-gate/quota.ts` and are pinned by
`scripts/agent-gate/workflows.spec.ts` (today: five z.ai workflows).

The three tasks, from `gh pr view` and `git log`:

| Task | Issue | Accepted PR | Merge | Base commit (parent) | Hidden tests |
|---|---|---|---|---|---|
| grouping | #45 | #61 | `ae4b904` | `56ff09f` | `src/lib/zditm/stops.spec.ts` |
| search | #46 | #67 | `e4d3d03` | `8c45f78` | `src/lib/zditm/stop-search.spec.ts` |
| departure time | #48 | #64 | `5e24dad` | `03f4ff6` | `src/lib/zditm/departure-time.spec.ts` |

The issues do not name the files or exports the hidden tests import (`groupStops` from
`./stops`, `searchStops` from `./stop-search`, `departureTime` from `./departure-time`, plus the
message keys #64 added). gh-aw v1.4.8 has a staged mode for safe outputs: `gh aw compile --staged`
forces it for all outputs, and the handlers check `isStagedMode(config)` per handler
(`push_to_pull_request_branch.cjs:538` at the pinned SHA). Whether `create_pull_request` in staged
mode still leaves the patch in the `agent` artifact is not yet proven.

## Goals / Non-Goals

**Goals:**
- Measure the production agent, not a look-alike: same sandbox, prompt, skills, limits, model.
- Make one comparison cheap to repeat: a variant is a named, single difference.
- Keep every eval write off GitHub and every result out of the agents' reach.

**Non-Goals:**
- No leaderboard and no other models or effort levels in the first experiment. The harness keeps
  the variant a named input so a model or effort variant can be added later as its own compiled
  workflow (the engine model is fixed at compile time).
- No change to the production pipeline, the gate's decisions or the agent paths.
- No statistics beyond counts: two repeats show direction, not significance.

## Decisions

1. **A separate eval workflow, sharing the worker's prompt.** `agent-eval.md` is dispatch-only
   (inputs `task`, `variant`), with the issue-worker's engine, tools, network, effort and timeout,
   and the issue-worker's prompt body imported from one shared file that both workflows use.
   No `issue_check`, no `wake_gate`, no App token. Alternative: an "eval mode" input on
   `issue-worker.md` itself. Rejected: it puts a switch that disables the gate wake-up into the
   production workflow, and every eval change would recompile production. If gh-aw cannot import a
   shared prompt body, a guard test asserts the two bodies are identical instead.

2. **Writes are staged.** Every safe output of `agent-eval.md` is staged; the patch is taken from
   the `agent` artifact (`aw-*.patch`), which gh-aw writes before safe outputs run. Task 1 proves
   this on the pinned version; if staged `create_pull_request` drops the patch or still writes,
   the work stops and the owner chooses (for example a fork repository for evals).

3. **Today's environment on the task's code.** The run is dispatched on `main` (so the workflow and
   lock are today's). A code step before the agent checks out the task's base commit and then
   restores today's agent environment from `main` on top: `.claude/`, `AGENTS.md`, and the
   variant's change. So the code is the task's past, and the rules, skills and prompt are the ones
   being measured. Hidden test files do not exist at the base commit, which keeps them hidden.
   Alternative: dispatch on a branch at the base commit. Rejected: that would run that commit's old
   workflow, skills and AGENTS.md, which is not what we measure.

4. **An interface contract in the task text.** Each task's text is its issue body plus one short
   contract (paths, exported names, message keys) that the hidden tests need. Both variants get
   the same text, so the contract cannot favour one. Without it, a correct solution with another
   function name fails every hidden test.

5. **Code grading without a model, in the same run.** A plain job after the agent: check out the
   base commit, apply the patch, `npm ci`, `npm run verify`, then add the hidden tests from the
   merge commit and run them with Vitest. It writes `grade.json` and a job summary. Read-only
   token, no secrets.

6. **The judge is the reviewer's prompt on the patch, staged.** `agent-eval-judge.md` imports the
   PR reviewer's prompt, reads the task text and the patch prepared by code from the eval run's
   artifact (no PR exists), and its verdict is a staged review. Same model and tools as the
   reviewer. Alternative: skip the judge. Rejected by the owner: "would the reviewer approve on
   the first try" is half of the cost story.

7. **The owner runs it locally with one script.** `scripts/evals/run.ts` (owner's `gh`) dispatches
   the eval runs one at a time, waits for each, dispatches the judge, downloads the artifacts and
   writes the report. It takes a subset (`--tasks`, `--variants`, `--repeats`) and refuses to start
   during the weekday peak (06:00–10:00 UTC).

8. **Files.** Tasks in `evals/tasks/<task>/` (`task.json`: issue, PR, base, merge, hidden files,
   contract; `task.md`: the text the agent reads). Variants in `evals/variants/<name>.json`.
   Results in `evals/results/<date>-<experiment>.md` plus the raw `grade.json` and judge verdicts.
   `evals/` is not in `ALLOWED_PATHS`, so the gate refuses any agent PR that touches it.

9. **Quota.** `agent-eval` and `agent-eval-judge` join `QUOTA_LIMITS` at 60%, like the coach, so an
   eval never takes the room production agents need. Concurrency group `agent-eval`: one eval run
   at a time.

10. **The first experiment.** Variants `rules-on` (AGENTS.md learned block as on `main` after #76)
    and `rules-off` (the block emptied). The prompt wording and 300 s timeout (#77) and the
    testing-skill additions (#78) are in both, because they are part of today's environment, so
    they are not what this experiment measures. 3 tasks × 2 variants × 2 repeats = 12 worker runs
    and 12 judge runs. The script can run one repeat first (6 runs) and stop.

## Risks / Trade-offs

- [Staged mode does not cover `create_pull_request`, or drops the patch] → Task 1 proves it on the
  pinned SHA before anything else is built; otherwise stop and ask the owner.
- [gh-aw restores `.claude/` or `AGENTS.md` after our checkout step and undoes the variant] → the
  grade job records a hash of AGENTS.md and the skills folder as the agent saw them; a test checks
  the step order in the lock.
- [Hidden tests couple to details the task did not ask for] → the interface contract names the
  imports; a failed hidden test is recorded by name, and the report separates "contract missed"
  from "behaviour wrong" when the owner reads it.
- [Nondeterminism with n = 2] → the report shows every run, not only averages, and says that two
  repeats show direction only.
- [Cost on z.ai Lite (about 12 × 100–170 AIC for the worker, plus judges)] → off-peak only, after
  the weekly reset, quota limit 60%, subset first.
- [The base commit's dependencies differ from main's] → the grade job and the agent both run
  `npm ci` on the base commit's lockfile; the environment overlay touches only `.claude/`,
  `AGENTS.md` and the variant.

## Migration Plan

Additive. Nothing in production changes. Rollback: delete the two eval workflows and their
`QUOTA_LIMITS` entries; `evals/` can stay as history.
