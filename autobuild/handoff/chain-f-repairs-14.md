# Hand-over: chain F repairs 14 (branch `claude/chain-f-repairs-14`)

Finding TS7E-F5 (`autobuild/handoff/TS7E/readings/webhook-finding.md` on
`claude/final-build-ts7e`) is repaired here, from chain F's bundle 2 (`a1b21086c5`), and repaired
again after the independent review `autobuild/reviews/chain-f/R14-repairs-14.md` (CHANGES NEEDED:
2 MUST, 4 SHOULD, 5 LOW). The decisions are the section "Chain F repairs 14" of
`docs/DECISIONS.md`; S064 and S068 are changed there with their reason.

## What is on the branch

1. **An event counts as processed only when its work is done.** Migration
   `packages/db/migrations/platform/0647_billing_event_lease.sql` (additive: the table
   `platform.billing_event_claims` and `billing_event_begin`, `billing_event_finish`,
   `billing_event_release`; `platform.billing_events` and `billing_event_once` are not touched).
   `onBillingEvent` (`packages/server/src/billing/events.ts`) takes the event under a token,
   records it after the work and releases it when the work throws. A repeat beside a running
   first run is answered 409. A run that died is taken over after 300 seconds; only the run that
   holds a claim can finish or free it (review S1).
2. **Every run judges by what Stripe holds now (review M1).** A subscription event saves the
   subscription read from Stripe. A failed payment starts the non-payment clock when the
   subscription is unpaid there or the invoice itself, read again, is still open after an
   attempt; a payment clears it only when no attempted invoice of the subscription is left open
   (one read of at most 100). A read that fails releases the event. The Stripe stand-in
   (`tools/stripe-mock/server.mjs`) answers an invoice by id and the list by subscription for it.
3. **An event that is never done is seen (review S2).** It stays in the claims table; the fleet
   rule `billing_event_open` (`packages/server-admin/src/fleet/billing-events.ts`) alerts after an
   hour. A Checkout reference that is no id is an unknown signup, done.
4. **The lists.** `packages/db/test/client-role.extras.json`, the isolation inputs and the
   classification CF-7 name the three functions. No frozen file is changed.
5. **The RUNBOOK (review M2).** "Paid, but no subscription row or no workspace": four read-only
   lists and one way to repair a row; "A payment event that is never done": the list of open
   events and what to do.

## After the review, point by point

- M1: built, as decided: every run, the first too. Red before: `expected 6 to be 4`; a clock on
  an active subscription; a failing read not noticed.
- After M1, decided by the coordinator: the run does not rest on Stripe already showing
  `past_due`; the invoice is read as well. Red before: no clock on an active subscription with
  an open failed invoice; the payment of one of two failed invoices cleared the clock. What
  Stripe's documentation promises about order and repeats was read and is quoted in DECISIONS.
- M2 a, b: as the review says. M2 c: the write is limited to a `checkout.session` event after
  `processed: false`, but it is still a `delete`, not an update. With the done rows untouched
  (the next point) there is no column to set back, and after M1 the resend of a freed id is an
  ordinary run that reads Stripe.
- S1: built, and with it the shape changed: the lease is a table of its own in front of
  `billing_events`, because the branch of pull request 232 reads every row of `billing_events`
  as done.
- S2: the list is in the RUNBOOK, the alert is a rule of the fleet tick, the non-uuid reference
  is done.
- S3: written truthfully in DECISIONS: the old build does not see claims and takes a released
  or held event as new, in its old way.
- S4: each surviving fault, planted again, fails a test now (the list is in the commit).
- L1: the head of `events.ts` is rewritten. L2: gone with M1, every run answers alike. L3:
  `begin` looks again when the claim vanished. L4: the admin role is granted nothing by name; it
  holds the schema's default. L5: the lease is the function's; finishing and freeing need the
  token; taking any id stays (CF-7).

## Joining with pull request 232 (`claude/final-build-tui08`)

It repairs the same finding in another way (applied first, recorded after; events ordered by
Stripe's time and id; Stripe asked for the present state). The join keeps: a row in
`billing_events` means done; this branch's claim around its `onBillingEvent` (`begin` before its
`billing_event_state`, `finish` after its own record, `release` beside its
`billing_event_failed`, the 409); its handlers whole, this branch's handlers dropped and this
branch's test cases run on them. The names do not meet. Full text: DECISIONS, "Joining with pull
request 232".

## Tests

`packages/server/test/billing/webhooks.test.ts`, 40 tests (20 of them of this branch), and
`packages/server-admin/test/fleet/billing-events.test.ts`, 3. Three older webhook tests and the
exact list of fleet rules were changed; DECISIONS says which and why.

## Open

- **The second review.** The repair changes no tenant isolation, sign-in or permission and no
  frozen contract. It adds three functions the client role may call and one platform table the
  client role cannot reach.
- **A release with both builds, and a roll-back**: DECISIONS, "Both builds at once".
- **Not built.** A staff page for the RUNBOOK lists; a mark of which Stripe session paid a signup
  or workspace; the first invoice that fails on a subscription that never ran.
- **Not run here.** `pnpm verify` as a whole and the browser suites; they run on GitHub. No call
  to Stripe was made; what is said of Stripe's order and repeats is from its documentation,
  what Stripe does at the moment of a failed payment is not known and no longer relied on.
