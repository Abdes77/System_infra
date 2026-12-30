# Review: last independent reading of the joined payment and sign-up code (126fe8960)

**Verdict: SHIP**, with the repair below (in the working tree, not committed), after the full verify, and after check 9.TUI08-1 (10)
in Stripe's test mode (`payment_link` empty on our own page), which needs a key and was not run. No frozen file changed, nothing copied.

## Found and repaired

1. **SHOULD. A workspace paid for a plan and stayed on its old one, and nobody was told.** The plan follows the lookup key of the price. When
   Stripe gave that key to a newer price between the making of the page and the payment (up to 70 minutes), the paid price
   had no key and "leaves the plan as it is". The same in `billing.change`, which keeps a price for five minutes. A signup was never
   concerned (it has its own plan), nor a workspace that buys the plan it is on. Now the session of `billing.checkout` says plan and
   price in its metadata, and `keepSubscription` follows that while the subscription has this very price without a key (`events.ts`,
   `checkout.ts`, `change.ts`). A repeated event after a later change of plan undoes nothing.
2. **SMALL. `billing.checkout` sold the price of before for up to five minutes** after a new one; an archived one Stripe should refuse
   (not tried). It asks for the price of now, as a signup does.
3. **RUNBOOK, release order.** The check of `payment_link` was not in it: added before step 1. "On this day change no price" was too short: a page
   of the old code can be paid for 24 hours, so it says until a day after step 4, and what else goes wrong (repair 1 does not help such a page).

Tests: three new cases in `plan-follows.test.ts`, all red without the repair; the comparison with the price taken out alone: red as well. Two tests
that compare the whole metadata of a session now expect the two new fields, still as an exact comparison.

## Answers

1. **The seam** (run against the stand-in, in a file since removed). A paid while B replaces it, because of a new price, with and without a trial with
   card: no B is made, "being processed", then one workspace, one subscription, no alert. A replaced by B: A cannot be paid; B is good also after yet another
   price. Two tabs, also at the same moment: one page. Own private plan, paid at the moment of its replacement after a new price: kept, right plan.
2. **Debts.** Run: with a key that finds neither subscription nor customer the event answers 500 and the clock runs on. A customer marked as deleted:
   the clock runs on when nothing else is current. Stripe silent at an end: 500, and delivered again it settles. Read: a 404 for the
   subscription alone, while the same key finds its customer, counts as gone; were Stripe wrong for a while, that debt stops counting until the
   next failed payment, and if an event of that very subscription comes then, its row is ended for good (outcome `missing`, RUNBOOK).
   **A workspace staff shut:** the shut date belongs to the debt. The end of the unpaid one of two opens it when the other is paid, and
   clears the date, as a payment does. With no other current subscription it stays shut. A closed workspace (`tenants.status`) is not touched.
3. **`clientAddressHash`** has two users: tries with a code (60 a minute, in memory) and trials without card (three in 24 hours, stored). IPv4 on Vercel
   alone: the same hash, nothing changes. IPv6: a new hash, so on the day of the release such an address can get at most three more; after 24 hours
   the old rows count for nothing anyway. An attacker with a /48 has 65,536 countable addresses: left are 20 tries a minute per user, one trial per mail
   address, and codes of at least 8 characters (one stored before may be shorter: end those). An office behind one address shares 60 tries a minute and three trials a day; the fourth gets the payment page.
4. **Migrations.** Fresh: all applied. On a database made with the migrations of `origin/main` (fe0b917db, which has ten files this branch has not) and
   filled by the billing tests of main's code (cc4631227; 38 workspaces, 18 subscriptions), with strings and past dates planted: 5980 to 5988 applied in order, a
   second run applied none; workspaces, subscriptions, signups and events unchanged; 4 strings repaired; dates cleared except those of the running
   debt. Main's code then ran on that database: 26 files, 292 tests, 0 failed. Their 21 functions for the client role are exactly those in
   `client-role.extras.json`; all have `pg_temp` last, none is open to PUBLIC; the isolation tests, which need an entry for each, pass.
5. **RUNBOOK:** true and in the right order, with repair 3.

## Not repaired (list)

- A debt of a one-off invoice is forgotten when another subscription of the workspace ends, and was before at each ordinary renewal: only the
  subscriptions are asked. Seen in a run. Rare, in the customer's favour; the invoice stays open at Stripe.
- One of two subscriptions goes from `past_due` to `unpaid` after the customer paid his own: that is no occasion to ask, so he waits until it is
  cancelled (seen in a run) or until his next payment. RUNBOOK says how to help him.
- `billing.preview` and `billing.change` still use a price up to five minutes old: if it was archived, the change fails for that time.
- A workspace page of the old code, paid after a price change, keeps the old plan (repair 3 says to change no price).

## Run

- Own database `erp_rev_last`, one worker, dropped (also `erp_rev_last_m`): billing, signup, isolation, request-path, db platform, trials, fleet, stripe-mock:
  159 files, 4769 tests, 0 failed; then billing-stage and plan-follows: 8 files, 145 tests, 0 failed. After that only the test file
  `plan-follows.test.ts` changed (8 passed).
- `tsc` of server, db and server-admin; biome on the billing folders; `pnpm check`: ok.
- NOT run: `pnpm verify`, e2e and a11y, anything against Stripe itself, the ten newer migrations of main together with this branch's code.
