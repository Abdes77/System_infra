# TADMS15a · An account in doubt: the rules

- Mark: free. It needs nothing that TADS, TADK, TADH, TADT or TADY bring, and leaves `main` of 22 December 2026 green on its own
  (contract section 2).
- Requirements: Q41.1224. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1224`.
- Beside: one at a time of TADMS02b, TADMS01a, TADMS03, TADMS18a, TADMS04, TADMS13a, TADMS18b, TADMS05, TADMS06a, TADMS11a,
  TADMS12a, TADMS13b. Beside a database step (TADMS03, TADMS04, TADMS05): no full run while that one is open (contract section 3).

## Outcome

From what the searches for a lost account found it is decided, without a platform or a database, whether the account is ours, may be
asked for again, or a person must look.

## Read

- autobuild/steps/TADM-contract.md (gate, database, rules of the track, what the plan settled: all of it)
- with `req`: Q41.1224, and Q41.1242 for the same times of looking
- section 7 of the contract file, `look-times.ts` and `account-doubt.ts`

## Owns

- `packages/server/src/advertising/managed/{look-times,account-doubt}.ts`
- `packages/server/test/advertising/managed/{look-times,account-doubt}.test.ts`

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- The signatures of section 7. `nextLookAt` answers the next planned look after `now`; `pausedSeconds` (a seal, a stop of the
  manager, a key switched off) move every look back by that much.
- `judgeSearch` in this order: hits whose name ends with exactly ` [<marker>]`; one with the right currency is `ours`; several: the
  one with a route, else the lowest id **as a number of any length** (`BigInt`, no loss of digits), the others in `others`; the
  right marker with another currency is `other_currency`.
- None: `again` only after at least three complete reads, the last at least 24 hours after `sentAt` without the paused time; after
  the third attempt `too_many_attempts`. No complete read at all in 24 allowed hours: `ask_staff`, and the state stays in doubt.
  Everything else `wait`. A read that broke off counts for nothing.

## Done when

- `look-times.test.ts`: every step, a look that is late, a pause of 48 hours in the middle
- `account-doubt.test.ts`: every sentence of Q41.1224 has a case; two complete reads and a day; three reads within an hour; ids of
  20 digits; a name with the marker in the middle
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs free`, `node autobuild/steps/tadm-checks.mjs
  contract`, `node autobuild/steps/tadm-checks.mjs tests packages/server/test/advertising/managed/look-times.test.ts
  packages/server/test/advertising/managed/account-doubt.test.ts`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS15a`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS15a` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Provides:`

## Out of scope

- Reading the list, recording, tasks (TADMS15b).

## Review

By an agent that did not see the work, on Opus at high effort. Find an input that answers `again` although the account may exist. A
reviewer does not run the full `pnpm verify` (contract section 1).
