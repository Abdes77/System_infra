STATUS: DONE

Built: `backfillRevenue` (`packages/server-admin/src/revenue/backfill.ts`), `storeRevenueBeforeDelete` (`before-delete.ts`), the command `pnpm billing:revenue` (`tools/billing/revenue.mjs`), the call and the option `revenue` in `deleteTenant`, `stripeSubscriptionIds` in `auth/tenant-data.ts`, and the documents.

## Done when

1. `node autobuild/steps/tab2-checks.mjs named 'a company deleted before the daily reading keeps its first payment|Stripe out of reach does not stop a deletion|a slow Stripe does not hold a deletion up|the command may run twice' packages/server-admin/test/revenue tools/billing/test/revenue.test.ts`: "50 tests passed, every asked name among them". In the same run:
   - A tenant with two ended subscriptions (both read, nobody else's), and one without any (Stripe is asked nothing).
   - An invoice that has rows already is not read again (one list call and one call for the new invoice).
   - A slow Stripe twice: the list hangs, or a single invoice does; what it answers after the deletion leaves no row. These cases run `deleteTenant` with a limit of 300 ms; the product's 10,000 ms is asserted as a constant, not waited out.
   - The command with bad dates and other bad arguments, without database addresses and without a key: exit 1, and nothing that was typed or set is in its output. `the command may run twice` starts the real process twice against the stand-in and the test database.
   - The same files also pass with `ERP_TEST_ENV=split` (50 tests).
2. `pnpm test packages/server-admin/test/export-delete tools/billing tools/credits` (run together with `tools/stripe-mock`, the credits run test and the fleet tests): 20 files, 193 tests passed; no test of export-delete or credits changed. `node tools/verify.mjs --only check`: "check ok", exit 0.
3. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each (`check` failed once on the word "company" in an error text, now "tenant"). Full `pnpm verify` through `tab2-verify.sh`: `VERIFY-END exit 0 in 1042 s`.

Verify: exit 0 in 1042 s

Open check: nothing here has seen the real Stripe. To confirm with a live key: that `invoices.list` with a `subscription` Stripe does not have answers `resource_missing` (the stand-in does; any other answer only makes the last reading count as unfinished and be reported), and that the staff key may list invoices, refunds and disputes. The comparison of a refunded test invoice with its rows is item 43-2 of `docs/HUMAN_TODO.md`.

Rule 14: nothing generic. Arguments are read with `parseArgs` of Node, Stripe through the installed SDK; `checkHostedEnv` and `redact` come from `tools/credits/run.mjs`, errors and reports from `fleetErrorCode` and `throttledReport`.

Settled details:
- `skipped` counts what has nothing to store (no subscription, a company that is not known or was deleted, not final). An invoice that is stored already counts in `read` only. A deleted company's invoice is no failure, or every later run would exit 1.
- The command prints, beside the code, the Stripe id of the invoice, refund or dispute that failed. That is no id of a customer, and a lasting failure could not be looked up without it.
- Without `--target` the command refuses to run without `STRIPE_SECRET_KEY` (`stripe_key_missing`). A day in the future is a bad argument.
- Each call of `backfillRevenue` does at least one object, so a small budget still gets to the end; `resume` is `<list>` or `<list>:<last id>`. A list that cannot be read throws.
- The last reading passes over an invoice that fails and goes on with the next. A subscription Stripe does not have counts as read. The 10 seconds hold for the database too.
- The command ends its process itself: the idle database connections would keep it about ten seconds longer.

For later steps:
- `packages/server-admin/test/revenue/rig.ts` (`revenueRig()`) plants companies, paid invoices, payments and events at the stand-in; use it in place of new helpers.
- `@erp/server` now also exports `subscriptionOfInvoice` and `stripeIdOf`. `storedInvoices(db, ids)` is in `packages/server-admin/src/revenue/stored.ts`.
- The stand-in's `GET /v1/invoices` takes `subscription`; before, it ignored it.
- `platform.revenue_entries` has no column for the invoice: the rows of an invoice are those with `source = 'invoice'` and its id in `source_id`.

Deviations:
- Outside "Owns": `storedInvoices` moved unchanged from `daily.ts` to `stored.ts`, because all three readings need it. The helpers of `daily.test.ts` moved to `rig.ts`; its cases and expectations are the same (`calls = []` became `calls.length = 0`). The filter `subscription` in `tools/stripe-mock/server.mjs`, with a test. `redact` of `tools/credits/run.mjs` is exported. Two exports in the index files of `packages/server`. A paragraph in `docs/ARCHITECTURE.md`, two lines in `docs/DECISIONS.md`.
- `deleteTenant` makes its Stripe client also for a tenant without an open subscription, because the last reading needs it for ended ones. That makes no call by itself.

Skipped: the live comparison with Stripe (`docs/HUMAN_TODO.md`, item 43-2).
