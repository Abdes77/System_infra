Verify: exit 0 in 2135 s

The instrument could miss a double charge: a second renewal of a month that was already paid. That is repaired. It changes a source file, so I made the full verify run again on a rebuilt test database, after the last source change.

**The reading in `autobuild/kpi.json` (0 of 10,000) was made with the judge as it was before this repair.** I did not run KAD15 (the brief leaves that to the gate). A sample of 320 tenants and 10 periods with the repaired judge and the measure's seed found 0 faults.

## Problems found

| # | How serious | Problem | Change |
| --- | --- | --- | --- |
| 1 | **high, a double charge not seen** | A second paid renewal of a month that is already paid was judged only by what was left. Once the money of the month was spent, the judge allowed the days left of it again. Made-up case: February paid in full (130,200) and spent by the 20th, a second renewal of 41,850 on the 20th: no fault found. The product has a unique index against this today, but the verdict may not lean on it. | `judge` in `tools/kpi/ads-funds.mjs`: nothing is due for a month that a paid renewal or first charge, not replaced, covers. Test `a month that is paid is renewed no second time, ...`. |
| 2 | medium | The reading took the number of tenants from the command line, not from those judged. | `summed` counts the verdicts, so a run that lost a tenant gives no reading. Test `the lanes are added up, ...` (`summed` had no test). |
| 3 | medium, tests | Rules of the judge could be broken without a test failing. Five made it too lenient: the time of a refund, the next budget beginning in its month, no need before collection began, a late renewal, a replaced renewal. | Five new tests, and one more assertion for the refund. |
| 4 | low | The header named the wrong default step (`TADYS14b`) and a constant that does not exist (`STEPS`). | Corrected. |

`docs/DECISIONS.md` has one more line, `- TADYS14a, review:`, for 1 and 2. No frozen contract file was changed by the step or by this review. Nothing was copied, so `THIRD_PARTY.md` needs no row.

## Open, for S14b and the gate

- **One "Done when" item is not met as written:** with the lease taken out the measure reports no miss. I repeated it (`attempt.ts` and `job.ts`, 160 tenants, 4 periods): 0 faults, with the job beside 72 tries. The code gives the reason: the row keeps one invoice, only that one is paid. The measure can fail, as the faults below show, but **KAD15 does not guard the lease**; the product's own tests must. The builder's report says so openly, under `STATUS: DONE`.
- **The fee is not judged.** The brief defines "charged twice" by the media, so an invoice with the right media and too high a fee gives no fault. I left the definition as it is.
- The two alarms under `Found:` in the builder's report were not traced further here.

## Judgement of the instrument

- **Kills:** one counts only when the worker said it stood at the point, its command had no answer and the process ended by SIGKILL. A worker that ends by itself ends the run without a reading. I found no way for a kill that did not land to be counted.
- **Verdict:** `ads-funds.mjs` imports nothing of the product. It uses the stand-in's ledger and credit notes, the log of what was done, and the rows. From the rows it takes the purpose, months, budget, state and time of a charge, as the brief allows.

## What I ran

Faults put into the product by hand, each taken out again (`git diff --stat -- packages` is empty). Samples with real processes, seed 31337, 120 tenants and 4 periods unless noted:

| Fault | Result |
| --- | --- |
| a renewal ignores what is left | 167 `twice` |
| a first charge ignores what is left | 5 `twice` |
| a raise pays next month's budget in full again | 28 `twice` |
| Stripe is not told of a void | 1 `twice` |
| a covered month is renewed a second time | no verdict: the database's unique index refused it and the run ended with exit 1. Problem 1 is therefore shown with made-up data only |
| a stop leaves unpaid charges open | 0 faults: a try is refused after a stop, and the job voids them |
| the lease taken out (160 tenants) | 0 faults, see above |

- Faults put into the judge, `ads-funds readings` alone: 28 different ones, in 24 tries before the changes and 15 after. 24 are caught, 7 of them only by the new tests or assertions for rules that were there before. Four still pass: `Math.floor` for `Math.ceil` (stricter, so it could only find too much), the upper limit of 50 in `isShort`, replaying a moment with the charges made after it, and leaving out the early return for "nothing asked for" (the amount is 0 either way). I added no test for these four.
- Samples without a fault put in, 0 faults each: 160 tenants, 5 periods, seed 31337 (before the changes) and seed 4711 (after); 320 tenants, 10 periods, seed 20261224 (after; kills at all 13 points, 459 s).
- SIGTERM after 4, 14 and 40 s of a sample: exit 1, "no reading recorded", and 4 s later no process, database or folder of the measure.
- `npx vitest run tools/kpi/test/ads-funds.test.ts`: 36 passed before the changes, 42 after most of them; the last test was then run with `-t 'ads-funds readings'`, and the whole file in the full verify.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- `node autobuild/steps/verify-proof.mjs run TADYS14a` on a rebuilt `erp_test`: 80,656 passed, 0 failed, 54 skipped, exit 0 in 2135 s. `verify-proof.mjs check TADYS14a tools/kpi/test/ads-funds.test.ts`: ok.
- `node tools/checks/kpi-log.mjs KAD15`: ok. No vitest, verify, stand-in or worker process is left.

## What I read

- The brief, the builder's report, the diff; contract sections 6, 7 (stage 1), 8, 10 and 14.
- `tools/kpi/ads-funds.mjs`, `ads-funds-worker.ts`, `test/ads-funds.test.ts`; parts of `tools/kpi/lib.mjs` and `k3.mjs`; `verify-proof.mjs`.
- `packages/server/src/advertising/funds/`: `attempt`, `invoice`, `set-budget`, `renewal`, `coverage`, `sync`, `deps`, `events`, and parts of `charges`, `amounts`, `job`, `stop`, `failure`.
- `tools/stripe-mock/money-back.mjs` (the ledger), the header of `server.mjs`; the constraints in `packages/db/migrations/tenant/4105_ads_funds.sql`; the start of `packages/server/test/advertising/funds/support.ts`.
- Callers: the new functions are used only by the measure, its worker and its test.
