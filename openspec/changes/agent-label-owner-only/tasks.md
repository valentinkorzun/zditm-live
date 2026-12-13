## 1. Tests first

- [x] 1.1 `labeller.spec.ts`: the newest `agent` event decides; a Bot (`zditm-live-agents`,
      `github-actions`), a deleted account, read or triage access, an unread permission, no event
      and an unread timeline are refused; the owner adding it again after a bot is trusted.
- [x] 1.2 `decide.spec.ts`: `labelProblem` hands the PR to the owner, before forbidden files,
      inlang, Verify, verdicts and update-branch; a missing linked issue still closes the PR first.
- [x] 1.3 `facts.spec.ts`: the linked issue's label trail gives `labelProblem`; an unread trail is a
      problem; no linked issue gives none.
- [x] 1.4 `retry.spec.ts` and `step.spec.ts`: a bot-labelled or unread issue is not stuck, gets no
      re-run and no note, and one log line.
- [x] 1.5 Scenarios: new `agent-label-by-bot.json` (App, then github-actions after the owner, then
      the owner again: merge); a new last step in `worker-429-rerun.json`. Every existing linked
      issue gets its real owner `labeled` event (read from GitHub).
- [x] 1.6 Seen failing for the right reason: 11 tests red plus `labeller.ts` missing.

## 2. Code

- [x] 2.1 `labeller.ts`: `RawLabelEvent`, `LabelTrail`, `LABEL_EVENTS_SELECTION`, `agentLabeller`,
      `agentLabelProblem`.
- [x] 2.2 `facts.ts` (`labelProblem`), `decide.ts` (hand-to-owner after `issueProblem`),
      `retry.ts` (`untrustedIssues`, `stuckIssues`), `step.ts` (log lines).
- [x] 2.3 `run.ts`: the label events in the closing-issues query and per waiting issue in the
      re-run pass; the labeller's permission for a `User`.

## 3. Docs and check

- [x] 3.1 `AGENTS.md`: one clause in the Agents bullet.
- [x] 3.2 `openspec validate agent-label-owner-only` and `npm run verify` pass.
