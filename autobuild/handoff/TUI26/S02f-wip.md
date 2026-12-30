# TUI26S02f, stopped halfway (30 December 2026). The step is open: no report, no DECISIONS line yet.

## Built (working tree, not committed; every file is whole)
- `packages/db/migrations/platform/5993_paid_invoice.sql`: `billing_end_checks.paid_until`; new `platform_api.billing_invoice_paid(tenant, subscription, until)`; new `platform.billing_debt_settled`; `subscription_end`, `billing_end_hold`, `auth_subscription_save` replaced; `billing_clock_save` dropped and made again with a fifth argument `p_paid text default null`.
- `packages/server/src/billing/paid-period.ts` (new): which period an invoice paid, from the event's invoice, else read at Stripe by its id (5 s for all calls).
- `packages/server/src/billing/events.ts`: `notePaid` before `changeClock`; `changeClock` hands the paid subscription to `billing_clock_save`. `revenue.ts`: `asking`, `Ask` exported, `everyLine` shared.
- `packages/db/src/{contract,platform-api}.ts`, `schema/platform.ts`, `packages/db/test/client-role.extras.json`, `packages/server/test/isolation-inputs/platform-api.ts`, `packages/server/test/isolation/client-functions.test.ts`: the new function and argument.

## Tests, as last run
- `packages/server/test/billing/paid-invoice.test.ts` (new, 3 cases: the two ways of the review, in 5 orders, repeats too): all 3 RED before 5993 (286 and 275 days too many), all 3 GREEN after.
- `packages/server-admin/test/trials/lock-order.test.ts`, new part "two subscriptions of one tenant saved while it is deleted" (24 cases): 1 RED before 5993 (40P01), 24 GREEN after.
- Same file, old case "an extension, a saved subscription": RED after 5993, since it relied on a running save taking no lock on the tenant. I adapted it (`readsTrial` and `holdOrganization` are gone; the save stands behind the staff change). NOT RUN since.
- Nothing else was run: no typecheck, lint, check, frozen, nor any other test file. Biome formatted the changed files only (before the last one-line edit in lock-order).

## The ring of locks
- Found: with a plan billed beyond its AI allowance, the bare `auth_subscription_save` of a RUNNING subscription held its row and waited for the meter's lock (trigger `meter_note_*`, 0670), while the deletion held the meter from the subscription before it and waited for that row. Red in: by itself, order deletion, running, ending, the running one is number 1.
- Not in production's way: `billing_subscription_save` (5981) takes the row of `tenants` first; those 12 cases were green before too.
- No ring found between a running and an ended save alone (running: own row, meter, organization; ended: tenants, own row, tenant_billing, billing_end_checks, meter, organization). `auth.subscription` has a foreign key to `auth.organization` only; no trigger locks `tenants`.
- Done: every save takes `tenants` first (5993, point 5).

## Decisions, and why
- `paid_until` only grows and is never cleared: any order and any repeat gives the same. It counts up to the row's `period_end` at most, for `unpaid`, `paused`, and `canceled` with `period_unpaid`.
- A payment still opens an ended workspace for 14 days (D6), whatever it paid; it gives no period by that.
- `billing_end_hold(null)` gives no period any more: Stripe says nothing is owed, not what was paid. No released server calls it.
- A call with four arguments (old server) does what 5990 did. The old form had to go: beside a fifth argument with a default a call with four would be ambiguous. Not yet checked against the checks and the frozen contract.
- No note is made for a row that is `canceled` already, or `workspace_end.cancelled` would change.
- No period from: total of 0, prorations, invoice items, lines of nothing after discounts, no subscription.
- No answer from Stripe: the clock does its work, a throttled report, then the event fails so that it comes again. An answer without the facts: report, event done.
- `clock-model.test.ts` (protected) has no `billing_invoice_paid`; its invoices have no lines, so it must never be reached there.

## Known, not done
- 5993 is applied to the local `erp_test`, `erp_multi_platform`, `erp_moved_platform`. Any edit of the file now ends in `MigrationChangedError` there.
- `ended-unpaid.test.ts`, "a year": its invoice names 30 days while the row says 300, so expect it red; give the invoice's line the period the test means. `ended-support.ts` `daysPass` must move `paid_until` and the lines' periods.
- `ended-workspace.test.ts` and `ended-cancelled.test.ts` (db): cases that expect a period after a payment that names no invoice must name it. Each changed older test needs its DECISIONS line, lock-order too.
- Missing tests: zero, proration, one-off, month, year; both paid; facts missing, no answer, second delivery; advertising money; calls to Stripe counted; old server; another tenant's subscription; random stories against the bodies of 5990.
- `docs/contracts/tenancy.md` (`workspace_end`, `billing_end_hold`, `billing_clock_save`, new function) with `tools/contract-frozen.json`; `docs/THREAT_MODEL.md` names these functions too.

## Next three
1. Run lock-order, paid-invoice, clock-model, the `ended-*` files and `packages/db/test/platform`; typecheck. Put right what they show.
2. Write the missing tests, the random stories first: they judge the migration.
3. Contract documents, DECISIONS lines, all checks of the step, then the report.
