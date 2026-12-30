STATUS: DONE

Verify: exit 0 in 1331 s

A tenant can stop, and what is left goes back by itself on its day, once: not while spending of the last days may be missing, and not while lead finding is under way. A second job does the same once a day for tenants without the key.

## Done when

- **`stop.test.ts`, `spend-open.test.ts`, `closeout.test.ts`, `funds port: stop`, `isolation/jobs.test.ts` with both jobs**: `verify-proof.mjs tests TADYS11b '<the six titles>' <the six files of the gate>`: `Test Files 6 passed (6)`, `Tests 189 passed (189)`, exit 0.
  - `stop`: dates, voids, a stop during an attempt at each of its eight points, a payment after the stop (before and after the refund), a second stop, `setBudget`.
  - `stop: paid back once`: on the day and not a second before, spending booked late, a day never booked, nothing left, a refund that fails or is refused at the preview, Stripe silent, a kill and a second worker at `refund_booked` and `credit_note`, three workers at once.
  - `stop: lead finding still under way`: each case with both jobs; "open for ever" with both jobs on the same tenant, in both orders.
  - `spending open`: the cases of the brief, a property of 1,000 runs (over within 35 days, and closed stays closed), `lastDays` against the database.
  - `funds closeout`: the cases of the brief, a waiting refund followed to its end, an abandoned first charge, the daily reading.
- **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`**: `verify: ok` each. Two test cases were added after that; the full run covers them.
- **Full verify**: `exit 0 in 1331 s`, 60,659 passed, 48 skipped, 0 failed, the first and only full run. No source file changed after it.
- **`verify-proof.mjs check TADYS11b packages/server/test/advertising/funds/stop.test.ts`**: needs this report, so it is run right after it is written; its result is in my final message.

No case of the three files took over 0.6 s when the folder ran together, so none was run under load. (Measured before the last two cases were added.)

I broke the code on purpose in fourteen places. Thirteen were caught by the tests as they stood. One was not: the second look under the lock before `refund_after` is cleared. I added a case (money arrives in that moment) and the break is caught now.

## For the review

**A tenant whose last spending is booked late** (`spending of the last days is booked late`): stopped on 10 December with one account booked to the 9th. On days 7 and 12 the job leaves the refund and its day alone. When the 10th is booked, the next run pays back what is left after it.

**Tenants whose money does not come back by a job.** Each waits for a person:

1. A refund that failed or was refused: staff only, as the contract says; an alarm is raised.
2. **The key is taken away and nobody calls `stop`.** The closing job voids unpaid charges and charges nothing, but `renew` stays true, so no refund is due. Contract section 10 names no stop there. `stopFunds` works without the key. Somebody has to decide who calls it: TADS, or the staff action that takes the key away.
3. Spending corrected downwards after the refund was planned: `refund_after` is null by then, since phase 4 plans once. The rest is refundable by staff (S13a).
4. A closed tenant: no job runs for it; the deletion (S13b) pays back.

## For the next steps

- S13a, S13b: `isSpendOpen(db, now)` of `spend.ts` reads the facts and asks `spendOpen`. A tenant that was never stopped but has received money is always open.
- While lead finding stays open the main job writes one audit row `advertising.funds.share_settled` every 15 minutes, for up to 28 days after day 7. The brief sets that rhythm; it is about 2,700 rows for one stuck tenant.

Deviations:

- `isSpendOpen` is an addition to the interface, so that three callers do not each read the facts.
- The closing job reads paid invoices that were read 12 hours ago, not 24 (contract section 10): its runs come a little under a day after the last reading, so with 24 hours it would read them every second day.
- `packages/server/test/advertising/funds/job.test.ts` is not under "Owns": its case on registration expected exactly one job and now expects both.
- The existing isolation entry of `advertising.funds` now sets the key itself, since the new entry takes it away from the same tenant.
- I read no page of docs.stripe.com: this step makes no new kind of call to Stripe. Everything goes through `beginRefunds`, `syncInvoice` and `settleVoid`, which are unchanged.

Skipped: none.

Rule 14: no search. The step is platform-specific glue (jobs, the ledger, the share port); it reuses `windDown`, `settleVoids`, `beginRefunds`, `syncInvoice`, `defineJob` and `defineSchedule`, and `fast-check` for the property. Nothing was copied.

UI: none was left out.
