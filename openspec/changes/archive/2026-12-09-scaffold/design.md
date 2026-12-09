## Context

Empty repo: only `openspec/` and `docs/`. The stack is fixed in `openspec/config.yaml`; this
design picks the concrete tools and how they fit, so later slices only add features. Requirements
are in `specs/app-shell/spec.md` and `specs/i18n/spec.md`.

## Goals / Non-Goals

**Goals:**
- One command each for the checks a future merge gate will run: type check, lint, unit tests,
  build tests.
- Generated where possible (`sv create`, `sv add`), hand-written only where the generator stops,
  so the setup is easy to show and to redo.

**Non-Goals:**
- Routing strategy for dynamic pages (`/stop/...`, `/line/...`): decided in the slice that adds
  the first one.
- GitHub Actions CI: phase A. Deploys run on Cloudflare's side (decision 8), not in CI.

## Decisions

### 1. npm, Node 24 LTS pinned in `.nvmrc`
npm ships with Node, so gh-aw agents need no extra tool in their command allowlist.
Alternative: pnpm (faster, stricter), rejected as one more thing to allowlist for little gain here.

### 2. Generate the app with the Svelte CLI
`npx sv create` (minimal template, TypeScript), then `sv add` for vitest, eslint, prettier and
paraglide. The generator's defaults become our conventions; we only change what the specs need
(adapter-static, strict TS is already the default).
Alternative: hand-written config, rejected: more to review, drifts from upstream docs agents learn from.

### 3. adapter-static with the whole app prerendered
Root `+layout.ts` sets `prerender = true`; SSR stays on during prerender so `index.html` carries
real content (better first paint, and the build test can read it).
Alternative: `ssr = false` SPA, rejected for now: empty `index.html`, nothing to assert on.

### 4. Paraglide JS for i18n, no locale in the URL
Paraglide compiles `messages/<locale>.json` into typed functions (`m.tagline()`), so a missing
key is a type error, and unused messages are tree-shaken. Locale strategy:
`localStorage → preferredLanguage → baseLocale`, with `en` as the base. Keeping the locale out of
the URL means one static `index.html`, no per-locale prerender. `<html lang>` is set from the
active locale (prerender bakes `en`; the client updates it once other locales exist).
Alternatives: svelte-i18n (runtime lookup, string keys, typos found only at runtime);
URL-prefixed locales (`/pl/...`), rejected: doubles prerendered pages and complicates the PWA
`start_url` for no MVP benefit.

### 5. PWA through `@vite-pwa/sveltekit` v2 (generateSW)
v2 is built for SvelteKit 3 on `@unplugin-pwa`: `withPwa(kitOptions, pwaOptions)` replaces the
`sveltekit()` plugin call and wraps it, so it knows SvelteKit's output layout and the precache
list picks up the prerendered pages and hashed assets (the home page appears as its clean URL
`./`). Options: `strategies: 'generateSW'`, `registerType: 'autoUpdate'`, the manifest inline in
`vite.config.ts`. It needs the optional peer `magicast`; types for the `virtual:pwa-*` modules
come from `@unplugin-pwa/core`. Icons are generated from one SVG in `static/` with
`@vite-pwa/assets-generator` (preset `minimal-2023` without padding on maskable and Apple icons:
64, 192, 512 and a maskable 512).
Runtime caching of API responses is out of scope; the shell only.
Alternative: SvelteKit's built-in `src/service-worker.ts`, rejected: we would hand-write
precache and update logic that the plugin already does.

### 6. Three Vitest projects: `client`, `server` and `build`
- `client` (Browser Mode, headless Chromium via Playwright, `vitest-browser-svelte`): component
  tests in `*.svelte.spec.ts`. Runs on `npm test`.
- `server` (node): pure logic in `*.spec.ts`. Runs on `npm test`.
- `build` (node): reads the production output in `build/` and asserts the build requirements
  (prerendered `index.html`, manifest fields and link, service worker precache, `_headers`).
  Runs on `npm run test:build`, which builds first.
Build requirements are file facts, so the `build` project needs plain file reads, no browser.
Alternative for `client`: jsdom + Testing Library (faster, Node only), rejected: it is not what
`sv add vitest` sets up, and the map (MapLibre, WebGL) needs a real browser anyway. Cost: CI and
agents must install Chromium (`npx playwright install chromium`).

### 7. Cache headers through `static/_headers`
Cloudflare static assets (Workers and Pages alike) read `_headers` from the output root. It sets `Cache-Control: no-cache` on
`/sw.js` and `/manifest.webmanifest`, and long-lived `immutable` caching on
`/_app/immutable/*`.

### 8. Cloudflare Workers static assets, deployed by Workers Builds on push
Same setup as the owner's `valentyn-site`. `wrangler.jsonc` names the Worker `zditm-live` and
points `assets.directory` at `./build`, with no `main`: the Worker serves files and runs no code.
The public GitHub repo is connected to Cloudflare once in the dashboard; every push to `main`
is built (`npm run build`) and deployed (`npx wrangler deploy`) by Cloudflare. The custom
subdomain `zditm-live.valentynkorzun.dev` is declared in `wrangler.jsonc` as a custom-domain
route, so `wrangler deploy` attaches it (DNS record and certificate) with no dashboard step.
Why: no Cloudflare credentials on a laptop or in GitHub secrets, and in phase A the merge gate
only has to merge to `main` for a change to go live; agents never touch Cloudflare.
Alternative: `wrangler pages deploy build` from the owner's machine, rejected: needs a local
OAuth login with broad default scopes, and every deploy is a manual step.

## Risks / Trade-offs

- [`@vite-pwa/sveltekit` lags behind a new SvelteKit/Vite major] → pin versions that install
  cleanly together; the build test catches a broken precache.
- [Paraglide's generated files must exist before Vitest and svelte-check run] → its Vite plugin
  compiles on every Vite start, and Vitest uses the same config; generated output is gitignored.
- [Service worker caches an old shell after a deploy] → `autoUpdate` plus `no-cache` on `sw.js`.
- [Placeholder icon looks generic] → acceptable for the base; a later design pass replaces the SVG
  and regenerates.

## Migration Plan

Nothing to migrate. Rollback: Cloudflare Pages keeps every deployment; promote the previous one
in the dashboard.
