# TOF2S07 · The plan follows the price line, and a purchase is compared with the stored price

**Waits for `main`:** the first part of TUI26, which changes `billing/events.ts` and `billing/index.ts`. The chain session merges `main` first. If migration `5995` is not there, write `STATUS: BLOCKED` and stop. Functions are named here, not lines, because the files move.

S02 to S05 are built on this branch. **This brief is checked again against the merged code before the plan starts.**

Depends on: TOF2S03a. Requirements Q42.208, Q42.209; O5 of `docs/design/part-43.md` 10.2.

## Outcome

A subscription on one of our price lines gets the line's plan, although its Stripe price has no lookup key: at the first event, at a repeated one and at a late one. A signup's payment counts as that signup's only when it is for the price the signup stored. From here on a second price may be put in use.

## How this step is worked

- Where a command is refused you stop, and the report says which. The same result is not sought by other means. Source files by Edit and Write.
- Public repository: no secret, no address, nothing about passing a limit.
- The stand-in is the only service. Nothing is bought.
- Long commands detached, output in `.tmp/`. Your runs: `pnpm test packages/server/test/billing/ packages/server/test/signup/`, typecheck, lint, check. The reviewer never runs a whole verify. People are "they".
- A second plan builds S02 to S05, a third one S06 to S10; the pull request holds them as a whole. After this step the chain session starts one GitHub run on the draft pull request; the closing block says so.

## Read

- `autobuild/SPEC.md` (Q42.208, 209); `docs/design/part-42.md` 3.3, 7; closing blocks of S01 (its "known remainder"), S02, S03a and of TUI26's steps on `events.ts`
- `packages/server/src/billing/events.ts` (head comment, `keepSubscription`, `isPriceOf`, `strangePurchase`, `applySignupCheckout`, `attachTenantCheckout`, `subscriptionChanged`, `firstRow`), `change.ts` (`checkPlanChange`, `keep`), `sale.ts` (`openOwnPlan`), `plugin.ts` (`pluginPlans`), `prices.ts`
- `packages/server/test/billing/{plan-follows,plan-keys,signup-purchase,own-plan,seats-keep-price,change-race}.test.ts`, `price-lines.ts`

## Owns

- `packages/server/src/billing/events.ts` and `change.ts`; `sale.ts` and `plugin.ts` for comments that would be wrong otherwise
- `packages/server/test/billing/{plan-by-line,purchase-by-line}.test.ts` (new); a case each in `own-plan.test.ts` and `seats-keep-price.test.ts`
- one line at the end of `docs/DECISIONS.md`

## Do not change

- The order of steps, tokens and idempotency of events and of `applyPlanChange`; `checkout.ts`, `sale-price.ts`, `procedures/**`, contracts, migrations, `tools/stripe-mock/**`, everything TUI26 added.

## Interfaces

- `planOfPrice` of `prices.ts` (S03a) says which plan a Stripe price is of. An error of the database makes the event come again; it is never taken for "no line".
- **`keepSubscription`:** the plan is the line's, else the lookup key, else what was bought just now, else as it is. The line leads also when the price still has a lookup key (a price that was taken over).
- **After a save that was kept (`saved`) of a current subscription:** `tenant_price_note` with the line's id, or null without a line. It is a copy for staff: if it fails, that is logged and the event is not failed. An older event that is not applied writes no note.
- **`strangePurchase`:** a signup with a stored price: right only when the session's price is that line's Stripe price. Without a stored price: a line of this mode decides, right when its `planKey` is the signup's; only a price without a line is judged by `isPriceOf`, as today. `isPriceOf` alone would compare the product and could take another plan's price for this one's, or refuse a right one. The first check stays: a session the signup itself stored is the signup's. Something else: `billing_unmatched_open`, as today; no workspace is made and nothing is cancelled.
- **`checkPlanChange`:** `runsOn` is `planOfPrice(...)` of the item's price, which matters for a retired plan. The price is `priceFor({ tenantId, planKey, subscribed: current.item.price })`, then `chargedPrice`. For the own plan that is S01's rule in another place: the same shortcut, the same errors, `price` still left out of the request. For another plan it is that plan's price in use, asked afresh at the preview and at the change, so both see the same. `no_price`, the refusal of another currency and `metered_interval` stay, in the same order.
- **`plugin.ts`:** the library's list of plans works by lookup key, but its own event handler is replaced by ours and its purchase routes refuse everybody. Check that this still holds; then only the comment says why the list is not used. If it does not hold, repair it and say so.
- **S01's remainder:** a server that stops between Stripe and the save of a change of plan is put right by the next event, because the line names the plan. A test shows it; the line in `docs/DECISIONS.md` closes it.

## Done when

- `plan-by-line.test.ts`: for a price without lookup key the plan is right after `created`, after `updated`, each delivered twice, and with the older event last (Q42.208)
- a company that pays keeps price, plan and seats when another price comes into use, over a renewal, a change of seats and a late event (a title names O5)
- a line and a lookup key that name different plans: the line wins; a line of the other mode: ignored; the database fails: the event is delivered again and then right
- `purchase-by-line.test.ts`: a payment at another price of the same plan and product is not taken for the signup's: an unmatched payment for staff, no workspace; the right one makes the workspace; a signup without a stored price: a line of its plan is right, a line of another plan is not, without a line as today (Q42.209)
- changing to another plan and back: that plan's price in use each time, preview and charge alike, also when the price changes between the two
- a retired plan held through a line can still change its seats; a server stopped between Stripe and the save is put right by the next event
- the note is right after a purchase, a change and an event; an old event and a failed note change nothing else
- `docs/DECISIONS.md` has a line `- TOF2S07: ...`; the report `autobuild/reports/TOF2S07.md` holds `Deploy:`, `Not verified:` and `## Closing block`
- every short command of this step in the plan exits 0

## For the reviewer

This is money and rights. You did not see the work. Can a company get a plan's features at another plan's price, by any order of events, lines and lookup keys? Can somebody who paid be left without a workspace, or with an alert, although all was right? Is every present guard of `events.ts`, and every one TUI26 added, still in force? What if the same Stripe price is on a line of a plan that was retired? Is one charge still one? Repair with a test.

## Out of scope

- What the customer sees (S08, S09). A purchase at a price an offer or a test gave (TOF3, TAB5).
