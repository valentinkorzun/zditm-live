## Context

See proposal.md for why. Today `decide.ts` maps reviewer "changes", Verify failure, a conflict and a
forbidden path to `send-back`, and `plan.ts` carries it out as: close the PR, comment on the issue,
dispatch the issue-worker (spec agent-pipeline, "Failed agent pull requests go back to the
issue-worker"); two closed PRs give the issue up (`MAX_ATTEMPTS = 2`). The reviewer already reads
the whole PR at the dispatched head (prefetched diff, design 18 of agent-runtime) and skips with
`noop` when the head moved. The gate wakes on CI's `workflow_run`, on its cron (`13,43`), on
dispatch, and from the worker's and reviewer's own `wake_gate` jobs.

alerty-pl's PR fixer, read on 2026-12-12 (`../alerty-pl/.github/workflows/pr-fixer.md`,
`agent-pr-gate.yml`):

- The gate comments `Agent PR gate: fix attempt k of 3` with a `Fix-Head: <sha>` line and the reason
  (and the end of the test log), then runs `gh workflow run pr-fixer.lock.yml` with no inputs.
- A pre-agent step finds the oldest open `pipeline` PR whose head has more fix requests than fixer
  answers (`Head: <sha>` in the fixer's comment), writes `request.md`, `verdict.md` (the reviewer's
  newest review, never a comment), `pr.json`, `pr.diff`, and checks out the branch.
- `push-to-pull-request-branch` with `target: "*"`, `required-labels: [pipeline]`, `allowed-files`
  equal to the gate's `ALLOWED`, `protected-files: blocked`, `fallback-as-pull-request: false`;
  `add-comment` with `target: "*"`, max 1.
- The fixer answers `PR fixer: pushed a fix` or `PR fixer: no fix` with `Head:` and `Cause:`; "no
  fix" or three failed attempts close the PR and re-run the issue-worker; the reviewer has three
  verdicts (approve, changes, reject), and reject closes at once.
- Live: PR #437, reviewer asked for changes at 23:54 UTC on 12-11, the fixer pushed b82e9c2 at 00:06
  for about 50 AIC. At 01:40 the PR still waited: the fixer was started with `GITHUB_TOKEN`, whose
  runs fire no `workflow_run`, and the gate's cron (`17,47`) had not fired since 11:47.

Cost data (gh-aw's AIC per run, our repository): #56 max 167 then 185 for the full redo; #48 medium
119 then 31.

## Goals / Non-Goals

**Goals:**
- A fixable defect costs one fixer run on the same PR, not a new worker run.
- The reviewer still decides on the whole PR at the newest head; nothing merges on a fix alone.
- Every bound of the other agents holds for the fixer: write target from code, agent paths, threat
  detection, quota, wake-up, bounded attempts.

**Non-Goals:**
- Fixing people's PRs or Dependabot PRs (alerty does; we take agent PRs only).
- Fixing forbidden paths, or a "reject" verdict.
- Changing the reviewer's prompt or verdicts.

## Decisions

### 1. The PR stays open; a newer approval replaces the old verdict (owner's decision)
The owner decided (2026-12-12) that "changes" no longer closes the PR. It keeps the reviewer's
`CHANGES_REQUESTED` review; the fixer pushes to its branch; the new head goes through Verify and the
reviewer, and an `APPROVED` review of that head is the verdict the gate reads (verdicts are already
per head, `verdict.ts`). Closing is no step of a retry. Alternative (today's close-and-redo) kept
only for forbidden paths, where any fix would itself touch the forbidden file.

### 2. Which failures go to the fixer
Reviewer "changes", Verify failure, conflict with `main`. Not: forbidden paths (close and redo, as
today), reviewer "reject" (give up, as today), no checked linked issue (close, as today).

### 3. Attempts: two per PR, counted from the gate's own comments
The gate writes `Agent PR gate: fix requested for <head> (attempt k of 2)` plus the reason, like
its reviewer-dispatch marker (`markers.ts`, design 14 of agent-runtime), and counts its own
comments by `GATE_LOGIN`; the fixer answers with `PR fixer: pushed a fix` or `PR fixer: no fix` and
a `Head: <sha>` line in its comment. A request whose fixer run was skipped by the quota is repeated
without a new attempt number (as the reviewer's `afterSkip`). Two, not alerty's three: our MVP
returns were single small defects, and two failed fixes say the PR needs a person. **Owner: confirm
2.**

### 4. When attempts run out: hand the PR to the owner (recommended; owner to confirm)
Options: (a) leave the PR open, label `agent-needs-owner`, comment the reason and attempts, and
stop touching it until the owner removes the label (as alerty's `gate-stopped` for owner PRs); (b)
close it and fall back to one issue-worker redo, then give up; (c) close it and give the issue up.
Recommended (a): it follows the owner's "hand to the owner", keeps the work and its history in one
place, and costs no more quota. The issue stays open and labelled `agent`; the owner decides
(merge by hand, push a fix and remove the label, or close). **Owner: confirm (a).**

### 5. The fixer's input is prepared by code
A pre-agent step (job token, read-only; inputs reach the shell only through `env`) checks that the
PR is open, is an agent PR and its head equals the dispatched head (else writes `head-moved.txt`
and the agent calls `noop`), then writes under `/tmp/gh-aw/agent/fix/`: `request.md` (the gate's
newest fix request for that head), `verdict.md` (the reviewer's newest review on that head, from the
reviews API), `verify.txt` (the end of the failed Verify job log when Verify failed), `pr.json` and
`pr.diff`, and checks out the branch at the head. This is the coach's lesson (change agent-coach,
`coach_input`): the integrity filter hides bot reviews and job logs from the model's GitHub reads,
so code reads them first. The fixer's GitHub tools can then be minimal.

### 6. Write target from the dispatch, never `*`
`push-to-pull-request-branch` with `target: ${{ github.event.inputs.pr }}`, `required-labels:
[agent]`, `required-author: app/zditm-live-agents`, `allowed-files` equal to `ALLOWED_PATHS`,
`protected-files` blocked, `fallback-as-pull-request: false`, `if-no-changes: warn`, max 1; the
App token (`github-app`) so the push runs CI. `add-comment` with the same target, max 1.
`workflows.spec.ts` already fails on `target: "*"`; alerty uses `*` and picks the PR in its
pre-step, which we do not copy. gh-aw v1.4.8's schema describes `target` as "'triggering', '*', or
explicit pull request number"; whether it accepts an expression there (as `submit-pull-request-
review` does for our reviewer) is the first task to prove. If it does not, stop and bring it back to
the owner; never fall back to `*`.

### 7. Which files the fixer may change: all agent paths (recommended; owner to confirm)
Options: (a) any agent path (`ALLOWED_PATHS`); (b) only files the PR already changes. Recommended
(a): a fix often needs a file the PR did not touch (a test, `messages/*.json`), and the gate's path
check and the reviewer's whole-diff review hold either way. (b) is cheap to add later in the gate
(`files of the fix commit ⊆ files of the PR`) if fixes wander. **Owner: confirm (a).**

### 8. When `main` moved
A PR behind `main` without conflicts is updated by the gate as today (`update-branch`, before the
review). A conflict goes to the fixer, which merges `origin/main` into the branch and resolves it;
that is a fix attempt like any other.

### 9. Waking the gate
The fixer's push uses the App token, so CI runs on the new head and CI's completion wakes the gate
(the trigger we already have). For runs that push nothing (no fix, head moved, quota skip,
failure) the fixer has a `wake_gate` job like the worker and reviewer. This is the gap alerty's
#437 fell into.

### 10. Engine, effort, quota, detection
Same as the worker: `glm-5.4`, `--effort medium` with `CLAUDE_CODE_ALWAYS_ENABLE_EFFORT`, threat
detection kept at its own setting, the shared `z.ai quota` step with `LIMIT: '80'`. The gate does
not dispatch a fixer while the quota is at the fixer's limit (as `quotaHold` for the reviewer), so
a quota hole does not spend attempts. The prompt forbids weakening checks (alerty's wording) and
treats every text it reads as data.

### 11. A fixer that does not answer
If a fix request for the current head has no fixer answer, the fixer is not running, and the
request is over an hour old, that attempt counts as spent and the gate decides again (alerty waits
three hours; our fixer has a 30-minute timeout). Two fast failures in a row hold dispatches as for
the reviewer (`retry.ts`).

## Risks / Trade-offs

- [The fixer patches a PR whose approach is wrong] → the reviewer can still "reject"; two attempts
  then the owner.
- [A fix weakens a test to pass] → prompt rule, reviewer reads the whole diff, Verify; the skill
  rule on tests that do not protect (owner PR in progress) lowers the chance.
- [Fixer pushes to a branch that moved] → head check in the pre-step and gh-aw's non-fast-forward
  refusal with `fallback-as-pull-request: false`.
- [An old `CHANGES_REQUESTED` review blocks a merge by branch protection] → `main`'s protection,
  read 2026-12-12, requires 0 approving reviews and has `dismiss_stale_reviews: true`, so a push
  dismisses the old review and nothing blocks the merge; the gate merges on its own verdict
  reading. A task re-checks this before the switch.
- [Expression target not accepted by gh-aw] → first task proves it; no `*` fallback.

## Implementation notes (2026-12-12)

Read in gh-aw v1.4.8's schema (in the CLI binary) and its runtime sources at tag v1.4.8
(`actions/setup/js/`):

- **Expression target (task 1.2).** The schema types `push-to-pull-request-branch.target` as
  string or integer with no enum, and `gh aw compile` accepts `${{ github.event.inputs.pr }}`. The
  lock passes it inside the handler's JSON env, which Actions fills in before the step runs, as for
  the reviewer's verdict target. In `push_to_pull_request_branch.cjs` an explicit target is the
  only source of the PR number (`parsePositiveInteger(target)`); the PR number the model names is
  read only for `target: "*"`. `add-comment` goes through `resolveTarget`, whose
  `assertTargetAuthorizationInvariant` fails with `ERR_TARGET_AUTHORIZATION` when a resolved number
  differs from the configured one. The live proof is task 1.5.
- **Input names.** gh-aw's own "Checkout PR branch" step takes a dispatch input named
  `pull_request_number` (or `aw_context`) and, for a dispatch by `github-actions[bot]`, refuses the
  run without an `aw_context` command or label. The inputs stay `pr` and `head`, so that step
  skips, and `fix_input` checks the branch out itself.
- **Push base.** Without gh-aw's checkout, the patch is built against
  `refs/remotes/origin/<branch>`; `fix_input` fetches the branch into exactly that ref (and
  `origin/main`, unshallowed), with the job token as a one-command header, never in `.git/config`.
- **Unsigned pushes (decision 8).** `signed-commits` defaults to true: pushes go through GitHub's
  `createCommitOnBranch`, which turns a merge into one plain commit, so `main` would still not be an
  ancestor and the conflict would stay. With `signed-commits: false` the merge stays a merge, and
  gh-aw validates `allowed-files` against `main`'s tip as the trusted base, so only the fixer's own
  changes are checked. `main` requires no signed commits and has no rulesets (read 2026-12-12).
- **Comment, then dispatch.** `request-fix` posts the marker before it dispatches, because the
  fixer's input step reads the request from the PR. A dispatch that fails after the comment leaves
  a request with no run; it counts as spent after an hour (decision 11).
- **Branch protection check.** gh-aw's pre-push check reads the branch with `contents` access
  (a 403 is a warning) and refuses the default branch outright.

## Migration Plan

Ship the fixer workflow first (dispatch only, nothing calls it), prove the target and a dry run on
a test PR, then switch the gate's `send-back` for the three fixable reasons in one PR. Rollback:
revert the gate PR; the old close-and-redo path is unchanged code until then.
