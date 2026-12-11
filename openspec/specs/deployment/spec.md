# deployment Specification

## Purpose

How the site reaches users: every push to `main` is deployed to production on Cloudflare, and every
pull request branch gets its own Preview, so a change can be seen live before it merges.

## Requirements

### Requirement: Each pull request branch gets a Preview
The Cloudflare build of a non-production branch SHALL deploy that branch as a Preview with its own
URL, and the build check on the pull request SHALL pass when the site builds.

#### Scenario: Pull request opened
- **WHEN** a branch other than `main` is pushed and a pull request is open for it
- **THEN** the Cloudflare check on the pull request passes and links a Preview URL that serves that
  branch's build

### Requirement: Production domain serves main only
The production domain SHALL serve only the build of `main`; Previews SHALL NOT be reachable on it.

#### Scenario: Preview deployed
- **WHEN** a Preview of a pull request branch is deployed
- **THEN** the production domain still serves the latest build of `main`
