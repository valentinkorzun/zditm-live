## Context

`main` is protected: PR only, Verify must be green and the branch up to date (`strict`), rules hold
for admins. Cloudflare Workers Builds deploys every push to `main` through its own GitHub App.
gh-aw v1.4.8 compiles a workflow `.md` (frontmatter and prompt) into a `.lock.yml`. The agent runs
with read-only permissions, and its writes (PRs, issues, comments, reviews, dispatches) go through
`safe-outputs` jobs that hold the write token. alerty-pl runs the same kind of team; this design
takes its proven parts and leaves out what zditm-live does not need yet.

Two GitHub rules shape the design:
- Events caused by `GITHUB_TOKEN` start no workflows, except `workflow_dispatch` and
  `repository_dispatch`. A PR or issue an agent creates therefore starts neither CI nor another
  agent by itself.
- Nobody may approve their own PR, so the PR author and the reviewer must be different identities.

## Goals / Non-Goals

**Goals:**
- An owner-labelled issue reaches a merged PR or an explained close with no human step.
- Every decision that can be code is code (gate, attempt counting, path checks); models only
  write code, review and diagnose.
- Each guard is checked by a test or by CI, not by a prompt alone.

**Non-Goals:** PR fixer, Cloudflare build watcher, z.ai quota gate, scheduled improvement work,
agents for human PRs.

## Decisions

1. **Engine: `claude` on z.ai.** `engine.id: claude`, `ANTHROPIC_BASE_URL:
   https://api.z.ai/api/anthropic`, `model: glm-5.4`, `fallback-models: [glm-5.3, glm-5.1]`,
   `CLAUDE_CODE_MAX_RETRIES: "6"`. These are the values alerty-pl runs on, where z.ai sometimes
   overloads one model at a time (529/1305). The settings shared by all agents live in
   `shared/zai.md` (network `api.z.ai`); the engine block is in each workflow, because gh-aw takes
   the engine from the importing file. The secret `ANTHROPIC_API_KEY` holds the z.ai key, and the
   gh-aw api-proxy keeps it out of the agent sandbox.

2. **Two identities: the App writes, `github-actions[bot]` reviews.** The issue-worker and
   ci-doctor set `safe-outputs.github-app` (`client-id: ${{ vars.AGENTS_APP_CLIENT_ID }}`,
   `private-key: ${{ secrets.AGENTS_APP_PRIVATE_KEY }}`), so their PRs, issues and comments come
   from `zditm-live-agents[bot]`. Events from an App token start workflows, so Verify runs on agent
   PRs and the `issues: labeled` trigger fires on ci-doctor's issues, with no PAT and no empty
   commit. The App is installed on `zditm-live` only, with Contents, Pull requests and Issues:
   Read and write (Metadata read is implied). It has no Workflows permission, so no agent can
   change `.github/workflows/`. Its tokens last one hour and are minted per run.
   Alternative: a fine-grained PAT in `GH_AW_CI_TRIGGER_TOKEN`. Rejected because it is tied to the
   owner's account, expires, and leaves agent PRs and reviews with one identity, so a real
   approval would be impossible.

3. **Verdict is a real review on the head commit.** The pr-reviewer uses the default
   `GITHUB_TOKEN` and submits through `submit-pull-request-review`: `APPROVE` for approve,
   `REQUEST_CHANGES` for changes, and `REQUEST_CHANGES` whose body starts `Reject:` for reject. The
   gate counts only reviews by `github-actions[bot]` whose `commit_id` equals the current head, so
   a verdict on an old head never counts. The required approval count in branch protection stays
   0: a required approval would block the owner's own PRs, which nobody can approve. The gate
   enforces approval for agent PRs.

4. **Gate is code, not an agent.** `.github/workflows/agent-pr-gate.yml` runs `node
   scripts/agent-gate/run.ts` (Node 24 runs TypeScript directly). `decide.ts` is a pure function:
   facts about one PR in, one action out (`wait`, `dispatch-review`, `update-branch`, `merge`,
   `send-back`, `give-up`). It is unit-tested in Vitest's `server` project. `run.ts` only reads
   facts from the GitHub REST API and carries out the action. Triggers: `workflow_run` of CI and PR
   reviewer (completed), a schedule every 30 minutes as a safety net, and `workflow_dispatch`. A
   single concurrency group, so that two gate runs never act on one PR.
   An agent PR is one authored by `zditm-live-agents[bot]` with the label `agent`; the gate never
   touches other PRs. The gate mints an App token (`actions/create-github-app-token`) for
   `update-branch` and merge, so that Verify runs on the updated head and CI runs on `main` after
   the merge. It dispatches workflows with `GITHUB_TOKEN`.

5. **The gate counts attempts.** On `send-back`, the gate counts this issue's closed unmerged
   agent PRs (body has `Closes #N`). At two it gives up instead: label `agent-gave-up`, a summary
   comment, close. Otherwise it comments the reason and dispatches the issue-worker with the issue
   number. A deterministic count cannot be talked out of the limit by a model.

6. **Allowed paths are enforced twice, from one list.** The issue-worker's
   `safe-outputs.create-pull-request.allowed-files` stops the patch at creation time. The gate
   checks again before merging, with the list in `scripts/agent-gate/paths.ts`. A unit test reads
   `issue-worker.md` and fails if the two lists differ.

7. **Who starts whom.**
   ```
   owner labels issue `agent` ──▶ issue-worker ──PR (as the App)──────────▶ CI Verify
   ci-doctor's issue (as the App) ─┘    ▲                                      │ workflow_run
                                        │ dispatch (send-back)                 ▼
   CI fails on main ─▶ ci-doctor                                      Agent PR gate
                                                          dispatch ┌──────┴──────┐
                                                                   ▼             ▼
                                                             pr-reviewer     merge / close
                                                             (verdict) ──workflow_run──▶ gate
   ```
   The issue-worker triggers on `issues: labeled` with `names: [agent]` and on `workflow_dispatch`
   with an `issue` input. ci-doctor triggers on `workflow_run` of CI on `main` with conclusion
   `failure`. It files the issue through `create-issue` as the App (label `agent`, title prefix
   `[ci-doctor] `, deduplicated by title); the label event starts the worker.
   gh-aw lets only people with write access start a workflow; bots must be listed in `on.bots`.
   The issue-worker lists `github-actions[bot]` (the gate's dispatch) and
   `zditm-live-agents[bot]` (ci-doctor's label); the pr-reviewer lists `github-actions[bot]`;
   ci-doctor lists both, since CI on `main` also runs after a merge by the App. The gate dispatches
   the pr-reviewer with two inputs, `pr` and `head`, and the review is pinned to that head
   (`commit-id`). Every agent uses `concurrency.queue: max`: the default keeps only the newest
   waiting run, which would drop one of two issues labelled close together.

8. **Lock files are checked in CI.** A CI step installs gh-aw at the pinned version, runs `gh aw
   compile`, and fails on `git diff --exit-code .github/workflows`. This catches a `.md` edited
   without recompiling. `.lock.yml` files are generated, so Prettier ignores them.

9. **Untrusted input.** Issue bodies and PR diffs may carry prompt injection. Limits: only the
   owner's (or the App's) label starts the worker; agents have read-only permissions; writes go only through
   typed safe-outputs with `max` counts and allowed labels; gh-aw threat detection stays on; the
   gate merges only after code checks.

10. **Repo setting:** "Allow GitHub Actions to create and approve pull requests" is turned on (API
    `actions/permissions/workflow`, `can_approve_pull_request_reviews: true`). Without it the
    reviewer's `APPROVE` with `GITHUB_TOKEN` is refused. The default workflow token stays
    read-only.

11. **The gate stops restarting a refused reviewer.** When z.ai refuses calls (429 on the quota,
    529 overloaded), a PR reviewer run dies in its first turns without a verdict. Its completion
    wakes the gate, the gate sees no verdict and dispatches the reviewer again: a loop that burns
    Actions minutes until the outage ends (alerty-pl, 2026-11-25: one gate run started 5 PR
    reviewers and 6 fixers in 48 minutes, each dead in 3 minutes). Rule, taken from alerty-pl's
    gate: when the last two PR reviewer runs each ended `failure` in under 8 minutes and the newer
    ended less than an hour ago, the reviewer counts as refused. `facts.ts` reports it as
    `reviewerRefused`, and `decide` returns `wait` with the time of the next try instead of
    `dispatch-review`. An hour after the newer failure the gate dispatches again, so an outage
    costs at most two dead runs an hour and the gate never stays shut. Like `reviewInProgress`, the
    fact covers all reviewer runs, because a dispatched run does not name its PR.

## Risks / Trade-offs

- **The worker and the reviewer are the same model family**, so their mistakes are correlated.
  Verify is the hard check, so tests decide merges, not the reviewer alone.
- **The App private key is a long-lived secret.** It lives only in repo secrets. Its blast
  radius is the App's permissions on this one repo, and protected `main` still requires a PR and
  green Verify. Rotation: generate a new key in the App settings and delete the old one.
- **App token in safe-outputs is less travelled than `GITHUB_TOKEN`** in gh-aw. The first
  end-to-end run (task 7) confirms the PR author, the CI start and the approval.
- **gh-aw moves fast** (v1.4.8 today). Pinning the version in CI keeps lock files reproducible;
  upgrades are deliberate.
- **z.ai quota**: a separate key means no competition with alerty-pl. A quota gate is added only if
  runs start failing on 429.
