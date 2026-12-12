## Context

The trust-boundary map of 2026-12-12 (`docs/pipeline-map.md` §4.1, kept locally) listed two gaps.
The owner asked that each premise be checked against the code and the pinned gh-aw v1.4.8 (setup
action `77d9990c6365a3aec005be071518ac236abafce5`) before anything was built. The checks:

1. **On a public repository gh-aw reads at `approved` by default.** gh-aw
   `setup/js/determine_automatic_lockdown.cjs` at that SHA:
   > `// Private/internal repos default to min_integrity=none; public repos to approved.`
   > `const defaultMinIntegrity = isPrivate ? "none" : "approved";`
2. **At `approved` the reviewer can read no diff.** Archived agent-runtime design 12:
   > "The diff and changed files of any PR keep integrity `none` whoever wrote them (gh-aw
   > `reference/integrity.md`, 'Reviewing Pull Request Content'), so on 2026-12-11 the reviewer could
   > read no diff, called `report_incomplete` and gave no verdict."

   That is why the reviewer set `min-integrity: none`. So with the `none` setting removed,
   `pull_request_read` is no use as a fallback.
3. **`min-integrity` cannot simply be dropped while the tools stay as they are.** The v1.4.8
   compiler says:
   > "'github.min-integrity' is required when 'github.allowed-repos' is set."
4. **Integrity follows `author_association`, and our bots are CONTRIBUTOR.** The v1.4.8 schema says:
   > "Precedence: blocked-users > trusted-users > approval-labels > author_association"

   On the live repository, the comments on issue #49 and PR #74 come from `zditm-live-agents[bot]`
   and `github-actions[bot]`, both with `author_association` CONTRIBUTOR, and from
   `cloudflare-workers-and-pages[bot]` with NONE. The issue author, `valentinkorzun`, is OWNER. So a
   filter by association alone would drop the gate's own comments. The two bots are allowed by
   exact login instead. A person cannot register a login with `[bot]`.
5. **H1 is real.** Before this change, `pr-reviewer.md` set `min-integrity: none` and its prompt
   said "With `issue_read`: the issue the PR closes (from `pr.json`), with its comments." At `none`,
   nothing filtered a stranger's comment on a public issue.
6. **The fixer copies no stranger's text.** `scripts/agent-gate/fix-input.ts:107` says
   > "Only the gate's own request for this head: anyone can write a comment that looks like one."

   It filters to `GATE_LOGIN`. `verdict.md` is the newest `CHANGES_REQUESTED` review by
   `GATE_LOGIN` on the head (`fix-input.ts:119`). Its words were the reviewer's, and the reviewer
   could read strangers. After this change the reviewer reads only prepared, filtered files, so
   the verdict the fixer gets no longer carries stranger text that the model passed along.
   `fix-input.ts` itself needs no change.
7. **H2 is real.** `scripts/agent-gate/paths.ts` allows agents both `tests/**` and
   `project.inlang/settings.json`. The only check that the settings name no module was
   `tests/config/inlang-settings.spec.ts`. One PR could therefore add a `modules` entry and delete
   that test, and Verify would pass. The real PR #7 had such modules, two `cdn.jsdelivr.net` URLs
   (fetched from its head `be1fc61`), before change i18n-no-cdn removed them.

## Goals / Non-Goals

**Goals:** the reviewer gets no text from people outside the repository; no workflow reads at
`none`; agents cannot turn off the inlang check, because it lives in gate code.

**Non-Goals:** changes to the worker's or fixer's tools, the allowed paths, or branch protection.
The reviewer's `required-labels: [agent]`, which the v1.4.8 compiler drops, is also left alone.

## Decisions

1. **The reviewer has no GitHub tools (`tools.github: false`).** Keeping `issue_read` and
   `pull_request_read` at the default `approved` floor would leave a fallback that cannot read the
   diff (check 2). It would also hide the bots' comments, which are CONTRIBUTOR (check 4). With
   `github: false` the compiled lock has no `github-mcp-server` and no `min_integrity` at all, and
   the compiler's rule from check 3 no longer applies. If a prepared file is missing, the prompt
   says `report_incomplete`; it never says to read GitHub. *Alternative:* `approved` plus
   `trusted-users` for the bots. Rejected, because design 12 says those raise metadata, not
   patches.
2. **The pre-step writes `issue.json` with trusted words only.** The issue number comes from the
   PR's `closingIssuesReferences` and must be exactly one, else no file is written. The step reads
   the issue and `comments?per_page=100` with the job token. An inline `python3 -I` filter, in the
   style of the existing step, keeps a comment only if its `author_association` is OWNER, MEMBER
   or COLLABORATOR, or its login is `github-actions[bot]` or `zditm-live-agents[bot]`. The filter
   keeps the issue's title and body only if the issue author passes the same test. A stranger's
   issue could carry orders in its body, and its author can edit it after the owner labels it. The
   file records how many comments were left out. Inputs still reach the shell only through `env`.
   The issue number is printed by `int()`. The filter stays inline rather than in a `.ts` script,
   because the step runs before any Node setup. Its tests run the real step with a fake `gh`.
3. **A guard test keeps `min-integrity: none` out of every workflow.** `workflows.spec.ts` scans
   the frontmatter of every `.github/workflows/*.md` file.
4. **The gate checks the inlang settings in code (H2).** `scripts/agent-gate/inlang.ts` exports
   `inlangSettingsProblem`. The PR is refused if the file has a `modules` key at any depth, or any
   key or string value with an `http:`, `https:` or `data:` scheme (case-insensitive). A file that
   is deleted, is not JSON, or is not an object is also a reason to refuse. `run.ts` reads the file
   at the PR's head through the contents API whenever the PR changes or renames it, like
   `AGENTS.md` for the coach. `facts.ts` turns that into `inlangProblem`, where a file that was not
   read is a reason, never a pass, as with `learnedProblem`. `decide.ts` checks it right after the
   forbidden files, with the same `sendBack` (give-up on the last attempt), and before Verify,
   reviewer or fixer. A fixer would only edit the same file again.
5. **The existing tests are kept or adapted.** `tests/config/inlang-settings.spec.ts` stays as a
   second line. The `pr7-moved-approval` scenario loses `project.inlang/settings.json` from its
   file list: its real head named CDN modules, which the gate now refuses, and that scenario is
   about the moved approval. The new `inlang-remote-module` scenario covers the refusal.

## Risks / Trade-offs

- **Gap: an issue with more than 100 comments.** Only the first page is read, and `note` says so.
  Agent issues have a handful of comments.
- **Edge case: an issue opened by a stranger.** The owner can still label such an issue `agent`,
  but the reviewer then reports incomplete and gives no verdict. The worker, at `approved`, could
  not read that body either.
- **Trade-off: trust in collaborators.** Their comments are kept, as gh-aw's `approved` floor would
  keep them. Today the repository has no collaborators.
