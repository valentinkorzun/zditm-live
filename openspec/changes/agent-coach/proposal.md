## Why

The agent team does not learn from its own runs. Each issue-worker run starts from zero and pays the
same tax. On issue #14 (run 48790190025) the worker spent about 12 minutes (13:19–13:31 UTC) reading
`.d.ts` files of `vitest`, `@vitest/browser` and `vite` before it wrote its first test. A short
project skill can give it that knowledge. alerty-pl closes this loop with a weekly agent-coach that
turns repeated failures into checks and rules. We want the same loop under our rule "code decides,
AI proposes": the coach may only propose, and code bounds what its proposal can change.

## What Changes

- **First lesson, by hand:** a local skill `.claude/skills/zditm-testing/SKILL.md` on how tests are
  written and run here, pointing at real example files. The issue-worker's Claude Code already loads
  the repo's `.claude/skills/`, so nothing is fetched at run time.
- A test that every repo path a skill points to exists, so a skill cannot silently rot.
- A test that `.claude/**` stays outside the paths agent PRs may change: skills are owner-only.
- `AGENTS.md` gets an empty `<!-- learned:start -->` … `<!-- learned:end -->` block for learned rules.
- **New agentic workflow `agent-coach`**, weekly and on dispatch. It reads the last 7 days of agent
  runs, agent PRs and gate decisions. It proposes checks in `tests/**` first, and rules only for what
  needs judgement. Output: one PR or `noop`.
- **Gate:**
  - only a PR the gate proves came from a run of `agent-coach.lock.yml` may change `AGENTS.md`. The
    proof is the gh-aw footer plus the Actions API, not the PR text;
  - such a PR may change `AGENTS.md` only inside the learned block, within fixed limits (count, size,
    evidence on each rule);
  - the gate never merges a coach PR. It closes one that breaks a rule and otherwise leaves it for
    the owner.

## Capabilities

### New Capabilities

- `agent-coach`: how the agent team learns:
  - owner-only project skills, checked for dead pointers;
  - the weekly coach and what it may propose;
  - how the gate proves a coach PR's origin, bounds its `AGENTS.md` edits, and leaves its merge to
    the owner.

### Modified Capabilities

`agent-pipeline`, accepted in `openspec/specs/agent-pipeline/spec.md` since `agent-runtime` was
archived (#26). Its requirement "Agent pull requests change allowed paths only" lists `AGENTS.md`
as forbidden; this change adds one exception for proven coach PRs, written in `agent-coach`. When
this change is archived, that requirement of the main spec is adjusted in the same step (Design,
Migration 4).

## Impact

- New: `.claude/skills/zditm-testing/SKILL.md`, `.github/workflows/agent-coach.md` and its
  `.lock.yml`, tests under `tests/config/` and `scripts/agent-gate/`.
- Changed:
  - `AGENTS.md`: the learned block and one line on skills;
  - `scripts/agent-gate/`: new origin proof and learned-block check; `decide` and `plan` get a coach
    path; `paths.ts` gets a coach path list;
  - `workflows.spec.ts` guards for the new workflow.
- GitHub: one more scheduled agent run per week on the z.ai quota; the gate reads one Actions run per
  coach PR.
- No app code and no build or deploy change.
