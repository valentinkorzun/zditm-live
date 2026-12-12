## Context

The issue-worker, the PR reviewer and the CI doctor run Claude Code on z.ai (`glm-5.4`) under one
coding plan. The plan has a 5-hour token quota for the account. z.ai answers a request over it with
429 [1308] «Usage limit reached for 5 hour. Your limit will reset at <Beijing time>», and gh-aw's
agent then dies mid-run (run 48799868941 on 2026-12-11: 48 turns, then four 429s, no PR, at 14:22
UTC; the reset was 14:45:30 UTC).

z.ai has a free monitor endpoint, `GET https://api.z.ai/api/monitor/usage/quota/limit` with the key in
`Authorization`, that answers `data.limits[]` with `type: TOKENS_LIMIT`, `percentage` and
`nextResetTime` (epoch ms); by 2026-12-12 the type is `CREDIT_LIMIT` (see decision 1). alerty-pl reads it in every agent workflow (`scripts/zai_gate.py`) and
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
- A watching job that waits for a reset, and re-runs of the CI doctor (owner's decision).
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
   - Amended 2026-12-12: z.ai renamed the limit type. The owner's account answered two
     `CREDIT_LIMIT` entries (0% and 59%) and no `TOKENS_LIMIT`, so from at least 2026-12-11 22:58
     UTC every run logged "no token limit in the z.ai answer" and went on: the check was blind for
     a day without anyone seeing it. Now:
     - both types count, and the fullest limit decides. The plan's allowance has a 5-hour and a
       weekly limit, and the answer does not say which is which, so the texts say "fullest of N
       limits" and give its reset time, which shows the window;
     - no reading still lets the run go on (fail-open stays: a run that hits the quota costs a 429,
       not harm), but as a `::warning` in the run summary that names the limit types the answer
       held (types only, each reduced to A-Z, 0-9 and `_`), so the next format change is seen.
   - Known effect: when the weekly limit is the fullest, its reset can be days away. The gate then
     reads the skip notice as stale (decision 4) and re-runs the worker run 30 minutes after it
     ended; each re-run is skipped again at no model cost, and `MAX_RUN_ATTEMPTS` (3) ends the
     re-runs, leaving the issue to the owner. Left as is until a weekly hole shows it matters.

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

4. **The gate never holds the z.ai key; it reads the quota only from GitHub facts of the runs.**
   - Owner's decision, 2026-12-11: `agent-pr-gate.yml` keeps the secrets it had
     (`AGENTS_APP_PRIVATE_KEY`), and a guard test fails on any other `secrets.` reference and on
     `ANTHROPIC_API_KEY`. The key stays where it is used: the agents' own quota step.
   - The gate learns about the quota from the stopped runs themselves:
     - the quota step's notice, which GitHub keeps as a check annotation of the run's
       `pre_activation` job (`… resets at HH:MM UTC; run skipped`). HH:MM has no date: the reset is
       the first such time at or after the run ended, since z.ai's window is 5 hours. A time more
       than 5 hours after the end cannot be a reset: it means the reading still showed a reset
       that had already passed (alerty measured the reading lagging a reset by 11 to 23 minutes).
       Such a stale notice gives no reset time; the gate waits 30 minutes from the end of the run
       (owner's decision), as alerty waits 30 minutes past a notice. Moving the time to the next day
       would make the run wait almost 24 hours, and re-running at once would spend the attempts in
       minutes, since each skip wakes the gate again.
     - the z.ai 429 text in the agent job's log: `Your limit will reset at YYYY-MM-DD HH:MM:SS`.
       That time is z.ai's, UTC+8. Proof from run 48799868941: the log line stamped
       `2026-12-11T14:22:12Z` carries the request id `20261211222211…` (22:22:11, eight hours
       ahead) and says `reset at 2026-12-11 22:45:30`; the next worker run, 48806101760, passed its
       quota step at 14:47:09 UTC and its agent job ran from 14:47:46, so the window had reset by
       then. 22:45:30 UTC+8 is 14:45:30 UTC.
     - no time in either, and no stale notice: 5 hours after the run ended, the length of the
       window.
   - **A margin of 25 minutes after every reset time** (owner's decision): the gate starts the
     agent again at the notice's reset, the 429's reset or the 5-hour fallback, plus 25 minutes
     (`RESET_MARGIN_MS`). alerty measured the quota reading lagging a reset by 11 to 23 minutes; a
     re-run inside that lag meets the agent's own quota step, which skips it and spends an
     attempt. The stale notice's 30 minutes already count from the end of the run and get no
     margin on top.
   - The same time, with the margin, is where the gate stops waiting to dispatch the reviewer again
     after a quota skip (decision 5).
   - Pure functions in `scripts/agent-gate/retry.ts` (`resetFromNotice`, `resetFromLog`,
     `resumeAt`), tested on these strings.
   - `scripts/agent-gate/quota.ts` keeps `parseQuota` and `QUOTA_LIMITS` only as the reference the
     tests run the workflow step against; no gate code calls z.ai.
   - alerty: its gate reads no quota either; its retry workflow times re-runs from the reset in the
     429 text plus a minute, or the gate notice's reset plus 30 minutes, because its quota reading
     lags a reset by 11 to 23 minutes. We take the same sources and one margin of 25 minutes for
     all of them, just over alerty's measured lag; a re-run that still starts too early is skipped
     by the agent's own quota step, and the cap of 3 attempts bounds that.

5. **A reviewer run the quota skipped is not a review try, and the gate waits for its reset.**
   - The link between a gate marker and a reviewer run: the PR reviewer gets
     `run-name: "PR reviewer #<pr> <head>"` from its dispatch inputs, which only the gate (and the
     owner) set. The runs list then says which PR and head each run was for. Each run also carries
     `triggering_actor`: `github-actions[bot]` for the gate's dispatches, the owner's login for a
     hand dispatch.
   - Rejected links: the dispatch time (the gate dispatches first and comments after, so the run can
     be created before its marker, and two passes can dispatch within seconds); the run list
     filtered by time alone (a run does not say which PR it is for today: `run-name` is the
     workflow name, facts.ts already notes this).
   - The count does not pair markers with runs one to one. For a head: tries = the gate's markers
     for that head minus the completed reviewer runs named `PR reviewer #<pr> <head>`, started by
     `github-actions[bot]`, that the quota step skipped (`classifyRun` = `quota-skipped`), never
     below 0. Every gate marker comes with one gate dispatch for that head, and every skipped run of
     that name and actor is one of those dispatches, so the difference is the dispatches that
     reached the review. A hand dispatch is never subtracted.
   - Until the newest such skipped run's reset plus the margin (decision 4), the fact `quotaHold`
     names that time and `decide` waits where it would dispatch the reviewer. Without the wait, the woken
     gate would dispatch again at once and the quota step would skip again, in a loop until the
     reset.
   - Runs from before the run name existed carry no PR and head; they are never subtracted, so the
     count is as today for them.
   - When the newest gate run for the head was skipped by the quota, the next marker says so:
     `Agent PR gate: reviewer dispatched for <head> (try N of 2; the previous run was skipped by the
     z.ai quota)`, so two markers with the same try number read as intended (owner's decision).
     `isReviewDispatched` matches the marker by its start, so it still counts; a test proves it.
   - alerty: its gate dispatches a new reviewer pair "every minute of a hole" and counts nothing
     against it. We differ: the hole neither spends tries nor loops.

6. **The gate re-runs a worker run the quota stopped; GitHub's attempt count is the cap.**
   - The issue-worker gets `run-name: "Issue worker #<issue>"` (from the label event or the
     dispatch input), so the runs list says which issue each run was for. `gh aw compile` keeps a
     frontmatter `run-name` (checked).
   - A pure function in `scripts/agent-gate/retry.ts` takes the open `agent` issues, the open agent
     PRs' closing issues, the worker runs with their classification and reset time, the run ids
     named in agent PR footers, and the time now, and returns at most one run to re-run with its
     reason. The rule is the spec's list.
   - Classification is a pure function on what GitHub reports: a run whose `agent` job was
     `skipped` and whose pre-activation shows the quota notice is quota-skipped; a run whose
     `agent` job failed and whose log has Claude's final `"terminal_reason":"api_error"` with
     `Request rejected (429)` is a z.ai 429. `run.ts` reads the jobs, the pre-activation job's
     check annotations, and the agent job's log only for the newest run of each candidate issue.
   - The gate calls `POST /actions/runs/{id}/rerun`: same event, same inputs, a new attempt. The
     re-run passes the issue check and the quota check again before any agent starts.
   - **A GitHub re-run uses the first run's commit and workflow file.** A re-run does not pick up a
     change merged to `main` after the first try: not a new prompt, skill or quota step, and not a
     fix for what made the first try fail. A change that must reach the issue needs a new run (the
     owner removes and adds the label `agent`, or dispatches the worker).
   - The cap is the run's `run_attempt` (fewer than 3), a GitHub fact; no marker comment is needed.
   - alerty: a separate `agent-retry.yml` re-runs any agent run that died on a z.ai API error
     (429, 5xx) or was quota-skipped, at most 3 attempts, one per pass with a 5-minute stagger,
     and keeps watching for up to 45 minutes in one job. We differ: the gate does it, only for the
     issue-worker, one run per pass. The owner's first idea, a new dispatch per issue with a marker
     comment, would need its own count and would run the newest workflow; a re-run gets the count
     from GitHub.

7. **What wakes the gate for a re-run.**
   - The issue-worker gets a `wake_gate` job like the PR reviewer's (`needs` the agent, detection
     and safe-outputs jobs, `if: always()`, `actions: write` only, `gh workflow run
     agent-pr-gate.yml`). It runs after each worker run, also a skipped one. That pass usually finds
     the reset still ahead and does nothing.
   - The later pass, after the reset, comes from the cron or from any other gate trigger (CI, a
     reviewer's end). GitHub documents that `schedule` runs can be delayed under high load,
     especially at the start of each hour, and that queued jobs may be dropped; it advises another
     minute of the hour. On 2026-12-11 the `*/30` cron (minutes 0 and 30) did not fire in about 90
     minutes. The cron moves to `13,43 * * * *`. Whether that is enough is not known; see Risks.
   - alerty: `agent-retry.yml` is woken by `workflow_run` of every agent workflow, by a `7,37`
     cron, and its job watches for up to 45 minutes. We differ: no long-running job; the gate is
     woken by the worker's own end and by the cron.

8. **The reset carries its date, and the texts say which limit it likely is (owner, 2026-12-12).**
   - Run 48923357095 logged `71% used … resets at 15:52 UTC`, 12 hours away: the weekly limit,
     though the text could as well have meant today or in five days. The answer still does not name
     the window (two `CREDIT_LIMIT` entries with `percentage` and `nextResetTime` only).
   - The texts now say `resets Sat 2026-12-12 15:52 UTC` and, when the reset is ahead, `likely the
     5-hour limit` (up to 5 hours away) or `likely the weekly limit` (more). "Likely": it is inferred
     from the distance to the reset, not read from the answer.
   - The gate reads a dated notice as that instant and calls it stale only when it had passed by the
     end of the run. So a weekly stop waits for the weekly reset instead of being re-checked every 30
     minutes (and spending the three run attempts on it). Notices in the older `resets at HH:MM`
     form are read as before.

## Risks / Trade-offs

- [The cron is late or dropped after a reset] → the re-run waits for the next gate trigger. Each CI
  run, each reviewer end and each worker end also wakes the gate. The owner can dispatch the gate by
  hand. Owner's decision: no watching job for now.
- [z.ai changes its 429 text or the step's notice changes] → no reset time is read, and the gate
  waits 5 hours and the margin. The tests pin both texts.
- [A re-run starts before the window has really reset] → the 25-minute margin covers alerty's
  measured lag; past it, the agent's own quota step skips the run with a new notice and a new reset
  time, and the 3-attempt cap bounds the tries.
- [Review tries over-counted] → a skipped reviewer run is not subtracted when the owner re-ran it
  by hand (the actor is then the owner) or when it is no longer among the 20 newest reviewer runs
  the gate reads. The gate then counts more tries than reached a review, never fewer: it can ask
  the owner sooner, but never dispatches more than 2 real reviews. Accepted as safe (owner's
  decision).
- [A re-run runs an old workflow] → see decision 6; the owner starts a new run when a fix must reach
  the issue.
- [A re-run repeats an output] → a run named in an agent PR's footer is never re-run; a 429 run
  that sent only a comment or a label may repeat it, which is harmless.
- [A reviewer run's name is forged] → only the gate's token and the owner dispatch the reviewer; a
  run by any other actor is never subtracted.
- [A limit is wrong] → it is one number per workflow file, guarded by the test; a run that was
  skipped too early is re-run after the reset.

## Migration Plan

1. Ship the workflow steps, the reviewer try rule and the re-run together in one PR, with the
   lock files compiled. The gate gets no new secret.
2. After the merge, watch the next quota hole: a skipped run's notice, the gate's wait for the
   reviewer, and a re-run after the reset.

Rollback: revert the PR. Without the steps and the gate code, agents run as before.
