# zditm-live

A progressive web app for Szczecin public transport, buses and trams: departures at your stop,
a line's route on the map, live vehicle positions and favourites. The goal is to be more
accurate and handier than general-purpose maps and the QR codes at the stops.

**Status:** early. The app shell is in place (installable, works offline); the transport
features come next, one OpenSpec change at a time.

## Data

All transport data comes from the open API of
[ZDiTM Szczecin](https://www.zditm.szczecin.pl/en/zditm/for-developers) (Zarząd Dróg i
Transportu Miejskiego w Szczecinie), published under CC0 1.0. The browser calls the API
directly; there is no backend of our own.

## Stack

SvelteKit 3 with `adapter-static`, TypeScript (strict), Vite, Vitest, Paraglide JS for i18n
(English first; Polish and Ukrainian planned), `@vite-pwa/sveltekit` for the offline shell.
Hosted as static assets on Cloudflare Workers.

## Commands

Node 24 (see `.nvmrc`).

```sh
npm install
npm run dev          # dev server
npm test             # component tests (Chromium) and logic tests (Node)
npm run test:build   # production build, then tests on the files in build/
npm run check        # type check
npm run lint         # Prettier and ESLint
npm run generate-pwa-assets   # regenerate PNG icons from static/icon.svg
```

Component tests run in a real browser; install it once with `npx playwright install chromium`.

## Deploy

Every push to `main` is built and deployed by Cloudflare (Workers Builds) using
`wrangler.jsonc`; no credentials live in this repo or its CI.

## How work happens here

Changes are planned with [OpenSpec](https://github.com/Fission-AI/OpenSpec) before any code:
project context lives in `openspec/config.yaml`, each change in `openspec/changes/<name>/`
(proposal, specs, design, tasks). Every change is built test-first.
