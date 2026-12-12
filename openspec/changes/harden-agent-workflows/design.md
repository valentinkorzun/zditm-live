## Context

See proposal.md for the holes. Each was checked before it was fixed; the evidence is below. gh-aw
is v1.4.8 (setup `77d9990c6365a3aec005be071518ac236abafce5`); locks come only from
`gh aw compile`. Files under `scripts/agent-gate/` other than `workflows.spec.ts`,
`agent-pr-gate.yml` and `.claude/` are out of this change's hands.

## Goals / Non-Goals

**Goals:** close each verified hole in the workflow configs, each with a test that fails when it
comes back.

**Non-Goals:** a gate-side check of the coach's rule content (follow-up in `learned.ts`); changes to
skills (owner-only); the agent-coach's GitHub reach (decision 4).

## Decisions

1. **L1: no `find` for the reviewer.** The lock allowed `Bash(find:*)`, and `find -exec` runs any
   command. Claude Code's prefix rule matches `find` with any arguments, so the allowlist cannot
   allow `find` but forbid `-exec`. `ls`, `grep -r` and the Glob tool cover finding files.
2. **L2: SHAs, the gate's versions.** `ci.yml` used `actions/checkout@v4` and `actions/setup-node@v4`.
   The SHAs are those of `agent-pr-gate.yml`, read back from GitHub: checkout v7.0.1
   `3d3c42e…`, setup-node v7.2.0 `8fccf15…`. setup-node v7.2.0 still has the `cache` and
   `node-version-file` inputs CI uses. The test covers every hand-written workflow.
3. **L3: remove the line rather than pretend.** gh-aw's review handler reads `required_labels`
   (`submit_pr_review.cjs` line 60), but the compiled `GH_AW_SAFE_OUTPUTS_HANDLER_CONFIG` of the
   reviewer has no such key after a fresh compile: the compiler drops it for this output. The
   label is enforced in code by the gate (`isAgentPr` in `decide.ts`); the verdict's PR and commit
   are fixed in the lock, which a test now reads. A general test fails whenever any `.md` declares
   `required-labels` that its lock does not carry, so the fixer's (which the lock does carry) stays
   honest too.
4. **L4: `allowed-repos` for the worker, the fixer and ci-doctor, not the coach.** On `main` the guard
   was `"repos": "$GITHUB_MCP_GUARD_REPOS"`, filled at run time by `determine_automatic_lockdown.cjs`
   with `public` for a public repository (and `public` again on any error). With `allowed-repos` the
   compiler writes `["valentinkorzun/zditm-live"]` into the lock, and it requires an explicit
   `min-integrity`; `approved` is the floor these agents already had. The explicit floor makes gh-aw
   start its DIFC proxy for the custom steps of the job and point `GITHUB_API_URL` at it. For the
   fixer, `fix-input.ts` calls `https://api.github.com` directly, so its reads are not filtered; a
   test keeps it so. For the coach, agent-coach design 6 keeps `coach_input` free of the proxy (an
   existing test), so the coach is left as it was. Its GitHub tools are a fallback; its reach is an
   open question for the owner.
5. **M5: install first.** The fixer's lock ran `fix_input` (which checks out the agent's branch) and
   then `npm ci` and the Chromium install on the runner, outside AWF. `npm ci` runs the branch's
   lifecycle scripts (`prepare`) with the runner's environment. The installs now run first, from
   `main`. The lockfile and `package.json` are outside every agent's allowed paths, so `main`'s
   dependencies are the ones the fixer must keep. After `fix_input`, the only `npm` step before the
   agent is gh-aw's `npm install -g @anthropic-ai/claude-code@<pinned>`; npm 11 ignores the
   project's `.npmrc` in global mode (`@npmcli/config`: "global mode enabled, ignored"). The steps
   after the agent are gh-aw's own scripts from `RUNNER_TEMP`.
6. **L6: tripwire tests.** There is no `.github/ISSUE_TEMPLATE/` today, and ci-doctor's only label is
   `ci`. The tests pass now and fail when a template or a safe output adds `agent` to an issue.
7. **M1: prompt only.** The coach's rules reach every agent's context through `AGENTS.md`. The prompt
   now forbids copied text, URLs, mentions, code and orders in a rule, and asks for the evidence
   lines in the PR body so the owner can compare. The owner merges every coach PR, which stays the
   real check; a content check in the gate is a follow-up for `learned.ts`.

## Risks / Trade-offs

- CI moves from checkout and setup-node v4 to v7: CI on this PR is the proof.
- The fixer runs one more container (the DIFC proxy) before its agent; if it fails to start, the
  run fails visibly and the gate retries as for any failed run.
- The fixer installs `main`'s dependencies; a branch that needed others is refused by the gate anyway.
- The coach can still read other public repositories through its GitHub tools (decision 4).
