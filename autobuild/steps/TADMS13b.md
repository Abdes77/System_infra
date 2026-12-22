# TADMS13b · Which accounts to open: the rules

- Mark: free. It needs nothing that TADS, TADK, TADH, TADT or TADY bring, and leaves `main` of 22 December 2026 green on its own
  (contract section 2).
- Requirements: Q41.1217. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1217`.
- Beside: one at a time of TADMS01a, TADMS15a, TADMS18a, TADMS13a, TADMS18b, TADMS20a, TADMS05, TADMS20b, TADMS11a, TADMS12a. Beside
  a database step (TADMS03, TADMS04, TADMS05): no full run while that one is open (contract section 3).

## Outcome

From what is known about a tenant it is decided, always the same way, which platforms count as ready, in preparation or impossible,
and which accounts are opened, never more than there are places.

## Read

- autobuild/steps/TADM-contract.md (gate, database, rules of the track, what the plan settled: all of it)
- with `req`: Q41.1217, points 2, 4 and 5
- `packages/server/test/advertising/managed/expected/{choice.json,read.ts}` (TADMS02b)
- `packages/server/src/advertising/managed/rules.ts` (TADMS06a)

## Owns

- `packages/server/src/advertising/managed/choose-rules.ts`
- `packages/server/test/advertising/managed/choose-rules.test.ts`

## Do not change

- `packages/server/test/advertising/managed/expected`: protected in this step. When it is wrong, report `STATUS: BLOCKED` with what
  is wrong.
- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- Pure: no database, no clock, no name of another track. One input object: the tenant's state, `only`, the provider's list or null
  with the time since when it is null, `now`, and per platform `{ canOpen, request: { accountId, state, reason, waitingSince,
  passedOverAt, wantedBy, barredAt } | null, connectedAccountId, managedAccountId }`.
- `platformStates(input)` → the entries of point 2 (`ready`, `preparing`, `not_possible`; the rest left out), with who is passed
  over and since when: 24 hours for `slot`, `quota`, `manager`, `by_hand` or a staff task, 7 days for a task of the tenant; when
  every platform that can be opened is passed over, none counts as passed over.
- `accountsToOpen(input)` → `{ open, places, filled, begin, leave, notPossible, nothingToOpen }` by points 4 and 5.
  `mayStillSend(input, platform)` is the test the claim makes again under its locks: a request that nobody asked for with
  `wantAccount` goes only while `filled` < `places`.
- Whether a platform **can** be opened, and everything that reads a row or asks the kernel, is TADMS13c.

## Done when

- `choose-rules.test.ts`: all twelve tenants of `choice.json`, with and without a provider, unchanged
- property: a second call with the answer carried out opens nothing new and leaves nothing (no loop); an account that is `made` or
  `open` is never in `leave`
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs free`, `node autobuild/steps/tadm-checks.mjs
  contract`, `node autobuild/steps/tadm-checks.mjs tests packages/server/test/advertising/managed/choose-rules.test.ts`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS13b`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS13b` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Provides:`

## Out of scope

- `canOpen`, `accountStates(db)`, `registerWantedPlatforms`, `wantAccount` (TADMS13c).

## Review

By an agent that did not see the work, on Opus at high effort. Find a tenant for which a request ends and begins without end, one
that gets a second account months later, and one that pays and waits unseen. A reviewer does not run the full `pnpm verify`
(contract section 1).
