## Context

The issue-worker starts on `issues: labeled` and on the gate's dispatches. gh-aw's `pre_activation`
job checks the actor's role (`GH_AW_REQUIRED_ROLES: admin,maintainer,write`) and the agents App's
bot has permission `none`, so a bot-labelled issue does not start the worker today. But gh-aw v1.4.8
`create_issue.cjs` adds the model's labels without checking `allowed-labels` (hole L8), and the
gate, our own code, trusts the label `agent` wherever it sees it:

- `facts.ts` `linkedIssue`: an agent PR must close exactly one open issue labelled `agent`;
- `run.ts` re-run pass: open `agent` issues whose quota-stopped worker run sent no PR are re-run.

## Goals / Non-Goals

**Goals:**

- A second wall in our code: the gate acts on the label `agent` only when a person with write
  access added it.
- `decide.ts` stays pure: the check is a fact, read by run.ts, judged by tested functions.

**Non-Goals:**

- Patching gh-aw or ci-doctor/agent-coach outputs (the L6 guard test in `workflows.spec.ts`
  already checks that no workflow config names the label `agent`).
- Telling the owner on the issue when the re-run pass skips one (a log line only, see Open
  questions).

## Decisions

### 1. Who added the label: the newest LabeledEvent, from GraphQL

`timelineItems(itemTypes: [LABELED_EVENT], last: 100)` with `actor { __typename login }` and
`label { name }`. A label that is on the issue now was added by its newest `labeled` event: a
removal after it would have taken it off, so UNLABELED events are not needed. Checked on live data:

- An issue created with the label gets a LabeledEvent by its creator at creation (#14: created
  12:01:27, labelled 12:01:28 by the owner), so gh-aw's create-with-labels path is covered.
- A GitHub App is `{"__typename":"Bot","login":"zditm-live-agents"}` in GraphQL (PRs #88 to #90):
  no `[bot]` suffix, unlike REST. So the type decides, never a login match.
- For the linked issue the selection rides in the existing `closingIssuesReferences` query (no
  extra call). The re-run pass reads it per waiting issue.

### 2. Trusted actor: `User` type AND write permission

- `actor.__typename !== 'User'` is refused outright: Apps and `github-actions` are Bots, and an
  App's collaborator permission is not a statement about a person.
- For a `User`, `GET /repos/{o}/{r}/collaborators/{login}/permission`, field `permission`, must be
  `admin`, `maintain` or `write` (the legacy field reports `maintain` as `write` and `triage` as
  `read`). This is the endpoint gh-aw's own role check uses with the job token
  (`check_permissions_utils.cjs` `checkRepositoryPermission`), so the gate's `GITHUB_TOKEN` can
  read it. Live answers: owner `admin`; `zditm-live-agents[bot]` and `github-actions[bot]` `none`.
- Cost: one REST call per distinct human labeller per gate run (cached). Cheap, and it keeps the
  rule right if a triage collaborator is ever added: triage can label, but must not start agents.
- Not read means not trusted: a missing timeline, no event for `agent`, a deleted account
  (`actor: null`) or a missing permission is a problem with its reason, never a pass. A failed
  permission read throws, so the gate run fails loudly instead of skipping silently.

### 3. Where the fact sits in `decide`

`labelProblem` is checked right after `issueProblem` and before the forbidden-files check:

- After the linked-issue check: with no linked issue there is no label to judge, and that PR is
  closed as before.
- Before every check whose action starts an agent: `send-back` dispatches the issue-worker,
  `request-fix` starts the PR fixer, and `merge` closes the issue as done. An untrusted label must
  stop all three.
- `hand-to-owner`, not `send-back`: the issue may be legitimate and the owner may simply add the
  label again; closing the PR would throw away work, and send-back would restart the worker.

### 4. Re-run pass

`retry.ts` `stuckIssues` leaves untrusted issues out, so they get no re-run and no "ended without a
PR" note. `untrustedIssues` names them with the reason, and `rerunStep` logs one line each.

## Risks / Trade-offs

- If the owner labels an issue through a tool that acts as an App (a bot token), the gate hands
  the PR to the owner or skips the re-run; the owner adds the label again by hand to clear it.
- More than 100 label events on one issue would hide older ones; only the newest matter, and
  `last: 100` returns the newest.

## Open questions

- Should the re-run pass also comment on an issue it skips for its label, so the owner sees it
  without reading the gate log?
