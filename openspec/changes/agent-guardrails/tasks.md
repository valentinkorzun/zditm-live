## 1. One check command

- [x] 1.1 Add `verify` = `check && lint && test && test:build` to `package.json`; run it and read the exit code (0)
- [x] 1.2 Prove it fails: break one assertion, run `verify`, see a non-zero exit code, restore

## 2. CI

- [x] 2.1 Add `.github/workflows/ci.yml`: on push to `main` and pull requests; Node from `.nvmrc`, `npm ci`, `npx playwright install --with-deps chromium`, `npm run verify`
- [x] 2.2 Push and confirm the CI check is green on the commit
- [x] 2.3 Prove CI catches failures: push a branch with a deliberately failing test, see the check fail, delete the branch

## 3. Agent context

- [x] 3.1 `sv add ai-tools` (Claude Code, tools delivery, Svelte MCP remote, AGENTS.md)
- [x] 3.2 Add a project section to `AGENTS.md`: commands (`npm run verify`), Node 24 via `.nvmrc`, Chromium for tests, `openspec/config.yaml` and `openspec/changes/`, read a package's README and `.d.ts` before configuring it
- [ ] 3.3 `npm run verify` green with the new files

## 4. Protect main

- [ ] 4.1 Branch protection on `main`: block force pushes and deletion; confirm through the GitHub API
