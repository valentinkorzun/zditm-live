## Why

Only the Agent PR gate enforces the agent path list today. The gate is our own code that runs on
events and a timer; if it has a bug, is down, or an agent PR reaches main another way (an admin
merge by mistake), nothing else stops an agent PR that changes `.github/`, `.claude/`, `scripts/`,
`package.json` or `AGENTS.md`. Verify is the one check branch protection requires on `main`, with
`enforce_admins` on, so a lock inside Verify holds even when the gate fails.

## What Changes

- A new first step in the CI Verify job, run only on pull requests opened by the agents App
  (`zditm-live-agents[bot]`): it lists every path the PR changes (a rename counts as both its old
  and its new path) and fails Verify if any path is outside a list written in `ci.yml` itself:
  `src/**`, `messages/**`, `tests/**`, `project.inlang/settings.json`, `README.md`.
- No exception for `AGENTS.md`: the owner decided the cloud agent-coach will no longer edit files.
  Until that change lands, a coach PR that touches `AGENTS.md` goes red on Verify (the gate never
  merges coach PRs; the owner closes it).
- The gate stays as it is: it explains and sends the issue back; CI is a dumb lock. The gate
  already checks forbidden files before it reacts to a failed Verify, so a red lock never sends a
  forbidden PR to the pr-fixer.
- A test keeps the `ci.yml` list equal to `ALLOWED_PATHS` and to the worker and fixer
  `allowed-files`, and runs the step's script on real git commits.

## Capabilities

### New Capabilities

### Modified Capabilities
- `agent-pipeline`: Verify also refuses an agent pull request that changes a path outside the
  allowed paths.

## Impact

- `.github/workflows/ci.yml`: one step, and `fetch-depth: 2` on checkout.
- New `scripts/agent-gate/ci-paths.spec.ts`.
- No change to the gate, the agent workflows, `AGENTS.md` or branch protection.
