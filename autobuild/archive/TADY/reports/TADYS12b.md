STATUS: DONE

Verify: exit 0 in 1976 s

When a tenant's feature key stays away for 7 days without a break, the close-out job now ends collection by itself, as a person's stop does. What is left goes back 30 days later, about 37 days after the key went.

Server after the merge: `pnpm test packages/server` (the pattern also takes `packages/server-admin`), before anything was changed, on a rebuilt test database: 827 files (800 passed, 2 failed, 25 skipped), 14,460 tests (14,415 passed, 2 failed, 43 skipped), exit 1. The two failures:

- `packages/server-admin/test/tenant-access/logged.test.ts`, "finds no opener outside tenant-access.ts and the named entries". **This track's file, repaired.** `advertisingFunds.fees.setTenant` opened the tenant with a bare `getTenantDb`, and `main` now has a guard that wants `staffTenantDb` there. It uses it now; the guard is unchanged.
- `packages/server/test/formulas-with-features.test.ts`, "a computed field hidden from the caller has no column and no value". Outside this track, by chance: it wants the text `2100` nowhere in a CSV file, and a random record id contained it. It passes alone and passed in the full run.

For the chain session: nothing fails alone. The chance failure above can come again.

## Done when

- **`closeout.test.ts`, `funds closeout: the key stays away`**: 12 cases pass. They cover each point of the brief: the six days, the end at 7 days, the second before the 30 days, one refund equal to Stripe's, open spending, open lead finding, the job that missed 8 days, workers at once, the kill at `void_marked`, money of staff only, and a tenant stopped before.
- **`job.test.ts`, `funds job: the key comes back`**: 4 cases pass, with the real key taken away and given back in the database.
- **The markers change nothing**: `ledgerOf`, `paidDays`, `lastDays` and `isSpendOpen` answer the same before, with `key_off`, and with both markers. Checked for a tenant with a charge and for one with money of staff only.
- **All other cases**: `pnpm test packages/server/test/advertising packages/server/test/isolation-jobs packages/server/test/isolation packages/server-admin/test/advertising packages/server/test/formulas-with-features.test.ts`: exit 0, 94 files, 4,460 tests. No existing expectation was changed.
- **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`**: exit 0 each.
- **Full verify**, once, on a rebuilt test database: exit 0, 80,446 passed, 54 skipped, 0 failed. No source file changed after it.
- **`verify-proof.mjs check TADYS12b packages/server/test/advertising/funds/closeout.test.ts`** reads this report, so it is run right after it is written; its result is in my final message.

I broke the code on purpose in six places, and each was caught:

| Broken | Cases that fail |
| --- | --- |
| The rule taken out of the job | 13 |
| The return of the key not noted | 4 |
| `agreed_at` ignored | 1 (a budget set in between) |
| Key not asked again before the change | 1 (the key is back while the run is under way) |
| Not decided again under the lock | 1 (workers at once) |
| `renew` ignored | 9 |

## For the review

1. **A key that is on.** The job asks for the key when it starts and again just before it writes. The key can still come back in the milliseconds between that second question and the commit; the end then stands, as if the key had come back just after it. A budget set in that gap is safe, since `agreed_at` is read under the lock.
2. **A key that goes on and off.** Each return that `advertising.funds` sees (it runs every 15 minutes) begins the count anew, as the brief says. So a key that comes back at least once a week keeps the money with us for as long as that goes on. While it is on, the tenant can use the money or stop.
3. **An empty ledger.** A marker is booked in the funding's currency when the ledger has no row, as the brief says. Such a tenant can then not start again in another currency. It needs a budget in force without any payment, or Stripe silent at the moment its first charge was to be voided. `fee_missing` does the same already.
4. **The staff procedure** (`packages/server-admin/src/procedures/advertising/funds.ts`) touches how staff open a tenant, so please look at that change too.

Deviations:

- Changed outside "Owns", for the failure after the merge: `packages/server-admin/src/procedures/advertising/funds.ts`, one new case in `packages/server-admin/test/advertising/fees.test.ts`, and the procedure's name in the table of `docs/ARCHITECTURE.md`. The tenant's log now has one more row, `staff_access.config_write`, for each change of its fee.
- Beyond the brief: the key is asked a second time before a marker is written or collection ends.
- When two workers meet, the one that comes second leaves an audit row that changed nothing. For the end that row says `ended: false`; the marker's row does not say so. There is still one marker, one end and one `lowered` event.
- `packages/server/test/isolation-jobs/advertising-funds.ts` is unchanged, since its text still holds.
- TADYS13d must open tenants through `staffTenantDb` too; its brief says `getTenantDb`, which the guard refuses.

Skipped: none. This step has no live check.

Rule 14: no search; nothing here is generic. Used: `windDown`, `bookEntry`, `lockFunding`, `changeFunds`, `fundsOn`, `settleVoids`, `staffTenantDb` and the existing Stripe stand-in. Nothing was copied, no dependency added. The choices are in `docs/DECISIONS.md`, eight lines `- TADYS12b:`.

UI: none was left out.
