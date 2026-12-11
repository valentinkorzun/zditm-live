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
- **Code decides, AI proposes.** A model may write text and say yes or no. Code picks every
  target and action: which issue or pull request a write goes to, which commit a verdict is for,
  which issue a pull request closes, which paths may change, and whether to merge. Where a model's
  output names a target (`Closes #N`), code checks it against facts from GitHub before acting.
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
   gate counts a review by `github-actions[bot]` as the verdict on the current head only when its
   `commit_id` equals the head **and** it was submitted after the gate's own marker "reviewer
   dispatched for <head>" (decision 14). `commit_id` alone is not a record of what the reviewer
   read: on 2026-12-11 the reviewer approved `6c1ff62`, the gate's `update-branch` made `be1fc61`,
   and GitHub then reported the same review with `commit_id = be1fc61`; the gate merged PR #7
   without a new review. (The PR's own diff was byte-identical, so no unreviewed agent code
   shipped.) Whether GitHub also moves `commit_id` on other pushes is not known, so the gate does
   not rely on it. The marker is a fact the gate wrote when it asked for that exact head, and a
   review submitted before it cannot be about that head. alerty-pl was not exposed: its gate also
   requires the line `Head: <sha>` in the review body, written at review time. The rule covers
   every verdict (approve, changes, reject). The required approval count in branch protection stays
   0: a required approval would block the owner's own PRs, which nobody can approve. The gate
   enforces approval for agent PRs.

4. **Gate is code, not an agent.** `.github/workflows/agent-pr-gate.yml` runs `node
   scripts/agent-gate/run.ts` (Node 24 runs TypeScript directly). `decide.ts` is a pure function:
   facts about one PR in, one action out (`wait`, `dispatch-review`, `update-branch`, `merge`,
   `send-back`, `give-up`). It is unit-tested in Vitest's `server` project. `run.ts` only reads
   facts from the GitHub REST API and carries out the action. Triggers: `workflow_run` of CI
   (completed), `workflow_dispatch` (the PR reviewer's wake-up, decision 15), and a schedule every
   30 minutes as a second safety net. A
   single concurrency group, so that two gate runs never act on one PR.
   An agent PR is one authored by `zditm-live-agents[bot]` with the label `agent`; the gate never
   touches other PRs. The gate mints an App token (`actions/create-github-app-token`) for
   `update-branch` and merge, so that Verify runs on the updated head and CI runs on `main` after
   the merge. It dispatches workflows with `GITHUB_TOKEN`.

5. **The gate counts attempts, on a checked issue.** The linked issue of an agent PR comes from
   GitHub's own closing references (GraphQL `closingIssuesReferences`), the same list GitHub
   closes on merge, not from a regex over the agent-written body. It counts only when there is
   exactly one, open and labelled `agent`; otherwise the PR has no linked issue, the gate does not
   merge it, closes it with the reason and dispatches nobody. On `send-back`, the gate counts the
   checked issue's closed unmerged agent PRs (same source). At two it gives up instead: label
   `agent-gave-up`, a summary comment, close. Otherwise it comments the reason and dispatches the
   issue-worker with the issue number. A deterministic count cannot be talked out of the limit by
   a model.
   Found by the self-attack of 2026-12-11: the first `closes #N` anywhere in the body was trusted,
   so an injected agent could point the gate, and GitHub's auto-close on merge, at any issue.

6. **Allowed paths are enforced twice, from one list.** The issue-worker's
   `safe-outputs.create-pull-request.allowed-files` stops the patch at creation time. The gate
   checks again before merging, with the list in `scripts/agent-gate/paths.ts`. A unit test reads
   `issue-worker.md` and fails if the two lists differ. `paths.ts` refuses any path not in normal
   form (a `..` or `.` segment, an empty segment, a leading `/`); git refuses such paths today, but
   the gate does not rely on that.

7. **Who starts whom.**
   ```
   owner labels issue `agent` ──▶ issue-worker ──PR (as the App)──────────▶ CI Verify
                                        ▲                                      │ workflow_run
                                        │ dispatch (send-back)                 ▼
   CI fails on main ─▶ ci-doctor ─▶ issue `ci` (owner decides)        Agent PR gate
                                                          dispatch ┌──────┴──────┐
                                                                   ▼             ▼
                                                             pr-reviewer     merge / close
                                                             (verdict) ──dispatch───────▶ gate
   ```
   The issue-worker triggers on `issues: labeled` with `names: [agent]` and on `workflow_dispatch`
   with an `issue` input. Both paths pass one pre-activation step (code, before the agent) that
   reads the issue and stops the run unless it is open and labelled `agent`; the dispatch path had
   no such check, so a dispatched number was trusted. ci-doctor triggers on `workflow_run` of CI
   on `main` with conclusion `failure`. It files the issue through `create-issue` as the App
   (label `ci`, title prefix `[ci-doctor] `, deduplicated by title) and starts nothing: its input
   is CI logs, which can carry text from agent PRs, so it must not create work for agents by
   itself. The owner labels the issue `agent` to start the worker.
   gh-aw lets only people with write access start a workflow; bots must be listed in `on.bots`.
   The issue-worker lists `github-actions[bot]` (the gate's dispatch) only; the pr-reviewer lists
   `github-actions[bot]`; ci-doctor lists both, since CI on `main` also runs after a merge by the
   App. The gate dispatches
   the pr-reviewer with two inputs, `pr` and `head`, and the review is pinned to that head
   (`commit-id`). Every agent uses `concurrency.queue: max`: the default keeps only the newest
   waiting run, which would drop one of two issues labelled close together.

8. **Lock files are checked in CI.** A CI step installs gh-aw at the pinned version, runs `gh aw
   compile`, and fails on `git diff --exit-code .github/workflows`. This catches a `.md` edited
   without recompiling. `.lock.yml` files are generated, so Prettier ignores them.

9. **Untrusted input.** Issue bodies and PR diffs may carry prompt injection. Limits: only the
   owner's label starts the worker; agents have read-only permissions; writes go only through
   typed safe-outputs with `max` counts, allowed labels and targets set by code (decision 13);
   gh-aw threat detection stays on; the gate merges only after code checks. On a public repo
   gh-aw's GitHub MCP gateway filters what agents read at `min-integrity: approved` by default;
   every agent but the reviewer keeps that floor (decision 12).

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
    This rule measures how long a run took, not whether it gave a verdict, so it misses a slow
    failure: on 2026-12-11 the reviewer worked 16 minutes, could not read the diff and ended
    without a verdict, and the gate would have dispatched it again and again. alerty-pl has the
    same gap. Decision 14 bounds that case; this rule stays for provider outages, which hit every
    PR at once.

12. **The reviewer reads diffs below the default integrity floor.** On a public repo gh-aw sets
    `min-integrity: approved` when none is configured. The diff and changed files of any PR keep
    integrity `none` whoever wrote them (gh-aw `reference/integrity.md`, "Reviewing Pull Request
    Content"), so on 2026-12-11 the reviewer could read no diff, called `report_incomplete` and
    gave no verdict. `trusted-users` and `approval-labels` do not help: they raise PR metadata,
    not patches. The reviewer alone sets `tools.github.min-integrity: none`, with its reach cut to
    what it needs: GitHub tools limited to reading the pull request and its issue, bash limited to
    read-only commands on the checkout of `main` (no `git`, whose fetch of the PR head also failed
    in the sandbox), and a prompt that treats the diff as data, not instructions. It keeps one
    write, the verdict, which gh-aw's own example for such a reviewer leaves out; here the verdict
    is advice that the gate re-checks with code (paths, author, Verify, head, linked issue), so an
    injected approval can at worst pass bad code inside the allowed paths.
    alerty-pl's reviewer also runs at `none`, with all GitHub toolsets and a wide bash, reads the
    diff through `gh pr diff` in a pre-agent step, and may post verdicts on any PR (`target: "*"`,
    up to 5) while reading several PRs in one context. Rejected for zditm-live: a diff could make
    that reviewer vote on another PR. Also rejected: fetching the PR head to disk before the agent,
    which reaches the same content while hiding that the floor was lowered.

13. **Write targets are set by code.** Every agent safe-output that takes a target gets it from
    the trigger or the dispatch inputs: the reviewer's review goes to `inputs.pr` at
    `inputs.head`; the issue-worker's `close-issue` and `add-comment` go to the issue it was
    started for. No agent workflow uses `target: "*"`, and only `pr-reviewer.md` declares
    `submit-pull-request-review`, so no other workflow can produce a review the gate would read as
    a verdict. A unit test reads the workflow `.md` files and enforces both, so the rule is guarded
    by CI, not by memory.

14. **At most two reviews per head without a verdict.** Each time the gate dispatches the
    reviewer it comments on the PR `Agent PR gate: reviewer dispatched for <sha> (try N of 2)`.
    `facts.ts` counts the gate's own such comments for the current head; with two and no verdict,
    `decide` returns `wait` with the reason, and `plan` comments once that the PR needs the owner.
    The owner can close the PR or merge it by hand; a new head lifts the stop. A reviewer run the
    owner dispatches by hand leaves no marker, so its verdict does not count (decision 3). The marker is a fact the gate wrote, not a guess about the cause. Its
    author is `github-actions[bot]`, which other workflows can also write as; a forged marker can
    only lower the count left, so it stops the gate sooner (fail closed) and never keeps it going.
    The comments also show the owner in the PR what the gate did.

15. **The PR reviewer wakes the gate itself.** The gate dispatches the reviewer with
    `GITHUB_TOKEN`, so the reviewer's run belongs to `github-actions[bot]`, and its completion
    fires no `workflow_run`: the gate's trigger on "PR reviewer completed" never fired. On
    2026-12-11 the reviewer approved PR #7 at 11:12 and no gate run followed; the 30-minute
    schedule had not run once in about 90 minutes of the gate being enabled. The fix is code,
    not a model: the reviewer workflow ends with a job that always runs, after the verdict is
    published, and dispatches the gate with `GITHUB_TOKEN` (`actions: write` in that job only).
    `workflow_dispatch` is the exception to the `GITHUB_TOKEN` rule, so the gate starts. The
    dead `workflow_run` trigger on PR reviewer is removed so the workflow does not promise it.
    alerty-pl knows both gaps ("reruns made with GITHUB_TOKEN fire no workflow_run, and GitHub
    skips schedules for hours at times") and has its gate wait up to 40 minutes for the reviewer
    inside one run. Rejected here: it holds a runner while the model works. Also rejected:
    dispatching the reviewer with the App token, which would add Actions permission to the App.

16. **A reviewer run is finished for the gate once its verdict is published.** The `wake_gate`
    job of decision 15 runs inside the reviewer's own run, and so does gh-aw's `conclusion` job
    after it, so when the gate wakes the run is still `in_progress`. With no verdict the gate then
    waited "the PR reviewer is running" and nothing woke it again: PR #19, reviewer run
    48811700546 (agent job failed on its 20-minute timeout at 15:39:20, `wake_gate` 15:41:22,
    run completed 15:42:31), gate run 48816398368 logged `#19 86c8b49: wait (The PR reviewer is
    running.)`. The fact that matters is not the run's status but whether the jobs that publish
    the verdict are done. A reviewer run counts as running while its status is not `completed`,
    unless its jobs (`GET actions/runs/{id}/jobs`) show `agent`, `detection` and `safe_outputs`
    completed, or `wake_gate` started (it starts only after those three, `needs` plus
    `if: always()`). The `agent` job alone is not enough: the verdict is posted by
    `safe_outputs` after it, so treating the run as done at the end of `agent` would let the gate
    dispatch a second review before the first verdict lands. The same rule feeds the count of
    quota-skipped reviewer runs (zai-quota-gate decision 5), so a skipped run that wakes the gate
    is subtracted at once instead of looking like a try with no verdict; and decision 11 reads the
    `agent` job's conclusion and end for such a run, since the run's own conclusion is not set
    yet. alerty-pl's gate polls the reviewer inside one gate run for up to 40 minutes and never
    wakes from inside the reviewer, so it has no such race; it pays with a held runner (decision 15).

17. **Gate timelines are replayed as tests.** Unit tests check one decision at a time; every bug
    the live runs of 2026-12-11 found was in a sequence of events (a moved approval after
    `update-branch`, the wake-up race, a quota reset). `scripts/agent-gate/fixtures/scenarios/`
    holds recorded timelines from real runs (PR #7, #17, #19, worker run 48799868941), trimmed to
    the fields the gate reads, with no tokens. A harness replays each step through the same
    composition run.ts uses (`facts` → `decide` → `plan` for a PR, `rerunCandidates` →
    `classifyRun` → `resumeAt` → `pickRerun` for a re-run) and asserts the action and the writes
    at every step. Each scenario that covers a past bug fails on the code that had it. alerty-pl
    turns each live failure into a learned rule or a test of one rule (its `tests/`); a recorded
    timeline is the same idea one level up: the next live run should confirm, not search.

18. **The reviewer gets the diff before the agent starts.** alerty-pl's pr-reviewer has a step
    before its agent that writes each PR's metadata (`gh pr view --json`) and diff
    (`gh pr diff`) under `/tmp/gh-aw/agent/review/` and a `todo.md` listing them; the prompt
    reads those files. Ours does the same for its one PR: a step with `GITHUB_TOKEN` (read-only
    permissions) writes `/tmp/gh-aw/agent/review/pr.json` (title, body, head, base, closing
    issues, size), `pr.diff` and `files.txt`. The step compares the PR's head with the dispatched
    `head` input and, when they differ, writes `head-moved.txt` instead, so the prompt calls `noop`
    as it already must. Inputs reach the shell only through `env`. The prompt reads these files
    first and treats them as data; `pull_request_read` stays as the fallback when a file is
    missing, so the tools do not widen and `min-integrity: none` stays as it is. Integrity: the
    step reads with the job's token outside the MCP guard, so the files carry the same untrusted
    text the reviewer could already read at `none`; nothing new enters, it arrives without
    seven MCP round trips. Run 48811700546 made 7 `pull_request_read` calls and read 34 files
    before its 20 minutes ran out.

19. **The reviewer has its own guide.** An owner-only skill `.claude/skills/zditm-review/` says
    what to check in a PR of this repository and where specs and tests live, with paths a test
    checks (agent-coach decision 1). The reviewer prompt points to it. alerty-pl keeps its review
    rules in the prompt and `AGENTS.md`; a skill keeps the prompt short and loads only when used.

20. **No cap on thinking or request time yet; the timeout is the owner's call.** In run
    48811700546 z.ai answered 500 twice (15:23 and 15:27, each request hung about 4 minutes) and
    then the model streamed about 45,000 thinking tokens (15:30–15:38) until the 20-minute limit.
    Checked: gh-aw passes `engine.env` into the sandbox (`awf --env-all`), and Claude Code
    documents `API_TIMEOUT_MS` (request timeout). Not verified: whether Claude Code's thinking
    budget reaches z.ai's Anthropic endpoint for `glm-5.4`, and z.ai documents that GLM-5.4 and
    GLM-5.3 reject `thinking.type: disabled`. So nothing is set: a variable that z.ai ignores
    would look like a fix and change nothing, and one it rejects would fail every run. Decisions
    18 and 19 shorten the reading; the owner decides whether the reviewer's 20 minutes (alerty-pl:
    also 20) should grow.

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
- **The integrity floor may hide bot-written text from the issue-worker.** It keeps
  `min-integrity: approved`. The gate's send-back comment (`github-actions[bot]`) and the body of
  a ci-doctor issue (`zditm-live-agents[bot]`) may be filtered out for it. Not assumed either way:
  task 7.2 checks what the worker sees on a send-back. If it is filtered, the fix is
  `trusted-users` for that one bot on the issue-worker, not a lower floor.
- **One reviewer run per PR costs more quota** than alerty-pl's one run for all PRs; it is the
  price of keeping each verdict tied to the one PR the reviewer read.
- **The model's thinking is unbounded** (decision 20): a long thinking stream on a slow provider can
  still use up the reviewer's 20 minutes. The gate counts such a run as a try with no verdict and,
  after two, hands the head to the owner (decision 14).
- **Recorded timelines age** (decision 17): GitHub may add or rename fields. The fixtures keep only
  the fields the gate reads, so a rename shows up as a failing live run, not as a silent pass.
