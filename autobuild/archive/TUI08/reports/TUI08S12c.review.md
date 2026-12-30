# Review of TUI08S12c (a signup is never charged twice; a failed payment event is applied again)

Independent review; the reviewer did not see the work. Two parts on 24 December 2026: the first on the tree of
`cad9e8f3d` (its repairs are in `0da51e515`), the second on `a7a60996f`, where S12d, S13a, S13b and S13c are joined.

Two faults in the product code, repaired in part 1. Part 2 changed tests and one line of `docs/DECISIONS.md`, no product
code and no migration. Nothing is open.

**Full verify: not run by the reviewer.** The chain session runs it and adds its line here.

## Problems found

1. **Serious, repaired (part 1).** A subscription that staff made by hand at Stripe, `unpaid` for a time and then paid again
   beside the workspace's own one, was cancelled as a second one. It is never cancelled now (`madeByStaff` in
   `packages/server/src/billing/events.ts`; `p_beside` in migration 5981, changed before its release).
2. **Medium, repaired (part 1).** The alert `billing_unprovisioned` was closed before the subscription was attached. When the
   attach failed, the customer had paid and nobody was told. It closes after the attach.
3. **Tests, repaired (part 1).** The "dies right after" cases failed on a count of steps before they looked at the effect.
   They now look at the effect first. One case about the same second was unsteady; repaired.
4. **Documents (part 1).** What staff do for `billing_unprovisioned` with `address_taken`, that no refund is automatic
   (HUMAN_TODO), and what an old server can still do wrong (RUNBOOK).
5. **Tests, added.** Parts that could be taken out without a red test. In part 1: the token read before Stripe is
   asked at an attach, and the row lock in `billing_subscription_save`. In part 2:
   - a failed payment of the same second as the paid one;
   - `onPaid` ends without an error and there is no workspace: the event is not done, staff are told;
   - another delivery makes the workspace just before the alert is written: no alert stays open;
   - `signup.status` finishes a workspace whose payment is still on its way: nothing is attached before that;
   - the paid invoice of a cancelled second one does not stop the clock of the kept one;
   - `billing_subscription_save`: another tenant's row is `refused` whatever it says, and the plan does not follow a
     subscription that is not current.
6. The known limit "a subscription attached by its Checkout has no time of its own" is closed by S13b. The test now
   demands it, and DECISIONS says so.

## Taken out one by one

Red, as it must be (after the added tests):

- Clock: the paid invoice, another subscription, an older event, the same second, what Stripe says now, the remembered invoice.
- Applying: recording first; the token read before Stripe (attach); an unpaid session; telling staff, and the second look after
  it; no workspace counts as done; the loser of two `unpaid` ones.
- `signup.status`: the remembered "processing", the three seconds, the limit per minute, reading again, finishing the payment, not
  finishing an unpaid one.
- Migration 5981: the lock on the signup, a paid signup, the token, the row lock, `ended`, `second`, staff-made, another tenant,
  the plan, the mark not turned back, the paid invoice, the trigger, `p_seen`, the lock on the clock, an unpaid
  signup's alert, "first time" of an event.

Green, because another part does the same:

- `changed` in the loop of `subscriptionChanged`: the record compares the token again and answers `changed`.
- A cancelled second one passed over before `invoiceEvent`: that function passes over it itself. With both gone the new test is red.

Left out: the parts S13b replaced (time of an event, mark in the token, `believed`); they belong to its reviewer. The lock on the
workspace in `billing_subscription_save` was red in part 1.

## Against the billing code before this step

`events-again.test.ts` as it stood in part 2, on the sources of `6ed43ad2d` (S12a after its review): 34 of 75 fail, 41 pass; the
whole file loads and runs there (types were not checked). "Dies before" and "dies right after" fail **on the effect** for both sessions of a signup (no workspace),
`customer.subscription.updated` and `deleted`, `invoice.payment_failed` and `invoice.paid`. They pass for the sessions of
`billing.checkout`, which S12a had repaired.

## After S12d, S13b and S13c

Nothing accepted in part 1 is broken: staff-made, closed workspace, alert after the attach, one current subscription, `ended`
stays ended. The token (its content is S13b's now), `second`, staff-made and the loser of two were taken out again on this tree: red.
S13c closes a limit named in part 1: `billing.change` now saves over the state it read.

## What was run (own database `erp_rev12c`, migrations up to 5983, one worker)

- Start of part 2: billing and its database tests, 507 passed. End, on a new database: billing, billing-stage, signup,
  fleet and the billing tests of `packages/db`, 804 passed in 61 files. `tsc` of `packages/server` and
  `packages/db`, and biome on the changed tests: clean.
- The release before (`47c6cd2a7`) on the database with 5980 to 5983: 294 of 297 passed. The other three are in
  `advance-notices.test.ts`, whose sweep goes over all workspaces: my database held 5,991 from the trials. On a new one the
  file passed whole, 7 of 7, in the old and the new code; the other files were not repeated there.
- Part 1, on its own tree: 466 tests of billing, signup, both migrations and the alert texts, and 740 of the events, isolation and
  platform tables, passed.
- Every removal was undone: product code and migrations are as in `a7a60996f`.

Not run: full verify, browser suites, `pnpm check`. Only read: the diff of the step; 5982 and 5983; `events.ts` whole;
of `change.ts` the part that makes the change, not the preview. S12d, S13a, S13b and S13c were looked at only for what they change here.

Frozen contract files changed: none. Files copied from elsewhere: none.
