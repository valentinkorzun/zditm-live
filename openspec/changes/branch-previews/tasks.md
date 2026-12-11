## 1. Config (TDD)

- [x] 1.1 Config test first (Vitest `server` project): `wrangler.jsonc` has a `previews` block, and no route has `previews_enabled`; see it fail on the current config for the right reason
- [x] 1.2 Add `"previews": {}` to `wrangler.jsonc`; test green; `npm run verify` exits 0
- [x] 1.3 Add `wrangler` as a pinned dev dependency (4.135.0 or later); `npx wrangler preview --help` runs from the local install

## 2. Proof on the pull request

- [x] 2.1 Open the PR: the Cloudflare check passes and links a Preview URL; the URL serves the branch build. First push built green with "No Preview URL" (workers.dev previews off, custom domain production-only), so `preview_urls: true` was added with a test; the owner also turned on the Worker's "Preview" workers.dev toggle (a production deploy is expected to keep it on from the config). PR #4: `branch-previews-zditm-live.valentin-korzunn.workers.dev` and the deployment URL serve build 1796952082745, `noindex`; production serves 1796950468552; production on workers.dev is 404
- [ ] 2.2 The production domain still serves `main` (`curl -sI` before and after); merge with Verify green
