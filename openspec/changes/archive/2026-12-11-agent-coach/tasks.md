## 1. First lesson: testing skill (design 1; can ship alone)

- [x] 1.1 Red test in the `server` project (`tests/config/skills.spec.ts`): every repository path named
  in backticks in `.claude/skills/*/SKILL.md` exists; see it fail on a fixture skill that names a
  missing file, for that reason
- [x] 1.2 Red test (in `scripts/agent-gate/paths.spec.ts`): `forbiddenFiles` refuses
  `.claude/skills/x/SKILL.md` and `.claude/settings.json`. It passes today; also assert that no
  `ALLOWED_PATHS` entry starts with `.claude`, so the guard holds if the list grows
- [x] 1.3 Write `.claude/skills/zditm-testing/SKILL.md`:
  - the frontmatter `description` names when to load it (writing or running tests in zditm-live);
  - the body covers the three Vitest projects, the imports, how to run one file, the generated
    paraglide folder, and the example files of design 1;
  - read `vite.config.ts`, `package.json` and the example specs first, so every claim matches them;
  - 1.1 goes green with it
- [x] 1.4 `AGENTS.md`:
  - a "Learned rules" section with `<!-- learned:start -->` and `<!-- learned:end -->` and no rules,
    plus one sentence that the agent-coach keeps it within bounds the gate checks;
  - one line under Agents: skills live in `.claude/skills/` and only the owner changes them
- [x] 1.5 `npm run verify` exits 0; open the PR for group 1 alone. Verify part done: exit 0, 157 unit
  and browser tests and 10 build tests. Done: PR #16, merged as c9f9561

## 2. Gate: prove a coach pull request (design 3)

- [x] 2.1 Red tests for a pure `workflowOfBody(body)`: it returns `{ workflow, runId }` or null.
  Fixtures:
  - the real footer of PR #7 → `issue-worker`, `48690808015`;
  - the same footer with `agent-coach` → `agent-coach`;
  - an issue-worker body with a copied coach footer earlier in the text → `issue-worker`;
  - text after the last marker → null;
  - the two markers disagree → null;
  - no footer → null.
  Then implement. Done: `coach.ts`, `coach.spec.ts` on the real bodies of PRs #7 and #24
  (`fixtures/footers/`), red on the missing module, then green
- [x] 2.2 Red tests for `isCoachRun(run, repo)` on a raw Actions run object:
  - true only for `path` `.github/workflows/agent-coach.lock.yml` and this `repository.full_name`;
  - false for the issue-worker's path, another repo, or a missing run (404 → null run).
  Then implement. Done in `coach.ts`; also false for the `.md` source, a look-alike path and a run
  without a path or repository
- [x] 2.3 `facts.ts`/`run.ts`: for an agent PR whose footer says `agent-coach`, fetch
  `actions/runs/{id}`, and set a `coach: boolean` fact from 2.1 and 2.2. Test in `facts.spec.ts`:
  a footer that says coach with a run of another workflow gives `coach: false`. Done: `Raw.coachRun`
  is read by `run.ts` only for a coach footer (404 → null run); `coach` also needs the run's `id` to
  equal the footer's; 7 cases in `facts.spec.ts`, red on the missing fact, then green

## 3. Gate: learned-block bounds (design 4)

- [x] 3.1 Red tests for a pure `learnedBlockProblem(base, head)`, which returns '' or a reason. One
  case per bound:
  - a change outside the block;
  - a missing marker or a duplicated marker;
  - 21 rules;
  - 4 rules changed;
  - a new rule without evidence, and one with malformed evidence;
  - a valid change of 3 rules with `[run 1]`, `[PR #2]` and `[issue #3; run 4]` → ''.
  Then implement. Done: `learned.ts`, 24 cases in `learned.spec.ts` against the real AGENTS.md,
  red on the missing module, then green. Also refused: text in the block that is not a rule
- [x] 3.2 `facts.ts`/`run.ts`: for a coach PR that changes `AGENTS.md`, read the file at base and head
  (contents API), and set `learnedProblem`. Test: a fixture diff outside the block gives a reason.
  Done: the base is the merge base from `compare/main...head`, so only the PR's own change is
  judged; an unread or missing file is a reason, never a pass; 6 cases in `facts.spec.ts`

## 4. Gate: coach path in decide and plan (design 5)

- [x] 4.1 `paths.ts`: `COACH_PATHS = ['tests/**', 'AGENTS.md']`, and `forbiddenFiles(files, paths)`
  takes the list. Red tests:
  - the coach list refuses `src/x.ts` and `.claude/skills/x/SKILL.md`;
  - the default list still refuses `AGENTS.md`
  Done: `forbiddenFiles(files, paths = ALLOWED_PATHS)`; 12 cases in `paths.spec.ts`, red on the
  missing export, then green
- [x] 4.2 Red tests in `decide.spec.ts` for `coach: true`:
  - no linked issue → not refused for that;
  - a forbidden file → `close` with the reason, no dispatch;
  - `learnedProblem` set → `close`;
  - Verify failed → `close`;
  - Verify pending → `wait`;
  - all hold → `wait` with `needsOwner`, never `merge`, never `dispatch-review`.
  A non-coach PR that changes `AGENTS.md` still gets the forbidden-files path. Then implement.
  Done: action `close`, `decideCoach` first in `decide`; 10 cases, red (a coach PR was sent back
  for its missing issue), then green. `behindMain` and `conflicts` are left to the owner: the gate
  never updates a coach PR
- [x] 4.3 `plan.spec.ts`: the coach `close` closes the PR with a comment and dispatches nobody; the
  owner note is posted once per head. Then implement. Done: marker `coachWaits` (markers.ts), read
  back as `ownerNotified`; `close` closes and comments on the PR only, even if it names an issue
- [x] 4.4 `npm run verify` exits 0. Done: exit 0, 360 unit and browser tests and 14 build tests

## 5. Coach workflow (design 2)

- [x] 5.1 Red guards in `workflows.spec.ts`:
  - `agent-coach.md` has `create-pull-request.allowed-files` equal to `COACH_PATHS`;
  - its GitHub toolsets are read-only (no write toolsets);
  - it has no `submit-pull-request-review` and no `target: "*"`;
  - it has `schedule` and `workflow_dispatch` triggers;
  - its timeout is 25 minutes or less
  Done: 15 red cases (the file did not exist), then green. The `allowed-files` guard sits beside the
  issue-worker's in `allowed-files.spec.ts`; the z.ai quota guards now cover four agents (coach 60%);
  also guarded: read-only token, `max: 1`, title prefix and labels, the bounds in the prompt
- [x] 5.2 Write `.github/workflows/agent-coach.md` (frontmatter and prompt per design 2, the
  learned-block bounds stated in the prompt). Compile with `gh aw compile` (v1.4.8) and commit the
  `.lock.yml`. 5.1 goes green. Done: compiled with gh-aw v1.4.8. The lock showed that v1.4.8
  protects `AGENTS.md`, so `protected-files` is `blocked` with the rooted exclusion `/AGENTS.md`.
  Safe-update mode listed two secrets, `ANTHROPIC_API_KEY` and `AGENTS_APP_PRIVATE_KEY`, in the same
  jobs as in the issue-worker's lock
- [x] 5.3 `npm run verify` exits 0; the lock check in CI matches. Done: exit 0, 374 unit and browser
  tests and 14 build tests; `gh aw compile --no-check-update` then `git diff --exit-code` is clean

## 5b. Coach input collected by code (design 6)

- [x] 5.4 A pre-agent step `coach_input` in `agent-coach.md` runs `scripts/agent-gate/coach-input.ts`
  with the job token only, and writes `index.json`, `jobs/<id>.txt` and `comments.json` to
  `/tmp/gh-aw/agent/coach/`; the prompt reads them first, as untrusted data, and falls back to the
  GitHub tools. Red tests first:
  - `coach-input.spec.ts`: the excerpt of a real failed Verify log (PR #17) keeps the error and the
    test output above it and drops timestamps, escapes and the BOM; no error line gives the last
    lines; at most 5 errors; a `Signals:` part names z.ai's 429 from the existing worker-log fixture;
    every cap (6000 characters a job, 150000 in all, 40 jobs, 2000 a comment, 100000 in all); only
    failed, timed-out and cancelled jobs of failed runs of the five workflows; file names only
    `jobs/<id>.txt`;
  - `workflows.spec.ts`: the step's env is `GH_TOKEN: ${{ github.token }}` and nothing else, it runs
    the script; in the lock it comes before `Clean credentials` and the agent, and the lock has no
    integrity proxy; the prompt names the three files and calls them untrusted.
  Done 2026-12-11: 15 + 3 tests red, then green. Run locally against the live repository with a
  read-only token: 25 failed jobs listed, 24 excerpts (65 KB), 7 threads with the gate's comments;
  the excerpt of worker run 48799868941 starts with its 429 line
- [x] 5.5 `npm run verify` exits 0; the lock check in CI matches. Done: exit 0, 394 unit and browser
  tests and 14 build tests; `gh aw compile --no-check-update` leaves no diff

## 6. Live run

- [x] 6.1 After merge, dispatch `agent-coach` once. Check:
  - its log shows it read runs and PRs;
  - it opened one PR or reported `noop`;
  - for a PR, the gate treated it as a coach PR (2.3), checked the block, and posted the owner note
    without merging.
  Record the run and PR numbers here. First run 48858358243 (2026-12-11, dispatched by hand): it
  made 37 `actions_list` and 16 `pull_request_read` calls, but gh-aw's integrity filter hid every
  `get_job_logs` call (7 of 7) and the bot comments, so it ended `report_incomplete` (issue #29) with
  no PR and no `noop`. Task 5.4 gives it those reads before it starts; run it again after that merge. Second run
  48863492343 (2026-12-11, by hand, after #31): the quota step let it through (under 60%),
  `coach_input` wrote the excerpts in 31 s and the coach read them (51 reads under
  `/tmp/gh-aw/agent/coach/`); it opened PR #32, a test in `tests/config/` that keeps
  `playwright install --with-deps` out of the workflows. Gate run 48867861384 logged `#32 bb8578e:
  wait (It passed the origin, path, learned-block and Verify checks; only the owner merges a coach
  PR.)` and commented once; it did not merge. The owner merged #32 as 663e660. The coach still made
  28 `actions_list` calls (279k input tokens)
- [x] 6.2 Attack check with a harmless marker: on a test branch, an issue-worker-shaped PR body with
  a copied coach footer earlier in the text and an `AGENTS.md` edit is refused as a forbidden file.
  Use a unit fixture if a live PR is not possible without editing a workflow. Done 2026-12-11 as a scenario
  fixture (`scripts/agent-gate/fixtures/scenarios/coach-forged-footer.json`): a live PR is not
  possible, since the gate takes only PRs the App opened and only a workflow run can open one. PR
  #24's real body with a harmless marker and its footer copied and renamed to agent-coach, inserted
  before gh-aw's own footer; it edits `AGENTS.md`, Verify is green and the issue is valid. Both
  steps (no coach run read, and the worst case where a real coach run with the copied id is read)
  give send-back "It changes files agents may not change: AGENTS.md", close the PR and re-dispatch
  the worker. Mutation check: with `workflowOfBody` trusting the first footer, the worst-case step
  turned red (the gate took the coach path and closed instead), so the fixture tests the proof
