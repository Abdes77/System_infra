# Review of TUI26S02f: only the invoice that was paid counts

Two problems found, both of which took days from a customer who had paid. Both are fixed, each with a test.

## Problems found

### 1. Serious: the first period of every new customer was never noted (fixed)

For a signup, Stripe tells `invoice.paid` before `checkout.session.completed` has made the workspace. `invoiceEvent` found no tenant and returned, the event was recorded as done, and nobody told the period again. So a customer who bought a year had no `paid_until`. If a small invoice failed later in that year, Stripe gave up and ended the subscription, he got 14 days for paying it and lost the rest of his year. The bodies of 5990 gave him the year. Point 6 of the migration covers this for customers from before the release only; the random stories always told the first payment to an existing workspace.

Red first: "told in the order paid made" was 16 days short of the 30 that were paid.

Changed:
- `packages/db/migrations/platform/5993_paid_invoice.sql`: `billing_invoice_paid` takes a null tenant. It then notes the period by the subscription alone, and only while no tenant has that subscription; otherwise it answers false and writes nothing.
- `packages/server/src/billing/events.ts`: see the list below. Stripe is asked nothing more when the event carries the facts.
- `packages/db/src/contract.ts`, `docs/contracts/tenancy.md` with `tools/contract-frozen.json` and its record line, `docs/ARCHITECTURE.md`, two comments in the isolation tests.
- Tests: `paid-invoice.test.ts`, "the first invoice of a signup" (three orders, the Checkout arriving in the very moment, a subscription that is not ours); `ended-paid-invoice.test.ts`, "told before the workspace is there".

### 2. Medium: at the release only `active` rows were noted (fixed)

This is the point the builder asked to have judged. Reading `active` rows once is right: D2 counts an end out of `active` the same way. But it left out who had paid his year and was `past_due`, `unpaid` or `paused` on that day for a small invoice, and who bought within the two hours before. 5993 now also notes those where `platform.revenue_entries` holds a paid invoice line of exactly the period of the row. A proration begins later and does not match.

One that is left behind goes through `billing_invoice_paid`, because its day can count at once and would otherwise void the hold without a day that 5990 gives. Tests: two new cases under "what was paid before the release".

Limit: it knows only what the revenue table holds at the release.

## Changed lines of `packages/server/src/billing/events.ts` (for the next money review, beside the builder's list)

- `notePaid`: `tenantId` may be null, and its comment says so.
- `namesBuyer` (new): whether the invoice names a signup of ours or a workspace as the buyer.
- `invoiceEvent`: without a tenant, a paid invoice that names a buyer is noted by its subscription; then the row is looked up again, in case the Checkout attached it meanwhile. Its comment says so.

## A test helper I changed

`customer` in `paid-invoice.test.ts`: the month its customers are bought with is noted as paid now, so 13 cases found 30 days where they expect 14. The helper lets that month be over before the period of the case begins. No expected day changed. It has its line in `docs/DECISIONS.md`.

## Frozen files changed by this step

- `docs/contracts/tenancy.md` (section 3: rows `workspace_end`, `billing_end_hold`, `billing_invoice_paid`). Read against 5993: the sentences are true. My change adds the null tenant.

No file under `packages/*/test/contract/**` changed.

## Checked, no change needed

- The new bodies of `subscription_end`, `billing_clock_save`, `billing_end_hold` and `auth_subscription_save` against 5990, and `billing_debt_settled` against `billing_debt_paid` and `billing_end_paid`.
- A call with four arguments from an old server resolves to the new form and gives what 5990 gave.
- Another tenant's subscription: nothing is written.
- `paid-period.ts`: totals of zero, prorations, items, discounts, more than one page of lines, no answer.
- The order of locks, and the older case of `lock-order.test.ts` that changed: what it expects is the same.

## Left as they are

- If `invoice.paid` never arrives at all, the customer has 14 days and not his period (the builder's point 2). The brief forbids taking it from our row; the daily reading of revenue could tell it in a later step.
- A year changed to a month: the old `paid_until` stays, so a later month counts as paid until that year's end even when its own invoice is not. It errs on the customer's side, and the rest of the year was credited to him.
- A note made without a tenant stays when its workspace is never made: a Stripe id and a day, no name.

## Commands, on the final code

- `pnpm test packages/db/test/platform packages/db/test/contract`: 39 files, 2181 passed.
- `pnpm test packages/server/test/billing packages/server/test/isolation/platform-api.test.ts packages/server/test/isolation/client-functions.test.ts packages/server-admin/test/tenants/subscription-end.test.ts packages/server-admin/test/trials`: 57 files, 2312 passed. The run before it had one failure, `advance-notices.test.ts` over its 5 s, also when run alone: `erp_test` held 5,001 workspaces, the local problem that `autobuild/handoff/TUI26/NOW.md` names. I dropped `erp_test` and made it anew, as the brief says for a database that took an older text of 5993; all 296 migrations ran on it.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. `node tools/checks/frozen.mjs`: ok.
- Not run: `pnpm verify`, which the brief forbids here; the whole run of the group is owed. `frozen.mjs --reviewed` needs this file, so it was not run either.
- `erp_multi_platform` and `erp_moved_platform` took an older text of 5993: I put the present function and checksum in by hand, not its data statements.
