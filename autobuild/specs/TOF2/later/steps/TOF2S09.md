# TOF2S09 · `/billing` shows the price a company keeps, and the whole way in a browser

**Waits for `main`:** the first part of TUI26, which rebuilds parts of `/billing`. The chain session merges `main` first. If the page has no way to cancel, write `STATUS: BLOCKED` and stop. Components are named, not lines.

S02 to S05 are built on this branch. **This brief is checked again against the merged code before the plan starts.**

Depends on: TOF2S05, TOF2S08. Requirement Q42.207 (the page).

## Outcome

On `/billing` a company reads the price it keeps, and one line says so when new customers pay another one. A company without a subscription sees beside the button what it would pay. One browser test goes the whole way: a company pays, staff change the price, the company adds a user at its old price, a new customer signs up at the new one.

## How this step is worked

- After a refusal by the permission check that action is over and is reported. It is not done by another tool. Source files by Edit and Write.
- The repository is public: no secret, no address, no way past a limit.
- The stand-in only; nothing is bought.
- Long commands detached, output in `.tmp/`; servers you start are stopped. Your runs: the tests you touch, the browser file of this step, typecheck, lint, check. The reviewer never runs a whole verify. People are "they".
- A second plan builds S02 to S05, a third one S06 to S10; the pull request holds them as a whole.

## Read

- `autobuild/SPEC.md` (S09); `docs/design/part-42.md` 5; the closing block of S08
- `apps/client/src/views/billing/{billing-page,billing-data,plan-cards,change-plan,confirm-change,trial}.tsx`; the signup's line about tax (TOF1S02, `offer-terms.tsx`), if it is in `main`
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
- **Without a subscription** (`toPay`): beside "Pay" the price per user, the number of users, the total, and the line about tax. Not `inclusive`: "Tax is added where it applies. The payment page shows the final amount." No tax and no rate is named. If the signup has that sentence in the catalogue, the same key is used. When the person changes the number of users, the total follows by `unitAmount`; the server decides at the payment page.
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

## Done when

- `billing-price.test.tsx`: held and not held, another plan from a held price, `toPay` with one and several users, each tax value, a currency without decimals, `toPay` missing, a member who is not the billing user
- `e2e/plan-prices.spec.ts` passes twice in a row and alone, and takes at most 30 s; the report has `Browser time: <seconds> s`
- it goes red when the change of seats takes the price of now, and when the signup does (say in the report how you saw both)
- the present billing files pass: `e2e/plan-and-settings.spec.ts`, `e2e/nonpayment.spec.ts`, and those TUI26 added for `/billing`
- nothing scrolls sideways at 360 px (`plan-pages.ts` measures at 390: set 360 yourself); focus and reading order are right in both directions
- every text is in the catalogue and stays plain; only logical directions and design tokens (`pnpm check`)
- the report `autobuild/reports/TOF2S09.md` holds `NOT FROM BLOCKS: `, `Browser time: `, `Floor: ` (number of browser tests added), `Deploy:`, `Not verified:` and `## Closing block`
- every short command of this step in the plan exits 0

## For the reviewer

You did not see the work. Read the page as a customer: do they know what they pay, for how many users, and what the button does? Is an amount on the page ever one the server did not give, apart from the total? Does the browser test prove the rule at the stand-in, or only the text? Is it steady: no fixed pause, nothing left of a test before? Repair with a test.

## Out of scope

- Offers and "go on with" (TOF1), telling customers of a new price by mail (TOF3), a choice between month and year.
