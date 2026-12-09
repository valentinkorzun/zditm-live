## 1. Tooling (generated, no behaviour yet)

- [x] 1.1 Add `.nvmrc` (Node 24) and generate the app with `npx sv create` (minimal, TypeScript, npm) at the repo root without touching `openspec/` and `docs/`
- [x] 1.2 `sv add` vitest, eslint, prettier; switch to `@sveltejs/adapter-static`; confirm `npm run check`, `npm run lint` and `npm test` all run green on the generated code
- [x] 1.3 Keep the generated `client` (browser) and `server` (node) Vitest projects, add a `build` (node) project; `npm test` runs `client` + `server`, `test:build` builds first and runs `build`; delete the generated `src/lib/vitest-examples/`

## 2. Static build

- [x] 2.1 Test first (build): `build/index.html` exists and has `<html lang="en">`; watch it fail because the build rejects dynamic routes
- [x] 2.2 Set `prerender = true` in root `+layout.ts`; make it pass

## 3. i18n

- [x] 3.1 `sv add paraglide` with `en` as base and only locale, strategy `localStorage → preferredLanguage → baseLocale`, no URL prefix, `<html lang>` from the active locale; gitignore generated output
- [x] 3.2 Test first (client): with no stored preference and browser language `de`, the resolved locale is `en`; then make it pass
- [x] 3.3 Add `app_tagline` and `data_source_label` messages to `messages/en.json`

## 4. Home page and attribution

- [x] 4.1 Test first (client + build): `/` page renders heading "zditm-live" and the `app_tagline` message text (assert against the message function, not a copied string); the prerendered `build/index.html` contains the heading
- [x] 4.2 Implement the home page with the tagline from messages
- [x] 4.3 Test first (client): the layout footer names "ZDiTM Szczecin" and links to `https://www.zditm.szczecin.pl/en/zditm/for-developers`
- [x] 4.4 Implement the footer in the root layout

## 5. PWA

- [x] 5.1 Add a placeholder SVG icon in `static/` and generate PNG icons with `@vite-pwa/assets-generator` (preset `minimal-2023`)
- [x] 5.2 Test first (build): manifest is linked from `index.html` and has name, short_name, `start_url` `/`, `display` `standalone`, theme colour, 192 and 512 icons, one maskable
- [x] 5.3 Test first (build): the service worker exists and its precache list includes `index.html` plus the JS and CSS assets
- [x] 5.4 Add `@vite-pwa/sveltekit` (generateSW, autoUpdate, inline manifest) and register the service worker in the root layout; make 5.2 and 5.3 pass
- [x] 5.5 Test first (build): `build/_headers` sets `Cache-Control: no-cache` for `/sw.js` and `/manifest.webmanifest`, and `immutable` for `/_app/immutable/*`; add `static/_headers` to pass

## 6. Deploy and verify

- [x] 6.1 Run every check: `npm run check`, `npm run lint`, `npm test`, `npm run test:build` — all green
- [x] 6.2 `npm run preview`: confirm in the browser that the app installs and opens offline after the first load
- [x] 6.3 Test first (build): the directory `wrangler.jsonc` deploys (`assets.directory`) is the build output and holds `index.html`; add `wrangler.jsonc` (name `zditm-live`, no `main`) to pass
- [x] 6.4 First commit; create the public GitHub repo and push `main` (owner confirms name and visibility first)
- [x] 6.4a Replace the `sv` template README with a project README (what, data source, commands, deploy, process)
- [ ] 6.5 Owner: in the Cloudflare dashboard connect the repo to a Worker `zditm-live` (build `npm run build`, deploy `npx wrangler deploy`); open the `*.workers.dev` URL
- [ ] 6.6 Test first (build): `wrangler.jsonc` declares `zditm-live.valentynkorzun.dev` as a custom domain; add the route, push, verify install and offline on it
