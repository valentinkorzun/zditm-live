## Why

The checks exist (`check`, `lint`, `test`, `test:build`) but nothing runs them: no CI, no hook,
and Cloudflare deploys every push to `main` after a bare `npm run build`. A push with red tests
reaches production in a minute, and in phase A the merge gate would have nothing to rely on.
The scaffold session also showed agents guessing the environment (Node version, Chromium for
tests, where the context lives) and working from stale library knowledge.

## What Changes

- `npm run verify`: one command that runs type check, lint, unit tests and build tests and
  fails with a non-zero exit code if any of them fails.
- GitHub Actions CI on every push to `main` and every pull request, running `npm run verify`
  on the Node version from `.nvmrc`, with Chromium installed for the browser tests.
- `AGENTS.md` (read by Claude Code through `.claude/CLAUDE.md`) with navigation pointers only:
  commands, environment, where the project context and changes live.
- The Svelte MCP server (remote, `mcp.svelte.dev`) through `sv add ai-tools`, for current
  Svelte and SvelteKit docs.
- Branch protection on `main`: no force pushes, no deletion. Requiring pull requests waits for
  phase A, while the owner still pushes to `main` directly.

Non-goals: deploy changes (Cloudflare keeps building on push), pre-commit hooks, the gh-aw
agents and merge gate themselves.

## Capabilities

### New Capabilities
<!-- none: tooling only, no user-visible behaviour; skip_specs is set -->

### Modified Capabilities
<!-- none -->

## Impact

- New files: `.github/workflows/ci.yml`, `AGENTS.md`, `.claude/CLAUDE.md`, `.mcp.json`.
- Changed: `package.json`: `verify`, and `check` now compiles Paraglide messages first
  (`i18n:compile`). The first CI run on a clean checkout showed that `svelte-check` ran before
  Vite had generated `src/lib/paraglide/`.
- GitHub: a CI check on every commit; branch protection on `main`.
- External service: the Svelte MCP server receives doc queries and the Svelte code passed to its
  autofixer tool; the repo is public, so nothing private leaves.
