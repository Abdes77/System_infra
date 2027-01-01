STATUS: DONE

KAD15: 0 of 10,000 tenant months, target met (0 charged twice, 0 credited without a payment, 0 paid and not credited, 0 with a wrong fee)

Verify: exit 0 in 1627 s

The full verify ran on a rebuilt test database: 1,974 files and 80,687 tests passed, 54 skipped by themselves (29 files), none failed. No source file changed after it. KAD15 ran before it, and no product code and nothing of the measure changed in between.

## Done when

1. **Deletion with many invoices**: `deletion.test.ts`, `funds deletion: many invoices`, 7 cases, all pass.
   - 300 unread invoices: a call ends within 20 s, four invoices at a time, and is refused (`advertising_not_settled`) while one is unread.
   - A kill while it reads: the next call goes on where that one stopped, the oldest first, none twice.
   - A refund made outside on the last of the 300 is found before the deletion is allowed.
   - 28 of 300 still to pay back: a call ends within 20 s, has paid some back and is refused (`advertising_refund_open`).
   - Two calls at once; a kill while it pays back; a refund that Stripe refuses does not stand before the others.

   The time is counted, not waited for: 150 ms per request, shared by the requests that really ran side by side (`ticks`). With the slice taken out the cases fail (56 s and 77 s instead of under 20 s); with old readings taken for new ones they fail too.

   No committed test runs the whole chain of 300: it is too slow for the 5 s limit under load. I ran it once by hand, with real answers of 150 ms and all 300 to be paid back: **19 calls, the longest 16.8 s, over in the last one**. Calls 1 to 4 read, calls 5 to 19 paid back 20 each. At the end our ledger and the stand-in's agreed. At most 4 requests were under way, 28 in the busiest second, 8 at one address (Stripe allows 100 and 25). That test file is deleted.

   Under load (`tools/test/under-load.mjs`, 20 runs): `300 to read` 20/20, at most 3,596 ms; `28 of 300 to pay back` 20/20, at most 3,495 ms. My first versions of these cases did more in one case and failed there (0/20, then 15/20 and 14/20), so I split them; no limit was raised.
2. **Three `describe` blocks**, each rule shown to be needed by taking it out by hand and putting it back:

   | Block | Rule taken out | Result |
   | --- | --- | --- |
   | `funds lease` (7 cases, `lease.test.ts`) | the lease in `mayTry` and in the job's `isDue`, both together | all 7 fail |
   | `funds void outcome` (3 cases, `lease.test.ts`) | `unsettledVoids` in `mayTry` | all 3 fail: 2 payments instead of 1 |
   | `funds alarms` (5 cases, `alarms.test.ts`) | alarm only when it is new | 4 fail; the fifth fails when its own rule (an invoice without a charge) is taken out |

   I did not take `isDue` out alone: `mayTry` refuses the same try behind it, so I expect no test to see it.
3. **`Alarms:`** is below.
4. **`node tools/kpi/ads-funds.mjs --only KAD15 --gate`**: exit 0, 927 s, 1,000 tenants, 10 periods, seed 20261224. A kill landed at each of the 13 points (8 or 9 each); 17,805 events made, 5,328 repeated, 1,717 reordered, 2,672 dropped.
5. **Whole folders**: `verify-proof.mjs tests TADYS14b ...` over `packages/server/test/advertising`, `packages/server-admin/test/advertising` and `packages/server/test/billing`: 56 files, 1,755 tests, all passed.
6. **`Seams:`** and **`Plan changes needed:`** are below.
7. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. `verify-proof.mjs check` is run right after this file is written, since it reads the line `Verify:`.

## KAD15, more

- One full run, at 0; no fault of the product was found by it. It is the first full run with the judge as TADYS14a's review left it, and with the fee judged.
- Seeds that had not been used before, as samples of 100 tenants and 10 periods, no reading recorded: **5150** on the repaired product: 0 faults. 90210: 0 faults before and after the repairs.
- **The fee.** For each paid invoice the fee must be the media times the percentage, rounded half away from zero (contract section 6). The percentage comes from the log of the measure; nothing is imported from the product, and a log without it gives no verdict. Two faults put into `fee.ts` by hand, sample of 40 tenants: rounded down, 44 findings; a hundredth of a per cent more, 188 findings. Both taken out again.
- **Waiting for the outcome of a voided charge is a gap of the measure, not a needless rule.** The measure's stand-in is never silent, and the job settles every void before it tries, so there the rule never decides. When Stripe is silent the job goes on to the tries, and only this rule stops them: without it the tenant pays both charges in full.

## Alarms:

| | Before | After |
| --- | --- | --- |
| `paid_without_money`, full run | 1,053 (TADYS14a: 257 tenants) | 313 for 313 invoices, 1 each |
| `paid_without_money`, seed 90210, 100 tenants | 72 for 23 invoices, up to 4 each | 23 for 23 invoices, 1 each |
| `invoice_mismatch`, full run | 10 (TADYS14a) | 10 for 10 invoices, 1 each |
| `invoice_mismatch`, seed 90210 | 4 for 4 invoices, 1 each | 2 for 2 invoices, 1 each |

- **`paid_without_money`**: the sync of the try, the events `invoice.paid` and those of the credit note, their repetition and the job each read the invoice again, and every reading raised the alarm. All 313 invoices are ones the histories left short of Stripe's minimum.
- **`invoice_mismatch`**: the 10 are only the foreign lines. The worker now names each invoice it adds a line to, before it adds it; all 10 invoices told of are among those. They did not repeat, because the draft is made anew. An open invoice that stays wrong would have been told of every 15 minutes; that is repaired too. The number differs between runs because it depends on which draft is read before it is replaced.
- **Repair**: `ads_funding.alarms` remembers which alarms of invoices stand, written in the transaction of the sync. When a sync finds the invoice right the entry goes, so the fault can be told of again.
- **Two limits.** A process that dies between the commit and the alarm loses that alarm, as contract section 17.6 already accepts for `share_open`; the audit row keeps the code. An invoice of an unknown customer that no row of ours holds can be remembered nowhere and is told of at each event.

## Seams:

Each was shown to fail without its repair.

| What did not fit | Test |
| --- | --- |
| A deletion read and paid back all invoices one by one in one request | `funds deletion: many invoices` |
| A marker row of 0 bound the currency of the ledger: a tenant that never paid, whose key went for a day, could never begin in another currency | `seams.test.ts`, `a marker is no money` (2 cases) |
| `hasShare` took the marker `share_open:` for a use by lead finding and could hold a refund for up to 35 days | same block |
| Reading a second invoice of a charge counted as reading the one the charge holds | `seams.test.ts`, `when an invoice was read` |
| An invoice gone at Stripe was stamped by the job only; the deletion would have waited for it for ever | same block |
| The same alarm at every sync | `funds alarms` |

Double code taken out, without a change in what it does: one clock (`nowOf`), one time slice (`sliceOf`), one `DAY_MS`, one list of marker keys, one "read again and stamp" for job and deletion. `JobDeps` is gone; `ticks` is in `FundsDeps`.

Read and found right: no query that names ledger kinds forgets `shared`; every way to a refund asks `settleShare`.

## Plan changes needed:

- **TADYS15**: number 4109 is used (`4109_ads_funding_alarms.sql`), and 4105 to 4109 were all this track has. A schema fault found there needs another number from the chain session. Add 4109 and `funds/alarmed.ts` to the files it reads.
- **TADYS16**: "migrations 4105 to 4108" becomes "4105 to 4109", and the plan's text for K4 "the track adds four migrations" becomes five.
- **TADYS14c**: `FEE_BP` is now in `tools/kpi/ads-funds.mjs`, given to the worker with `setUp`. A log for `judgeTenant` must begin with `{ do: 'fee', feeBp }`. The worker prints `ALARM {code, invoiceId}` and `FOREIGN <invoice>`. `KAD_STEP` defaults to `TADYS14b`.
- **TADYS17**: describe the deletion in several calls, `ads_funding.alarms`, and that markers bind no currency. A new marker key goes into `MARKERS` of `ledger.ts`.
- **Contract**: section 3 item 8, the column `alarms`; section 7, an alarm once per invoice and cause; section 13, the reading in `docs/DECISIONS.md`; section 17.2, `hasShare` without the marker.
- **Not repaired, needs a decision**: the job and staff still plan and write all refunds of a stopped tenant at once, and ask Stripe about each invoice first. With hundreds of paid invoices that takes minutes, and a run that is cut off before the rows are written begins from the start. The batches of the deletion (`RefundSlice`) could serve there. I read this from the code and did not measure it.
- **The Money page** may tell staff that a deletion with many invoices takes several calls. The answers of the procedures did not change.

## Deviations:

- **Outside "Owns"**: migration 4109, `packages/db/src/schema/tenant.ts` and `packages/db/test/ads-funds-tables.test.ts`. The ledger cannot hold the memory of an alarm, since existing tests demand that a refused invoice writes nothing there. In the table test one expected row gained the new column; nothing was loosened. `docs/ARCHITECTURE.md` got two paragraphs.
- **Contract section 13 is read more widely**, as the brief allows: an invoice counts as read for one hour, and a call that has time left looks again at those it did not read itself. A refund made outside in the hour after an invoice was last read can be missed when there is no time for that look. In `docs/DECISIONS.md`.
- **A deletion writes its refunds in batches of four**, and does not try one again within an hour after Stripe refused it. In `docs/DECISIONS.md`.
- **The measure** was changed for the fee, and also to count alarms by invoice, which the table above needs. No existing finding of the judge was changed.
- **Existing tests**: `JobDeps` renamed to `FundsDeps` in three files; no expectation of the folder was changed.

## Skipped:

None. No live check belongs to this step.

Rule 14: nothing generic was built (a loop with a limit of a few at once is small glue), so nothing was searched for or copied. Stripe's page on rate limits was read for the number of requests at once.
