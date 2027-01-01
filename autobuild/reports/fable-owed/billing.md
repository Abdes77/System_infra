# billing: independent review of the code in main

The number in square brackets is the row's line in `autobuild/FABLE_OWED.md` of main 2efc83bb8. Findings that are
still open carry no steps here (order 685); chain E's chain session has them.


Second, independent look at rows 540 to 558 (track TUI08), read as one subject on main 2efc83bb8: plans and private
plans, offers and trials, the sign-up of a paying customer, the payment page and its attach to a workspace, the change
of a plan, the billing portal, the events of the payment service, the seat limit, the clock of non-payment, and what a
closed or reopened workspace may do. The reviewer did not see the work being made. The payment service was the local
stand-in only.

## Verdict

The money paths hold. No way was found to a second charge, to a charge that was not shown, to another person's
sign-up, workspace, payment or portal, or to billing without being the billing user. Nothing of severity high.
Open: one medium and three low findings.

## Verdict per row

- [540] sound
- [541] sound
- [542] sound
- [543] sound for the stop of the clock, for events that come twice and for a bank debit on its way; finding BIL-2
- [544] sound
- [545] sound
- [546] sound
- [547] sound (by reading and its tests; no fault planted in SQL)
- [548] sound
- [549] sound for what sign-out and a refused session drop; the page of an offer and the code step judged through
  their tests only: this row stays owed for them
- [550] sound for the migration, by reading and its tests; `trials.ts`, `plans.ts` and `repair-5984.ts` read in parts only:
  this row stays owed for them
- [551] sound (by reading and its tests; no fault planted in SQL)
- [552] sound
- [553] sound
- [554] sound
- [555] sound for the client's address behind a proxy, the strict signup id, the addresses that are followed and whose
  session is shown; the second step and the terms on the signup pages not judged: this row stays owed for them
- [556] sound for opening a closed workspace again; finding BIL-1
- [557] sound; findings BIL-3 and BIL-4 (tests)
- [558] sound

## Open findings

| id | area | severity | how shown |
| --- | --- | --- | --- |
| BIL-1 | billing | medium | reproduced |
| BIL-2 | billing | low | reproduced |
| BIL-3 | tests of the payment events | low | planted fault stayed green |
| BIL-4 | tests of the payment events | low | planted fault stayed green |

Limits that were known before and stay as written (the owner's open questions on a cancelled subscription and on a
debt left behind, the uses of an offer with a card, a cancellation to another day, the quantity in the payment
service's own portal) were met again and are no new findings.

## What was read

- packages/server/src/billing: events, open-checkout, checkout, change, stripe, store, sale, webhook, grace, beyond,
  hooks, state, types, index, the head of advance-job
- packages/server/src/procedures/billing.ts and signup.ts, auth/signup-code.ts, provision.ts,
  adapters/stripe-decimals.ts, middleware client-ip, tenant-state, allowance, runtime and stage
- packages/server-admin/src/procedures/reopen.ts, the close of tenants.ts, the first part of trials.ts,
  fleet/billing-events.ts and the closing by hand in fleet/alerts.ts
- packages/db/migrations/platform: 5980 to 5989 whole, 0641, 0645, 0647, and of 0642, 0643 and 3111 the functions of
  offers, trials and provisioning
- packages/api-contract/src/contract/billing.ts
- apps/client/src: outgoing.ts, views/billing/change-plan.tsx, views/signup/done.tsx, who.ts, asked.ts, views/root.tsx,
  redeemUrl of host.ts
- docs/contracts/tenancy.md section 3 (the billing functions), the billing decisions of docs/DECISIONS.md by search,
  docs/RUNBOOK.md on closing a workspace and on payment events

## What was run

- Unchanged: 49 test files, 1033 tests, all green: 21 of packages/server/test/billing, 6 of packages/server/test/signup,
  the security test of the billing portal, packages/server/test/isolation/billing.test.ts, 10 of
  packages/db/test/platform, 7 of packages/server-admin/test, 3 of apps/client/test.
- Three tests of the reviewer's own, written for this review and removed again.
- The table of the payment service's decimals against every currency the runtime knows: no currency outside the table
  differs.

## Planted faults

45 faults, one at a time, each restored: 43 turned a test red, 2 stayed green (BIL-3, BIL-4).
By file: procedures/billing.ts 6, billing/events.ts 15, billing/change.ts 5, billing/sale.ts 2, billing/checkout.ts 2,
billing/open-checkout.ts 2, procedures/signup.ts 4, auth/signup-code.ts 2, server-admin reopen.ts 2,
server-admin fleet/alerts.ts 1, apps/client 4.

## Not looked at

- The sign-in on the signup pages (second step, terms) and whether every session has a proven address: the review of
  sign-in.
- The screens of sign-up and of the billing page beyond the files named: through their tests only.
- The staff procedures for plans and overrides, the rest of trials.ts and the repair command: read in parts, no fault
  planted. No fault was planted in SQL, because the test database is shared.
- The doors of a workspace that does not pay other than the app's own API (public API, jobs, portal, mail): sampled,
  not judged in full.
- The meter of use beyond the allowance, the record of what a company paid, the events of advertising money.
- How true the stand-in is to the real payment service.
