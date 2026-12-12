## Why

A trust-boundary review on 2026-12-12 (docs/pipeline-map.md §4.1, verified against the code) found
two places where "code decides, AI proposes" did not hold:

- **H1.** The PR reviewer reads GitHub at `min-integrity: none` and is told to read the issue "with
  its comments". The repository is public, so anyone can comment on an open `agent` issue and the
  reviewer reads it unfiltered. Its `REQUEST_CHANGES` text then reaches the PR fixer as prepared
  data. Between a stranger's comment and `main` stood only model layers.
- **H2.** The only check that `project.inlang/settings.json` names no `modules` and no URL (the
  inlang SDK fetches and runs every module) is a test in `tests/config/`. Agents may change both
  `tests/**` and that file, so one agent PR could add a remote module and delete its guard.

## What Changes

- The reviewer gets no GitHub tools at all (`tools.github: false`). Code prepares everything it
  reads before its agent starts: the PR, the diff, the file list (as today) and now the closing
  issue, with its body and only the comments of trusted authors (the owner, members, collaborators
  and the two automation identities). A missing file means `report_incomplete`, never a GitHub read.
- No workflow reads GitHub at `min-integrity: none` any more; a guard test keeps it that way.
- The Agent PR gate reads `project.inlang/settings.json` at the PR head whenever the PR changes it,
  and refuses the PR, as for a forbidden file, if it has a `modules` key or any http, https or data
  URL. The test in `tests/config/` stays as a second line.

## Capabilities

### New Capabilities

(none)

### Modified Capabilities

- `agent-pipeline`: the reviewer reads only prepared files and trusted issue comments; the gate
  checks the inlang settings of an agent PR in code.

## Impact

- `.github/workflows/pr-reviewer.md` and its lock; `AGENTS.md` (the line about `min-integrity`).
- `scripts/agent-gate/`: a settings check, used by `facts.ts`, `decide.ts` and `run.ts`; specs and a
  gate scenario.
- `scripts/agent-gate/workflows.spec.ts` and the `review-input` fixtures.
- No change to the worker, the fixer (`fix-input.ts` already keeps only `github-actions[bot]` text),
  the allowed paths or branch protection.
