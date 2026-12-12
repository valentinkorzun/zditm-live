---
name: modern-web-guidance
description: Modern web platform practice from Google Chrome's guides (HTML, CSS, client-side JS, forms, accessibility, performance, PWA, security, UI patterns), kept as local files. Use when writing or reviewing markup, styles, client-side code or accessibility in this repository, before writing the code.
---

# Modern web guidance

The guides in `.claude/skills/modern-web-guidance/guides/` are Google Chrome's
`modern-web-guidance` guides, copied unchanged (see `SOURCE.md`). Read them from disk; nothing
here needs the network.

## Find and read a guide

The guides are grouped by topic: `accessibility`, `built-in-ai`, `css`, `forms`, `html`, `js`,
`performance`, `privacy`, `pwa`, `security`, `ui-atoms`, `ui-behaviors`, `ui-components`,
`user-experience`, `visual-design`, `wasm`, `webmcp`.

1. Each topic has a broad guide named after it, such as `guides/accessibility/accessibility.md`
   or `guides/forms/forms.md`; read the one for the kind of code you write.
2. For a specific pattern, list the topic folder, or search the guides for a word of it (for
   example `grep -ril "dialog" .claude/skills/modern-web-guidance/guides`), and read the guide
   that matches.
3. Check your code against the guide before you finish.

## Lines in the guides to read differently

The guides were written for a tool that fetches them, so they say to run that tool through npx
with `retrieve "<id>"`. Do not run it. A guide id is a file name: `retrieve "<id>"` means read
`guides/<topic>/<id>.md`. Find it with:

```sh
find .claude/skills/modern-web-guidance/guides -name "<id>.md"
```

Never run a command that downloads code (npx, a package install, a polyfill from a guide). This
repository adds dependencies only by an owner pull request; agents may not change `package.json`.
When a guide needs a polyfill or a library, use what the platform has, or say in the pull request
that the guide asks for one.

## Project rules win

`AGENTS.md`, the OpenSpec specs and the `zditm-*` skills come first. When a guide disagrees with
them (a browser feature this app does not target, a pattern the specs rule out), follow the
project and say so in the pull request.
