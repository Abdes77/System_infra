STATUS: DONE

Extended by the orchestrator: the fault in `deposit-match.ts` that the first report named is mended here and the finding is closed. The
longer runs that were asked as proof showed three more weak places, all rarer than 1 in 5,000; they are mended too ("The extension").

Red first: every test below failed on the code as it was before its repair.
- `a write-off on late figures would send money twice`: `expected [ 4000, 4000, 4000, 4000, 4000, …(4) ] to deeply equal [ +0, +0, … ]`
- `money in silence is no loss`: `expected 5000 to be +0`
- `tax on top does not touch the customer`: `expected -1900 to be +0`
- `what is left is what was seen`: `expected 1000 to be 100`
- extension, `two transfers back, the second entry listed first: paid 20, never 22 out` (fixed values, in `model.test.ts`): `expected 22 to be 20`
- extension, `proves the done row that has none, so that two movements never count as three`: `expected 85 to be 90`; `also when tax makes the amounts of two rows alike`: `expected +0 to be 14`; `through more than two rows`: `expected 80 to be 85`
- extension, `is taken back also while money in is in doubt`: `expected +0 to be 5`; `a loss whose money is there again never stands behind a deposit in doubt`: `expected 140 to be 120`
- extension, tax wrongly proven inside a deposit: the first form of its test was red (`expected [ 't>b' ] to deeply equal [ 't>a' ]`). That repair gave the entry to the other row and locked an honest customer's money, so it was replaced; the test that stands asks for `netMinor` null, which the old answer did not have.

The first two were red against `lossRoom`, the rule that said what may be written off; `deposit-gap.ts` did not exist then.

## The extension

**The cause.** Two transfers back of 5 are done. TikTok lists the second one's entry first and it goes to the first row. The first one's
entry then fits no row any more and became `outside`: three returns counted for two.

**The repair, and why it is never wrong towards sending more.** The 60 minutes of my trial are gone; no time window is wider. A done row
of money back counts as returned already. So an entry of money back may prove something else (`outside`, or a transfer that perhaps never
happened) only when it is none of theirs:
- When a row that already has its entry would fit it, its own row may have been taken. Then it proves a done row that has no entry yet,
  whenever that was sent, if the amounts lead there (from row to row, with tax or without).
- A done row of just the amount without tax goes before one that fits only by the amount with tax, or that one hides the tax.
- Each done row without an entry then stands for one transfer the list still owes. A test of 1,000 dense histories holds this (2 to 6
  transfers in a few minutes, tax both ways, lists in any order, silent, lost and by hand); it passed with 120,000 too. Taking out any of
  these steps, or doing it only after the open rows, makes a test red.
- **A wrong older row:** without a taken row that fits by the 10 minutes, nothing changes. **Money in keeps the old rule:** there the same
  step could hide money that was put in, so it is not done; a test says so.
- **What it costs an honest customer:** when somebody takes back the same amount by hand, up to that amount counts as not returned until
  the list has the last entry (5 days, with the weekly look 12). No new staff task. The ids of two rows of equal amount can be swapped.

**Found by the longer runs, and mended:**
1. `lossToReverse` counted a deposit in doubt as arrived. So a loss whose money lay there again stayed, and was sent once more (120 paid,
   140 out). Now money in counts there only when it is done. Cost: tax that was written off can be reversed while an answer is missing,
   and is written off again a week later.
2. An entry "16 arrived, 18 taken" went to a deposit of 18 while a deposit of 16 was silent: that "proved" tax nobody had taken. Now
   `matchTransfers` answers `netMinor` beside each pair, null in this case; the row counts whole until the other one is settled.
3. In the model: the daily look goes back 48 hours, so an entry listed later was missing when a write-off was judged. The model now reads
   the list from 35 days back before anything is written off. The rule's comment says so; the caller has to do it (next steps).
   The model's staff also called a deposit "never arrived" although TikTok's page had one entry more than our list. That was the
   model's mistake, and it can be a real person's: see the findings.

**Proof.** 140,000 random histories on the final code, in batches of 250 with their own seeds: 0 in every count, both bounds (seeds from 411282000: 40,000; 31000000: 40,000; 900000, 7000000 and 52000000: 20,000 each). The faults above came from the ranges 411282000, 7000000 and 52000000; 31000000 was not looked at before. The old matching stands as the planted fault `entry_astray`, the old reversal as `loss_behind_doubt`; each is found at once by its named test (22 and 140 out). They are too rare for the drawn 5,000 and are left out of that part, with a comment.

## After the review

Changed after the review: packages/server/test/advertising/managed/model/world.ts, packages/server/test/advertising/managed/model/model.test.ts (no rule was changed)

**The history of seed 3000016 that ended `starved`: the model was wrong by 1, no rule.**
- **What happens.** Limit 30 a month, 44 paid. The month turns on day 13: 8 are spent, 2 of them in no figure yet, and TikTok's credit of 2
  still lies there and hides them, so the base says 6. The new month spends 28 and tax takes the balance to -1. The rule counts 36 known
  spending less the base of 6: 30, the limit is reached, nothing goes in.
- **The model's mistake.** It counted what was given as spending plus balance, 36 - 1 = 35, and so saw room for 1. By Q41.1240 a balance
  below 0 counts as 0, as the model does in every other place. Now it does here too.
- **How long the customer waits.** Not for ever: 8 of the 44 wait from day 14 to day 37, 23 days. Then the next month's limit counts and they
  go in. Even with a perfect base only 2 of them could have gone earlier (28 of 30 spent). These 2 are the credit: Q41.1240 counts it like
  money, "the strict side". Nobody has to act, so there is no staff task.
- **Not from the review.** The history has no loss, and every deposit has its own entry without tax. With `lossToReverse`, the gap and
  `netMinor` of the review switched off it is `starved` just the same. It is an older rule and an older line of the model.
- **Test.** `a balance below 0 and a credit at the turn: the limit of the month holds, and only until the next one`, fixed values (11 events
  left of 22). Red before the correction (`expected [ 'starved' ] to deeply equal []`). It also holds that the 8 go in before the next month.

**Proof.** Four seeds not used before (5000011, 6000013, 8000017, 9100019), 10,000 histories each in batches of 125: 0 in every count. Seed 3000009 again, 10,000: 0 in every count. The step's tests 265 passed, the model with 5,000 histories 650 passed with every drawn fault found, `needs tadh`, `apart`, `contract`, `scope`, `report`: exit 0. Lint was killed once for lack of memory beside my other run (exit 137); run again alone, lint, typecheck and check each exit 0. No copied test file is left.

Where the review and the text below differ, the review counts (its report: `lossToReverse` with `unreadSince`, `provenNet`, the closed day in
`gapReading`, staff's word belongs to TADMS20d). My line on `net_minor` for `docs/DECISIONS.md` and my first finding are taken out here,
because the review's lines replace them. The numbers under "Done when" are those of before the review.

## Done when

- **`deposit-gap.test.ts`** (47 tests): the table A to J with gap, job and our cost; each condition of `gapReading` broken alone; one second
  before 7 and 5 days none, exactly 7 and 5 days the reading; a closed account that cannot be read; 2,000 seeded histories (16 seeds of
  125) in which the gap is never above what truly went to tax or was kept. A test reads the sources: only `lossToReverse` uses `lossRoom`.
- **The model with 5,000 histories**: `MANAGED_MODEL_RUNS=5000 node autobuild/steps/tadm-checks.mjs tests packages/server/test/advertising/managed/model/model.test.ts`
  exit 0, 647 tests: `5000 histories: over 0, out 0, starved 0, loss_stands 0, unseen 0, over_month 0, left 0`.
- **Planted faults**, each within 500 histories, also in `pnpm test`: the balance taken as what is left (`balance_is_left`) 12; `putIn` lowered by
  a fallen balance (`fallen_balance_frees`) 3; tax booked as spending (`tax_as_spending`) 166; a deposit too large by the tax on top
  (`top_makes_room`) 118; a write-off on a reading of yesterday (`gap_of_yesterday`) 17. The nine older ones at 1 to 173.
- **Attack cases**: `starts and stops, with all three kinds of tax: no unit more than was paid, and in the end all of it` (600 paid, 600 spent or
  still there). An entry whose net amount is above the one asked for: state `net-above-the-asked` and a case of `deposit-gap.test.ts`.
- **The plan's commands** on the final code: `needs tadh`, `apart`, `contract`, `scope TADMS20e` exit 0; `tests` of the seven paths exit 0 (256
  passed); the model run exit 0. `phases.sh`: typecheck, lint, check each exit 0. No single test took more than about 1 s; on a busy
  machine up to 1.6 s.

Counts: share of the 5,000 histories: tax_inside 18 %, tax_top 18 %, tax_back 12 % (kept of money back), tax_balance 36 % (still held by the reading 13 %, listed as an unclear entry 10 %, taken after the month's turn 4 %), written_off_by_job 17 %, written_off by staff 7 %, month_turned 73 %. Tax that no list had shown took what left us above received and our cost in 301 histories, by 46 units at most (TADM-F7).

Rule 14: nothing generic was built, so nothing was searched for; `fast-check` (installed) and `look-times.ts` are used.

Provides: `packages/server/src/advertising/managed/deposit-gap.ts` (`DatedReading`, `gapReading`, `gapMinor`, `autoWriteOff`, signatures as contract section 7); `deposit-amount.ts` (`DepositFact` with `netMinor: number | null` and `endedAt: string | null`; `abs(amount: bigint): bigint` is exported now); `deposit-loss.ts` (`leftMinor`, same signature: the balance that was read when it is proven, else at most; `lossRoom` only the limit for reversing; since the review `lossToReverse(a: AccountMoney, balanceMinor: number, unreadSince: string | null = null): number`); `deposit-match.ts` (`matchTransfers` answers `matched: { depositId: string; entry: TransferEntry; netMinor: number | null }[]`: **`netMinor` is what is stored as `net_minor`**, not the entry's amount).

Deviations:
- Q41.1242, matching: see the line for `docs/DECISIONS.md`.
- `gapMinor` also takes off money back that was sent at the very instant of the reading (the contract says before it), and leaves out money
  in whose entry may be another deposit's. Both only make the gap smaller.
- `lossRoom` of today is 0, not 50, in line C of the contract's table, because of the extension's point 1; the gap in that line is 0 as before.
- `putIn`: an entry with a net amount of 0 or of the wrong sign proves nothing; money in then counts with the higher amount.
- Expected results changed in `money.json`: only `moved-more-in-less-back` (putIn 74 to 55, free 26 to 45, month 426 to 445, in 26 to 40), by
  contract section 6, point 31 (a), with the reason in its `why`. Five states added; 35 now.
- Tests corrected: `deposit-loss.test.ts` said that a balance above 0 proves nothing (the brief says it proves exactly that balance), and
  that `lossRoom` counts money in doubt (119 + 30 - 45 + 6; now without the 30).
- In the model a suspended account gives no dated reading; what it keeps is written off by staff only, while it is suspended (passed as
  `closedUnreadSince`). With its 0 as a dated reading, money that had come back was written off a week later and sent again.
- The model excuses as losses in both bounds only what was really gone; tax on top is excused in `out` only. What TikTok kept of money back
  is excused until the list had it, and money put in by hand likewise in `out`.
- The model does not call it `starved` or `loss_stands` when our rows count more as put in than arrived (`countedTwice`): two deposits **in** of
  one amount can take each other's entries, or a tax is not proven yet. That holds the customer's money and never sends more.
- The generator changed (a reading at 23:00, half of the spending a full day late, the job right after a write-off by staff), so
  `old_gap_again` is held by seed 201, not 225. A batch is 125 histories, not 250; the numbers of histories are the same.
- `free-half.test.ts` leaves the stored `netMinor` null: the column `net_minor` is TADMS05d's and not in this lane.
- Size: about 2,300 changed lines instead of 770, most of them tests; the two new members in `money.json` alone are some 400.

For the next steps:
- **TADMS20d:** store `netMinor` of `matchTransfers` as `net_minor`. A pair whose row has the id already but `net_minor` null can bring it later:
  write it then, with `lowerBase`.
- **TADMS20d, 21:** before a write-off, by staff or by the job, read the list from 35 days back and pass `transfers_long_read_at` as `listReadAt`.
  With only the weekly long look the job would write off up to a week later than the eighth day.
- **TADMS20d:** call `correctLosses` also when a match proves tax inside a deposit; else the same tax can be our cost twice until the next reading.
- **TADMS18d, 20d:** timeline 4 needs "suspended since" as `closedUnreadSince`, for staff only, cleared by the first reading that succeeds.
- **TADMS18d:** a reading asked for before a claim of money back and answered after it must not become a dated reading.

Also changed: packages/server/src/advertising/managed/deposit-match.ts (extended by the orchestrator: an entry of money back must not count one transfer twice), packages/server/test/advertising/managed/deposit-match.test.ts (extended by the orchestrator; also under Owns). Of `expected/` nothing was needed for it.

Skipped: none

Lines for docs/DECISIONS.md:
- TADMS20e: `matchTransfers` deviates from the letter of Q41.1242 for money back. Old sentence: "else by amount and direction, among the rows without an id that were sent at most 10 minutes after the entry's time: first those that are `sending`, `unknown` or `done`, the one sent nearest to it", and "No row: `outside`". New rule, for money back only: done rows come first, and among them the one of the amount without tax; when a row that already has an entry would fit, the entry goes to a done row without one that it can belong to by the amounts, whenever that was sent; only then to an open or failed row, or to `outside`. Reason: two transfers of one amount can take each other's entries, and then two returns counted as three and the third was sent again (paid 20, 22 out). No time window is wider, and money in keeps the old rule.
- TADMS20e: `lossRoom`, the limit for reversing a loss, counts money in only when it is done; a deposit in doubt hid that the money of a loss lay there again.
- TADMS20e: before anything is written off the list is read from 35 days back; the daily look of 48 hours misses entries that are listed later than that.
- TADMS20e: in `gapMinor` money back that was sent at the very instant of the reading counts as gone (contract section 7 says before it): the balance may lack it already.
- TADMS20e: an entry whose net amount is 0 or has the wrong sign proves no tax; money in then counts with the higher of what was asked for and what was taken.
- TADMS20e: a suspended account's balance of 0 is no dated reading; what it keeps is written off by staff only and only while it is suspended.
- TADMS20e: the random model checks the two bounds of contract section 6, point 36, at each claim of a deposit in, with the losses that stand then and only as far as the money was really gone; tax on top is excused only in the bound of what leaves our Business Center.

Lines for autobuild/FINDINGS.md:
- TADMS20e (open, holds a customer's money, never sends more; for TADMS27): two deposits **in** of one amount within minutes can take each other's entries, and the last entry then stands as `outside`: three count for two. It is not mended by matching, because the same step could hide money put in by hand. `deposits.settle` takes only an `outside` row that is no transfer, so staff cannot end this case today.
- TADMS20e (note): a credit that staff settled as no transfer counts in no row. While a deposit in silence is still on its way, "at most" of `leftMinor` is then too low by the credit. No money of ours or the customer's is concerned.
- TADMS20e (note, holds back a part of the monthly limit, never sends more): when a TikTok credit still lies in the account at the turn of the month while spending is not in the figures yet, the base of the month is too low by as much as the credit hides. That part of the new month's limit is lost until 7 days before the next month (2 of 30 in the history of seed 3000016).

Verify: exit 0 in 2878 s (2553 test files, 112025 tests)
