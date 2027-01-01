# TUI26 is closed (1 January 2027)

It is in main: pull requests 376, 382, 346 and 389 (13f5841fd8, GitHub run 53163040373, every job green).

All 18 steps are built, reviewed and through their gates. A cancelled workspace stays open until its last paid day, is then shut, its data is kept at least 90 days, and then it can be deleted. Nothing is online; `lifecycle.auto_delete` is off for everybody and stays off.

## At the release

docs/RUNBOOK.md, "A workspace whose subscription ended", part "At the release of this track": the list before and after, and migrations 5990 to 5999, 6002 and 6005 in one go before the servers, with no job that sends mail in between.

## Before `lifecycle.auto_delete` may go on for anybody

docs/RUNBOOK.md, "Automatic deletion of closed tenants, and how to hold it". Migration 6005 settles what was called 6000 there.

## Left open, each with its smallest repair

- autobuild/FINDINGS.md, TUI26-F1, F2 and F3 (each needs a new migration since 6002 is in main).
- Nothing was tried at the real Stripe: whether an `unpaid` subscription takes a `cancel_at`, what it fills into `canceled_at`, and what it answers for a subscription that is `incomplete_expired` or `paused` (docs/HUMAN_TODO.md).
- `billing_end_next`, `billing_end_asking`, `billing_end_at_once` and `billing_end_pressed` have no row in docs/contracts/tenancy.md.
- An old invoice can still be paid by a kept link after a deletion: refund by hand.
- Older documents that still say 30 days: reports/TUI26S08.md, closing block (4); chain session F has the list.

## Rule for who changes the deletion

`PHASES_BEFORE_REMOVAL` (packages/server-admin/src/lifecycle/operations.ts) and the three functions of 6005 list the phases in which nothing is removed yet; `settles.test.ts` holds them together. Every other phase counts as begun. A phase in which something is gone never goes into the list; a new phase BEFORE the removal needs a migration for the three functions.
