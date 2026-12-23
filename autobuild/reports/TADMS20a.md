STATUS: DONE

Built `look-times.ts`, `account-doubt.ts` and `deposit-match.ts` (all pure) with their tests. Worked in lane 1; nothing committed.

## Done when

All commands ran through `lane.sh run 1`, on the final code.

- `look-times.test.ts` (every step, a late look, a pause of 48 hours in the middle): passes.
- `account-doubt.test.ts` (every sentence of Q41.1224; two complete reads and a day; three reads within an hour; ids of 20 digits; the marker in the middle of a name): passes.
- `deposit-match.test.ts` (matching and doubt of Q41.1242; timelines 1, 2, 3; two entries of one amount within ten minutes; tax; 75 hours late; `transfer: false`; an `outside` entry read twice; foreign entries throw; two complete reads in 24 hours give `ask_staff`; back 50 `done` and back 50 `unknown` with -50 at 10:03; the mirror for money in): passes.
- Seeded properties (no row and no entry twice; any order of the input; a second call matches nothing new): pass.
- `node autobuild/steps/tadm-checks.mjs tests <the three files>`: `Test Files 3 passed (3)`, `Tests 73 passed (73)`, `tadm-checks tests: ok`.
- `tadm-checks.mjs free`: exit 0. `tadm-checks.mjs contract`: exit 0.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0 (lint prints warnings in files this step did not touch).
- `tadm-checks.mjs scope TADMS20a`: `tadm-checks scope: ok`, exit 0.
- `tadm-checks.mjs attacks --step TADMS20a`: exit 0, no case carries this step's id.

Rule 14: no search beyond the installed packages was needed: these are the product's own rules for matching and doubt, not a generic piece. Used the installed `fast-check` for the seeded properties and the helpers of this step (`millis`, `allowedMs`); no new package.

Deviations:
- Money back, rule (2): a `done` row without an id is taken before a `sending` or `unknown` one, as the brief says (it differs from the spec).
- `judgeSearch`: `others` holds every other account with our marker, also one in another currency; among several, one with the right currency is chosen first, then the one with a route. An account the list repeats counts once. An empty marker throws.
- `matchTransfers`: an entry id the list repeats is taken once, so it cannot become a second row. `matched` includes the pairs found by `transaction_id`. The 10-minute upper bound holds for rule (3) too, as in Q41.1242.
- `readListFrom`: the long look starts at the earlier of 35 days back and 48 hours before the last complete read, so a long gap in reading is not skipped.
- Size: 846 lines of code and tests, above the aim of 770; 580 of them are tests.

Also changed: none

Provides: `nextLookAt`, `judgeSearch`, `matchTransfers`, `judgeDoubt`, `readListFrom` and their types; the full list follows.
- `look-times.ts`: `HOUR_MS`, `DAY_MS`, `millis(instant: string): number`, `allowedMs({ sentAt, at, pausedSeconds }): number`, `nextLookAt({ sentAt, now, pausedSeconds }): string`
- `account-doubt.ts`: `FoundAccount`, `SearchVerdict`, `judgeSearch({ hits, marker, currency, completeReads, lastCompleteAt, sentAt, now, pausedSeconds, attempt }): SearchVerdict` (`completeReads` and `lastCompleteAt` count the reads of the current attempt, `sentAt` is its instant)
- `deposit-match.ts`: `TransferEntry`, `matchTransfers(accountId: string, rows: readonly DepositFact[], entries: readonly TransferEntry[]): { matched: { depositId: string; entry: TransferEntry }[]; outside: TransferEntry[] }` (`rows` are the deposits of that account; `matched` also holds pairs already stored), `judgeDoubt({ deltaMinor, sentAt, balanceBeforeMinor, balanceSinceMinor, completeReads, lastCompleteAt, now, pausedSeconds }): 'wait' | 'silence' | 'ask_staff'`, `readListFrom({ lastCompleteAt, lastLongAt, now }): string`

Skipped: none

Lines for docs/DECISIONS.md:
- TADMS20a: in `matchTransfers` rule 2, money back goes to a `done` row without an id before a `sending` or `unknown` one (differs from Q41.1242's "nearest"): else an entry could confirm a transfer back that never happened and both would count as returned. Money in keeps "nearest".
- TADMS20a: `judgeSearch` prefers a hit with the right currency over one with a route and another currency, and puts every other hit with the marker into `others`: each wastes a slot.
- TADMS20a: `matchTransfers` takes an entry id that the list repeats once, so that pages that overlap never make a second row.
- TADMS20a: `readListFrom` starts the weekly long look at the earlier of 35 days back and 48 hours before the last complete read, so that a gap in reading longer than 35 days loses no entry.

Lines for autobuild/FINDINGS.md:
- TADM (from TADMS20a): in `judgeDoubt` and `judgeSearch`, as the brief and Q41.1224/Q41.1242 are settled, three or more complete reads that all lie in the first 24 hours, followed only by broken reads (for `judgeSearch` also one or two complete reads followed by broken ones), answer `wait` for as long as reads break, so no staff task arises. No money moves and nothing is made again; TADMS15b and TADMS20c may want a task for a list that has not been read completely for long.

Verify: exit 0 in 1581 s (1557 test files, 59565 tests)
