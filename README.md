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
(English is the base locale, with Polish and Ukrainian), `@vite-pwa/sveltekit` for the offline
shell. Hosted as static assets on Cloudflare Workers.

## Commands

Node 24 (see `.nvmrc`).

```sh
npm install
npm run dev          # dev server
npm test             # component tests (Chromium) and logic tests (Node)
npm run test:build   # production build, then tests on its files and on the app in a browser
npm run check        # type check
npm run lint         # Prettier and ESLint
npm run generate-pwa-assets   # regenerate PNG icons from static/icon.svg
```

Component tests and the browser tests of the production build run in a real browser; install it
once with `npx playwright install chromium`.

## Deploy

Every push to `main` is built and deployed by Cloudflare (Workers Builds) using
`wrangler.jsonc`; no credentials live in this repo or its CI.

## Agents

A small team of [gh-aw](https://github.com/github/gh-aw) agents on GitHub Actions takes issues
and turns them into merged pull requests. The model is GLM on [z.ai](https://z.ai).

1. The owner adds the label `agent` to an issue. That starts the **issue-worker**.
2. The issue-worker writes the change and opens a PR with `Closes #N`. It may change only `src/`,
   `messages/`, `tests/`, `project.inlang/settings.json` and `README.md`: code enforces this
   twice, when the PR is created and again before merge. Its prompt asks it to write the test
   first and never weaken one; no code checks that, the PR reviewer does.
3. CI runs **Verify** on the PR.
4. The **PR reviewer** reads the diff and leaves a review on the PR's head commit: approve,
   request changes, or reject. It is the only agent allowed to read PR diffs, which gh-aw hides
   from agents on a public repo by default. Its reach is cut to reading this PR and its issue.
   The gate asks it at most twice per head commit, then leaves the PR to the owner.
5. The **Agent PR gate**, plain code in `scripts/agent-gate/`, looks at the facts and acts:
   - it merges when Verify is green, the reviewer approved this head, and the PR closes exactly
     one open issue labelled `agent` (as GitHub itself lists the issues a PR closes);
   - it updates the branch when `main` has moved on;
   - it closes the PR and sends the issue back to the issue-worker, with the reason as a comment,
     when Verify fails, the reviewer asks for changes, the PR conflicts with `main`, or it touches
     a forbidden path.
6. The gate gives up when the reviewer rejects a PR, or when an issue's second PR is closed. The
   issue gets the label `agent-gave-up` and is closed with a summary: it is the owner's turn then.

When CI fails on `main`, the **CI doctor** opens an issue labelled `ci` with the cause. It starts
no agent: the owner reads it and adds `agent` if an agent should fix it.

The rule behind all of this: code decides, AI proposes. Agents write code and text and give a
verdict; code picks every target (which issue or PR an agent writes to, which commit a verdict is
for) and every action.

Who is who: PRs, issues and comments from agents come from the GitHub App
`zditm-live-agents[bot]`; reviews come from `github-actions[bot]`. Agents never merge, and pull
requests from people are left alone.

## How work happens here

Changes are planned with [OpenSpec](https://github.com/Fission-AI/OpenSpec) before any code:
project context lives in `openspec/config.yaml`, each change in `openspec/changes/<name>/`
(proposal, specs, design, tasks). Every change is built test-first.
