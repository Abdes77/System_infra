# TUI08: the changes made after the steps' own reviews (joined tree, 24 December 2026)

Commits read in full: d08f66e22, d18e0c1bb, 350747548, 6e44722a3, 1c8337837, 321d75438, 7d4011930.

## Found and repaired

1. MEDIUM, a second purchase while the first is on its way (`packages/server/src/billing/open-checkout.ts`).
   Ended subscription, customer known, paid again by bank debit: `customer.subscription.updated` writes
   a row `incomplete`, and `billing.checkout` took any row for a purchase that is over and sold a second
   subscription. The net would cancel one afterwards, with a refund by hand. Now: `payment_processing`.
   Test in `checkout-once.test.ts`, red without the repair.
2. MEDIUM, "Confirm" of a plan change (`change-plan.tsx`) asked who is signed in beside the plans: with a
   slow answer about the plans, a user who signed in meanwhile was not seen and the change was sent.
   Now asked last; the status is read again too, so the payment part goes at once. Test red without it.
3. MEDIUM, `routes/credits/month.tsx` of the staff app: computing and applying credits is one call per
   page and went on as whoever was signed in. It now stops like the upgrades. Test red without it.
4. LOW, `signup.asked` after a session that ran out: closed. `forgetSession` drops it (refused session
   and every sign-in). It held no secret and was sent only by a press of the button. Test red without it.
5. LOW, sign-out in a browser that blocks storage: the new `removeItem` threw, so `signed-out` was not
   told and the device was not wiped. Guarded. Test red without it.
6. LOW, `/billing` said "The subscription of this workspace has ended." also for `unpaid`, `paused`,
   `incomplete` and a customer who never had one. Now "This workspace has no active subscription."
7. LOW, `exports.test.ts`: the new entry stood under the reason of `restore.ts`; order repaired. Both
   reasons are true (`storedMap` only reads and logs; the command is not exported from the entry).

## The states of a subscription

| At Stripe | `subscribed` | The page | A second purchase |
|---|---|---|---|
| active, trialing, past_due | true | payment page, no "Add payment" | refused, `has_subscription` |
| incomplete | false | "no active subscription" or the trial | refused since repair 1 when bought here |
| unpaid, paused | false | overdue or locked sentence, else "no active subscription"; both buttons | sold; the old one, paid later, is cancelled with a trace for staff |
| canceled, incomplete_expired, none | false | "Add payment" | sold, right |
| invoice subscription made by staff | true once its row is there | as active | refused |
| free by staff's choice, or billed outside Stripe | false | "no paid subscription yet", "Add payment" | sold: see open 1 |

## Checked, no change

- `plan.tsx`, `preset.tsx`: "Saved" only when the chosen value is in force; any other value is still stale.
- `formatMoney`: 176 currencies in 5 languages, Node and the installed Chromium: only RSD changes.
- `page-data-chunks`: every expectation kept, one case per page. Billing policies: both halves cover the
  whole way. `tabbable`: same set as before; nested locked fieldsets are covered by the outer one. A
  legend's own controls in a locked fieldset are left out, as before; no staff page has one. `option` was
  never in the list.

## Open, not changed

1. The page cannot tell a workspace that is free or invoiced outside Stripe from one that never paid: it
   offers "Add payment" as the main action. Older than these commits.
2. `unpaid` with a payment page open in one tab and the old invoice paid in another: both are paid; the
   net cancels one, the refund is by hand (`docs/HUMAN_TODO.md` 1.TUI08-1).
3. In the client app only `/billing` has `networkMode: 'always'`. The settings pages of other tracks
   (members, groups, domains, email, connections) still hold a save without a connection and send it later,
   also as another user who signed in in another tab. One default in `apps/client/src/api.ts` would end it;
   `email/suppressions.tsx` seems to have no error text for it.
4. Between the check of the user and the sending lies one round trip. For a plan change the server's
   guard (billing user only) covers it; in the staff app a call in that moment counts for the new one.
5. A tab back from payment in which another tab signed somebody else in still shows the kept signup
   values; they are sent only by pressing the button.
6. `formatMinor` (staff credits) and `packages/print/src/format.ts` still take the digits from `Intl`. In
   Chromium the credits page would show RSD a hundred times too high; print runs in Node, which agrees.

## Run and only read

- RUN: `packages/server/test/billing` (498) and `exports.test.ts` on a database of its own, dropped since;
  all component tests of `apps/client`, `apps/admin` and `packages/i18n` (1520); typecheck, lint, check.
- RUN in Chromium with a faked API: two users in two tabs, confirmed offline, and signed in during a slow
  answer: no change sent. `/billing` without a subscription at 1440 and 390 px, English and ar-XB.
- RUN on the real server: member, support session and a replaced billing user get 403 on `billing.change`.
- NOT RUN: `pnpm verify`, `pnpm test:e2e`, `pnpm test:a11y`; left to the one full run of the joined tree.
- READ only: the two staff "blames nobody" changes beyond their tests, the RUNBOOK part of 5984.
