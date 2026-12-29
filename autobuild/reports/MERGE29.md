# MERGE29: main (4117a99956) into track TADY (29 December 2026)

Merge commit `e12a8e64cc` (parents `029e43c67f` and `4117a99956`), then the ten points in the commits after it. No hosted database, no real Stripe, no advertising platform was used.

## What conflicted and how it was solved

Main is right about its own code; lists keep both sides, and totals are the true ones.

- `apps/admin/src/routes/money/{actions,compare}.tsx`, `queries.ts`, `page.test.tsx`: our page, with amounts read in the language of the user, as main's `majorToMinor` now asks. An ambiguous amount is refused.
- `apps/admin/src/views/tenants/overview.tsx`: one `DeletionRefused` with our two reasons and main's.
- `autobuild/FABLE_OWED.md`, `autobuild/FINDINGS.md`, `docs/DECISIONS.md`, `docs/KPI_LOG.md`, `docs/THREAT_MODEL.md`, `docs/RUNBOOK.md`: both sides, ours first.
- `autobuild/kpi.json`: main's values of K1 to K7, both sides' other entries; the full verify measures anew.
- `docs/ARCHITECTURE.md`: main's rows and our `advertisingFunds` procedures.
- `docs/acceptance/suites.json`: the entry with the latest date.
- `package.json`, `pnpm-workspace.yaml`, `pnpm-lock.yaml`: both sides, the lock file by pnpm.
- `packages/api-contract-admin/src/contract.ts`, both `contract.test.ts`: both sides.
- `packages/config/src/feature-keys.ts`, `features.ts`: `advertising.funds` after `ai.route_eu`.
- `packages/db/src/{contract,platform-api,tenant-tables}.ts`, `schema/{platform,tenant}.ts`, `test/tenant-rows.ts`, `test/client-role.extras.json`, `test/tenant-tables.test.ts`: both sides; the counts are 65 tables to restore and 73 to keep.
- `packages/db/test/platform/staff-roles.test.ts`: see point 8.
- `packages/i18n/locales/en.json` and the notification texts: both sides; `ar-XB.json` by its tool.
- `packages/server-admin/src/{app,audit}.ts`, `procedures/index.ts`, `test/gate/gate.test.ts`, `test/overrides/no-record-data.test.ts`: both sides.
- `packages/server/src/{app,index}.ts`, `jobs/index.ts`, `notifications/kinds.ts`, `test/isolation-inputs/platform-api.ts`, `test/isolation/client-functions.test.ts`: both sides.
- `packages/server/src/billing/events.ts`: main's handling, with `onFundsEvent` before its claim.
- `tools/stripe-mock/{server,invoicing,money-back}.mjs`: see point 9.

## The ten points

**1. Deletion.** `packages/server-admin/src/lifecycle/open-funds.ts` (new) and `delete.ts`: `settleFundsForDeletion` runs in the phase `check`, after the looks that only read and before a subscription is cancelled, for both kinds of deletion. Not settled, or no answer from Stripe: the operation waits an hour, with `waitingFor: 'advertising'` and the reason in its progress; it never fails for it. An invoice counts as read for 7 days, so even with a slice an hour it ends. Asked again before the first removal when the last settling is over an hour old, and by the database alone in the transaction that ends the writes; money that came in takes the closing back. `cancelSubscriptions: false` skips all of it. `tenants.delete` answers `CONFLICT` with the same reasons as before, and the deletion stands. New alert `deletion_advertising` (14 days for a refund, 40 for the rest). Tests: `test/lifecycle/advertising.test.ts`, `test/export-delete/delete-advertising.test.ts`, `overview.test.tsx`.

**2. What is kept.** `ads_funds`, `ads_charges` and `ads_refunds` are our bookkeeping and stay in the ops store (`lifecycle/retained.ts`, platform migration `4172_retained_ads.sql`); the years count from the end of the year after, as for posted documents. `ads_funding` is a setting and goes. Test: the kept rows and their expiry in `test/lifecycle/advertising.test.ts`.

**3. Billing clock.** Main lists invoices by subscription everywhere, so no code changed. Test in `packages/server/test/advertising/funds/events.test.ts`: an advertising invoice that is paid, open, void or written off neither starts, keeps nor ends the clock, and changes no subscription.

**4. Revenue.** An advertising invoice names no subscription, and all four ways skip it. Left out of the revenue figures: our advertising fee (`ads_funds.fee_minor`). Test: `packages/server-admin/test/revenue/advertising.test.ts` (event, day, command, before a deletion).

**5. Events.** `packages/server/src/advertising/funds/events.ts`. Ours are now also `charge.refunded` and `invoice.marked_uncollectible`. Found on the way: our look whose event it is had no time limit, so a slow Stripe held an event of main's for 9 seconds instead of 5. Both now share main's 5 seconds. Without an answer a `refund.*` or `charge.dispute.*` is answered 500 and sent again; `charge.refunded` goes on to main, since its `refund.*` comes beside it. Main's 409 stands. Tests: `events.test.ts`, main's `revenue-webhook.test.ts` unchanged.

**6. Restore.** The four tables were marked to be kept; no code changed. Test with a real restore: `packages/server-admin/test/restore/advertising-money.test.ts` (row for row the same, also `xmin`).

**7. Export.** `lifecycle/export-columns.ts`: every column but `ads_charges.payment_url` (opens the payment page) and `ads_funds.note` (words of our staff). Test: `packages/server/test/export/export-secrets.test.ts`.

**8. Permissions.** One definition, main's. Migration 4106 is unchanged; it gives the row of `owner` the name `advertising.money`, which main's migrations do not. Run twice it changes nothing. Test: `staff-roles.test.ts`.

**9. Stripe stand-in.** One behaviour a route: invoices without a subscription in `invoicing.mjs`, those of a subscription in `server.mjs`, payments, charges, refunds and disputes in one place. No test file of either side in `tools/stripe-mock/test` changed.

**10. Lists of main.** Tenant tables, client functions and isolation inputs are joined. Both jobs name the account kind `records`: they go on in every billing stage, but a workspace that is restricted or shut is neither charged nor renewed (`job.ts`; test in `job.test.ts`). The digits of a currency come from `currencyDigits` only. Undo blocks: 33 test files of the track start and end with fresh modules and share a worker; and so do four of `packages/server-admin`; those of `tools` and `apps/admin` keep a process of their own. The count baseline is unchanged: it names main's tests, and ours count as added.

## Tests of main that changed

- `packages/db/test/platform/staff-roles.test.ts`: `owner` holds `advertising.money` in its row, because 4106 writes it.
- `packages/server-admin/test/lifecycle/alert-rules.test.ts`: one rule more in the list, 25 instead of 24 evaluated.
- `packages/server/test/export/export-secrets.test.ts`: two columns more in the list of what is out without being a secret by its name.
- `tenant-tables.test.ts`, `tenant-rows.ts`, `client-role.extras.json`, `gate.test.ts`, `no-record-data.test.ts`, `platform-api.ts`, `client-functions.test.ts`, both `contract.test.ts`, `shell.test.tsx`: our names and the true totals.

Of our own tests changed: `events.test.ts` (main now stores refunds of a subscription, and its clock ends only when the owed invoice is paid), `dodges.test.ts` (dodge 41 names main's `tenant-payments/provider/stripe.ts`, which only reads payments at the tenant's account), `delete-advertising.test.ts` (the deletion stands, so each request leaves its audit row).

## Results

- `verify --only typecheck`, `--only lint`, `--only check` (255 selftests of 46 checks): exit 0 on the final code.
- `packages/server/test/advertising`, `jobs`, `notifications`, `packages/config`, `packages/i18n`, `apps/admin/src`, `tools/stripe-mock`, `tools/kpi/test/ads-funds.test.ts`, two isolation files: 6,999 of 6,999 in 176 files, on the final code.
- `packages/db/test`: 5,019 of 5,019 in 210 files, before the last two repairs (which touch no file of `packages/db`).
- `packages/server/test/billing`, `isolation`, `export`, `packages/api-contract`, `packages/api-contract-admin`: 5,746 of 5,751. All five failures were in `revenue-webhook.test.ts`: one was the missing time limit (point 5), four the stand-in, which refused `created` on `GET /v1/invoice_payments`. Both repaired; that file, `webhooks.test.ts`, `events.test.ts` and `tools/stripe-mock` passed after it. The other files of the group were not run again.
- `packages/server-admin/test`: 3,258 passed, 1 failed, 8 skipped of 3,267. The failure was real (`revenue/deletion.test.ts`): with a very short slice a deletion of a tenant without advertising money never got on. Repaired (`mayHaveFunds`); the folders `revenue`, `advertising`, `export-delete` and the two files of waiting deletions passed after it (266 of 266). The rest was not run again.

## Not verified

- The full verify runs detached as `MERGE29` (`.tmp/run-MERGE29.out`); its result, the KPI values and the size of the shell (K6: 344.26 of 350 kB on main, ours adds about 1.6) are not known here.
- `node tools/test/count.mjs --compare` needs the report of that run.
- No browser suite was run. Nothing was tried against the real Stripe: the 5 seconds and the paging were measured at the stand-in only.
- No independent review. Permissions, isolation inputs and money changed, so CLAUDE.md asks for one before this ships.

## For the reviewer: where a mistake would cost money

- `lifecycle/delete.ts`, `endWritesUnless` and `holdForFunds`: a deletion that goes on with money left loses the customer's money and the proof of it.
- `advertising/funds/refund.ts`, `refundableOf`, and `deletion.ts`, `fundsUnsettled`: both must say the same as the settling at Stripe; too low a figure keeps money, too high a one blocks a deletion.
- `advertising/funds/job.ts`, `mayCharge`: wrong one way it charges a workspace in arrears, wrong the other way it stops renewals of one that pays.
- `advertising/funds/events.ts`, `invoicesInTime`: an event wrongly called not ours leaves a refund or a dispute unbooked until the daily reading.
- `lifecycle/retained.ts` and migration 4172: a kind that is missing there ends every deletion of a tenant with advertising money in an error.
- A deletion in a database that an earlier one closed for good goes on with `fundsUnsettled`: a person has to pay back what is owed (runbook, "A deletion waits for advertising money").
- A refund of advertising that hangs at the bank for 30 days is reported once by main's daily reading as "could not be stored" (`not_final`), although it is no revenue. No figure is wrong.
