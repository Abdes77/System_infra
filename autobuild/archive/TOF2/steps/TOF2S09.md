# TOF2S09 · `/billing` shows the price a company keeps, and the whole way in a browser

S02 to S08 are built and reviewed on this branch, and `main` with the first part of TUI26 (ending a subscription on `/billing`) is merged in. Components are named, not lines.

Depends on: TOF2S05, TOF2S08. Requirement Q42.207 (the page).

## Outcome

On `/billing` a company reads the price it keeps, and one line says so when new customers pay another one. A company without a subscription sees beside the button what it would pay. One browser test goes the whole way: a company pays, staff change the price, the company adds a user at its old price, a new customer signs up at the new one.

## How this step is worked

- After a refusal by the permission check that action is over and is reported. It is not done by another tool. Source files by Edit and Write.
- The repository is public: no secret, no address, no way past a limit.
- The stand-in only; nothing is bought.
- Long commands detached, output in `.tmp/`; servers you start are stopped. Your runs: the tests you touch, the browser file of this step, typecheck, lint, check. The reviewer never runs a whole verify. People are "they".

## Read

- `autobuild/SPEC.md` (S09); `docs/design/part-42.md` 5; `autobuild/reports/TOF2S08.md` (the answers)
- `apps/client/src/views/billing/{billing-page,billing-data,plan-cards,change-plan,confirm-change,trial}.tsx`; `subscription.tsx`, `end-state.ts`, `kept.ts` there; `apps/client/src/views/signup/offer-terms.tsx` (the signup's line about tax, `signup.taxAdded`, and its total)
- `apps/client/test/{billing-page,billing-change}.test.tsx`; `packages/i18n/locales/en.json` (`billing.*`)
- `e2e/README.md`, `e2e/plan-and-settings.spec.ts` (a plan, a price and a signup of its own, `part`), `e2e/nonpayment.spec.ts` (`invoice`), `e2e/admin/helpers.ts`, `e2e/plan-pages.ts`

## Owns

- `apps/client/src/views/billing/{billing-page,plan-cards,change-plan,trial}.tsx`; `packages/i18n/locales/en.json` (`billing.*`), then `pnpm i18n:test-language`
- `apps/client/test/billing-price.test.tsx`, `e2e/plan-prices.spec.ts` (new); in present tests only what the new text changes

## Do not change

- Contracts and server packages, the confirmation's amounts (they come from `billing.preview`), what TUI26 built for cancelling, other pages.

## Interfaces

- **Own plan with `held`:** the amount, and one line: "You keep this price. New customers pay another one." Not whether that is more or less, and no other amount.
- **Another plan:** its price of now, as today. For a company with a held price, choosing another plan says before the confirmation that the price kept so far ends with it.
- **Without a subscription** (`toPay`): beside "Pay" the price per user, the number of users, the total, and the line about tax. Not `inclusive`: "Tax is added where it applies. The payment page shows the final amount." No tax and no rate is named. The signup has that sentence in the catalogue (`signup.taxAdded`, same namespace): the same key is used, and for the seller `signup.seller`. When the person changes the number of users, the total follows by `unitAmount`; the server decides at the payment page.
- `toPay` missing: the page is as today, with the button. No "0", no empty line.
- The seller is shown where `toPay.seller` is given, from the answer, never from a text.
- Amounts by `formatMoney` with the currency's own decimals; plural forms from the catalogue.
- Report line: `NOT FROM BLOCKS: /billing: it exists as a hand-coded page because it must work in a closed workspace; this step adds lines to it, no page.`

**The browser test**, with a plan of its own (public only while the test runs, sorted last, never `standard`), with `billing.self_service`:
1. staff make a price and put it in use (the plan has none by lookup key, so nothing is to be taken over), through the staff API with a staff sign-in (the staff page has its own file, S05)
2. a company signs up and pays it at the stand-in
3. staff make a second, dearer one and put it in use; the question's number of companies is 1
4. the company opens `/billing`, reads that it keeps its price, adds a user; the confirmation, the charge and the subscription at the stand-in have the old amount
5. a new visitor signs up, is shown and pays the new amount
6. at the end the plan is retired and not public

It asserts the amounts at the stand-in as well as on the page, waits for content and never for a time, and is scanned at 360 px, right to left and by keyboard at the changed parts only.

## Notes of the steps before (they correct the text above where it says otherwise)

- The answers are in `packages/api-contract/src/contract/billing.ts`: `billing.status.toPay` and, in `billing.plans`, `held` and `price.tax` of a plan. Read their comments.
- "Add payment" sends `toPay.seats` where the person changes nothing: the plan can have a smallest number above the number of users. Today the field starts at the number of users.
- While a payment is awaited (after the way back from the payment page, "Check again") no amount is shown.
- `price: null` of the company's own plan can also mean that it cannot be read now. Do not say "no price" for it.
- `toPay` is missing where the amount cannot be said exactly, and then no total is shown anywhere. Never work out a total from a price that is marked rounded.
- `inclusive`: say nothing about tax being added; the page may say that the payment page shows the final amount.
- A line that Stripe no longer has as we have it is still told in `toPay`; the payment page then answers `no_price`. The page says that in words that exist (`problems.ts`).
- `change-plan.tsx` sends the `price` of the preview back with the change. That stays, with its test: without it a change could run at a price nobody saw.
- A company that ended its subscription (TUI26: `endedOf`, `cancelledOf`, `endableOf`) can have a `toPay` too. Look at each of these states once: the amount stands beside the button that pays, never beside one that ends.
- The staff API: `plans.priceMake` (with an id of `newId()`), then `plans.priceUse` with `expectedVersion` = `pricesVersion` from `plans.prices`; the number of companies on a line is `tenantCount`. `e2e/admin/plan-prices.spec.ts` uses them through the page.
- The stand-in keeps its prices for all browser files of one run: use a plan key and amounts of your own, and count nothing that others can change.

## Done when

- `billing-price.test.tsx`: held and not held, another plan from a held price, `toPay` with one and several users, each tax value, a currency without decimals, `toPay` missing, a member who is not the billing user
- `e2e/plan-prices.spec.ts` passes twice in a row and alone, and takes at most 30 s; the report has `Browser time: <seconds> s`
- it goes red when the change of seats takes the price of now, and when the signup does (say in the report how you saw both)
- the present billing files pass: `e2e/plan-and-settings.spec.ts`, `e2e/nonpayment.spec.ts`
- nothing scrolls sideways at 360 px (`plan-pages.ts` measures at 390: set 360 yourself); focus and reading order are right in both directions
- every text is in the catalogue and stays plain; only logical directions and design tokens (`pnpm check`)
- the report `autobuild/reports/TOF2S09.md` holds `NOT FROM BLOCKS: `, `Browser time: `, `Floor: ` (number of browser tests added), `Deploy:`, `Not verified:` and `## Closing block`
- every short command of this step in the plan exits 0

## For the reviewer

You did not see the work. Read the page as a customer: do they know what they pay, for how many users, and what the button does? Is an amount on the page ever one the server did not give, apart from the total? Does the browser test prove the rule at the stand-in, or only the text? Is it steady: no fixed pause, nothing left of a test before? Repair with a test.

## Out of scope

- Offers and "go on with" (TOF1), telling customers of a new price by mail (TOF3), a choice between month and year.
