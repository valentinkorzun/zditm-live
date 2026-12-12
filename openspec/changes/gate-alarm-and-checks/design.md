## Context

The owner chose alarm option A (a waiting timer workflow inside GitHub) and asked to fix the
remaining gate-side holes from the pipeline map, checking every premise first. What was checked,
and how:

1. **The cron does not keep time, and a run with no runner blocks the group.**
   - `GET actions/workflows/agent-pr-gate.yml/runs` for 08:00–11:30 UTC on 2026-12-12 lists the
     schedule run 48952430254: created at 08:28:42 and cancelled at 11:08:35.
   - Its only job, `gate`, has `runner_name: ""` and no steps.
   - No other gate run was created in that window.
   - GitHub's concurrency with `cancel-in-progress: false` keeps one running and one pending run per
     group. A run that holds the group without a runner therefore blocks every later one.
2. **M6: the marker is real, and the gate merged a PR with it.**
   - gh-aw `setup/js/threat_detection_warning.cjs` at the pinned SHA
     `77d9990c6365a3aec005be071518ac236abafce5` returns `<!-- gh-aw-threat-engine-error -->` from
     `getThreatEngineErrorMarker()` for a tooling failure. It returns `<!-- gh-aw-threat-detected -->`
     for a finding.
   - `create_pull_request.cjs` puts the caution block at the top of the PR body.
   - The bodies of PRs #7 (fixture `fixtures/footers/pr7-issue-worker.json`) and #61 carry the
     engine-error block.
   - PR #61 was also labelled `agentic-threat-detected` by `zditm-live-agents[bot]` at 00:47:03.
   - The gate merged #61 at 00:53:57 after the reviewer's approval.
3. **M2: nothing in code stops a test deletion.**
   - `tests/**` and `src/**` are allowed paths (`paths.ts`), and Verify runs whatever tests remain.
4. **L5: the file list is capped.**
   - The gate reads `GET pulls/{n}/files`, which GitHub documents as at most 3000 files. `GET pulls/{n}`
     has `changed_files`, GitHub's own count.
5. **L7: `linkedIssue` is already strict.**
   - It reads GraphQL `closingIssuesReferences`, the issues GitHub closes on merge, never the body.
   - It accepts exactly one, `OPEN`, labelled `agent`.
   - The owner is the only collaborator (`GET collaborators`: `valentinkorzun admin`), so only the
     owner can add `agent`. Nobody else can add it.
   - Tightening further, for example matching the worker run's issue, would add reads but no
     protection: a PR can only close an issue the owner labelled.
6. **Reliability 4: a worker run with no PR leaves nothing.**
   - `rerunCandidates` skips outcome `other` and the last attempt, and nothing else looks at those
     runs.
7. **Reliability 5: no safe event for label removal.**
   - A PR's `unlabeled` event reaches only `pull_request` and `pull_request_target`.
   - `pull_request_target` is ruled out (it runs with secrets near PR data).
   - `pull_request` runs the workflow file from the PR's merge ref, so a PR could change what runs.
   - So the alarm, the cron or a hand dispatch picks the PR up.

## Goals / Non-Goals

**Goals:**

- The gate comes back on time after every wait whose end it knows.
- What code cannot clear goes to the owner, never to a merge.

**Non-Goals:**

- A new trigger for label removal (decision 7).
- Changes to the gh-aw workflows: `workflows.spec.ts` and the `.md`/`.lock.yml` files belong to
  another change.

## Decisions

1. **A wait carries its end; the pass sets one alarm.**
   - `facts.ts` computes `wakeTimes`, set only while each wait is ahead:
     - the reviewer's quota hold;
     - the refused reviewer;
     - the refused fixer;
     - the fixer's quota hold;
     - a pending fix request (its hour).
   - `decide.ts` puts the matching time on the wait as `until`.
   - `rerunStep` gives the earliest reset of a quota-stopped worker run.
   - `run.ts` collects these. Then `alarm.ts` `alarmCall` dispatches `gate-timer.yml` once, for the
     earliest future time, capped at 5 h 50 min: a GitHub-hosted job ends at 6 h. A time already
     passed needs no alarm, because the pass that sees it acts on it, so the timer cannot loop.
   - The timer's group `gate-timer` with `cancel-in-progress: true` keeps only the newest alarm.
     The newest pass knows best.
2. **The timer is small.**
   - It is started only by `workflow_dispatch`, has only `actions: write`, and has no checkout and no
     secrets.
   - `at` reaches the shell only through `env`, and it must match an ISO UTC pattern before `node`
     computes the sleep.
   - A dispatch with `GITHUB_TOKEN` is one of the events that token may start, in both directions.
3. **Stuck runs.**
   - Before it wakes the gate, the timer cancels gate runs whose status is `queued` and that were
     created more than 15 minutes ago. A gate run takes under a minute.
   - A run waiting on concurrency has status `pending` and is left alone.
4. **The hand-off order in `decide`.**
   - The checks go: `ownerHold`, then the threat marker, then the file count (before the coach: code
     cannot judge what it cannot see), then the coach, …
   - After that come the forbidden files and the inlang settings, which still send back, and then
     the test removal. A PR that is sent back anyway is not handed over.
   - A forged threat marker in an agent-written body can only stop the gate sooner.
5. **The test-removal rule.** It is simple and deterministic, on GitHub's `status` and `deletions`
   per file. A PR goes to the owner when:
   - a test path (`tests/**`, or `*.spec.*` / `*.test.*` scripts) is `removed`;
   - a test path is `renamed` away (a moved test can leave the test run);
   - a file under `tests/config/` (the repository's guard tests) has deleted lines.

   Adding and editing tests stays the agents' job. Taking checks away is the owner's.
6. **The file count.**
   - `pulls/{n}` `changed_files` must equal the files listed.
   - A missing count is a reason, never a pass, as for the other reads.
7. **The no-PR note.**
   - The newest worker run of an open `agent` issue with no open PR gets one gate comment on its
     issue, marked with its run id, when all of these hold:
     - it is completed;
     - it is named in no agent PR's footer;
     - it is either outcome `other` or on its last attempt.
   - Only the gate's own comments count for the "once".

## Risks / Trade-offs

- **A sleeping job per alarm.** Minutes are free on a public repository. A new pass replaces the
  alarm, so at most one sleeps.
- **The timer can also wait for a runner.** If it does, the cron is the backup, as before.
- **Two quota-stopped runs due in one pass.** Only one is re-run. The other waits for the next pass,
  which may be the cron.
- **The test rule hands over honest refactors** (a spec moved with its module). The owner merges
  those by hand. Such refactors are rare for these issues.
