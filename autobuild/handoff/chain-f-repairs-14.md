# Hand-over: chain F repairs 14 (branch `claude/chain-f-repairs-14`)

Finding TS7E-F5 (`autobuild/handoff/TS7E/readings/webhook-finding.md` on
`claude/final-build-ts7e`) is repaired here, from chain F's bundle 2 (`a1b21086c5`). Nothing is
pushed. The decisions are the section "Chain F repairs 14" of `docs/DECISIONS.md`; S064 and S068
are changed there with their reason.

## What is on the branch

1. **An event counts as processed only when its work is done.** Migration
   `packages/db/migrations/platform/0647_billing_event_lease.sql` (additive: `claimed_at` and
   `done_at` on `platform.billing_events`, `billing_event_begin`, `billing_event_done`,
   `billing_event_release`; `billing_event_once` keeps working for the old build). `onBillingEvent`
   (`packages/server/src/billing/events.ts`) takes the event with a lease of 300 seconds, marks it
   done after the work and releases it when the work throws. A repeat beside a running first run
   is answered 409 (`BillingEventBusy`, `WebhookError` 409, `CONFLICT` at the route), so Stripe
   comes again.
2. **A repeated old event does not undo a newer one.** A run that is a repeat reads the
   subscription from Stripe; an old failed payment repeated after the invoice was paid starts no
   clock.
3. **The lists.** `packages/db/test/client-role.extras.json`, the isolation inputs and the
   classification CF-7 name the three functions. No frozen file is changed:
   `node tools/checks/frozen.mjs . --reviewed` passes as before.
4. **How staff find customers of the old fault.** `docs/RUNBOOK.md`, "Paid, but no subscription
   row or no workspace": three read-only lists and one way to repair a row.

## Tests

`packages/server/test/billing/webhooks.test.ts`, block "an event whose work failed or is still
running", eight tests. Red before the repair (seven of the first seven, the eighth by itself:
`expected 6 to be 4`), green with it:

- the finding's own run: provisioning fails once, the workspace is made by `signup.status`,
  Stripe's repeat writes the subscription row and the seat limit;
- `signup_mark_paid` fails once: the repeat makes the workspace;
- a repeat beside a running first run: 409 from the function and from the route, and after the
  first run failed the next repeat does all of the work;
- a run killed half-way: refused inside the lease, taken over after it;
- two deliveries of one id at once and both event kinds of one session: one workspace, one
  organization, one subscription row;
- a paid Checkout of an unknown signup: done at once, the repeat answers `processed: false`;
- a repeat of an old event that failed, after a newer one was applied;
- `billing_event_once` beside the new functions (what the old build sees and leaves).

## Open

- **The review.** The repair changes no tenant isolation, sign-in or permission, and no frozen
  contract. It adds three functions the client role may call (the same reach as
  `billing_event_once`: any event id), so the lists of point 3 are for the reviewer to confirm.
- **A release with both builds.** While the old build still answers webhooks, an event it takes
  has the old fault. It ends with the old build; the RUNBOOK lists find such a customer.
- **Not built.** A staff page or job that shows the RUNBOOK lists by itself, and a mark on the
  signup of which Stripe session paid it (the third list starts at Stripe's dashboard without it).
- **Not run here.** `pnpm verify` as a whole and the browser suites; they run on GitHub.
