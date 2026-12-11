## Context

See proposal.md, Why. Today Paraglide compiles `src/lib/paraglide/` in two places:
- the CLI in `npm run i18n:compile` (`paraglide-js compile --project ./project.inlang --outdir ./src/lib/paraglide --strategy localStorage preferredLanguage baseLocale`);
- `paraglideVitePlugin` in `vite.config.ts`, on every Vite start, which covers `npm run dev`, build and the Vitest projects.

Both load the project through the inlang SDK. The SDK's `importPlugins` calls `fetch(uri)` for each entry of `settings.modules`, with a network-first cache under `project.inlang/cache/` (gitignored). Node's `fetch` does not read `file://`, so a local path in `modules` does not work.

The SDK's `loadProjectFromDirectory` accepts `providePlugins`, which takes plugin objects with no fetch. Paraglide (`@inlang/paraglide-js` ^3.2.2) exports `compileProject({ project, compilerOptions })` and `writeOutput`, but neither its CLI nor its Vite plugin passes `providePlugins` (checked in `compiler-options.d.ts` and the config schema).

## Goals / Non-Goals

**Goals:**
- No build path loads plugin code from the network.
- Generated output stays identical, so the app and its tests do not notice the change.
- Dev keeps recompiling when messages change.

**Non-Goals:**
- Changing the message format, the locale strategy or the output structure.
- Removing other network use from the build (npm install itself, Cloudflare).

## Decisions

1. **Plugins come from npm, pinned exactly.** Add `@inlang/plugin-message-format` 4.6.4 and `@inlang/plugin-m-function-matcher` 2.4.6 as exact `devDependencies`. Those are the versions jsDelivr serves for `@4` and `@2` today, so the code that runs does not change. Their default exports are the plugin objects passed to `providePlugins`. Before relying on it, the implementation checks each package's `dist/index.js` export against the inlang plugin type (done: both are plugin objects, and each `dist/index.js` is byte-identical, by sha256, to what jsDelivr served for `@4` and `@2`).
   Alternatives:
   - pin the CDN URLs (`@4.6.4`). The build still trusts jsDelivr at run time with no hash check, and the sandbox still cannot fetch.
   - commit the inlang plugin cache. Builds that have network fetch first, so this only hides the problem.
   - put the plugins into `settings.json` as `data:` URLs. Unreadable, and agents could still edit them.

2. **One compile function, used by the CLI script and by Vite.** A module under `scripts/i18n/` does the whole compile:
   - load `project.inlang` with `providePlugins`;
   - run `compileProject` with today's compiler options (strategy `localStorage`, `preferredLanguage`, `baseLocale`; the same other options the CLI and the Vite plugin use by default);
   - `writeOutput` to `src/lib/paraglide`.

   `npm run i18n:compile` runs it with Node, which runs TypeScript directly as the gate does. A small Vite plugin calls it in `buildStart`, and again when a file under `messages/` or `project.inlang/settings.json` changes in dev. It replaces `paraglideVitePlugin`.
   Alternative: keep `paraglideVitePlugin` and pre-seed its cache. Rejected because it still fetches first when network is up.

3. **The reference is the CLI output; Vite moves to `message-modules`.** The two old paths differ (task 1.1): the CLI writes `outputStructure: message-modules`, which puts real files under `src/lib/paraglide/messages/`; `paraglideVitePlugin` writes `virtual-modules`, whose message code exists only while Paraglide's own Vite plugin serves it. That plugin builds its project loader without `providePlugins` and has no option to pass plugins, so its output cannot be produced without the CDN. Decision, by the owner (2026-12-11): every path writes the CLI's `message-modules` output, and the new script must reproduce today's `npm run i18n:compile` output byte for byte. A scratch check showed 0 network calls and identical files except the README's project path. Dev, build and the Vitest projects then import plain files instead of virtual modules. The messages, `runtime.js` and the strategy are unchanged, and the existing browser tests (`locale`, `layout`, `messages`) prove that behaviour holds. Generated files stay gitignored. A side effect: agents can read the compiled message code.
   Alternatives rejected:
   - keep `paraglideVitePlugin` and patch `globalThis.fetch` to serve the plugin URLs from `node_modules`. The URLs would stay in `settings.json`, against the spec, and a global `fetch` patch in the Vite config is fragile.
   - reimplement virtual-module serving in our own plugin. Too much code for an output format.

4. **A guard test keeps remote code out.** A unit test (Vitest `server` project, next to `tests/config/wrangler.spec.ts`) parses `project.inlang/settings.json` and fails if it has a `modules` key or any `http://`, `https://` or `data:` string. Agents may still edit the file to add a locale. Verify runs on every agent PR, and the gate merges only on green Verify, so a reintroduced URL cannot merge.

## Risks / Trade-offs

- [Paraglide or the SDK changes the `compileProject`, `writeOutput` or `providePlugins` API] → the pins in `package.json` and the byte-equality check in decision 3 catch it at upgrade time; upgrades are deliberate PRs.
- [`message-modules` behaves differently from `virtual-modules` in Vite (tree-shaking, HMR)] → the browser tests and `npm run test:build` cover behaviour; bundle size of the built site is compared before and after in task 4.1.
- [The new Vite plugin misses a dev-time case the old one handled, such as HMR of generated files] → dev only; tests and build call the same compile function in `buildStart`. If dev recompile misbehaves, the workaround is `npm run i18n:compile`.
- [Plugin packages themselves are third-party code] → still true, but now pinned by version and lockfile integrity hash, and reviewed in a PR when bumped, like every other dependency.

## Migration Plan

One PR. After merge, Cloudflare builds `main` with the new path. The production page must show the same text in `en`, `pl` and `uk`, checked on the custom domain. Rollback is a revert PR. Then the owner (or Claude on the owner's word) re-runs the issue-worker on issue #14 and checks in its log that `i18n:compile` no longer fails.
