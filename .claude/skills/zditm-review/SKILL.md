---
name: zditm-review
description: What to check when reviewing an agent pull request of zditm-live (allowed paths, specs, messages, tests). Use when reviewing a PR of this repository, before reading the diff.
---

# Reviewing a zditm-live PR

A guide, not a rule book: the prompt you were given decides what you submit. Read with `cat`,
`ls`, `grep`, `head`, `wc`; the PR's files are in `/tmp/gh-aw/agent/review/` (start with `files.txt`).

## Where things live

| What                                                  | Where                                                                                          |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Paths an agent PR may change (the gate checks it too) | `scripts/agent-gate/paths.ts`                                                                  |
| Accepted requirements                                 | `openspec/specs/app-shell/spec.md`, `openspec/specs/deployment/spec.md`, `openspec/specs/i18n/spec.md` |
| UI text, one file per locale, same keys in each       | `messages/en.json`, `messages/pl.json`, `messages/uk.json`; locales in `project.inlang/settings.json` |
| Component tests (Chromium), beside the component      | files ending `.svelte.spec.ts` in `src/`, e.g. `src/routes/layout.svelte.spec.ts`              |
| Logic tests (Node)                                    | other `.spec.ts` in `src/`, e.g. `src/lib/messages.spec.ts`                                    |
| Tests of the built site                               | `tests/build/`                                                                                 |

## Check, in this order

1. **Scope.** Every file in `files.txt` serves the issue. A change outside the issue, even a good
   one, is a defect to name.
2. **Specs.** Find the spec the change touches (`grep -rn` a word of the issue in
   `openspec/specs/`) and check each of its requirements still holds after the diff.
3. **Text.** A word a user sees is a key in every `messages/*.json` file, used in the component
   through the generated messages; never a literal string in a `.svelte` file.
4. **Tests.** At least one added or changed test fails without the change. In `pr.diff` look for
   removed `expect(` lines, `.skip`, `.only`, `.todo` or a loosened matcher: a weakened test is a
   defect.
5. **Svelte 5.** Runes (`$state`, `$derived`, `$props`), not `export let` or `$:`.
6. **Leftovers.** No `console.log`, commented-out code, unused imports or files.

The generated paraglide folder under `src/lib/` never appears in a PR; if it does, that is a
defect.
