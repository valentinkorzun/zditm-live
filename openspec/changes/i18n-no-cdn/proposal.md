## Why

Every i18n build (local, CI, Cloudflare) downloads two inlang plugins from `cdn.jsdelivr.net` and runs them: `@4` and `@2` float to the newest minor, and `package-lock.json` does not cover them. `project.inlang/settings.json`, which names those URLs, is a path agents may change, so a prompt-injected agent could point the build at its own code. In the agent sandbox the download fails, and the issue-worker lost about 13 minutes per run working around it; on issue #14 it hit the 40-minute limit without a change.

## What Changes

- The two plugins (`@inlang/plugin-message-format`, `@inlang/plugin-m-function-matcher`) become exact-pinned `devDependencies`, so `npm ci` checks them against the lockfile hash.
- `project.inlang/settings.json` loses `modules`: the inlang SDK has nothing to fetch.
- A project compile script loads the inlang project with the plugins passed in (`providePlugins`) and writes `src/lib/paraglide/` with Paraglide's `compileProject` and `writeOutput`, with today's options (strategy `localStorage`, `preferredLanguage`, `baseLocale`). `npm run i18n:compile` runs it.
- A small Vite plugin replaces `paraglideVitePlugin`: it compiles on start and again when a file under `messages/` or `project.inlang/settings.json` changes.
- A guard test fails when `settings.json` has `modules` or any URL.
- The i18n spec states the shipped locales as they are since PR #7: `en`, `pl`, `uk`, with `en` as the base.

## Capabilities

### New Capabilities
_None._

### Modified Capabilities
- `i18n`: a new requirement that translations build from pinned local code with no network; "English is the base locale" now lists the shipped locales `en`, `pl` and `uk`.

## Impact

- Changed: `project.inlang/settings.json`, `package.json` and `package-lock.json` (two devDependencies, the `i18n:compile` script), `vite.config.ts`.
- New: the compile script and the Vite plugin, their tests, and the settings guard test.
- Generated `src/lib/paraglide/` must stay byte-identical for the same messages.
- Builds no longer need network for i18n; the jsDelivr CDN is no longer trusted by any build.
- After merge: the issue-worker runs again on issue #14.
