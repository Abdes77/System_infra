Verify: exit 0 in 1949 s

Two faults in the product were found and repaired, and three tests that did not guard their rule were strengthened. Source files changed, so I made the full run again on a rebuilt test database, after the last source change: 80,690 tests passed, 0 failed, 54 skipped.

## Problems found

| # | How serious | Problem | Change |
| --- | --- | --- | --- |
| 1 | **high, came with this step** | An event about an advertising invoice of a tenant that was deleted since (a refund or a dispute can come months later) threw `TenantNotFoundError`: `holderOf` in `alarmed.ts` opened the tenant that the metadata names. The webhook would answer 500 and Stripe would send the event again for days. Before the step it was told of and answered 200. | `holderOf` takes a tenant that is gone for "nobody keeps it": one alarm, no error. Test `an invoice of an organization that was deleted: told of, and no failure`; it failed before the repair. |
| 2 | **high, "always comes to an end" (Q41.522)** | An invoice counted as read for one hour only. The staff page says "try again later". With more invoices than one call can read (about 70) and one call a day, every call began from the start and the deletion never got through. | An invoice counts as read for 7 days (`READ_DAYS` in `deletion.ts`). While spending is still open, a call uses its time to read again what it has not read, as the last call does. Test `staff call once a day: every call gets further, and the deletion comes to an end`; it failed before the repair. |
| 3 | medium, test at a tenant boundary | The test that metadata alone writes nothing for the tenant it names compared `fundingOf`, which does not show the column `alarms`. With the check of the charge taken out of `holderOf` it still passed. | The test reads the column itself. |
| 4 | low, test | That the refund asked after longest ago goes first in a deletion could be turned round without a failing test. | Test `more refunds that wait at Stripe than a call can ask after: each gets its turn`. |
| 5 | low, test | `sync.ts` says the charge is written also when another invoice was read, so that a sync beside it notices. No test failed without that. | One assertion more in `another invoice of the same charge does not count ...`. |

**What problem 2 costs.** With up to about 70 invoices the last call still reads all of them again. With more, a change at Stripe in the last 7 days whose event was lost can be missed; with the hour the gap was the same but shorter. It is in `docs/DECISIONS.md`.

In `deletion.test.ts` the made-up invoices of `rich` now count as read 7 days ago instead of 2 hours ago, because the rule changed. No expectation of an older test was changed.

Documents: two lines `TADYS14b, review:` in `docs/DECISIONS.md`, the step's own paragraph in `docs/ARCHITECTURE.md`, and one line in `docs/RUNBOOK.md` (with many invoices, call several times at once).

No frozen contract file was changed by the step or by this review. Nothing was copied, so `THIRD_PARTY.md` needs no row.

## For later steps

- The builder's report still says "one hour" under `Deviations:`. TADYS17 and the contract's section 13 should take 7 days.
- The page's text `delete.advertisingOpen` ("Try again later, at the latest after 35 days") does not say that with many invoices the next call can follow at once. I left it, since the staff page is not this step's.
- `kpi.json` holds the second full KAD15 run in `docs/KPI_LOG.md` (908 s, 314 and 12 alarms); the builder's report quotes the first (927 s, 313 and 10). Both read 0, with one alarm per invoice. Both were made before my two repairs.
- I did not repeat the builder's run by hand over the whole chain of 300 (19 calls, at most 16.8 s).

## Judgement of the repairs

Each repair is at the cause. The slice, the markers, `hasShare`, `synced_at` and the memory of alarms are decided where the data is written or read, not hidden at the caller. Both calls that send money back (`creditNotes.create` and `refunds.create` in `refund.ts`) are reached only through a row that `beginRefunds` wrote after `settleShare`. The judge takes the fee from the log of the measure and from the stand-in's lines, so a second fee line counts too.

## What I ran

- Before any change: `npx vitest run` over both advertising folders, `tools/kpi/test/ads-funds.test.ts` and `packages/db/test/ads-funds-tables.test.ts`: 1,609 passed.
- 26 faults put into the product by hand, one at a time, each taken out again. 23 were caught at once; the other three are problems 3 to 5 and are caught now.

  | Seam | Faults |
  | --- | --- |
  | Deletion, reading | no slice; unread taken for read; one lane; no last look; no look while spending is open; newest first; open refunds the other way round |
  | Deletion, paying back | refused ones not left out; `refund_after` cleared too early; no limit of a batch |
  | Lease, void outcome | lease out of `mayTry`; `unsettledVoids` out |
  | Alarms | raised always; never cleared; metadata believed; an invoice without a charge always new |
  | Markers | `STATE`, `VIEW` (currency and count), `ledgerView`, `hasShare` |
  | When an invoice was read | another invoice stamps; the charge not written; one that is gone not stamped; no answer not put off |
  | Fee | rounding |

  I took the lease out of `mayTry` alone, not out of `isDue`: 5 of the 7 cases of `funds lease` fail.
- `tools/test/under-load.mjs --runs 20`: `more refunds that wait ...` 20/20, at most 3,312 ms; `staff call once a day ...` 20/20, at most 2,832 ms.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `verify-proof.mjs run TADYS14b` on a rebuilt `erp_test`: exit 0 in 1949 s.
- `verify-proof.mjs tests TADYS14b 'funds deletion: many invoices|funds lease|funds void outcome|funds alarms'` over both advertising folders: exit 0.
- `verify-proof.mjs check TADYS14b packages/server/test/advertising/funds/sync.test.ts`: ok.
- KAD15 and KAD16 were not run, as the brief says. No vitest, verify or server process is left.

## What I read

- The brief, the contract, the builder's report, the first part of `TADYS14a.review.md`, and the diff of the step: product, migration 4109, schema, measure, documents, and the tests of `alarms`, `lease`, `seams` and `deletion`, with `support.ts`.
- In `packages/server/src/advertising/funds/`: `alarmed.ts`, `deletion.ts`, `events.ts`; large parts of `sync.ts`, `refund.ts`, `refund-rows.ts`; parts of `job.ts`, `attempt.ts`, `charges.ts`, `share.ts`, `dispute.ts`; the rest of the folder only as far as the diff and searches show it.
- Callers and readers: `packages/server-admin/src/procedures/delete.ts`, `apps/admin/src/views/tenants/overview.tsx` and its texts, `billing/store.ts` (`tenantOfCustomer`), `packages/db/src/tenant-db.ts` (`databaseIdOf`), `docs/RUNBOOK.md`, parts of `tools/stripe-mock/money-back.mjs`.
