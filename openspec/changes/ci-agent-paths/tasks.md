## 1. Lock in CI Verify

- [x] 1.1 Test (`scripts/agent-gate/ci-paths.spec.ts`): the `ci.yml` list equals `ALLOWED_PATHS`
  and the worker and fixer `allowed_files` in their `.lock.yml` (the `.md` files are compared in
  `allowed-files.spec.ts`); the step runs only for
  `zditm-live-agents[bot]` on `pull_request`; the step's script, run on real git commits, fails on
  `.claude/`, `.github/`, `scripts/`, `AGENTS.md`, `package.json`, a new root file and a rename
  from `.github/` into `src/`, and passes on allowed paths
- [x] 1.2 Add the step and `fetch-depth: 2` to `.github/workflows/ci.yml`
- [x] 1.3 `npm run verify` green
