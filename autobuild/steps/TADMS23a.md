# TADMS23a · Leaving

- Mark: after TADS, TADH. All of them must be in `origin/main`, and `main` merged into this branch, before this step starts. Read
  the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1250, Q41.1251, Q41.1252. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1250 Q41.1251
  Q41.1252`.

## Outcome

When a customer leaves, its account is paused, settled, emptied and closed in this order and in the platform's own way, and a
customer that comes back gets a new one.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 4 6.3 6.5 6.10
  6.17 8`
- with `req`: Q41.1250 to Q41.1252, Q41.1220
- `packages/server/src/advertising/managed/{request,job,deposit-back,door,identity-store,tasks}.ts`
- `packages/server/src/advertising/accounts/{life,routes,disconnect}.ts`, `packages/server/src/advertising/core/state.ts`

## Owns

- `packages/server/src/advertising/managed/leave.ts`, `packages/server/src/advertising/managed/{job,index}.ts`
- `packages/server/test/advertising/managed/leave.test.ts`

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- `leaveManaged(db, actor, { platform | null, cause })`; the five steps as data, each with the question that must be true first; the
  job goes on where it was.
- Closing the row follows contract section 6, point 3: `routeClaims` before the closing commit, `releaseRoutes` after it; the
  account's own route stays. When TADI is in `main`, its `beforeClose` is asked first, for at most an hour.
- `close_tried_since` and `close_sent_at` say what was tried and whether step (4) has begun. A lost answer to `closeAccount`:
  `getAccount`, never a second closing blindly. A request that ends without an account gives its Page back in the same transaction.
- Coming back: Q41.1252, `barred_at`, and a `wantAccount` that waits for `left`.

## Done when

- `leave.test.ts`: each platform's way; each step held up by its condition; a leaving cancelled before and after step 4; TikTok
  refuses with each of its five reasons; the Page goes back in every end; a round after the leaving
- `attacks --step TADMS23a` passes
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tads tadh`, `node
  autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs tests
  packages/server/test/advertising/managed/leave.test.ts`, `node autobuild/steps/tadm-checks.mjs attacks --step TADMS23a`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS23a`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS23a` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Provides:`

## Out of scope

- `tenants.close`, deletion, `force` (TADMS23b).

## Review

By an agent that did not see the work, on Opus at high effort. Close an account with money in it, with a running campaign, or one
that already belongs to a new round. A reviewer does not run the full `pnpm verify` (contract section 1).
