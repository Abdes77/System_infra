# TADYS12: review

Verify: exit 0 in 1455 s

One source file was changed, so the full run was made again after it: 60,757 tests passed, 51 skipped, 0 failed. `verify-proof.mjs check TADYS12 packages/server/test/advertising/funds/dispute.test.ts`: ok. `--only typecheck`, `--only lint` and `--only check` exit 0. After the full run, the live file was run again without a key (3 cases skipped), with the stand-in's tests (38 passed).

## Found and changed

1. **Money that Stripe has taken could look as if it were left (medium; a rare order of answers).** Stripe is read outside the lock. The builder let an overtaken answer book no loss from outside, but it could still book our own failed refund back.
   - Sync A reads that our refund has failed, before a dispute exists. The dispute comes. Sync B had read our refund as still on its way; it books the dispute first, with no room, as a row of 0. Then A books our refund back and does not know of the dispute.
   - The whole amount was then `left` until the next sync of that invoice, at the latest the daily reading. It could have been spent meanwhile.
   - Now, in `packages/server/src/advertising/funds/sync.ts` (`syncOnce`): an overtaken answer that brings money of ours back is read again too, by the same `StaleFacts` rule.
   - New case in `dispute.test.ts`: `an answer older than the dispute brings our refund back only with the dispute`. It failed before the change.
2. **A test was missing for "read by a second connection while the change is held open" (low).** New case in `dispute.test.ts`: `while the change is open nobody reads that our refund came back`. The sync is stopped at its last write, and another connection reads the ledger as it was. It passed without a change of the code.
3. **A wrong claim in `docs/DECISIONS.md` and in a comment (low; found, not fixed in the code).** They said that the rest after a loss never has less tax than Stripe's credit note over it, so that our refund is always accepted. That holds for the stand-in's way of rounding at 25%, not in general.
   - In a trial over 1.5 million random cases (five rates, three ways to round), the rest was one minor unit short in 0.15% of the cases with the tax rounded by line, and in 0.02% with it rounded on the sum. Which way Stripe rounds is not known here.
   - Then our refund of that rest ends in `tax_above_rest`: nothing is booked, one alarm, and a retry by staff is refused the same way, so they pay it by hand. No money is counted wrongly.
   - The cure lies in `refund.ts` or in the rule of `splitLoss`, which this step may not change. I corrected the comment in `outside-refund.test.ts` and added a line to `docs/DECISIONS.md`. **S15 should take it up.**

Two lines `- TADYS12 review:` are in `docs/DECISIONS.md`.

## The questions of the brief

- **Dispute after a partial refund of ours, three orders of events, by hand.** Paid 100,000 + 15,000 + 28,750. Refunded 40,000 + 6,000 + 11,500. The dispute takes the rest: 60,000 + 9,000 + 17,250 = 86,250, though 143,750 are disputed. When 57,500 come back the target is 86,250, as booked, so nothing changes. When 43,125 more come back, half returns: 30,000 + 4,500 + 8,625. The tests expect these numbers.
- **`left` at every moment.** Finding 1, the new case of finding 2, and the builder's cases that die at `refund_booked` and at `credit_note`.
- **The live file and a live key.** I found no way. The key is checked when the file is loaded, before any case or call; anything but `sk_test_` throws, and the error does not hold the key. The product's own fallback reads the same variable. The file was not run against Stripe, and no key was used.

## Checked without a finding

By reading the code and the tests; apart from the new cases I made no trial breaks.

- **Never twice**: refunds are read before credit notes, and our rows are read under the lock, so a refund of ours is always known. A linked refund and credit note are one loss.
- **Never above the rest**: what comes back goes first; each part is cut to its rest; the property test covers it over random histories.
- **Never missed**: what found no room is compared again at every sync. Void charges that were paid are read daily too, for 150 days after they were made.
- **Disputes**: fees left out, `won` is 0, an inquiry books nothing, only the first row ends collection.
- **Stand-in**: the new route gives back only a part of a lost dispute, names its page, and leaves the existing cases as they were.
- **Changed older tests** (`events.test.ts`, `refund-failed.test.ts`): they expect the exact new rows; none is weaker.
- **Rules**: `refund.ts`, `ledger.ts` and `book.ts` unchanged; no frozen contract file changed; nothing copied; no dependency; no screen; audit rows hold ids and codes only.

## Left as it is

- **`refund_after` is set to 30 days from now whenever money comes back from outside**, also when an earlier day stood there (a stop with `refundNow`). Contract section 12 says so, but it can put off a refund the customer was promised sooner.
- **A later row of a dispute that lowers what is left writes no `lowered` event** (money withdrawn a second time). Contract section 12 says that later rows do not; the watchdog then sees it at its next usual run.
- **Alarms are raised after the commit**, as everywhere in this track: a process that dies in between tells nobody of that dispute.

The line for the second look is in `autobuild/FABLE_OWED.md`, as the brief asks. `autobuild/state.json` was already changed when I began; I did not touch it.

Rule 14: no search; the change reuses `StaleFacts`.
