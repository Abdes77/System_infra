STATUS: DONE

# TOF2S08: the API tells a company the price it holds

`billing.plans` shows a company its own price for its own plan and the price of now for the others. `billing.status` tells the billing user of a company without a subscription what the button "Pay" would sell, also where `billing.self_service` is off. `shell.module` names the price a company pays only to who may buy.

## What was built

- `procedures/billing.ts`: `payingOf` reads what the workspace pays; `priceToShow` answers the price of a plan as the next press charges it (`priceFor`), and whether it is another one than a new customer gets. `billing.plans` and `shell.module` ask both. `toPay` judges the sale as `billing.checkout` does and adds the amount to `billing.status`; it waits at most one second for the price of a plan that is still sold by its lookup key, and a line needs no request.
- `procedures/shell.ts`: the plans offered have the price of now; `current`, and the plan in force where it is offered (a trial), the held one, for the billing user only.
- `contract/billing.ts`: optional fields only: `toPay` of `billing.status`; `held` and `price.tax` of `billing.plans`.

## Done when

| Point | Where |
| --- | --- |
| A paying company after a price change: its own amount, marked; the preview, the change and the next invoice at it; O7; O8 | `test/billing/held-price.test.ts`, "billing.plans" |
| Another plan at its price of now; another currency marked | the same file |
| `toPay` equals what the payment page asks for, for one user and several, before and after a price change, without `billing.self_service` | the same file, "billing.status" |
| `toPay` absent: a member, a support session, a subscription, no price, a retired plan, too many users, Stripe silent or slow; the rest complete and in time | the same file |
| Stripe does not answer: no place shows the price of now for a held one | the same file; `test/shell/module.test.ts` |
| `shell.module` for the billing user and for another member, also on a trial | `test/shell/module.test.ts`, "the price a company holds" |

## Existing tests changed

- `own-plan.test.ts`, `self-service.test.ts` and `change-preview.test.ts`: the exact comparisons of a price have the new field `tax` (`unspecified`).
- `module.test.ts`, the price of a trial's plan: the test now names the billing user it asks as. Without one the answer is `current: null`, as the brief asks; a new case proves that.

## Deviations

- `toPay` is left out for a support session too, because `billing.checkout` sells nothing to one.
- The cases are in `held-price.test.ts` and `module.test.ts`; `procedures.test.ts` passes unchanged.
- `billing.plans` first answered without a price when Stripe was silent about a lookup key; the review changed that back: the whole answer fails then, as before this step.

## TOF2S08a: no total that is not exact

A point of the review, cured on the word of the chain session. A price by lookup key can have parts of a unit we do not keep (2990.50 HUF). `priceView` marks it `rounded`: the amount per user is told rounded up, as before, but `signup.terms` gives no total and `billing.status` no `toPay`. No amount at all, which was the first idea, would have taken such a plan off sale, because a signup whose page showed no price is refused. A price that divides the number of users has no true amount per user and is told as none. An archived or differing line beside "Pay" stays for S09: the answer does not know it without a request.

Deploy: nothing to run. No migration, no variable. The new fields are optional: an older page ignores them.

Not verified: nothing was asked of Stripe itself. The pages show none of the new fields yet (S09).

## Closing block

Verify: not run whole; typecheck, lint, check and frozen exit 0; billing, shell and the contract packages green
Browser time added: none
States: no screen changed; the page of a locked module shows members no price of the plan in force any more
Keyboard: no screen in this step
Plan changes needed: none
For the chain session: S09 reads `toPay`, `held` and `price.tax`

## TOF2S08b: a change is made at the price that was shown, or not at all

The proof that the review of TOF2S07 asked for. `billing.preview` answers `price` (per seat, currency, interval, tax), the page sends it back, and `billing.change` compares it with the price this very change is made at; another one is `amount_changed`, before Stripe is asked. It is compared and never used. The net of that review stays for an older page that sends none. The page part is two lines of `change-plan.tsx` and a case in `apps/client/test/billing-change.test.tsx`; the server part is tested in `plan-by-line.test.ts` ("the page sends back the price it was shown").
