## Why

Phase A of zditm-live is a team of agents that maintains the app without a human in the loop. The
guardrails from `agent-guardrails` are in place: one verify command, CI, protected `main` that
needs a PR and a green Verify. No agent runs yet. This change adds the first team, on gh-aw with
GLM models on z.ai, and a gate that merges agent PRs on its own when the checks hold.

## What Changes

- gh-aw set up in the repo: `gh aw init`, compiled `.lock.yml` files, a CI check that the lock
  files match their `.md` sources.
- Three agents (gh-aw workflows, engine `claude` pointed at z.ai, separate z.ai key):
  - **issue-worker**: takes an issue the owner labels `agent` and opens a PR that fixes it
    (`Closes #N`), or closes the issue with the reason. After two rejected PRs on one issue it
    gives up (`agent-gave-up`).
  - **pr-reviewer**: reviews an agent PR once Verify is green and posts one verdict for the head
    commit: approve, changes or reject. It is the only agent allowed to read PR diffs, which
    gh-aw's integrity filter hides by default on a public repo.
  - **ci-doctor**: when CI fails on `main`, files one issue with the cause and evidence, labelled
    `ci`. The owner decides whether an agent works on it.
- **Code decides, AI proposes**: agents write text and give verdicts; code sets every target
  (which issue or PR a write goes to, which commit a verdict is for) and every action.
- **Agent PR gate** (plain workflow, no model): merges an agent PR when it touches allowed paths
  only, Verify is green on the head, the head is up to date with `main`, the reviewer approved
  that head, and the PR closes exactly one open issue labelled `agent` (per GitHub's closing
  references). On "changes", a red Verify or a forbidden path it closes the PR and hands the issue
  back to the issue-worker with the reason. On "reject" the issue is given up. It asks the
  reviewer at most twice per head commit.
- A GitHub App `zditm-live-agents` as the agents' identity: their PRs, issues and comments come
  from the App, so CI and other workflows start on them (events from `GITHUB_TOKEN` start none),
  and the reviewer (`github-actions[bot]`, a different identity) can give a real approval.
- Repo settings: GitHub Actions may approve PRs; secret `ANTHROPIC_API_KEY` (z.ai key), App client
  id and private key.

Out of scope, later changes: a PR fixer that repairs a PR in place, watching Cloudflare build
failures, a z.ai quota gate, scheduled improvement work.

## Capabilities

### New Capabilities
- `agent-pipeline`: how an issue becomes a merged PR without a human: who may start an agent,
  what an agent PR may touch, when the gate merges, closes or gives up.

### Modified Capabilities
_None._

## Impact

- New: `.github/workflows/{issue-worker,pr-reviewer,ci-doctor}.md` and their `.lock.yml`,
  `.github/workflows/agent-pr-gate.yml`, `.github/workflows/shared/zai.md`, gate script and tests
  under `scripts/`, files `gh aw init` writes.
- Changed: `ci.yml` (lock-file check), `vite.config.ts` (tests under `scripts/`),
  `.prettierignore`, `AGENTS.md` (pointer to the pipeline), `README.md`.
- GitHub: labels `agent`, `agent-gave-up`, `ci`; Actions may approve PRs; the App, installed on this
  repo only; the z.ai key and the App credentials, which the owner sets.
- Cost: every agent run spends the z.ai quota; agents start only on owner-labelled issues, on the
  gate's dispatches, and (ci-doctor) on CI failures of `main`.
