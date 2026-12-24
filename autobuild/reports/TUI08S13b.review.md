# Review of TUI08S13b: a state from Stripe is never written over a newer one

Independent review; the reviewer did not see the work being made. No critical or high fault.

## Found and changed

1. Low. `secondInEvent`, `attachPaid`, `cancelDuplicate` and `invoiceEvent` read Stripe with the SDK's own limit
   (80 s, two retries), so a hanging Stripe could outlive the webhook and leave no note in
   `billing_event_failures`. They now go through `subscriptionNow` (`EVENT_READ`, 10 s, no retry) in
   `packages/server/src/billing/events.ts`. Test: `events-order.test.ts`, "is bounded for every other kind of
   event too". One line in `docs/DECISIONS.md`.
2. Low. `events-again.test.ts` still said that an older event may be believed until the newer one is here. The
   comment is corrected and the test asserts more: the newer seats stay at that moment too.
3. Low. A double line of this step in `docs/DECISIONS.md` was removed.

No frozen contract file was changed by the step or by the review. Nothing was copied from elsewhere.

## The changed older test: right, not weakened

`webhooks.test.ts`, "customer.subscription.updated changes the seat count". The old set-up had three seats at Stripe
and an event of 13 December 2025, before the attach, that said five, and it expected five: it asserted the fault. Now
Stripe has the five seats and the event is of now. The three assertions stand word for word. An event of the same
second as the attach is not taken for older, so the test does not depend on the clock. The old set-up is a test of
its own (three seats stay, recorded as `older`), and it went red when the older check or the mark at the Checkout was
taken out.

## Parts taken out one by one (all undone)

Each turned at least one test red: the `billing_event_older` call; its `row_state` condition; `version` in the token;
the token check in `billing_event_applied`; asking Stripe instead of saving the event's content; the customer check in
`readSubscription`; the note of a failure; the direct path of an end; the mark at the Checkout; the bound of the other
reads.

## Run

On a database of the reviewer's own, one worker:
- `events-order` with `change-race`: three times, 56 of 56 each time.
- A scratch test, not kept: 80 workspaces, events shuffled and each delivered twice at the same moment, beside
  parallel changes, seat changes and cancellations. The row, the seats and the plan were what Stripe had each time;
  all 328 deliveries were answered 200.
- `packages/server/test/{billing,billing-stage,signup}`, `tools/stripe-mock`, `packages/db/test/platform/billing*`:
  675 of 676. The one red, `advance-notices.test.ts`, hit its time limit because the sweep went over the 3,225 test
  workspaces piled up in that database. On a fresh database it passed twice with this code and twice with the code
  before this review.
- `packages/server/test/isolation/{billing,client-functions,platform-api,definer-temp-types}`: 713 of 713.
- `node tools/verify.mjs --only typecheck` and `--only check`; `biome check` on the changed files.

The full verify was not run by the reviewer after these changes.

## Only read

Migration 5983 (grants, `search_path`, definer), the failures table (Stripe's ids only, no personal data), the log
lines, an old server beside a new one, the documents.

## Left open

- The known limit in `docs/DECISIONS.md`: an event for a subscription no workspace has yet, recorded in the few
  milliseconds of its first attach, can be missed until the next event. Closing it needs a lock on the subscription in
  `billing_subscription_save` too.
- Nothing alerts staff about rows of `billing_event_failures`; the query stands in `docs/RUNBOOK.md`.
