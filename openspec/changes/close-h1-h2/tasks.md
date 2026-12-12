## 1. H1: the reviewer reads only prepared, trusted text

- [x] 1.1 Tests first (`scripts/agent-gate/workflows.spec.ts`): the reviewer has `github: false`
      and no `min-integrity`; the prompt lists `issue.json` and says `report_incomplete` for a
      missing file, with no GitHub tool named; no workflow sets `min-integrity: none`; the step, run
      with a fake `gh`, writes `issue.json` with trusted comments only, leaves out a stranger's
      issue title and body, and writes nothing for zero or two closing issues or a moved head.
      Seen failing on the old reviewer.
- [x] 1.2 `pr-reviewer.md`: `tools.github: false`; the step writes `issue.json`; the prompt and
      warnings name no GitHub tool; the lock is recompiled with `gh aw compile`.
- [x] 1.3 `AGENTS.md`: the line about `min-integrity: none` matches.
- [x] 1.4 A read-only run of the step against live PR #74: `issue.json` for #49 with the agents
      App's comment.

## 2. H2: the gate checks the inlang settings

- [x] 2.1 Tests first: `inlang.spec.ts`, `decide.spec.ts`, `facts.spec.ts` and the scenario
      `inlang-remote-module.json`, each seen failing for the missing check.
- [x] 2.2 `inlang.ts`, `inlangProblem` in `facts.ts` and `decide.ts`, and `run.ts` reads the file
      at the head.
- [x] 2.3 `pr7-moved-approval.json` without the settings file (design 5).

## 3. Check

- [x] 3.1 `openspec validate close-h1-h2` and `npm run verify` pass.
