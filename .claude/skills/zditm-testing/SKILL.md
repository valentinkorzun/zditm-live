---
name: zditm-testing
description: How tests are written and run in zditm-live (Vitest 5 projects client, server and build; browser tests with vitest/browser and vitest-browser-svelte). Use when writing, running or fixing any test in this repository, before reading node_modules type files.
---

# Testing in zditm-live

Read this before you open `.d.ts` files: it covers what the existing tests use.

## Three Vitest projects (`vite.config.ts`)

| Project  | Runs in        | Files                                                                      |
| -------- | -------------- | -------------------------------------------------------------------------- |
| `client` | Chromium       | `src/**/*.svelte.spec.ts`                                                  |
| `server` | Node           | other `src/**/*.spec.ts`, `scripts/**/*.spec.ts`, `tests/config/**/*.spec.ts` |
| `build`  | Node, on build/ | `tests/build/**/*.spec.ts`                                                |

- The file name picks the project: a test that needs a browser (DOM, `localStorage`,
  `navigator`) ends in `.svelte.spec.ts`, even when it renders no component.
- `expect: { requireAssertions: true }` is on: every test must assert something.
- `#lib/...` imports `src/lib/...` (the `imports` field of `package.json`).

## Run one file

```sh
npx vitest run --project client src/routes/page.svelte.spec.ts
npx vitest run --project server src/lib/messages.spec.ts
npx vite build && npx vitest run --project build tests/build/static-build.spec.ts
```

- All unit and browser tests: `npm test`. Build tests: `npm run test:build`. Everything CI runs:
  `npm run verify`; trust its exit code.
- The first browser run needs `npx playwright install chromium`. In an agent run Chromium is
  already installed: do not look for it in `~/.cache`, which the sandbox refuses.
- Build tests check the built app in `build/`, so build first; the `server` project never runs them.
  Some read its files; others serve it with `vite preview` and open it in Chromium (below).

## Browser tests (`client`)

- `render` from `vitest-browser-svelte` is async: `await render(Component, props)`.
- `page` from `vitest/browser` finds elements: `page.getByRole('heading', { level: 1 })`,
  `page.getByText(...)`; a locator can `click()`, `fill(text)` and `selectOptions(...)`.
- Assert on locators with `await expect.element(locator).toHaveTextContent(...)`, also
  `toBeInTheDocument`, `toHaveAttribute`, `toBeVisible`, `toHaveValue`.
- Texts come from the messages, not literals: `m.app_tagline()` from `#lib/paraglide/messages.js`.
- Paraglide keeps the locale in `localStorage`: clear it in `afterEach`.
- A layout needs a `children` snippet: `createRawSnippet` from `svelte`.
- Mock browser getters with `vi.spyOn(window.navigator, 'languages', 'get')`.

Examples to copy from:

- `src/routes/page.svelte.spec.ts`: render a page, query by role and text.
- `src/routes/layout.svelte.spec.ts`: a layout with a snippet, links, `localStorage`.
- `src/lib/locale.svelte.spec.ts`: browser APIs without rendering.

## Node tests (`server`) and build tests (`build`)

- `src/lib/messages.spec.ts`: read repository files through `new URL('../../', import.meta.url)`.
- `tests/config/wrangler.spec.ts`: a config file checked as data.
- `tests/build/static-build.spec.ts`: facts about the built `index.html`.
- `tests/build/language-switcher.spec.ts`: the built app in a real browser, as a user gets it.
  `preview` from `vite` serves `build/` on its own port (not 4173), `chromium` from `playwright`
  opens it, and each test launches and closes its own browser. The prerendered page is on screen
  before the app starts, so a click can come too early: `holdAppScripts` holds the app's scripts
  until the test lets them go, to check the page before the app starts, and `untilAppStarted`
  waits until the app has started before a click. Hold the scripts rather than delay them: a
  delay can run out on a slow runner.

## A test must be able to fail

- Time-dependent code takes "now" as an argument, and its test passes a fixed one built from the
  fixture's own times (the `departure_time` values in `tests/fixtures/zditm/`), never `new Date()`
  or `Date.now()`. A test that depends on when it runs proves nothing: the fixtures are from the
  past, so "now" is always after them (PR #63 was sent back for this).
- Before you finish, ask for each behaviour the issue asks for: would a test fail if I deleted the
  line that does it? If not, no test protects it yet.
- When you remove old behaviour, keep or move the assertions that still guard what stays (PR #57
  dropped the only check on the API URL with the old `304` test).
- An assertion of absence (`not.toBeInTheDocument()`, `not.toHaveAttribute(...)`) proves nothing
  while the component is still loading: nothing is there yet either way. First wait for a positive
  sign that loading has ended (a loading text or placeholder is gone, a result is shown), then
  assert what is absent. `toBeEnabled()` on a field that is enabled while loading is no such sign
  (PR #70 was sent back for this).
- To see a test fail, change the line that does the behaviour with the edit tool, run that one test
  file, then put the line back with `git checkout -- <file>`. Do not copy files with `cp`, edit them
  with `sed`, or write a script that mutates them: the sandbox refuses the first two.

## Translations

- `src/lib/paraglide/` is generated from `messages/*.json` by `npm run i18n:compile` (any Vite or
  Vitest start runs it too). Never edit it; add keys to every file in `messages/`, and
  `src/lib/messages.spec.ts` fails if the locales' keys differ.

## If you still need a type

Locator actions and options: `node_modules/@vitest/browser/context.d.ts`. Matchers:
`node_modules/@vitest/browser/jest-dom.d.ts`. `render`:
`node_modules/vitest-browser-svelte/dist/pure.d.mts`.
