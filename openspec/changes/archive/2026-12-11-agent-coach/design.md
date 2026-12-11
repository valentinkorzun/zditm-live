## Context

See proposal.md, Why. The current state:
- The gate (`scripts/agent-gate/`) takes a PR only when it was authored by `zditm-live-agents[bot]`
  and is labelled `agent` (`decide.ts`, `isAgentPr`).
- It refuses any file outside `ALLOWED_PATHS` (`paths.ts`; `AGENTS.md` and `.claude/` are outside).
- It requires exactly one linked open issue labelled `agent` (agent-runtime decision 5).
- It merges only with a reviewer approval of the head, asked for after the gate's marker (decisions
  3 and 14).
- Every agent PR body ends with gh-aw's footer:
  - `<!-- gh-aw-workflow-id: X -->`;
  - `<!-- gh-aw-agentic-workflow: …, id: <run id>, workflow_id: X, run: … -->`;
  - `<!-- gh-aw-execution: {…"run_id":"…"…} -->`.
- The issue-worker's Claude Code loads the repo's `.claude/skills/`. The init event of run 48790190025
  lists the `openspec-*` skills from this repo.

alerty-pl, the model for this talk, has a coach (`agent-coach.md`) and a gate (`gate_rules.py`,
`agent-pr-gate.yml`). Each decision below says how alerty does it.

## Goals / Non-Goals

**Goals:**
- Give the issue-worker this repo's testing knowledge now, by hand, without waiting for a coach.
- Run a coach that can only propose. Code decides what of its proposal can land, and the owner
  merges it.
- Keep every rule about the coach in code the agents cannot change (`scripts/agent-gate/`).

**Non-Goals:**
- No coach edits to skills, workflows, prompts or gate code.
- No automatic merge of coach PRs (decision 5).
- No metrics dashboard or process retro (alerty's process-retro and process-doctor); one coach is
  enough for this repo's size.

## Decisions

1. **First lesson by hand, now: a local testing skill.**
   - What: `.claude/skills/zditm-testing/SKILL.md`. Its description says to use it when writing or
     running tests in zditm-live, so the issue-worker loads it on test work. It says, briefly:
     - the three Vitest projects in `vite.config.ts`:
       - `client`: Chromium, `src/**/*.svelte.spec.ts`;
       - `server`: Node, other `src/**/*.spec.ts`, `scripts/**/*.spec.ts`, `tests/config/**`;
       - `build`: `tests/build/**`, run by `npm run test:build` after `vite build`;
     - the imports used here: `page` from `vitest/browser`, `render` from `vitest-browser-svelte`;
     - how to run one file, for example `npx vitest run --project client <file>`;
     - that `src/lib/paraglide/` is generated (`npm run i18n:compile`).
     It points to real examples instead of copying them: `src/routes/layout.svelte.spec.ts`,
     `src/lib/messages.spec.ts`, `tests/build/static-build.spec.ts`, `tests/config/wrangler.spec.ts`.
   - Why: in run 48790190025 the worker spent 13:19–13:31 UTC reading `.d.ts` files of `vitest`,
     `@vitest/browser` and `vite`.
   - A test in the `server` project reads every `.claude/skills/*/SKILL.md`, finds the repository
     paths it names (backticked paths that start with a top-level repo directory or file), and fails
     naming the skill and the path when one does not exist. This keeps navigation pointers from
     rotting, which would teach the agent wrong facts.
   - A second test asserts that no `ALLOWED_PATHS` pattern matches a `.claude/` path, so skills stay
     owner-only. A skill is prompt text every agent obeys, so it gets the same protection as
     workflows.
   - alerty: its agents use remote skills through the gh-aw `skills:` frontmatter, pinned by commit
     SHA in the lock, for example `microsoft/skillopt/...@4fa8396`. It has no local testing skill;
     its testing knowledge lives in `AGENTS.md`.
   - We differ: a local skill needs no fetch and no third-party trust, and stays out of every agent's
     context until needed, unlike `AGENTS.md`.

2. **Coach workflow `.github/workflows/agent-coach.md`.**
   - Triggers: `schedule` (Sunday 12:05 UTC, as alerty; weekend leaves the z.ai quota free) and
     `workflow_dispatch`. Owner's choice, 2026-12-11.
   - Engine, model and fallbacks as the issue-worker (`claude` on z.ai, `glm-5.4`), with its quota
     handling (`imports` of the shared z.ai file if one exists, else the same env).
   - Tools:
     - GitHub toolsets `actions`, `pull_requests` and `issues`, read-only;
     - bash for read-only commands and `npx vitest run` on the tests it writes;
     - `edit` for `tests/**` and `AGENTS.md`.
   - The prompt follows alerty's cycle:
     - **harvest:** the last 7 days of agent workflow runs, agent PRs, gate comments and closes;
     - **mine:** problems seen at least twice;
     - **consolidate:** a check in `tests/**` first, and only judgement goes to the learned block.
     The prompt also states the learned-block bounds of decision 4, so the coach meets them, but
     code enforces them.
   - Output:
     - one `create-pull-request` as the App: title prefix `[agent-coach] `, labels `[agent, coach]`,
       `allowed-files: ["tests/**", "AGENTS.md"]`;
     - or `noop`.
   - Skill text it would suggest goes into the PR body for the owner, never into `.claude/`.
   - `timeout-minutes: 25`, like alerty's coach.
   - alerty does the same cycle and limits, with `allowed-files` of `AGENTS.md`, `tests/**`,
     `ruff.toml`, `eslint.config.mjs` and `codeql/**`.
   - We differ:
     - no lint configs: our lint is Prettier and ESLint with no learned rules yet, so YAGNI;
     - the bounds are enforced by code (decisions 3 to 5).
   - The honest limit: we have about 4 issue-worker runs so far. With "seen twice", the coach will
     mostly report `noop` for the first weeks. It is built now so the loop exists when history grows.

3. **The gate proves a coach PR from GitHub facts, not text.**
   - Two checks, both in `scripts/agent-gate/`:
     - **(a) Footer:** the last `gh-aw-workflow-id` marker and the `workflow_id` of the last
       `gh-aw-agentic-workflow` marker agree, and nothing but gh-aw markers (and whitespace) follows
       the last `gh-aw-workflow-id`. gh-aw appends the footer after the agent's text, so text an
       agent writes earlier in the body cannot be the last marker. This is alerty's `workflow_of` in
       `gate_rules.py`.
     - **(b) Run:** the run id in that `gh-aw-agentic-workflow` marker (`id: N`) is read with
       `GET /repos/{repo}/actions/runs/{N}`. The response must have `path`
       `.github/workflows/agent-coach.lock.yml` and `repository.full_name` equal to this repo.
   - A PR passing (a) and (b) is a coach PR. Its title prefix, labels and body text count for
     nothing.
   - alerty stops at (a).
   - We add (b) because a footer is text and the run is a fact GitHub holds (agent-runtime decisions
     3 and 5 follow the same rule). (a) alone would accept a body that ends with a hand-made
     footer, for example after an edit by anyone with the App token. (b) costs one API call per coach
     PR.
   - Every other agent PR is checked exactly as today. For them, `AGENTS.md` and `.claude/**` stay
     forbidden.

4. **The learned block is bounded by code.**
   - `AGENTS.md` gets a "Learned rules" section with `<!-- learned:start -->` and
     `<!-- learned:end -->` around an empty block. A rule is a line starting with `- `.
     Continuation lines are indented.
   - For a coach PR that changes `AGENTS.md`, the gate reads the file at the base and at the head
     (contents API at each sha) and requires:
     - each marker exactly once, start before end;
     - the text before the start marker and after the end marker byte-identical between base and
       head;
     - at most 20 rules in the head block;
     - at most 3 rules added, changed or removed, counted as the symmetric difference of the base
       and head rule sets, so a changed rule counts twice (rules carry no id, and pairing an old text
       with a new one would let "remove one rule, add another" pass as one edit) (the owner chose to let the coach change and remove rules, not only add:
       the owner merges every coach PR, and without removal the block would fill up at 20);
     - every added or changed rule ends with bracketed evidence, matching
       `\[(?:run \d+|PR #\d+|issue #\d+)(?:[,;] (?:run \d+|PR #\d+|issue #\d+))*\]$`.
   - A pure function in its own file, unit-tested on strings; `facts.ts` feeds it the two texts.
   - alerty keeps the same bounds (at most 3 edits a week, under 20 rules, evidence in brackets) but
     only in the coach prompt. Its gate allows all of `AGENTS.md` for every agent PR, so an injected
     agent could rewrite any rule.
   - We differ: a prompt is a request to the model, and the gate check is a fact.

5. **Coach PRs are merged by the owner, not the gate.**
   - A coach PR changes the rules every agent follows, and it links no issue, so agent-runtime
     decision 5 (exactly one linked open `agent` issue) cannot apply.
   - For a proven coach PR the gate skips the issue requirement and the reviewer, and runs:
     - the paths (allowed: `tests/**` and `AGENTS.md`; nothing else);
     - the learned-block check of decision 4;
     - Verify.
   - On a failed check it closes the PR with the reason and dispatches no agent: there is no issue
     to send back to.
   - When Verify passes and all checks hold, it comments once, as the owner note of agent-runtime
     decision 14, that the PR waits for the owner. It never calls merge on a coach PR.
   - alerty's gate merges coach PRs like any other after the reviewer approves.
   - We differ: a wrong learned rule misleads every later run, and our history is too short to trust
     the reviewer on rule text.
   - No later auto-merge: the owner decided (2026-12-11) that only the owner merges coach PRs.

6. **Code collects the coach's input before the agent starts.**
   - The first live run (48858358243, issue #29) showed that gh-aw's integrity filter, at its
     default in a public repository, hides from the coach's GitHub tools every job log (`get_job_logs`,
     7 of 7) and the comments bots wrote, the gate's among them. Those are the coach's main evidence.
   - A step before the agent, `coach_input`, runs `scripts/agent-gate/coach-input.ts` with the job
     token (`actions`, `issues` and `pull-requests` read; no secret). The coach sets no
     `min-integrity`, so gh-aw puts no integrity proxy in front of the step, and the token reads what
     the API gives it. The step's credentials are cleaned before the agent starts, like every step's.
   - Code picks what is read: failed, timed-out and cancelled jobs of failed runs of `ci.yml`,
     `issue-worker.lock.yml`, `pr-reviewer.lock.yml`, `ci-doctor.lock.yml` and `agent-pr-gate.yml`
     in the last 7 days, newest first; and the issues and PRs labelled `agent` or `ci` active in the
     week, with bodies, comments and reviews.
   - Every file is bounded: an excerpt per job (up to 5 `##[error]` lines with 30 lines above each,
     or the last 40 lines; a `Signals:` part with up to 10 lines naming why an agent run ended),
     6000 characters a job, 150000 in all, 40 jobs; 2000 characters a comment, 100000 in all.
     Escapes and control characters are dropped, and no log or comment text is printed to the
     step's output, so text in a log cannot act as a workflow command.
   - The prompt calls the files untrusted data and reads them first; with the files missing, it
     falls back to the GitHub tools. The step never fails the run.
   - As the PR reviewer's `review_input` (agent-runtime design 18) and alerty's reviewer, which runs
     `gh pr diff` before its agent.
   - Rejected: `min-integrity: none` for the coach. The reviewer needs it, because it must read one
     agent PR's diff through its tools; the coach would read every bot text of the week with no
     limit, and it edits the rules every agent follows. Code that reads fixed sources with caps
     widens nothing the agent can reach on its own.

## Risks / Trade-offs

- [The coach has too little history and opens nothing for weeks] → Accepted; `workflow_dispatch`
  lets the owner run it after a busy day.
- [A skill teaches a wrong fact] → The skill is owner-written and reviewed in a human PR; the
  pointer test catches moved files. Content errors are caught only by review.
- [The footer format changes in a gh-aw upgrade] → Check (a) then fails closed: no PR is treated as
  the coach's, and `AGENTS.md` stays forbidden. Upgrades are deliberate PRs, and the unit tests use a
  real footer copied from PR #7.
- [The coach floods the owner with PRs] → At most one PR per run and one run per week, plus manual
  dispatch.
- [More quota use] → One run per week, `timeout-minutes: 25`.

## Migration Plan

1. Ship decision 1 alone (skill, `AGENTS.md` block with no rules, two tests). It helps the next
   issue-worker run at once.
2. Ship the gate changes (decisions 3 to 5) no later than the workflow, so the first coach PR meets
   a gate that knows it. The owner chose one PR for both (2026-12-11): the workflow runs only on
   its schedule or by hand after the merge, and by then the gate code is on `main`.
3. Dispatch the workflow once by hand and watch the gate.
4. `agent-runtime` was archived first (#26), so the main spec `agent-pipeline` now holds the
   requirement "Agent pull requests change allowed paths only", which names `AGENTS.md` as forbidden
   without exception. Owner's choice: archive this change next and adjust that requirement of the
   main spec in the same step: the delta `specs/agent-pipeline/spec.md` of this change modifies it.

Rollback: disable the `agent-coach` workflow. Without a proven coach PR, the gate's new path is
never taken.
