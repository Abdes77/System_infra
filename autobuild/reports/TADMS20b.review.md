# TADMS20b · Review

The rules (`deposit-*.ts`) are unchanged. The model had two real mistakes and could not see one group of faults; all are mended. The
rules have two weak places that only show now; they are written down for later steps, because neither has a small repair.

Changed after the full run: packages/server/test/advertising/managed/deposit-amount.test.ts, packages/server/test/advertising/managed/model/books.ts, packages/server/test/advertising/managed/model/model.test.ts, packages/server/test/advertising/managed/model/platform.ts, packages/server/test/advertising/managed/model/random.ts, packages/server/test/advertising/managed/model/rules.ts, packages/server/test/advertising/managed/model/world.ts

No frozen contract file changed, nothing was copied, no package was added.

## Found and mended

1. **High: the month did not turn where the histories said.** `random.ts` took days in minutes away from an instant in milliseconds, so
   every history began 4 to 39 seconds before 1 January. The "month's turn" that 100 % of the histories had was that one; a real turn came
   only after 31 days. Mended, with a case (`the month turns on the day the history says`, red without the repair). A turn now lies in 75 %
   of the histories, and `old_gap_again` is found by history 16 instead of 360.
2. **High: an excuse hid a real overspend.** "Nobody could know" was worked out from our rows, so a deposit of our own that staff had called
   failed was excused too. A history with paid 60 and 90 really left counted as clean. The excuse now holds only money beyond what we
   asked for (by hand, tax on top) that no answer of the list had, and a transfer by hand of the same amount as a deposit of ours that is
   not listed. The cause of the 90 was the simulated staff: they called the first of two like deposits failed while the second was on its
   way. They now wait until neither can move. Case: `two deposits of one amount in doubt …` (red with the old staff). For the real
   staff this is TADM-F21.
3. **High: rules that ignored the customer's month limit altogether passed the model.** Added a fifth count, `over_month`: after a claim,
   more really spent this month and still there than the limit allows. It judges only accounts that no transfer by hand, credit,
   suspension, write-off or late money back touched (why: TADM-F20).
4. **Medium: "starved" excused too much.** It did not run while a row was open, however long, held back amounts whose entry had been read,
   forgot the next month's limit in the last 7 days, and forgot that the smallest amount may be sent. All four are now judged as
   Q41.1240 to Q41.1242 say.
5. **Medium: `back_counts_early` was found only by its part about silence.** New case with a second account while the money back is in doubt.
6. **Low: no test noticed when `monthMinor` ignored the figures of the month.** That is the guard that ends TADM-F20 after a day. Case added in
   `deposit-amount.test.ts`.
7. Three more planted faults, each with a test in `pnpm test`, so that the new and the narrowed counts are proven alive: `limit_ignored`,
   `doubt_never_ends`, `hand_ignored`.

## Checked

- **Own faults:** 47 wrong variants of the source of the rules, in throwaway copies (removed), 2,500 histories each. As built, the random histories
  found 23. Now 35. The other 12: `money-3` and `money-5` find one, the histories by name two, the unit tests of the rules eight, and the new case of
  point 6 the last (by its arithmetic; I did not run that pair). The full table was run before the last narrowing of `over_month`; the seven
  variants of the month were run again after it (six found), and only the exclusion for late money back came later.
- **Real rules:** 0 in all five counts in 40,000 histories (seeds 411282000 to 411282159).
- **The truth** is kept apart from the rules in `platform.ts`. The counts still read our rows for what is in doubt and which entries have a row.
- **Kinder than reality, left as it is:** staff never answer wrongly (KAD22 counts that apart), a balance of a suspended account reads 0
  instead of failing, and a deposit answered with `done` arrives at once.
- **8 days from the listing:** rightly counted. A weekly look every 14 days, one only 3 days back, or none is found (`unseen`). A daily look
  of 12 instead of 48 hours is not: the weekly one finds the entry in time. The unit test finds it.
- **`await`:** all 14 calls of `fc.assert` and `fc.sample` below `managed/` are awaited, and no other test of the repository uses `fast-check`. A
  wrong rule now turns a property red (tried).
- **Time:** the file takes 3.5 s in `pnpm test` (27 tests, slowest 1.2 s beside the other files) and 8 s with 5,000 histories (232 tests, slowest 0.6 s).

Commands, each exit 0 after the last change: `tadm-checks.mjs tests packages/server/test/advertising/managed` (10 files, 436 tests);
`MANAGED_MODEL_RUNS=5000 tadm-checks.mjs tests …/model/model.test.ts` (232 tests); `phases.sh` (typecheck, lint, check); `tadm-checks.mjs
free`, `contract`, `scope TADMS20b`. The full `pnpm verify` was not run, as told.

Counts: 5,000 histories: over 0, starved 0, loss_stands 0, unseen 0, over_month 0. Found by history: `match_failed_first` 17,
`silence_is_proof` 12, `trust_balance` 3, `back_counts_early` 59, `old_gap_again` 16, `loss_not_reversed` 63, `limit_ignored` 1,
`doubt_never_ends` 1, `hand_ignored` 2. These replace the numbers and the shares of events in the builder's report.

Also changed: `docs/DECISIONS.md` (three lines), `autobuild/FINDINGS.md` (TADM-F20 to F22).

For later steps:
- TADMS19a, TADMS19b (TADM-F20): the base of a month can be too high, and the customer's month limit is then passed until the figures arrive, at most
  24 hours. It was in about 280 of 40,000 histories. Causes: the last reading of the old month finds the account suspended (balance 0);
  money back by hand is read or settled only after the turn; money we asked back moved after its silence and is found after the turn. Store no
  `out_minor` from a reading of a suspended or unreadable account, and lower `base_minor` when such money back is found.
- TADMS27 (TADM-F21): `deposits.settle` with `failed` must be refused, or warn clearly, while a deposit of the same amount and account was
  sent less than 5 days ago: the list's entry of the first may have gone to the second. Else paid 60, 90 left.
- TADMS29b: take over `over_month`, let staff also answer too early, and count "nobody could know" only for money we did not ask for.
- TADMS22r, TADMS29b: `Account.claim(limitMinor, send)` has a new first argument; `Entry` has `askedMinor` and `shown`; `wrongs` has
  `over_month`; `faults` has nine members.
- All that use `fast-check` 5.0.1 (TADM-F22): there is no `fc.check`; `fc.assert`, `fc.sample` and `fc.statistics` must be awaited.
