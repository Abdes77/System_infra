# TADMS20d · Deposits settled: the list, the word of staff, losses

- Mark: second free half (contract section 6, point 29). It uses TADH, which is in `main`, and nothing of TADS or TADY: no name,
  table, function, port, job or simulator of theirs is used, copied, stubbed or guessed. A step that finds it needs one:
  `STATUS: BLOCKED` with the name.
- Requirements: Q41.1240, Q41.1242, Q41.1243, Q41.1202. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1240
  Q41.1242 Q41.1243 Q41.1202`.
- Beside: wave 3 (contract section 6, point 29)

## Outcome

A complete list of TikTok, a word of staff and a loss change our rows once and in the right order, whoever comes first, and
money that turns up takes a loss back in the same transaction.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 3 4 6.10 6.14
  6.17 6.29 6.31 6.36 7.deposit-match 7.deposit-loss 7.deposit-gap 7.deposit-store 7.deposit-settle 8`
- `packages/server/src/advertising/managed/{deposit-store,deposit-match,deposit-loss,deposit-amount,look-times,tasks}.ts`
- `packages/server/test/advertising/managed/attacks/money-*.json`, `packages/server/test/advertising/managed/model/books.ts`
- `autobuild/FINDINGS.md`: `grep "TADM-F21" autobuild/FINDINGS.md`

## Owns

- `packages/server/src/advertising/managed/deposit-settle.ts`
- `packages/server/test/advertising/managed/deposit-settle.test.ts`

## Do not change

- `autobuild/` but for your report; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to change and the
  report says so (`Also changed:`). In a lane your lines for `docs/DECISIONS.md` and `autobuild/FINDINGS.md` stand in the
  report.

## Interfaces and what is settled

- `applyTransfers(tx, input)`, with `currency` from the caller's account row: only for a list that was read to its end. All rows
  of the account are locked, `matchTransfers` decides, everything is written in one transaction, with `transfers_read_at` (and
  `transfers_long_read_at`) the instant the read began. A match writes `transaction_id`, `moved_minor` and **`net_minor`** (the
  entry's `deltaMinor`): so the tax that the entry proves is our cost in that very transaction, and nothing is asked back from
  the customer for it. An entry of another account: nothing is written, `ForeignEntry` for the alarm. An `outside` entry is
  inserted with its id, `is_transfer` as the entry says and `sent_at` as the entry's time. The same list again changes nothing;
  **an entry that is known by its id changes nothing in an `outside` row, also when staff made it `failed`**, although
  `matchTransfers` gives it back as matched.
- `settleDeposit(tx, { depositId, was, note, now })`, with `failed_how` `staff`: takes a deposit in doubt or `failed` by
  `silence`, and an `outside` row with `is_transfer` false (contract section 6, point 14); every other row is refused.
  **`failed` is refused with `twin_open`** only while a deposit of the same account, amount and direction was sent less than 5
  days before **`now`**, has no `transaction_id` and no certain end (TADM-F21): after five days both can be settled.
- `correctLosses(tx, { accountId, spentMinor, balanceMinor, now })` in the transaction of **every** reading and of every deposit
  back that is found, by the list or by staff: `lossToReverse`, a row `loss` with the opposite sign. `balanceMinor` holds every
  row of the account: a balance read before the money left is lowered by it first.
- **`writeOff(tx, input)`** for staff and for the job alike: the room is `gapMinor` of the reading that `gapReading` finds under
  the lock, and nothing else; no such reading, spending not complete through its day, or more than the gap: refused with the
  code and the amount that would be allowed. The caller asks `gapReading` for the day first and passes the spending through that
  day. `by: 'job'` is allowed only what `autoWriteOff` says; a larger gap waits for staff.
- **The base of the month**: `writeOff`, `correctLosses`, a match that proves tax and money back that is found each call
  `lowerBase` in their transaction, a reversal with the amount below 0.
- Each change writes one audit row through the caller's `commitChange` with ids, codes and the state, never the note or an
  amount; the tasks are put by the caller, after the transaction.

## Done when

- `deposit-settle.test.ts`: timelines 1 to 6 of the money cases on the real tables; the same list twice; -60 of an unclear type
  frees nothing until it is settled, both ways; `a loss never outlives its money`: written off and found again by the list, by a
  reading and by staff
- two readers, a reader and a member of staff, two of the staff at once: one result, 50 rounds, no deadlock with a claim
- `a write-off never pays for spending that is not reported yet`, `never for money in silence`: the lines of contract section 7
  through the tables, by staff and by the job; with a reading of yesterday `too_early`
- `tax never locks the customer's money`: 100.00 received and sent, 119.00 taken: after the list `freeMinor` is 0 and nothing is
  asked back; 9.00 out of the balance is written off by the job on the eighth day; at no time is more asked for than 100.00
- attack cases: a deposit of tenant B by its id; an entry of 10^15; an entry of another account in the middle of the list writes
  nothing at all
- `settled stays settled`: an unclear entry of -60.00 made `failed` by staff, the same list read again: the row is unchanged.
  `twins end`: two silent deposits of 50.00 of day 1 and day 3 can both be settled on day 9. `The base goes with the loss`: a
  write-off over a month's turn, then 30.00 of late spending: the month's limit holds
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tadh`, `node
  autobuild/steps/tadm-checks.mjs apart`, `node autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs
  tests packages/server/test/advertising/managed/deposit-settle.test.ts
  packages/server/test/advertising/managed/deposit-store.test.ts`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope
  TADMS20d` exit 0; the report has the lines `Rule 14:`, `Provides:`. **In a lane (contract section 3) you do not run `save`**:
  the orchestrator runs `node autobuild/steps/tadm-checks.mjs save TADMS20d --report` when your work is joined. Only when you
  are told to work in the main checkout do you run `node autobuild/steps/tadm-checks.mjs save TADMS20d` yourself, last, and copy
  its line `Verify: exit 0 in <s> s`

## Out of scope

- Reading the list and the times (TADMS20c), when money is asked back (TADMS21), the procedures (TADMS27).

## Review

By an agent that did not see the work, on Fable at high effort (contract section 1). Let one euro appear late, taxed, twice and
under another account's id, and add up the rows. Write off by staff and by the job on every day of a month with figures a day
late. A reviewer does not run the full `pnpm verify` (contract section 1).
