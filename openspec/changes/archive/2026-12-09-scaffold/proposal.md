## Why

The repo has no code yet. Every MVP slice (stop search, departures, map, vehicles) needs the same
base: a SvelteKit app that builds to static files, a test runner for TDD, an installable PWA shell,
i18n wired in from day one, and a live URL. Agents later copy what they find, so the base must
already show the conventions we want them to follow.

## What Changes

- New SvelteKit app (adapter-static, TypeScript strict, Vite) at the repo root, built with npm.
- Vitest: component tests in a real browser (Browser Mode, Chromium via Playwright), logic tests in Node; svelte-check, ESLint and Prettier
  as the quality commands a future merge gate can run.
- i18n through Paraglide JS: English as the base and only locale for now; every UI string comes
  from a message file, so adding Polish and Ukrainian later means adding message files only.
- PWA through vite-plugin-pwa: web app manifest, icons, a service worker that precaches the app
  shell so the app opens offline.
- A home page with the app name, a short tagline and the data attribution to ZDiTM Szczecin.
- Deploy of the static build to Cloudflare (Workers static assets, built and deployed by
  Cloudflare on every push to `main`), plus cache headers for the service worker.

Non-goals: any call to the ZDiTM API, the map, routing beyond `/`, AGENTS.md and the gh-aw
setup (phase A), GitHub Actions CI.

## Capabilities

### New Capabilities
- `app-shell`: the installable, offline-capable PWA shell and home page, including the ZDiTM data
  attribution.
- `i18n`: how UI text is resolved per locale, with English as the base and fallback locale.

### Modified Capabilities
<!-- none: openspec/specs/ is empty -->

## Impact

- New files: `package.json`, `vite.config.ts` (SvelteKit 3 keeps its config there), `tsconfig.json`, `src/**`,
  `messages/en.json`, `project.inlang/`, `static/**`, lint and format configs, `.nvmrc`.
- New dev dependencies: SvelteKit, Vite, Vitest, vitest-browser-svelte, Playwright, Paraglide JS,
  @vite-pwa/sveltekit (+ magicast, @unplugin-pwa/core types), @vite-pwa/assets-generator,
  ESLint, Prettier, svelte-check. Wrangler is supplied by Cloudflare's build, not installed.
- New external systems: a public GitHub repo and a Cloudflare Worker `zditm-live` connected to
  it; the owner connects the repo and the subdomain in the Cloudflare dashboard.
