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
  6.17 6.29 6.31 6.36 7.deposit-amount 7.deposit-match 7.deposit-loss 7.deposit-gap 7.deposit-store 7.deposit-settle 8`
- `packages/server/src/advertising/managed/{deposit-store,deposit-match,deposit-loss,deposit-gap,deposit-amount,look-times,tasks}.ts`:
  the code of TADMS20e wins over what is said of it here
- autobuild/reports/TADMS20e.review.md: "(f) The two open points", "(e)" and "For the next steps"
- `packages/server/test/advertising/managed/attacks/money-*.json`; `packages/server/test/advertising/managed/model/{books,rules}.ts`
  (`list`, `gap`, `staff`)

## Owns

- `packages/server/src/advertising/managed/deposit-settle.ts`
- `packages/server/test/advertising/managed/deposit-settle.test.ts`
- `packages/server/test/advertising/managed/model/{books,rules,model.test}.ts` (staff answer through the rule of this step)

## Do not change

- `autobuild/` but for your report; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to change and the
  report says so (`Also changed:`). In a lane your lines for `docs/DECISIONS.md` and `autobuild/FINDINGS.md` stand in the
  report.

## Interfaces and what is settled

- **`applyReading`** is the one way a reading of the balance is stored (contract section 7): locked; older than the one that stands:
  nothing; suspended: only the mark; else `correctLosses` with `unreadSince` = `blindSince(…)?.at` and the balance of `balanceWithRows` (the bare
  one hides a deposit in that was done while the balance was on its way, and `noteReading` then throws), **then** `noteReading`, because
  `out_minor` has to count the reversal and the mark goes with the reading. A test reads the sources: nobody else calls `noteReading`.
- **`applyTransfers`**, only for a list that was read to its end, `currency` from the caller's account row. All rows of the
  account are locked, `matchTransfers` decides, everything is written in one transaction, with `transfers_read_at` (and
  `transfers_long_read_at` when `long`) the instant the read began, by `noteTransfersRead` of `deposit-store.ts`.
  - A pair writes `transaction_id`, `moved_minor` and **`net_minor` = `netMinor` of the pair**, by `entryColumns`; never the
    entry's own amount: that would free money that lies there. What a `done` row counts less by it goes through `lowerBase`.
  - A pair whose row has the id already and `net_minor` null may bring it now: it is written then, the same way. Everything else
    that is known by its id changes nothing, also an `outside` row that staff made `failed`.
  - **Long read, and `listedFrom` of the row is not later than `askedAt`:** when `netMinor` is still null, the entry took exactly what
    was asked for and less arrived, its `deltaMinor` is written. Every entry that could be meant is known then, and each counts in its
    own row. Else such a deposit holds the customer's money for ever.
  - An `outside` entry is inserted by `entryColumns`, `sent_at` the entry's time. An entry of another account: nothing is
    written at all, `ForeignEntry` for the alarm.
  - When a row was written, `correctLosses` runs in the same transaction, also when only tax inside a deposit was proven.
- **`listedFrom(rows, depositId)`**, pure. Tied is the deposit itself and, from one to the next, every deposit in of ours (not
  refused by `answer`) that was sent at most 5 days and 10 minutes after the last tied one and either shares an amount with a
  tied one (`deltaMinor`, `movedMinor` or `netMinor` of each) or holds an entry with `netMinor` null. The answer is the last
  one's `sentAt` plus 10 days. "The same amount" is not enough: the entry of 14.00 with 2.00 tax on top goes to a deposit of
  16.00.
- **`settleDeposit`**, with `failed_how` `staff`; its rule is `maySettle`, pure, asked under the lock. It takes a deposit of
  ours in `unknown`, or `failed` by `silence`, without a `transaction_id`, and an `outside` row with `is_transfer` false
  (contract section 6, point 14). With `entryOf` also one that is `done` without a `transaction_id`. Everything else:
  `not_open`, `sending` too.

  | Deposit | Word | Allowed |
  | --- | --- | --- |
  | in | `failed` | when `transfers_long_read_at` is at or after `listedFrom`; before: `twin_open`, `from` = `listedFrom` |
  | in | `done` | from 5 days after `sent_at`, because `ended_at` has to mean that nothing is on its way; before: `twin_open` with that instant |
  | back | `failed` | always: it counts as not returned, and its entry still finds it |
  | back | `done` | only with `entryOf`: staff see an entry of that minute on TikTok's page, and it may be another row's; without: `no_entry` |
  | in or back | `done` with `entryOf` | an `outside` transfer, `done`, of the same account and direction, whose `deltaMinor` or `movedMinor` is the amount asked for and whose time is at most 10 minutes before `sent_at`; money in only from `listedFrom` on, as `failed`; else `no_entry` |

  `giveEntry` writes the last line, `net_minor` only when no less arrived than was asked for (else the next list says it); was the row
  `done`, `lowerBase` by what no longer counts. So three deposits in that stand for two become two. **A deposit in that never arrived
  and whose twins go on for ever** is called `done`: the gap of a dated reading then shows what is missing, and it is written off.
- **`writeOffReading`, `writeOffRoom` and `writeOff`**, for staff and for the job alike. The inputs of `gapReading` stand here
  and nowhere else: `listReadAt` = `transfers_long_read_at`; `closedUnreadSince` = `blindSince`, **for staff only**. The room is
  `gapMinor` of that reading under the lock, **less what `lossToReverse` would take back at once** with the loss added and the
  last balance (blind: 0). No such reading, or spending of another day: `too_early`; the day an account became unreadable takes
  the spending through the last settled day, that one or later. More than the room: `too_much` with the amount that is allowed.
  `by: 'job'` gets only what `autoWriteOff` says of the room; a larger one waits for staff.
- **`correctLosses`**: `lossToReverse`, a row `loss` with the opposite sign. Outside `applyReading`: `unreadSince` null and the last
  balance, lowered by money back that is found now and moved at or after `balance_read_at`; 0 for a blind account.
- **The base of the month**: `writeOff`, `correctLosses`, a match that proves tax and money back that is found each call
  `lowerBase` in their transaction, a reversal with the amount below 0.
- Each change writes one audit row through the caller's `commitChange` with ids, codes and the state, never the note or an amount; the
  tasks are put by the caller, after the transaction.

## Done when

- **`a silent deposit is not settled as failed while its entry stands in another row`** (red first, with the old rule of 5 days
  and the same amount): (1) 100.00 received; 50.00 of day 1 silent, 50.00 of day 2 `done`; the money of the first moves on day 2
  and its entry goes to the second; staff say `failed` on day 3: refused until day 12, `putIn` stays 100.00 and nothing more is
  sent (the old rule: 50.00, and 150.00 out); the second's entry on day 6 ends it as `done`. (2) 30.00 received; 14.00 of day 1
  silent, 16.00 of day 5 `done`; the entry "14.00 arrived, 16.00 taken" goes to the second: refused until day 15 (by the same
  amount alone it would be day 11, and `putIn` 14.00 where 30.00 lie)
- each line of the table of `settleDeposit`, one second before and after its instant; `one return never counts twice`: money
  back 20.00 silent, its entry in another row, staff say `done`: `no_entry`; `three for two`: two deposits of 50.00 and an
  `outside` one: given, 100.00 count, the same list again changes nothing; `twins end`: silent ones of day 1 and day 3 are
  settled on day 14
- property, 3,000 seeded lists (tax inside and on top, up to 5 days to move and 5 to be listed, any order, `failed` as soon as it is
  allowed): what counts as put in is never less than what arrived; and the model with staff who go by the row's own entry on TikTok's
  page, asking `maySettle`: 0 in every count; the planted fault `failed_by_amount` (tied = the same amount) is found by (2)
- timelines 1 to 6 of the money cases on the real tables; the same list twice; -60.00 of an unclear type frees nothing until it is
  settled, both ways; `a loss never outlives its money`: written off and found again by the list, by a reading and by staff; `written
  off blind`: 100.00 in, suspended, written off, lifted, 20.00 spent and not reported: the first reading takes back 100.00, not 80.00
- two readers, a reader and a member of staff, two of the staff at once: one result, 50 rounds, no deadlock with a claim
- `a write-off never pays for spending that is not reported yet`, `never for money in silence`: the lines of contract section 7
  through the tables, by staff and by the job; with a reading of yesterday, or a list read only 48 hours back, `too_early`;
  `said done, still on its way`: the balance has the money again before the write-off: nothing is allowed
- `tax never locks the customer's money`: 100.00 received and sent, 119.00 taken: after the list `freeMinor` is 0 and nothing is asked
  back; 9.00 out of the balance is written off by the job on the eighth day; 14.00 and 16.00 that both arrived with an entry "14.00
  arrived, 16.00 taken" count 28.00 once both are known to be listed
- attack cases: a deposit of tenant B by its id, also as `entryOf`; an entry of 10^15; an entry of another account in the middle
  of the list writes nothing at all; `settled stays settled`: an unclear -60.00 made `failed`, the same list again: unchanged;
  `the base goes with the loss`: a write-off over a month's turn, then 30.00 of late spending: the month's limit holds
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tadh`, `node
  autobuild/steps/tadm-checks.mjs apart`, `node autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs
  tests packages/server/test/advertising/managed/deposit-settle.test.ts
  packages/server/test/advertising/managed/deposit-store.test.ts packages/server/test/advertising/managed/model`,
  `MANAGED_MODEL_RUNS=5000 node autobuild/steps/tadm-checks.mjs tests packages/server/test/advertising/managed/model/model.test.ts`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope
  TADMS20d` exit 0; the report has the lines `Rule 14:`, `Provides:`. **In a lane (contract section 3) you do not run `save`**:
  the orchestrator runs `node autobuild/steps/tadm-checks.mjs save TADMS20d --report` when your work is joined. Only when you
  are told to work in the main checkout do you run `node autobuild/steps/tadm-checks.mjs save TADMS20d` yourself, last, and copy
  its line `Verify: exit 0 in <s> s`

## Out of scope

- Reading the list and the times (TADMS20c), when money is asked back (TADMS21), the procedures (TADMS27).

## Review

By an agent that did not see the work, on Fable at high effort (contract section 1). Let one euro appear late, taxed, twice and
under another account's id, and add up the rows. Answer as staff who are wrong in every way the table allows, `listedFrom` first: is
there a chain of entries it does not see? Write off by staff and by the job on every day of a month with figures a day late. A
reviewer does not run the full `pnpm verify` (contract section 1).
