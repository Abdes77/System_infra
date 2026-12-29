# TADMS18d · The store of deposits and balances

- Mark: second free half (contract section 6, point 29). It uses TADH, which is in `main`, and nothing of TADS or TADY: no name,
  table, function, port, job or simulator of theirs is used, copied, stubbed or guessed. A step that finds it needs one:
  `STATUS: BLOCKED` with the name.
- Requirements: Q41.1240, Q41.1201. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1240 Q41.1201`.
- Beside: wave 2 (contract section 6, point 29)

## Outcome

Our list of deposits and the last look at each balance are read and written in one place, and a reading, a claim and an ended
deposit that overlap leave the same numbers in either order.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 3 4 6.10 6.14
  6.17 6.29 6.31 6.36 7.deposit-amount 7.deposit-match 7.deposit-loss 7.deposit-gap 7.deposit-store 8`
- `packages/db/migrations/tenant/4120_ads_managed.sql` (`ads_balances`, `ads_deposits`)
- `packages/server/src/advertising/managed/{deposit-amount,deposit-loss,deposit-match,deposit-gap,look-times}.ts`, and
  `request.ts` for how a store of this folder locks and writes
- `packages/server/test/advertising/managed/{support.ts,model/books.ts}`

## Owns

- `packages/server/src/advertising/managed/deposit-store.ts`
- `packages/server/test/advertising/managed/deposit-store.test.ts`

## Do not change

- `autobuild/` but for your report; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to change and the
  report says so (`Also changed:`). In a lane your lines for `docs/DECISIONS.md` and `autobuild/FINDINGS.md` stand in the
  report.

## Interfaces and what is settled

- The one reader and writer of `ads_deposits` and `ads_balances`; every function works inside the caller's transaction and takes
  `now`. Rows come out as `DepositFact`; `bigint` columns come as text through raw SQL and are turned into safe integers, or it
  throws; an instant becomes ISO text with `Z`.
- `noteReading(tx, input)` with the input of contract section 7: `nextBase` before the new `out_minor`; `min_in_minor` and
  `max_back_minor`; `balance_since_minor` of a deposit in `sending` or `unknown`, never of a `ready` one; `unreadable_since`
  cleared. A reading asked for before the one that stands changes nothing. It throws while `lossToReverse`, with `blindSince`,
  still says something for this reading: `applyReading` (TADMS20d) corrects the losses first, or the month's base would be too
  high.
- What a claim or an ended deposit back adds to `seen_minor` is written in the transaction that causes it. An `outside` row
  never changes `seen_minor`: whether the last reading had it already is not known, the first count holds what came in, and the
  next reading puts it right.
- **A suspended account** gives no balance, no `out_minor` and no dated reading: its 0 says nothing. `noteReading` with `suspended`
  writes one thing, the marked entry `{ day, askedAt, balanceMinor: 0, suspended: true }` in `readings`, and the first one stays (4120
  lets further members through; no column is added). `BalanceRow` gives it as `suspendedSince`, never among the dated readings. The
  first good reading takes it out, with `unreadable_since`. An unreadable account is `noteUnreadable`. `blindSince` reads both, and
  `moneyOf` leaves `seenMinor` out then: every caller of the money rules takes its `AccountMoney` from there.
- **The dated readings:** the last reading of each day of the account's zone, the newest 21 kept. One that was asked for before a
  deposit back was claimed and answered after it never becomes one: the balance may lack the money, and nothing says so.
- A claim sets back the columns of contract section 6, point 17. The lock order inside the tenant: balances, then deposits by
  id. The second open deposit fails at the index; the store answers that as "one is open", never as an error of the database.
- It takes known spending as an argument: figures are not its business.
- **`lowerBase(tx, …)`** (contract section 7) lowers `out_minor` and `base_minor` for a loss, for a proven tax and for money
  back that is found after the month turned (Q41.1240, TADM-F20); below 0 for a reversal. This file only writes; TADMS20d calls
  it.
- **`noteTransfersRead`** and **`balanceWithRows`** (contract section 7): the first is what TADMS20d calls when a list was read to its end; an
  older read that arrives later changes nothing, and a short read never touches `transfers_long_read_at`.
- `claimRow`, `endRow`, `giveEntry` and `insertRow` are the only ways a row of `ads_deposits` is made or ended, for 20d, 19b and
  21 too: no other file writes the two tables. A test reads the sources for it. No row is deleted: `giveEntry` first turns the
  `outside` row into `failed` by `staff` with the id `given:<id>`, then writes the entry to the other row. `ended_at` of an
  `outside` row is `now`, when the list found it, and `sent_at` the time of its entry.
- **`entryColumns`**: what the table's checks refuse is decided before the write, because one refused row fails the whole list
  at every read. The sign is that of the row, of a new `outside` row that of the whole amount, or of the other one when the
  whole is 0. `moved_minor`: the whole amount, or the amount without tax where that is farther from 0. `net_minor`: `netMinor`
  when it is not 0, has the sign and is not farther from 0 than `moved_minor`, else null. `delta_minor` of an `outside` row: the
  amount without tax; where that is 0, has another sign or is larger than the whole, the whole amount. The two signs differ:
  `is_transfer` false, for staff. Both 0: no row.

## Done when

- `deposit-store.test.ts`: the first reading of a month; a claim and a reading that overlap in both orders;
  `balance_since_minor` keeps the highest for money in and the lowest for money back, and a reading while the row is `ready`
  leaves it null; `ended_at` with every end
- `entryColumns` as a table, each line written to the real table (0 and 5.00; 6.00 and 5.00; 5.00 and 0; +5.00 and -5.00; both
  0; the same for money back); `giveEntry`; `done` to `done` leaves `ended_at`
- an older reading that arrives later; a suspended account on the last day of a month, suspended and read three times: since
  when stays the first, and it is gone with the first good reading; a reading that overlaps a claim of money back is no dated
  one; a claim a second time starts with `reads` and `paused_seconds` 0 and the three others null
- `tax that lowers the balance frees nothing`: paid 100.00, put in 100.00, spent 90.00, then readings of 10.00 and, after the
  tax, 1.00: `putIn` stays 100.00 and `freeMinor` 0; the readings hold both days; `money-4` by `moneyOf`: suspended, 40.00
  written off: `putIn` 60.00
- attack cases: tenant B reads and writes nothing of A, also with A's ids; two connections claim at once, 50 rounds, one open
  deposit; 10^15 and a negative balance
- `noteTransfersRead`: short, long, and an older read that arrives later; an account without a balance row
- `lowerBase`: the state `old-gap-of-tax` with 30 written off: base 230 becomes 200, and 30 of spending that is not reported yet
  still counts in the month; a reversal puts it back; money back that moved in this month leaves the base alone
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tadh`, `node
  autobuild/steps/tadm-checks.mjs apart`, `node autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs
  tests packages/server/test/advertising/managed/deposit-store.test.ts`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope
  TADMS18d` exit 0; the report has the lines `Rule 14:`, `Provides:`. **In a lane (contract section 3) you do not run `save`**:
  the orchestrator runs `node autobuild/steps/tadm-checks.mjs save TADMS18d --report` when your work is joined. Only when you
  are told to work in the main checkout do you run `node autobuild/steps/tadm-checks.mjs save TADMS18d` yourself, last, and copy
  its line `Verify: exit 0 in <s> s`

## Out of scope

- Where the figures come from (TADMS18c), the job and the claim (TADMS19b), matching the list (TADMS20d).

## Review

By an agent that did not see the work, on Fable at high effort (contract section 1). Run a reading, a claim and an answer in all
six orders by hand and compare the row. Look for a number read outside the transaction that writes it. A reviewer does not run
the full `pnpm verify` (contract section 1).
