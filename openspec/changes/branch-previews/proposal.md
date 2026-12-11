## Why

Every pull request build on Cloudflare fails: for non-production branches Workers Builds runs
`npx wrangler preview`, which refuses a Wrangler config without a `previews` block. The site
itself builds; only the branch deploy fails. Each agent PR would carry a red Cloudflare check,
and nobody can see a PR's change live before it merges.

## What Changes

- `wrangler.jsonc` gets an empty `previews` block, so each branch gets a Preview URL on
  `workers.dev`.
- Wrangler becomes a pinned dev dependency (Previews need Wrangler 4.135.0 or later in the
  project), so builds no longer download whatever version `npx` finds.
- The production custom domain stays production-only.

## Capabilities

### New Capabilities

- `deployment`: how the site reaches users: production from `main`, a Preview per pull request
  branch.

### Modified Capabilities

None.

## Impact

`wrangler.jsonc`, `package.json` / `package-lock.json`, one config test. Preview URLs are public,
like the site and the repo; `workers.dev` previews send `X-Robots-Tag: noindex`. No change to the
app code, CI or the agents; the gate keeps reading only Verify.
