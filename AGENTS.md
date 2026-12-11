# zditm-live

PWA for Szczecin buses and trams on the ZDiTM open API. Read before working:

- `openspec/config.yaml`: project context and constraints (API version, rate limit, stack).
- `openspec/changes/<name>/`: the active change (proposal, specs, design, tasks); `openspec/specs/`: accepted specs.

## Commands

- `npm run verify`: everything CI runs (types, lint, unit tests, build tests). Trust its exit code.
- `npm test`: component tests in Chromium and logic tests in Node. First time: `npx playwright install chromium`.
- `npm run test:build`: builds, then tests the files in `build/`.

## Environment

- Node version: `.nvmrc` (24).
- `src/lib/paraglide/` is generated (`npm run i18n:compile`, or any Vite start); never edit it.
- Before configuring a package, read its `node_modules/<pkg>/README.md` and `.d.ts` files: APIs here
  move faster than training data (SvelteKit 3, `@vite-pwa/sveltekit` v2, Vitest browser mode).
- Deploy: every push to `main` is built and deployed by Cloudflare from `wrangler.jsonc`.

## Agents

- An agent PR may change only the paths in `scripts/agent-gate/paths.ts`; the gate sends back any other.
- The Agent PR gate (`scripts/agent-gate/`, `.github/workflows/agent-pr-gate.yml`) merges agent PRs; agents never merge.
- Code decides, AI proposes: an agent's write target comes from its trigger, never from the model
  (`scripts/agent-gate/workflows.spec.ts` fails on `target: "*"`). ci-doctor labels its issues `ci`;
  only the owner adds `agent`. Only the PR reviewer reads PR diffs (`min-integrity: none`).
- `.github/workflows/*.lock.yml` are generated from the `.md` beside them by `gh aw compile` (gh-aw v1.4.8);
  never edit them by hand. CI fails when they don't match.

## Svelte MCP

You are able to use the Svelte MCP server, where you have access to comprehensive Svelte 5 and SvelteKit documentation. Here's how to use the available tools effectively:

## Available Svelte MCP Tools:

### 1. list-sections

Use this FIRST to discover all available documentation sections. Returns a structured list with titles, use_cases, and paths.
When asked about Svelte or SvelteKit topics, ALWAYS use this tool at the start of the chat to find relevant sections.

### 2. get-documentation

Retrieves full documentation content for specific sections. Accepts single or multiple sections.
After calling the list-sections tool, you MUST analyze the returned documentation sections (especially the use_cases field) and then use the get-documentation tool to fetch ALL documentation sections that are relevant for the user's task.

### 3. svelte-autofixer

Analyzes Svelte code and returns issues and suggestions.
You MUST use this tool whenever writing Svelte code before sending it to the user. Keep calling it until no issues or suggestions are returned.

### 4. playground-link

Generates a Svelte Playground link with the provided code.
After completing the code, ask the user if they want a playground link. Only call this tool after user confirmation and NEVER if code was written to files in their project.
