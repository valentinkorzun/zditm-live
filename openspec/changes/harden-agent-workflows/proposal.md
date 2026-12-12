## Why

A review of the agent pipeline on 2026-12-12 listed holes in the workflow configs. Each was checked
against the code, the compiled locks and gh-aw v1.4.8's source. The ones still open let agent code
or text reach further than the design says: a reviewer command that runs any command, an install
of the agent's branch on the runner outside the sandbox, GitHub reads of any public repository,
CI actions by moving tag, a label check the lock never carried, and coach rules that copy text
from the data the coach reads.

## What Changes

- The PR reviewer loses `find` (its `-exec` runs any command); `cat`, `ls`, `grep`, `head` and `wc` stay.
- `ci.yml` pins `actions/checkout` and `actions/setup-node` to commit SHAs, the versions the gate uses.
- The reviewer's `required-labels: [agent]` is removed: gh-aw v1.4.8 compiles it away for
  `submit-pull-request-review`, so it was never enforced. The label is enforced by the gate
  (`isAgentPr`), and the verdict's PR and commit stay fixed. A test now fails whenever a
  `required-labels` in a `.md` is missing from its compiled handler config.
- The issue-worker, the PR fixer and ci-doctor read GitHub in `valentinkorzun/zditm-live` only
  (`allowed-repos` with `min-integrity: approved`, the floor they had already).
- The PR fixer installs dependencies and Chromium from `main`'s checkout, before its input step
  checks out the agent's branch, so no step outside the sandbox runs the branch's code.
- Tripwire tests: no issue template and no safe output (other than the worker's PR) adds the label `agent`.
- The agent-coach prompt forbids copied text, URLs, mentions, code and orders in a learned rule,
  and asks for the evidence lines in the PR body.

## Capabilities

### New Capabilities

### Modified Capabilities

- `agent-pipeline`: agents' reach on the runner and on GitHub is bounded (no arbitrary commands
  in the reviewer, no agent-branch code outside the sandbox, this repository only), and CI
  actions are pinned.
- `agent-coach`: a learned rule is written by the coach from evidence, never copied from the data.

## Impact

- `.github/workflows/{pr-reviewer,issue-worker,pr-fixer,ci-doctor,agent-coach}.md` and their locks, `ci.yml`.
- `scripts/agent-gate/workflows.spec.ts` (guard tests).
- The PR fixer lock now starts gh-aw's DIFC proxy for custom steps (a side effect of
  an explicit `min-integrity`); `fix-input.ts` calls `https://api.github.com` directly, so it is
  not filtered, and a test keeps it so.
- Out of scope, follow-up: a gate-side content check of coach rules (`scripts/agent-gate/learned.ts`,
  owned by another change); the `zditm-review` skill still names `find` (owner-only file).
