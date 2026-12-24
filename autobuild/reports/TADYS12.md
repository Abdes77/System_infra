STATUS: DONE

Verify: exit 0 in 1501 s

When Stripe takes or returns money without us, the ledger now follows. For each refund, credit note and dispute from outside, one function compares what Stripe has taken with what is booked, at every sync, in the same change as our own refunds and after them. The live check file exists; **it was not run against Stripe**, and no key was used.

## Done when

- **`dispute.test.ts`, `outside-refund.test.ts`, the live file**: the gate's own command (`verify-proof.mjs tests TADYS12 '<the 15 titles>' <the six files>`): exit 0, 211 passed, 3 skipped. The 3 are the live cases.
- **`dispute: while a refund is pending`**: all 24 orders of the four events, each event as it is made, and a refund Stripe was not asked for yet. `leftMoments` in `support.ts` adds up the ledger after every committed change, which is all a second connection can ever read: `left` is 0 from the refund on.
- **`outside refund: while ours is pending`**: `left` 0 after every change. The refund is booked in two rows when its event arrives while ours is `sending`, and in one row when that event is lost, since then everything is booked in one change.
- **The guard of the live file**: a case in `outside-refund.test.ts` proves that `sk_live_`, `rk_live_`, `rk_test_` and others are refused. Run with `ERP_LIVE=1` and the made-up text `not_a_test_key`, the file failed before any case began.
- **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`**: exit 0 each.
- **Full verify**: `exit 0 in 1501 s`, 60,755 passed, 51 skipped, 0 failed; the only full run. No source file changed after it.
- **`verify-proof.mjs check TADYS12 packages/server/test/advertising/funds/dispute.test.ts`** needs this report, so it is run right after it is written; its result is in my final message.

**Test database**: as the coordinator asked, `erp_test` was dropped and made again directly before the full run. It had 1,128 MB before and 353 MB after. `pnpm db:migrate` without a target migrates `erp_dev`, so the local `erp_dev`, empty until then, is migrated now too; `erp_test` was migrated with `--target test`.

I broke the code on purpose in eleven places. Ten were caught. The eleventh (the refund of our own credit note is ours through that note) was not, because the row already holds that refund's id by then; I added a case for it, but did not repeat that break.

## By hand, for the review

1,437.50 paid (1,000.00 media, 150.00 fee, 287.50 tax), our refund of 400.00 media, then a dispute of the whole payment. The same in three orders of events:

| | Media | Fee | Tax |
| --- | --- | --- | --- |
| Paid | 100,000 | 15,000 | 28,750 |
| Refunded by us | 40,000 | 6,000 | 11,500 |
| Disputed, booked | 60,000 | 9,000 | 17,250 |
| Lost, 575.00 back (our refund) | 0 | 0 | 0 |
| 431.25 more back | 30,000 | 4,500 | 8,625 |
| Won after all | 30,000 | 4,500 | 8,625 |

Three places to look at first:

1. **An old answer.** Stripe is read outside the lock. A sync that wants to book a loss first checks whether another sync has written the charge since; if so it reads again, at most five times, then throws. Without this, a dispute already won could be booked as lost until the next reading.
2. **Reading order.** Refunds are now read before credit notes. The other way round, a credit note of ours made between the two reads would have had its refund booked a second time, for good.
3. **A dispute of a payment that is already refunded** books a row of 0. It remembers that staff were told and that collection has ended.

## For the next steps

- **A credit note made in the dashboard over one line only** (media alone) is still split in proportion, as the contract says. Stripe then has less left on that line than our ledger, so our later refund of the rest is refused at the preview: one alarm, and staff pay by hand. A case in `refund-failed.test.ts` shows it.
- **After a partial dispute** Stripe refuses a refund of the rest of that payment: our refund fails once with an alarm and waits for staff. If the dispute is won later, a new refund date is set.
- **After a loss from outside**, up to two minor units of tax can stay in the ledger once the rest is refunded.
- **S14a, S14c**: the stand-in has `POST /mock/disputes/:id/return { amount }`, and `disputedMinor` of `/mock/ledger` is less what came back.

Deviations:

- What comes back is booked before what is lost, each oldest first; the contract says only "oldest first".
- `refund_after` is set anew only for money that comes back from outside. Money of a failed refund of ours waits for staff, as S11a decided.
- An outside refund writes `advertising.funds.lowered` with cause `refund`, which contract section 12 does not name but Q41.525 needs.
- `events.test.ts` and `refund-failed.test.ts` are not under "Owns". Ten of their cases expected that outside refunds and disputes book nothing, which was true only until this step. Seven now expect the exact new rows. Of the three refusal cases, one expects the new row, and two reach the refusal by another way, since the ledger now knows of the loss beforehand.
- Small changes outside "Owns": `refund-rows.ts` (reading order), `charges.ts` (`versionOf`), `support.ts` (helpers; `switchOff` moved there from `events.test.ts`), and the new `packages/server/test/live/ads-funds.guard.ts`, which holds the guard so that a test can import it without the live cases.
- `index.ts` is unchanged: nothing outside the folder needs this. `refund.ts`, `ledger.ts` and `book.ts` are unchanged.
- The live file has two cases beyond the one charge: an invoice under the minimum, and a refund that fails, since contract section 15 leaves both to it. It uses the product's own functions and the local test database.
- The choices are in `docs/DECISIONS.md`, twelve lines `- TADYS12:`.

Skipped:

- The live check, `STRIPE_SECRET_KEY=sk_test_… pnpm test:live ads-funds`. It needs Stripe Tax with a registration for Sweden in the test account, and can take over 15 minutes, because Stripe fails the test refund only after some minutes. I ran a changed copy of its cases against the stand-in, where all three passed; the list of events was empty there, because the stand-in has no such route. No entry in `docs/HUMAN_TODO.md` yet: line TADY-6 is written by step S17 (SPEC), and this command belongs in it.

Rule 14: no search on npm; contract section 1 names the code to use. Used: the `stripe` package, `splitLoss`, `shareUp`, `windDown`, `bookEntry`, `fast-check`, and the existing stand-in. Read at docs.stripe.com on 24 December 2026: `disputes/best-practices`, `disputes/how-disputes-work`, `api/disputes/object`, `testing`. Nothing was copied, no dependency added.

UI: none was left out.
