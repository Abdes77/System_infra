STATUS: DONE

# TOF2S07: the plan follows the price line, and a purchase is compared with the stored price

A subscription on one of our price lines gets the line's plan, although its Stripe price has no lookup key. A payment counts as a signup's only when it is for the price the signup stored. From here on a second price of a plan may be put in use.

## What was built

- `billing/events.ts`: `keepSubscription` asks `planOfPrice`: the line, else the lookup key, else what was bought just now, else the plan stays. After a save that was kept of a current subscription `tenant_price_note` keeps the line for the lists of staff; its failure is logged and nothing more. `isPriceOfSignup` decides what a signup bought: the stored line and no other; without one, a line of its plan; only a price without a line as before.
- `billing/change.ts`: `runsOn` comes from `planOfPrice`; the price from `priceFor` and `chargedPrice`, so another plan's price is read afresh at the preview and at the change. The order of the refusals, the tokens and the steps of `applyPlanChange` are unchanged. `planAfter` asks the same question of the price.
- `billing/sale.ts`, `billing/plugin.ts`: comments. The library's list of plans goes by lookup key and is still used for nothing: its webhook is answered by ours and its purchase routes are neither on the allow-list nor open to any reference.

## Done when

| Point | Where |
| --- | --- |
| The plan is right at the first event, a changed one, each twice, the older one last | `test/billing/plan-by-line.test.ts` |
| O5: price, plan and seats over a new price in use, a renewal, a change of seats, a late event | the same file |
| Line and key of different plans; a line of the other mode; the database fails | the same file |
| Another plan and back; the price changes between preview and change (`amount_changed`) | the same file, "a change of plan" |
| A retired plan held through a line; a server stopped between Stripe and the save | the same file |
| The note after a purchase, a change, an event; an older event; a failed note | the same file, "the note for staff" |
| A payment at another price of the same plan and product; the right one; without a stored price | `test/billing/purchase-by-line.test.ts` |

With the plan taken from the lookup key alone five of these tests fail; without the comparison with the stored line two do. Both were tried and put back.

## Existing tests changed, no assertion among them

- `clock-model.test.ts`: its database in memory knows the two functions asked now (`plan_price_by_stripe`: no line; `tenant_price_note`: nothing).
- `seats-keep-price.test.ts`, "something else at the same moment": the price lost its lookup key after the preview, and the change was still made at it because the server kept a price for five minutes. It is read afresh now, so the key is taken away when Stripe is asked for the change. What is expected is unchanged.

## Deviations

- The cases for a retired plan and for seats at a held line are in `plan-by-line.test.ts`, not in `own-plan.test.ts` and `seats-keep-price.test.ts`: they need the same company.
- Two saves of one company at the same moment can leave the note of the first. It decides nothing, and the next event or change writes it again.

Deploy: nothing to run. No migration, no variable. Migration 4220 must be applied before this code (it asks `plan_price_by_stripe` at every event of a subscription).

Not verified: nothing was asked of Stripe itself. The shards of `packages/server`, `packages/server-admin` and `apps` are left to the shared run on GitHub.

## Closing block

Verify: not run whole; typecheck, lint, check and frozen exit 0; billing and signup green
Browser time added: none
States: no screen in this step
Keyboard: no screen in this step
Plan changes needed: none
For the chain session: the shared run on the draft pull request starts after this step
