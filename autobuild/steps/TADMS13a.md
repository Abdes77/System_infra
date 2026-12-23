# TADMS13a · The states of a request

- Mark: free. It needs nothing that TADS, TADK, TADH, TADT or TADY bring, and leaves `main` of 22 December 2026 green on its own
  (contract section 2).
- Requirements: Q41.1220. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1220`.

## Outcome

A request for an account moves only along the table of the spec, one row per move with its audit entry, and two workers that move it
at the same moment cannot both succeed.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 4 6.10 6.17 6.18
  8`
- with `req`: Q41.1220
- `packages/db/migrations/tenant/4120_ads_managed.sql` (TADMS03)
- `packages/server/src/connectors/oauth/store.ts` (rows of a tenant table, camel case, `commitChange`)
- `packages/db/src/contract.ts`, `Change` and `OutboxEvent`

## Owns

- `packages/server/src/advertising/managed/{request,reasons}.ts`
- `packages/server/test/advertising/managed/{request,reasons}.test.ts`
- `packages/server/test/advertising/managed/support.ts` (a tenant with requests, for this and later tests)

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- The transition table of Q41.1220 as data, written first as the test. A pair that is not in it throws, also `from` equal to `to`.
- `RequestRow` (all columns, camel case, money as numbers, instants as text), `readRequests(db)`, `readRequest(db, platform)`,
  `lockRequest(tx, platform)`; another tenant's: null.
- `moveRequest(tx, { platform, from, attempt, to, set, now })` works **inside the caller's transaction**, changes the row only while
  state and `attempt` are the given ones, and answers the row before and after, or null when another was first.
  `requestChange(actor, …)` builds the `Change` for one move by itself. Audit: action `advertising.request.<to>`, platform, reason,
  round and attempt, nothing else. Event topic `advertising.request.changed` with `{ platform, state, reason }`; the event of
  Q41.1222 is TADMS13c's.
- `newRequest(tx, { platform, marker, wantedBy, now })` writes the first row with an `account_id` of `newId()`; `beginAgain(tx, …)`
  begins a new round and keeps and clears exactly the columns of contract section 6, point 17; `claimColumns(now)` gives what a
  claim sets back (the same point). The marker is an argument, because it comes from the kernel (TADMS13c).
- `barred_at`: exactly the rules of Q41.1220 (who sets it, only `wantAccount` clears it, a leaving after `leaveAfterDays` does not
  set it).
- `reasons.ts`: the list of reasons in the order of the spec, which are *hand*, and `firstReason(facts)` with `facts` one boolean
  per reason: the first that holds, or null. Which facts hold is TADMS13c's. `reason_since` is set when the reason changes, and only
  then.

## Done when

- `request.test.ts`: every row of the table; every other pair refused; two connections that move one row at once, one succeeds, 50
  rounds; `attempt` counts only what was sent; tenant B reads and moves nothing of A
- `barred_at` in each way out and back
- `beginAgain` on an old row in which **every** column is filled: each column of the table is checked, kept or cleared; a column
  added later without an entry makes the test fail; a second attempt starts with `paused_seconds` 0
- `reasons.test.ts`: the order; each reason alone; none
- `attacks --step TADMS13a` passes
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs free`, `node autobuild/steps/tadm-checks.mjs
  contract`, `node autobuild/steps/tadm-checks.mjs tests packages/server/test/advertising/managed/request.test.ts
  packages/server/test/advertising/managed/reasons.test.ts`, `node autobuild/steps/tadm-checks.mjs attacks --step TADMS13a`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS13a`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS13a` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Provides:`

## Out of scope

- What makes a reason hold, the job, the claim (TADMS13c, TADMS14).
- The rules for the columns of the Page (TADMS16b).

## Review

By an agent that did not see the work, on Opus at high effort. Read the table against the spec row by row. Find a path that leaves a
request that has an account without that account, or that begins again although `barred_at` is set. A reviewer does not run the full
`pnpm verify` (contract section 1).

## From steps that were built before

- TADMS20b: in this repository's fast-check (5.0.1) `fc.assert` returns a promise: every property test awaits it.
