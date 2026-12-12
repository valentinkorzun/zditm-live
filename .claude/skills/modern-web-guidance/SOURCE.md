# Source

Repository: https://github.com/googlechrome/modern-web-guidance
Path: skills/modern-web-guidance/guides/
Commit: 64a6d708f5a43f2cd3fde5d4d7db3905ba1bdf65
License: Apache-2.0 (the upstream `LICENSE`, copied unchanged beside this file)
Copied: 2026-12-12

`guides/` is copied unchanged: all 210 files, each checked against its git blob hash at that
commit. `SKILL.md` is written by the owner, not copied: the upstream `SKILL.md` has the agent
run the guides' tool through npx at its latest version, which downloads and runs code nobody
pinned. Our `SKILL.md` reads the same guides from disk instead.

## Accepted risk: the guides still say "npx …@latest"

The guides keep about 208 lines that run `npx -y modern-web-guidance@latest` and 14 that
`npm install` a polyfill. We leave them: editing the guides would lose the check that they match
upstream byte for byte. What stops an agent from running them is our `SKILL.md` (text the model
follows) and `tests/config/skills.spec.ts` (code: no `SKILL.md` may tell an agent to fetch code).
The worker may still run `npx`, and its sandbox reaches npm.

The owner judged that risk small (2026-12-12). The sandbox holds no secret worth taking: the z.ai
key stays in the proxy outside it, GitHub writes happen in the safe-outputs job after it, and the
repository is public. The worst a fetched package could do is change files in the working tree,
which would show in the pull request, where threat detection, the PR reviewer, the gate's path
check and Verify read it. To close it in code later, narrow the worker's `npx:*` to the tools in
`node_modules` (`npx vitest`, `npx vite`, `npx playwright`).

Update only by an owner pull request that copies `guides/` again at a newer commit and changes
the commit above.
