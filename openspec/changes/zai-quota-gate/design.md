## Context

The issue-worker, the PR reviewer and the CI doctor run Claude Code on z.ai (`glm-5.4`) under one
coding plan. The plan has a 5-hour token quota for the account. z.ai answers a request over it with
429 [1308] «Usage limit reached for 5 hour. Your limit will reset at <Beijing time>», and gh-aw's
agent then dies mid-run (run 48799868941 on 2026-12-11: 48 turns, then four 429s, no PR, at 14:22
UTC; the reset was 14:45:30 UTC).

z.ai has a free monitor endpoint, `GET https://api.z.ai/api/monitor/usage/quota/limit` with the key in
`Authorization`, that answers `data.limits[]` with `type: TOKENS_LIMIT`, `percentage` and
`nextResetTime` (epoch ms). alerty-pl reads it in every agent workflow (`scripts/zai_gate.py`) and
re-runs lost runs from a separate workflow (`scripts/agent_retry.py`, `agent-retry.yml`).

Our gate (`scripts/agent-gate/`) is code that reads GitHub facts and acts. Its triggers: CI
`workflow_run`, a `*/30` cron, and `workflow_dispatch` from the PR reviewer's `wake_gate` job
(agent-runtime decision 15). Runs started with `GITHUB_TOKEN` fire no `workflow_run`, so a gate-
dispatched worker's end wakes nobody today.

## Goals / Non-Goals

**Goals:**
- No agent starts when its run would likely die on the quota.
- A worker run that the quota stopped is started again after the reset, by code.
- A quota hole does not use up a PR's two reviewer tries and send it to the owner.

**Non-Goals:**
- Retrying the CI doctor or the coach. The CI doctor's next CI failure starts it again; a lost
  coach week waits for the next week. Revisit if that loses real work.
- A second model provider. That is a separate decision of the owner.
- Retrying runs that failed for reasons other than the quota or a z.ai 429.

## Decisions

1. **The quota step is inline shell with a short Python parse, written into each workflow.**
   - The step sits in `on.steps`, as the issue-worker's issue check already does. It runs `curl`
     with the key from `env` (`ZAI_KEY: ${{ secrets.ANTHROPIC_API_KEY }}`), parses the answer with
     `python3 -I`, and `exit 1` skips the run (`continue-on-error: true`; the top-level `if:` reads
     `zai_quota_result`). It prints the share and the reset time in UTC, computed in Python, not
     with GNU `date -d`, so the same script runs in the tests on macOS.
   - A shared import cannot carry it: `gh aw compile` (v1.4.8) refuses `on.steps` in an imported
     file ("field 'on' in shared workflows can only include import-safe fields"). So each workflow
     carries the block, and a guard test requires the same script in every z.ai workflow with only
     `LIMIT` different.
   - A node script would need a checkout of the repository in the pre-activation job, before the
     agent, and node setup on every run, including skipped ones. The inline step needs neither.
   - The step's behaviour is tested by running the script from each workflow file with a fake
     `curl` on `PATH` that prints a fixture answer, and the same fixtures go through the gate's
     TypeScript parser, so the two parsers cannot drift apart.
   - alerty: the same inline step, written into every workflow by `zai_gate.py` between
     `# zai-gate:begin/end` markers, with `--check` in its tests. We differ: we keep few workflows,
     so the block is written by hand and only checked by the test; no generator to maintain.

2. **Limits per agent: worker 80, reviewer 90, CI doctor 70, coach 60.**
   - A worker run is the longest (about 28 minutes for #14), so it needs the most headroom; a
     reviewer run is short and keeps the queue moving; the CI doctor and the coach can wait.
   - alerty: 90 for its pipeline agents (worker, fixer, reviewer, CI doctor…), 60 for the others.
     We differ for the worker because our measured worker runs took 20 to 40 minutes, so it needs
     more room than alerty's 10%. The numbers are a first guess;
     the coach can propose changes from evidence.

3. **In the issue-worker the quota step comes after the issue check, and the run needs both.**
   - The top-level `if:` becomes `issue_check_result == 'success' && zai_quota_result ==
     'success'`. The issue check costs one GitHub call; the quota check one z.ai call.
   - alerty: its script ANDs the gate's condition onto an existing `if:` and keeps the old one in
     a `# was:` comment. Same result; we write it by hand.

4. **The gate reads the quota too, with the z.ai key, and only for reading it.**
   - `agent-pr-gate.yml` passes `ZAI_KEY: ${{ secrets.ANTHROPIC_API_KEY }}` to the gate step.
     `scripts/agent-gate/quota.ts` parses the answer (pure, tested); `run.ts` fetches it once per
     pass. No model sees the key: the gate runs only code from `main` and never checks out PR code.
   - It uses the reading for two decisions: the reviewer hold (5) and the worker re-run (6).
   - alerty: its gate does not read the quota; its PR reviewer and fixer pairs go on being
     dispatched in a hole ("it dispatches a new pair every minute of a hole"), and its retry
     workflow times re-runs from the reset time in the 429 text or the gate's notice. We differ:
     one reading answers "is there quota now?" for both decisions, instead of timing guesses.

5. **The gate waits instead of dispatching the reviewer while the quota is at the reviewer's limit.**
   - New fact `quotaHold` in `PrFacts` (a reason string, '' when there is quota or no reading).
     `decide` returns `wait` with that reason where it would return `dispatch-review`. A wait posts
     no try marker, so it does not count toward the 2 tries of agent-runtime decision 14.
   - Without it, a hole spends both tries in minutes: the reviewer's own quota step skips the run,
     its `wake_gate` wakes the gate, no verdict exists, and the gate dispatches try 2, then waits
     for the owner.
   - alerty: no hold (see 4).

6. **The gate re-runs a worker run the quota stopped; GitHub's attempt count is the cap.**
   - The issue-worker gets `run-name: "Issue worker #<issue>"` (from the label event or the
     dispatch input), so the runs list says which issue each run was for. `gh aw compile` keeps a
     frontmatter `run-name` (checked).
   - A pure function in `scripts/agent-gate/retry.ts` takes the open `agent` issues, the open agent
     PRs' closing issues, the worker runs with their classification, the run ids named in agent PR
     footers, and the quota reading, and returns at most one run to re-run with its reason. The
     rule is the spec's list.
   - Classification is a pure function on what GitHub reports: a run whose `agent` job was
     `skipped` and whose pre-activation shows the quota notice is quota-skipped; a run whose
     `agent` job failed and whose job log has `Request rejected (429)` is a z.ai 429. `run.ts` reads
     the jobs, the pre-activation job's check annotations, and the agent job's log only for the
     newest run of each candidate issue.
   - The gate calls `POST /actions/runs/{id}/rerun`: same event, same inputs, a new attempt. The
     re-run passes the issue check and the quota check again before any agent starts.
   - The cap is the run's `run_attempt` (fewer than 3), a GitHub fact; no marker comment is needed.
     Each re-run shows on the issue's run list.
   - alerty: a separate `agent-retry.yml` re-runs any agent run that died on a z.ai API error
     (429, 5xx) or was quota-skipped, at most 3 attempts, one per pass with a 5-minute stagger,
     timed from the reset in the 429 text plus a minute, or the notice's reset plus 30 minutes (its
     quota reading lags a reset by 11 to 23 minutes), and it keeps watching for up to 45 minutes in
     one job. We differ: the gate does it, only for the issue-worker, and it waits for a quota
     reading below the limit instead of a clock; a lagging reading only delays the re-run. The
     owner's first idea, a new dispatch per issue with a marker comment, would need its own count;
     a re-run gets the count from GitHub.

7. **What wakes the gate for a re-run.**
   - The issue-worker gets a `wake_gate` job like the PR reviewer's (`needs` the agent, detection
     and safe-outputs jobs, `if: always()`, `actions: write` only, `gh workflow run
     agent-pr-gate.yml`). It runs after each worker run, also a skipped one. That pass usually finds
     the quota still full and does nothing.
   - The later pass, after the reset, comes from the cron or from any other gate trigger (CI, a
     reviewer's end). GitHub documents that `schedule` runs can be delayed under high load,
     especially at the start of each hour, and that queued jobs may be dropped; it advises another
     minute of the hour. On 2026-12-11 the `*/30` cron (minutes 0 and 30) did not fire in about 90
     minutes. The cron moves to `13,43 * * * *`. Whether that is enough is not known; see Risks.
   - alerty: `agent-retry.yml` is woken by `workflow_run` of every agent workflow, by a `7,37`
     cron, and its job watches for up to 45 minutes. We differ: no long-running job; the gate is
     woken by the worker's own end and by the cron.

## Risks / Trade-offs

- [The cron is late or dropped after a reset] → the re-run waits for the next gate trigger. Each CI
  run, each reviewer end and each worker end also wakes the gate. The owner can dispatch the gate by
  hand. If missed re-runs show up in the coach's weekly data, add a watching job as alerty does.
- [The z.ai monitor endpoint changes or stops answering] → the agents run as before (no reading
  means no skip), and the gate dispatches reviewers as before and re-runs nothing. The tests pin the
  answer format we read.
- [The quota reading lags a reset, as alerty measured] → the re-run comes later; it never comes too
  early, because the reading is the condition.
- [One more job holds the z.ai key] → the gate step gets it as an env variable and sends it only to
  `api.z.ai`; the gate runs only `main`'s code. GitHub masks secrets in logs.
- [A re-run repeats an output] → a run named in an agent PR's footer is never re-run; a 429 run
  that sent only a comment or a label may repeat it, which is harmless.
- [A limit is wrong] → it is one number per workflow file, guarded by the test; a run that was
  skipped too early is re-run after the reset.

## Migration Plan

1. Ship the quota module, the workflow steps, the reviewer hold and the re-run together in one PR,
   with the lock files compiled. The gate gets `ZAI_KEY` in the same PR.
2. After the merge, watch the next quota hole: a skipped run's notice, the gate's wait for the
   reviewer, and a re-run after the reset.

Rollback: revert the PR. Without the steps and the gate code, agents run as before.
