# Review of TUI08S12a (a workspace is never charged twice)

Independent review; the reviewer did not see the work. Two parts on 24 December 2026: the first on the
tree of `cad9e8f3d` (its repairs are in `0da51e515`), the second on `a7a60996f`, where S12d, S13a, S13b and S13c are joined.

One fault in the product code, repaired. Tests were missing for ten parts, added. Nothing is open.

**Full verify: not run by the reviewer.** The chain session runs it and adds its line here.

## Problems found

1. **Medium, repaired (part 1).** A second subscription of a *closed* workspace, one that has a row (it had been
   `unpaid`), was paid again: its event could neither cancel nor save it and failed until Stripe gave up, while two
   subscriptions charged. It is now cancelled like any second one (`secondInEvent` in
   `packages/server/src/billing/events.ts`). Test: `events-again.test.ts`, "of a workspace that is closed: ...".
2. **Tests, added.** Each part of the step was taken out alone and the tests run. These had no red test:
   - a paid invoice of a second subscription that a closed workspace never got (left to its session, which tells staff);
   - Stripe's 409, "the same request is still running": asked again with the same key;
   - the terms in the idempotency key. The test's own keys did not refuse other parameters, as Stripe does; now they do;
   - an unpaid session after ten minutes: nothing is attached for it;
   - a stored session, or the subscription bought with it, that Stripe does not know: a new one is sold;
   - in part 1: the states and owners looked at in the net (another tenant's customer, another buyer, a
     subscription that is not current at Stripe) and the question about the kept one before a cancel.

## Taken out one by one

Red, as it must be (after the added tests):

- `events.ts`: the lock and the look for a written audit row; the return on a trace that says `cancelled`; the first
  look for another current subscription; the own customer read before it; the kept one asked at Stripe, and its token
  read before that; the checks of holder, buyer and state; staff-made; the net on `invoice.paid` and on
  `customer.subscription.updated`; both places that settle a trace as `kept`.
- `open-checkout.ts`: the key, its version, its terms; the raised version after a failure of Stripe; 409; 404; the owner of
  a session; race 8; expiring the loser, but not when it is the same session; ten minutes; unpaid when overdue;
  `unpaid` and `paused`; the minute left; the failure of an expire; handing out only what was stored; a purchase whose
  subscription has a row.
- Migration 5980: the version, a session beside a current subscription, the subscription's own current row, a trace opened
  again, an alert `billing_unattached` closed with the trace, that alert for an attached subscription or an unknown tenant,
  and the lock in `billing_duplicate_open` (part 1).

Green, and rightly: the second cancel in `attachPaid` when the save answers `second` (without it the next round of the loop
finds and cancels it) and the look at a returned row (the save answers `second`). Both save a round.

## Read only

Whole diff of the step; RUNBOOK, HUMAN_TODO and alert texts (corrected in part 1). No permission and no signature check is
changed. No address, card data or key in alerts, audit rows or log lines (also tested). No automatic refund.

## After S12d, S13b and S13c

Nothing accepted here is broken. S12d relies on the return for a `cancelled` trace: taking it out turns its test red.

## What was run

See `TUI08S12c.review.md`; both steps were tested together. Frozen contract files changed: none. Files copied from elsewhere: none.
