## 1. The coach only reports

- [x] 1.1 Tests first (`scripts/agent-gate/workflows.spec.ts`, "the coach only reports"):
      - outputs are `create-issue` and `noop` only;
      - labels and `allowed-labels` are `[coach-report]`, `max: 1`;
      - the compiled lock has no `create_pull_request` or push handler, and its jobs and App token
        write issues only;
      - the token reads only;
      - no `edit` tool, no `npx` or `find`;
      - the prompt puts proposals in one issue and changes no file;
      - M1 also asks the coach to follow no link.
      Seen failing on the old coach (5 tests).
- [x] 1.2 `agent-coach.md`: `create-issue` instead of `create-pull-request`, read-only bash, no
      `edit`, no `npm ci`, and the new prompt. The lock is recompiled with `gh aw compile`.

## 2. The gate has no coach-PR path

- [x] 2.1 Test first: the scenario `coach-pr-refused.json`, a PR with a real coach footer and run,
      no issue, a test and `AGENTS.md`. Seen failing: the gate took it as a coach PR
      (`close (AGENTS.md could not be read at the base and the head.)`).
- [x] 2.2 Remove `coach.ts`, `learned.ts`, `COACH_PATHS`, `decideCoach`, the `close` action,
      `coachWaits`, `coach` and `learnedProblem` in the facts, `coachRun` and `agentsMd` in the raw
      facts, and run.ts's reads of them. Update the specs of `decide`, `facts`, `plan`, `paths` and
      `allowed-files`, and the notes of `coach-forged-footer.json`.

## 3. Docs and check

- [x] 3.1 `AGENTS.md`: the Agents bullets and the "Learned rules" paragraph (the block itself is
      unchanged).
- [x] 3.2 `openspec validate coach-report-only` and `npm run verify` pass.
- [ ] 3.3 Owner: create the label `coach-report` before the next coach run.
