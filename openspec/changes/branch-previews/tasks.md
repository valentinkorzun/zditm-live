## 1. Config (TDD)

- [x] 1.1 Config test first (Vitest `server` project): `wrangler.jsonc` has a `previews` block, and no route has `previews_enabled`; see it fail on the current config for the right reason
- [x] 1.2 Add `"previews": {}` to `wrangler.jsonc`; test green; `npm run verify` exits 0
- [x] 1.3 Add `wrangler` as a pinned dev dependency (4.135.0 or later); `npx wrangler preview --help` runs from the local install

## 2. Proof on the pull request

- [ ] 2.1 Open the PR: the Cloudflare check passes and links a Preview URL; the URL serves the branch build. First push built green with "No Preview URL" (workers.dev previews off, custom domain production-only), so `preview_urls: true` was added with a test
- [ ] 2.2 The production domain still serves `main` (`curl -sI` before and after); merge with Verify green
