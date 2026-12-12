## Why

We change the agents' environment often (coach rules in AGENTS.md, skill text, prompt wording,
effort), but we judge each change from a single live task that is never the same twice. The claim
"medium effort halved the cost" or "the coach's rules helped" is an anecdote: the tasks differed.
We need a small, repeatable eval: the real issue-worker on fixed, already-solved tasks, graded by
code, by the reviewer and by cost, so a change is measured before we trust it.

## What Changes

- An eval task set: three solved MVP tasks (#45 grouping, #46 search, #48 departure time), each
  pinned to the commit before its merge, with the task text, a short interface contract, and the
  accepted PR's tests kept as hidden tests the agent never sees.
- An eval run: the real issue-worker (same gh-aw sandbox, prompt, skills, limits, model) run on a
  throwaway branch at the task's base commit, with every GitHub write staged (no PR, no comment,
  no issue change), started by the owner only, never waking the Agent PR gate.
- Graders: code (`npm run verify` on the agent's patch, then the hidden tests on top), judge (the PR
  reviewer's verdict on the patch: would it approve on the first try), and cost (AIC, wall time,
  turns, sandbox refusals, verify launches).
- A results report in the repo, outside the agent paths, one row per task, variant and repeat,
  with the small sample size stated.
- First experiment: the coach's learned rules (AGENTS.md block from #76) on vs off, everything else
  equal; 3 tasks × 2 variants × 2 repeats = 12 worker runs, runnable as a subset.
- No change to the production pipeline: MVP issues, agent PRs, the gate and its paths stay as they
  are.

## Capabilities

### New Capabilities
- `agent-evals`: repeatable evaluation of the code-writing agent on fixed solved tasks: task set,
  isolated eval runs with staged writes, code/judge/cost graders, variants, and the results report.

### Modified Capabilities

## Impact

- New: an eval workflow beside `issue-worker.md` (compiled with `gh aw compile`), an eval task
  folder and a results folder outside `ALLOWED_PATHS`, a grading script under `scripts/`, guard
  tests in `scripts/agent-gate/workflows.spec.ts` and `quota.ts` (a sixth z.ai workflow with its
  own quota limit).
- Cost: z.ai Lite credits (about 12 worker runs plus judge runs for the first experiment); runs
  only off-peak and after the weekly reset.
- Relates to existing pieces: the PR reviewer is already an LLM-as-judge; the gate's scenario tests
  are evals of the gate's code; the coach does error analysis on production runs. This change adds
  the missing controlled comparison.
