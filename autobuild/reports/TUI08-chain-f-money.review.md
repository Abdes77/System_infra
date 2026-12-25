# Review: the money findings another team proved on main, in our tree

**All five findings (E1, E2, E4, E5, E6) are repaired in our tree. One related gap was found and repaired (below). E3 is as on main; nothing was built.**

Each scenario was rebuilt from the text as a test (Stripe stand-in, signed webhooks through the app, procedures of a signed-in user), 15 cases.
Untouched main (cc4631227): 15 of 15 failed, with the values their report gives. Ours: 15 of 15 passed, before (76da8d64d) and after the join with 72087b4dd.
The file was removed again, because existing tests hold every finding. That was tried too: with the repair taken out in memory, the tests named here went red.

| Finding | On main | On ours | Test of ours that holds it (`packages/server/test/billing/` unless named) |
| --- | --- | --- | --- |
| E1a paid, the database fails once | second delivery `processed: false`, stays `restricted` | REPAIRED: 500, then applied, `active` | `events-again`: "the server dies before / right after any step" (every kind of event) |
| E1b Checkout, Stripe answers 503 once | workspace without a subscription row or seat limit | REPAIRED: 500, then the row with 2 seats | the same, and "the webhook answers a failure with an error" |
| E2a `invoice.paid` before `payment_failed`, a minute apart and in the same second | `past_due` | REPAIRED: no clock | `events-again`: "invoice.payment_failed after the payment", "of the same second", "of an invoice that is paid" |
| E2b end before the older seat change, a minute apart and in the same second | `active`, 6 seats | REPAIRED: stays `canceled` | `events-order`: "stays ended", "after the newer one", "equal times"; the database function refuses it as well |
| E4 one-off invoice paid while the renewal is owed | clock cleared | REPAIRED: runs until the renewal is paid | `debt-settled`: "a one-off invoice without a subscription is paid" |
| E4 older invoice of the subscription | clock cleared | REPAIRED: same | `debt-settled`: "an extra invoice of the subscription"; `events-again`: "invoice.paid of the month before" |
| E5 plan not public (1 and 10 seats) | sold | REPAIRED: 422, no signup left | `signup/sale`: "unknown, retired and not public: one and the same answer" |
| E5 retired plan | sold | REPAIRED: 422 | the same |
| E5 public plan, seats below its minimum | sold with 1 seat | REPAIRED: 422 `too_few` | `signup/sale`: "the same plans and seats have the same outcome at the three doors" |
| E6 two tabs through `billing.checkout` | two pages, two charge | REPAIRED: one and the same page | `checkout-once`: "two tabs, one after the other", "two requests at the same moment" |
| E6 two pages all the same, paid one after the other | two charge, no alert | REPAIRED: the second is cancelled, alert | `checkout-once`: "of another customer is cancelled once" |
| E6 the same, paid and told at the same moment (20 runs) | two charge, no alert | REPAIRED: one is kept, alert | `checkout-once`: "two sessions paid and delivered at the same moment" |

## Found and repaired

**SHOULD. Somebody pays for a workspace that staff deleted while its payment page was open, and nobody is told.** The page lives up to 70 minutes. The event was
recorded as done, no row and no alert were written, and the subscription charged on. (Only closed, not deleted: the alert came already.) Shown with the real `deleteTenant`.
Now staff get `billing_unmatched` with page, subscription and invoice, once. Lines: `packages/server/src/billing/events.ts`, `attachPaid`, the block `if (!runtime)`
and one comment line. Test: `deleted-workspace.test.ts`, red before. No migration; DECISIONS has the line. The reason is `other_reference`, whose text speaks of payment links;
a reason of its own needs a migration and a catalog text. What to do (cancel, refund, close) is right as it stands.

## E1 and E2 further

- A crash at any step, two deliveries at once, or two new servers: no event is recorded without its effect (tests above).
- **Left, and already in the RUNBOOK:** an old server records first. An event it recorded and then failed to apply counts as applied for the new servers too, also when sent again from
  Stripe. It ends when the last old server stops. Our code cannot tell such an event from an applied one.
- Known limit of a few milliseconds: an event while a Checkout attaches its subscription (DECISIONS, TUI08S13b).
- How "newer" is decided stands in DECISIONS already (TUI08S12c "an old event that comes late", TUI08S13b): Stripe's own time per subscription, and per workspace for the clock;
  the same second is not newer; whatever the time does not settle, Stripe is asked. No line was added.

## E6: the money of the second payment

It is **not returned** by itself; its invoice stays paid. The alert comes ("A workspace paid for a second subscription", warning) and names workspace, cancelled and kept subscription,
the invoice, the kind, and "refund the invoice by hand in Stripe". But **nobody gets an e-mail about it and the staff app has no alert page yet (TUI19)**. HUMAN_TODO says that
at 1.TUI08-3 only, for another alert; 1.TUI08-1 should say it too (not changed here).

## E3, what our pages show today (nothing built)

Measured by run, the pages drawn with those answers, no browser. "Paid" is a subscription of one seat cancelled in the portal; "trial" one with card, cancelled before the first charge.

- **State:** both become `active` / `ok`, a year later too. No read-only, no shut date, no reminder.
- **`/billing`, payer, both:** "Plan: Standard", "Seats used: 1" (no limit), "This workspace has no active subscription.", "Open the payment page", "Add payment", "To change the plan or to stop, write to us."
- **`/billing`, member, both:** "Your subscription is paid up." That is false. No payer is named. `billing.checkout` answers him 403.
- **Cancelled for the end of the period, still running:** nothing says so. Paid: "Your subscription is paid up." Trial: "Your card is charged on Jan 7, 2027.", which is false.
- **Staff, tenant page:** overview "In good standing"; billing tab "State: Paid", "Stage: Full use", no dates. Nothing tells it from a paying customer; false as well.
- **Usage:** seats go from "1 of 1, limit reached" to "1 used, no limit". After the trial also file storage (1.1 GB) and AI tokens (200,000) become "no limit".
- **Seat limit:** before, an invitation is refused (`SEAT_LIMIT`); after, three in a row were accepted, five seats in use. A feature the offer had switched off is on again. So a cancelled trial has more than a running one.
- The question stands in no list of ours: no C6-1 in the documents of this tree. The state itself is DECISIONS line 4708 (T06B plan).

## The other reader's commit (72087b4dd), read independently

No fault found in its product code. The plan sold is believed only while the subscription has that very price and the price has no lookup key, so a late or repeated event undoes no later change. Pages stored
before get other terms and are replaced. Its three open points touch none of these scenarios and stay on the list. The first (the debt of a one-off invoice is forgotten at a renewal) is E4 the other way round, in the customer's favour.

## Run

- Joined tree, fresh own database, one worker: billing, billing-stage, signup, two alert files of the staff API, billing files of the platform database, stand-in: 62 files, 896 tests, 0 failed. `tsc` of server, biome on billing, `pnpm check`: ok.
- `advance-notices.test.ts` ran into its 5 s limit twice on my database once hundreds of test workspaces were in it, and passed on a fresh one: its sweep takes every workspace. Not a fault of this change.
- My first try at taking repairs out left changed code in the test cache of this tree (`node_modules/.vitest-cache`, not in git). Everything written since was deleted before the runs reported here.
- NOT run: `pnpm verify`, isolation and request-path suites after the join, browser suites, anything against Stripe itself.
- Databases `erp_rev_f` and `erp_rev_fmain` dropped; `/home/user/tui08-mainref` clean. No frozen file changed, nothing copied. Local commits only: 3512b2d54, 3a3b8d468 (join), and this report.
