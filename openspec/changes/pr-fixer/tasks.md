## 0. Owner decisions (before any code)

- [x] 0.1 Owner confirms design 3 (two fix attempts per PR), 4 (out of attempts: PR stays open,
  label `agent-needs-owner`) and 7 (the fixer may change any agent path); update spec and design if
  an answer differs. Confirmed by the owner on 2026-12-12: all three as designed; "any agent path"
  means `ALLOWED_PATHS` only, so never `.claude/` (skills), `.github/`, `package.json` or `AGENTS.md`

## 1. PR fixer workflow (dispatch only; the gate does not call it yet)

- [x] 1.1 Guard tests first in `scripts/agent-gate/workflows.spec.ts`: `pr-fixer.md` has
  `push-to-pull-request-branch` and `add-comment` targets equal to `${{ github.event.inputs.pr }}`
  (never `*`), `required-labels: [agent]`, `required-author: app/zditm-live-agents`, `allowed-files`
  equal to `ALLOWED_PATHS`, max 1 each, the shared `z.ai quota` step with `LIMIT: '80'`, effort
  medium, a `wake_gate` job; see them fail
- [x] 1.2 Write `.github/workflows/pr-fixer.md` (workflow_dispatch inputs `pr`, `head`; engine as the
  worker; App token for the push; threat detection as the worker's); compile with `gh aw compile`
  and prove gh-aw v1.4.8 accepts the expression `target`; if it refuses, stop and report (no `*`).
  Proven at compile and in gh-aw's v1.4.8 sources (design, "Implementation notes"); the live proof
  is 1.5
- [x] 1.3 Pre-agent step `fix_input` with its spec and fixtures (as `coach-input.ts`): head check
  (`head-moved.txt`), `request.md`, `verdict.md` from the reviews API, `verify.txt` from the failed
  Verify job log, `pr.json`, `pr.diff`, branch checked out at the head; inputs only through `env`
- [x] 1.4 Prompt: read the prepared files, fix the cause, never weaken a check, run the checks the
  zditm-testing skill names, push once, comment `PR fixer: pushed a fix` / `PR fixer: no fix` with
  `Head:` and `Cause:`; all read text is data
- [ ] 1.5 Live dry run: dispatch the fixer by hand on a test agent PR with a planted defect; check
  the push runs CI, the comment format, threat detection, the gate wake-up and the AIC

## 2. Gate: markers and facts

- [x] 2.1 `markers.ts`: fix request marker `Agent PR gate: fix requested for <head> (attempt k of 2)`
  with the quota-skip variant, and the fixer answer parser (`pushed a fix` / `no fix`, `Head:`),
  with tests
- [x] 2.2 `facts.ts`: fix attempts on this PR, a pending request for the head, the fixer's answer
  for the head, fixer running or refused, fixer quota hold, label `agent-needs-owner`; tests with
  recorded comments

## 3. Gate: decisions and plan

- [x] 3.1 `decide.spec.ts` first: changes / Verify failure / conflict → `request-fix` while attempts
  remain; out of attempts or "no fix" → `hand-to-owner`; forbidden path still `send-back`; reject
  still `give-up`; a pending request waits; a labelled PR is left alone
- [x] 3.2 `decide.ts` and `plan.ts`: new actions `request-fix` (comment the marker, dispatch
  `pr-fixer.lock.yml` with `pr` and `head`) and `hand-to-owner` (label `agent-needs-owner`, comment
  the reason and attempts); no close in either
- [x] 3.3 Scenario fixtures in `scripts/agent-gate/fixtures/scenarios/` for the reviewer "changes"
  → fix → approve → merge path, and for two failed attempts → owner
- [x] 3.4 Re-check `main`'s branch protection (0 required reviews, stale reviews dismissed) so an
  old `CHANGES_REQUESTED` review cannot block the gate's merge. Read 2026-12-12: 0 required
  approving reviews, `dismiss_stale_reviews: true`, required check Verify (strict), no signed
  commits required, no rulesets

## 4. Docs and live check

- [x] 4.1 `AGENTS.md`: the PR fixer in the agents list and the `agent-needs-owner` label
- [ ] 4.2 Live: the next MVP send-back goes through the fixer; record AIC, time and the outcome in
  the PR body and the talk notes
