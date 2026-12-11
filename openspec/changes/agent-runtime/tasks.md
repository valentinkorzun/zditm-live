## 1. gh-aw setup

- [x] 1.1 Run `gh aw init --no-mcp --no-agent`; keep `.gitattributes`; drop the Copilot VS Code settings and the dispatcher skill (a Copilot router that loads prompts from gh-aw `main` at run time; nothing here reads `.github/skills/`); add `.github/workflows/*.lock.yml` to `.prettierignore`; `npm run verify` exits 0
- [x] 1.2 Add `.github/workflows/shared/zai.md` (network `api.z.ai`, comment with the engine block) per design 1
- [x] 1.3 Turn on "Allow GitHub Actions to create and approve pull requests" via API (design 10); create labels `agent` and `agent-gave-up`; confirm with `gh api`
- [x] 1.4 Owner creates the GitHub App `zditm-live-agents` per design 2 (no webhook; Contents, Pull requests, Issues: Read and write; installed on `zditm-live` only), then stores the client id as variable `AGENTS_APP_CLIENT_ID` and the private key as secret `AGENTS_APP_PRIVATE_KEY`; `gh variable list` / `gh secret list` show both names

## 2. Gate decision (TDD, Vitest `server` project)

- [x] 2.1 Include `scripts/**/*.spec.ts` in the `server` test project; a trivial failing spec proves it is picked up, then remove it
- [x] 2.2 `scripts/agent-gate/paths.ts`: allowed-path check per the spec "Agent pull requests change allowed paths only"; tests first (allowed, each forbidden example, mixed)
- [x] 2.3 `scripts/agent-gate/verdict.ts`: the newest `github-actions[bot]` review whose commit is the head → approve (`APPROVED`), changes (`CHANGES_REQUESTED`), reject (`CHANGES_REQUESTED` with body starting `Reject:`), none; tests first (old head ignored, human review ignored, `COMMENTED` ignored)
- [x] 2.4 `scripts/agent-gate/decide.ts`: facts → `wait | dispatch-review | update-branch | merge | send-back | give-up` covering every scenario of "Gate merges only fully checked…", "Failed agent pull requests go back…" and "Agents give up…"; tests first, one per scenario
- [x] 2.5 Mutation proof: break each rule in `decide.ts` in turn, see its test fail, restore

## 3. Gate workflow

- [x] 3.1 `scripts/agent-gate/run.ts`: list agent PRs (author `zditm-live-agents[bot]` + label `agent`), gather facts via REST, run `decide`, carry out the action (merge squash and `update-branch` with the App token; dispatch `pr-reviewer` (inputs `pr`, `head`) / `issue-worker` (input `issue`) with `GITHUB_TOKEN`; comment, label, close); `--dry-run` prints actions only
- [x] 3.2 `.github/workflows/agent-pr-gate.yml`: triggers `workflow_run` (CI, PR reviewer), schedule every 30 min, `workflow_dispatch`; mints the App token with `actions/create-github-app-token`; one concurrency group; minimal permissions
- [x] 3.3 Dry-run `run.ts` locally against the repo with no agent PRs open; it reports nothing to do and exits 0
- [x] 3.4 Refused-reviewer guard (design 11): `reviewerRefused` in `facts.ts` from the last two PR reviewer runs, `decide` waits with the next try time instead of `dispatch-review`; tests first, one per scenario of "Gate stops restarting a refused reviewer"; mutation proof
- [x] 3.5 Checked linked issue (design 5): `facts.ts` takes the PR's closing issues from GraphQL `closingIssuesReferences` (open PR and closed attempts alike) and keeps a linked issue only when there is exactly one, open and labelled `agent`; `decide` does not merge a PR without one, and `plan` closes it with the reason and dispatches nobody; drop `linkedIssue`'s body regex; tests first, one per scenario of "Gate merges only fully checked…" and "Failed agent pull requests go back…" that names the linked issue; mutation proof
- [x] 3.6 `paths.ts` refuses paths not in normal form (`..` or `.` segment, empty segment, leading `/`) per the scenario "Path that is not in normal form"; tests first
- [x] 3.7 Review limit per head (design 14): `plan` comments the marker on each `dispatch-review`; `facts.ts` counts the gate's markers for the current head; `decide` waits after two without a verdict, and `plan` comments once that the PR needs the owner; tests first, one per scenario of "Gate stops after two reviews of one head without a verdict"; mutation proof
- [x] 3.8 Guard test over `.github/workflows/*.md` (design 13): only `pr-reviewer.md` declares `submit-pull-request-review`, and no agent workflow has a safe-output with `target: "*"`; see each check fail on a deliberate violation (the issue-worker's current `target: '*'` is the first red), then pass after 4.6
- [x] 3.9 Gate wake-up (design 15): `pr-reviewer.md` ends with a job that always runs after the verdict is published (success or failure) and dispatches `agent-pr-gate.yml` with `GITHUB_TOKEN`, `actions: write` in that job only; drop `PR reviewer` from the gate's `workflow_run`; a guard test in `workflows.spec.ts` checks the job exists and runs on any outcome, red first; recompile; live proof is the merge of PR #7 in 7.1 with no manual dispatch (pending). Done: job `wake_gate` (`needs: [agent, detection, safe_outputs]`, `detection-gate: status-only`, `if: always()`, `actions: write` only), 3 guard tests red first
- [ ] 3.10 Verdict only after the gate's marker (design 3, 14): `facts.ts` counts a `github-actions[bot]` review as the head's verdict only when its `commit_id` is the head and it was submitted after the gate's newest marker for that head; no marker means no verdict; covers approve, changes and reject; tests first, one per scenario of "Reviewer gives one verdict per head commit" and "GitHub moves an approval to a newer head" (the PR #7 timeline as a fixture); mutation proof

## 4. Agents

- [x] 4.1 `issue-worker.md`: triggers per design 7; reads AGENTS.md, `openspec/specs/`, the issue; must add or update a test; `safe-outputs.github-app` (design 2); `create-pull-request` (label `agent`, `allowed-files` = paths.ts list, protected files blocked), `close-issue`, `add-comment`, `noop`
- [x] 4.2 Test that `issue-worker.md` `allowed-files` equals the list in `paths.ts` (design 6); see it fail on a deliberate mismatch
- [x] 4.3 `pr-reviewer.md`: `workflow_dispatch` with `pr` input; reads the diff, linked issue and specs; default `GITHUB_TOKEN`; safe-outputs `submit-pull-request-review` (max 1; APPROVE / REQUEST_CHANGES / REQUEST_CHANGES with `Reject:`; names the head commit) per design 3
- [x] 4.4 `ci-doctor.md`: `workflow_run` of CI on `main`, failure only; `safe-outputs.github-app`; `create-issue` (label `agent`, prefix `[ci-doctor] `, dedupe by title); the label starts the worker (label changed to `ci` by 4.7: ci-doctor no longer starts work)
- [x] 4.5 `gh aw compile` with zero errors in strict mode; commit the `.lock.yml` files and `.github/aw/actions-lock.json`. One warning is accepted: `Could not validate engine.cooldown for claude@2.1.332` comes from gh-aw v1.4.8 itself (alerty-pl's workflows get it too); the only way to silence it in our files is `engine.cooldown: 0`, which turns off the supply-chain age check
- [ ] 4.6 `issue-worker.md` (design 7, 13): `close-issue` and `add-comment` target the issue the run was started for (event issue or `inputs.issue`), not `*`; drop `zditm-live-agents[bot]` from `on.bots`; a pre-activation step (code) reads the issue and skips the run unless it is open and labelled `agent`; prove the skip with a dispatch for an unlabelled issue after merge (7.2). Code done, and the step's script was run locally against issues #6 (ok), #10 (no label), #7 (a PR) and a bad number; this stays unchecked until the live skip in 7.2
- [x] 4.7 `ci-doctor.md`: `create-issue` label `ci` instead of `agent`; create the label `ci`; its prompt says the owner decides; update the `on.bots` comment. Workflow done (`labels` and `allowed-labels: [ci]`); label `ci` created 2026-12-11, and the `agent` label's description now says only the owner adds it. gh-aw v1.4.8's `create_issue.cjs` showed no enforcement of `allowed-labels` (unconfirmed); 4.6's start check covers it, since no App event starts the worker
- [x] 4.8 `pr-reviewer.md` (design 12): `tools.github.min-integrity: none`; GitHub tools cut to reading the PR and its issue; bash read-only without `git`; prompt treats the diff as data, not instructions; read `gh aw compile --strict` guard-policy report and keep it clean
- [x] 4.9 Recompile all agents (`gh aw compile`, strict, zero errors); README and AGENTS.md "Agents" sections: ci-doctor reports, the owner labels; the reviewer alone reads diffs

## 5. CI and docs

- [x] 5.1 CI step in the Verify job: install gh-aw v1.4.8 (`github/gh-aw-actions/setup-cli`, pinned by SHA), `gh aw compile`, `git diff --exit-code .github/workflows`; proved locally (clean tree exits 0, a committed `.md` edit without recompiling exits 1); the CI proof is one unrecompiled `.md` commit on this change's PR in 6.2, instead of a throwaway PR
- [x] 5.2 AGENTS.md: a short pointer to the pipeline (what agents may touch, where the gate lives); README: an "Agents" section

## 6. Secrets (owner) and merge of this change

- [x] 6.1 Owner sets `ANTHROPIC_API_KEY` (separate z.ai key, Personal Coding Plan tab) with `gh secret set`; `gh secret list` shows it
- [x] 6.2 This change is merged through a PR with Verify green (main is protected): #3 (3f35b8c); the lock-file check failed on an unrecompiled `.md` commit and passed after its revert; after the merge CI on `main` passed and the gate ran on its own (`Nothing to do`)

## 7. End-to-end proof

- [x] 7.1 Owner opens and labels `agent` a small real issue (Polish and Ukrainian translations of the current messages); follow it to a merged PR: PR authored by `zditm-live-agents[bot]` → Verify ran → real approval on head → gate merged → CI ran on `main` → issue closed → Cloudflare deployed. Status: issue #6 → PR #7 (Verify green); the reviewer could not read the diff (design 12) and the gate is disabled. Resumed after 3.5–4.9 (#11): the gate updated the branch, the reviewer read the diff and approved 6c1ff62, but no gate run followed (design 15). Done 2026-12-11 11:47 UTC after 3.9 (#12), no manual dispatch: CI on main woke the gate, it updated the branch to `be1fc61` and merged PR #7 as `44a135a` (by `zditm-live-agents[bot]`), issue #6 closed, CI on main and Cloudflare green. But it merged on the old approval, which GitHub had moved to `be1fc61` (design 3); the PR's own diff was identical. So no reviewer ran and the 3.9 wake-up was not exercised: both are proved in 7.2 after 3.10
- [ ] 7.2 Send-back path: a forced "changes" or red Verify on an agent PR is closed by the gate with the reason on the issue, and the worker starts again; check in its run that the worker could read the gate's comment (design Risks: integrity floor); dispatch the worker for an unlabelled issue and see it skip before the agent (4.6); on an agent PR whose head changes after a verdict, see the gate dispatch a new review (3.10) and the reviewer wake the gate (3.9)
- [ ] 7.3 Record what broke during 7.1–7.2 in `docs/talk-notes.md`
