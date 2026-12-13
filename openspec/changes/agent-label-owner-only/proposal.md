## Why

The label `agent` starts agent work, and only the owner may add it (AGENTS.md). Today one wall in
third-party code enforces that: gh-aw's `pre_activation` role check stops an issue-worker run that
a bot started. Hole L8: gh-aw v1.4.8 does not enforce `allowed-labels` on create-issue (its
`create_issue.cjs` adds the model's labels unchecked), so ci-doctor or the agent-coach could open
an issue labelled `agent`. The gate then trusts that label in two places: it merges an agent PR
that closes such an issue, and it re-runs a quota-stopped issue-worker on it.

The gate is our own code, so it is the right place for a second wall: it checks who added the
label, from GitHub's record, not from anything an agent writes.

## What Changes

- The gate trusts the label `agent` on an issue only when the newest event that added it was made
  by a `User` with write access or more (`admin`, `maintain` or `write`). A Bot (a GitHub App such
  as `zditm-live-agents`, or `github-actions`), a deleted account, a person with read or triage
  access, or a record the gate could not read is not trusted.
- **Agent PRs.** A PR whose linked issue has an untrusted label goes to the owner
  (`hand-to-owner`, with the reason): never merged, never sent back or fixed (both would start an
  agent again). The check sits right after the linked-issue check.
- **Re-run pass.** An issue with an untrusted label gets no re-run and no "ended without a PR"
  note; the gate logs one line with the reason.
- **AGENTS.md.** One clause in the Agents bullet: the gate checks that a person with write access
  added `agent`.

## Capabilities

### New Capabilities

(none)

### Modified Capabilities

- `agent-pipeline`: "Only the owner starts agent work on issues" now also binds the gate: it acts
  on an issue's label `agent` only when a person with write access added it.

## Impact

- `scripts/agent-gate/`: new `labeller.ts` and its spec; `facts.ts` (new fact `labelProblem`),
  `decide.ts`, `retry.ts`, `step.ts`, `run.ts` (one GraphQL selection and one REST permission
  read), their specs, the scenario fixtures (an owner `labeled` event on every linked issue) and a
  new scenario `agent-label-by-bot.json`.
- GitHub API use per gate run: the label events ride along in the existing closing-issues query;
  one more GraphQL query per waiting `agent` issue in the re-run pass; one permission read per
  distinct human labeller.
- `AGENTS.md` (one clause).
