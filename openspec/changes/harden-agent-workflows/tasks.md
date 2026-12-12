## 1. Tests first

- [x] 1.1 Add the guard tests in `scripts/agent-gate/workflows.spec.ts` and see each fail for its reason (L1, L2, L3, L4, M5, M1; L6 tripwires pass)

## 2. Fixes

- [x] 2.1 L1: remove `find` from the reviewer's bash list and prompt
- [x] 2.2 L2: pin `actions/checkout` and `actions/setup-node` in `ci.yml` to the gate's SHAs
- [x] 2.3 L3: remove the reviewer's `required-labels`, which the compiler drops; test the verdict's fixed PR and commit in the lock
- [x] 2.4 L4: `allowed-repos` and `min-integrity: approved` for the issue-worker, the PR fixer and ci-doctor; test `fix-input.ts` stays outside the proxy
- [x] 2.5 M5: the fixer installs before `fix_input`; update the earlier step-order test
- [x] 2.6 M1: harden the coach prompt on rule content
- [x] 2.7 Recompile the locks with `gh aw compile --no-check-update`

## 3. Check

- [x] 3.1 `npm run verify` passes
- [ ] 3.2 CI passes on the PR with checkout and setup-node v7
