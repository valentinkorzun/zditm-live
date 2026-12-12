## Context

Branch protection on `main` requires Verify, strict, with `enforce_admins: true`. Push rulesets
are not available for this public repo on the Free plan, and a CODEOWNERS review would need
`enforce_admins` off. So the cheapest wall that also binds the admin path is a step in Verify.

## Decisions

1. **Who is checked.** The step runs when `github.event_name == 'pull_request'` and
   `github.event.pull_request.user.login == 'zditm-live-agents[bot]'` (the author login of agent
   PR #74). Owner PRs are not checked: the owner changes CI, skills and specs. The check is an
   `if:` expression, so no PR text reaches the shell.
2. **Which paths.** `pull_request` runs check out the merge commit; its first parent is the base.
   `git diff -z --no-renames --name-only HEAD^1 HEAD` lists exactly what merging would change, and
   `--no-renames` lists a rename as delete plus add, so the old path is checked too. Checkout gets
   `fetch-depth: 2` so the first parent is present. No API call, no pagination limit, no token.
3. **The list lives in `ci.yml`.** A bash `case` with the five patterns; `dir/*` in `case` matches
   any depth. A path with an empty, `.` or `..` segment or a leading `/` is refused first, as in
   the gate. No repo script runs: the PR could change it.
4. **Output.** Each refused path is printed with `printf %q`, so a newline in a file name cannot
   start a second workflow command.
5. **Order with the gate.** `decide.ts` checks forbidden files before it sends a failed Verify to
   the pr-fixer, so the red lock does not start the fixer on a forbidden PR.

## Risks

- An agent-coach PR touching `AGENTS.md`, opened before the coach becomes report-only, fails
  Verify. Accepted: the owner merges coach PRs by hand and decided to stop them.
- If the App login changes, the step stops matching. The test pins the login.
