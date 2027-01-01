# TOF2S05 · The section "Prices" on a plan's page

Depends on: TOF2S04. Requirement Q42.212 (the page).

## Outcome

On `/plans/<key>` staff see the plan's prices, and with `plans.write` make one, finish one that was cut short, take over today's, put one in use and stop one. The alert about a price that differs has its words in the staff app. Before a change of price they read the old amount, the new one and how many companies keep theirs.

## How this step is worked

- If a command is refused, that action ends there and goes into the report; no other command for the same end. Text of source files only by Edit and Write.
- Public repository: no secret, no address, nothing about passing a limit.
- The stand-in only; nothing is bought.
- Long commands detached, output in `.tmp/`; every server you start is stopped. Your runs: the tests you touch, the browser file of this step, typecheck, lint, check. The reviewer never runs a whole verify. People are "they", in the page's texts too.
- **This step closes the second plan (S02 to S05).** S06 to S10 have a plan of their own, checked again against `main` first, and one pull request holds them all. After the review of this step the chain session starts a GitHub run on the draft pull request: verify and the browser suite on that head. The closing block says so and names what S06 to S10 find ready. No second price is put in use before S07 outside tests.

## Read

- `autobuild/SPEC.md` (Q42.212); `docs/design/part-42.md` 5; the closing block of S04; `plans.prices` in `packages/api-contract-admin/src/contract.ts`
- `apps/admin/src/routes/plans/{page,plan-form,plan-limits,queries,live-question}.tsx|ts` (`PlanContent`, `planScope`, `storePlan`)
- `apps/admin/src/views/page-parts.tsx` (`TableBox`, `FormDrawer`, `Field`, `ChoiceRow`, `ConfirmDialog`, `EmptyBox`, `issueKeys`, `conflictReason`, `useMay`), `views/same-staff.ts`
- `apps/admin/test/plans.test.tsx`; `apps/admin/src/views/care/billing-alert.tsx`, `routes/alerts/alerts-view.tsx` (how `billing_unmatched` is said); `e2e/README.md`, `e2e/admin/plans-billing.spec.ts`, `e2e/plan-pages.ts`

## Owns

- `apps/admin/src/routes/plans/prices.tsx` (new); its place in `page.tsx`; its queries in `queries.ts`
- the words of the alert `billing_price_differs` in the two files above, their cases in `apps/admin/test/{alerts,billing-alert}.test.tsx`: reason, plan, a link to `/plans/<key>`
- `packages/i18n/locales/en.json` (`plansPage.*` and the alert's words), then `pnpm i18n:test-language`
- `apps/admin/test/plan-prices.test.tsx`, `e2e/admin/plan-prices.spec.ts` (new); in `plans.test.tsx` only what states the old note

## Do not change

- Contracts, server packages, `page-parts.tsx`, other pages, other catalogue texts. No new component where a listed one does it.

## Interfaces

- **The list** (`TableBox`, `Table`, `Badge`): amount per user (`formatMoney`), interval, tax ("tax is added" or "tax is included"), seller, state, in use since, companies, Stripe's check in words. `unnoted` above 0: "and N more companies on this plan whose price is noted at their next payment".
- **Mode:** the lines of the present mode under a heading that says "Test mode" or "Live"; the others under their own heading, read only. No key set: a sentence instead of the buttons.
- **Today's price:** while no line was ever in use, the page says at what price the plan is sold and offers "Take over this price". With `unspecified` tax it says that this has to be set at Stripe first, and nothing else.
- **Make** (`FormDrawer`): amount, currency, month or year, tax. The amount is typed as people write it and turned into minor units by `@erp/money`; what is not exact in that currency is refused at the field. The drawer keeps one id from opening to closing.
- **Making is not using.** After making: "Made. Nobody sees it until it is put in use." While today's price still holds: "The plan is still sold at today's price."
- **Use** (`ConfirmDialog`): old amount, new amount, "N companies keep their price", who gets the new one: new customers and companies that change to this plan. `take_over_first`: "Take over today's price first, so that whoever has it keeps it." **Stop:** "This plan can then not be bought. Companies that have it keep it."
- **Finish** for a line in state `making`: the same request again, with the line's own values and id.
- `stale`: the list is read again and the question is asked anew, never sent again by itself. Two presses send one request.
- Without `plans.write` there are no buttons, the list stays.
- `plansPage.priceNote` ("Prices are not shown here ...") is no longer true: replace it with a sentence that is.
- Report line: `NOT FROM BLOCKS: /plans/<key>: the staff pages are hand-coded pages over all companies; this step adds a section made of their existing parts.`

## Notes of the steps before (they correct the text above where it says otherwise)


- A line has `tenantCount` where the brief says companies (a protected check refuses the other word in
  platform code). `unnoted` is said beside it, also in the question before "Use". A trial without a stored
  price is in no number.
- `today: null` has a reason in `todayProblem`: `not_answered` (Stripe did not say) or `not_readable` (there is
  a price, and it cannot be said). Neither is "no price". Both need words.
- "No line was ever in use" is: no line of the present mode has `usedFrom`.
- The old amount in the question is that of the line `in_use` with the same seller, mode, currency and interval.
- Words for every refusal: `stale`, `take_over_first`, `price_differs`, `not_answered`, `stripe_refused`,
  `not_ready`, `other_mode`, `payments_not_set_up`, `price_exists`, `seen_differs`, `taken_over`, `no_price`,
  `tax_unspecified`, `currency_not_supported`.
- "Finish" sends the line's own id and values; any version is right for it.
- A plan whose price by lookup key is 0 can neither be taken over nor get another price in use before that
  price is archived at Stripe. The page should say so.
- A line Stripe refuses for good stays in `making`; no line can be removed.
- The mail of `billing_price_differs` leads to `/plans/<key>`.
- S06 to S08 are on this branch too. `today` is rounded up for a price with parts of our smallest unit (2990.50 HUF);
  such a price cannot be taken over (`price_differs`), and one that divides the number of users is `not_readable`.

## Done when

- `plan-prices.test.tsx` covers: empty, today's price, drafts while the plan is still sold at today's price, each state, both modes, no key, each check in words, `support` without buttons
- it covers the question before use with both amounts and the number, `stale`, a refused use, a double press, finishing, and an amount with too many decimals in a currency with none, two and three
- `e2e/admin/plan-prices.spec.ts`: on a plan of its own (not public, sorted last), staff take over, make, use and stop a price; once by keyboard alone; nothing scrolls sideways at 360 px (`plan-pages.ts` measures at 390: set 360 yourself); scanned in both directions and themes as `scanEverywhere` does
- that file takes at most 10 s; the report has the line `Browser time: <seconds> s`
- every text is in the catalogue, only logical directions and design tokens are used (`pnpm check`)
- the present plan pages' browser files pass unchanged: `e2e/admin/plans.spec.ts`, `e2e/admin/plans-billing.spec.ts`
- the report `autobuild/reports/TOF2S05.md` holds `NOT FROM BLOCKS: `, `Browser time: `, `Deploy:`, `Not verified:` and `## Closing block`
- every short command of this step in the plan exits 0

## For the reviewer

You did not see the work. Read the page as somebody who has never sold anything: is it clear what customers pay now, what changes when, and for whom not? Can a wrong currency, a missing zero or the wrong mode pass unnoticed? Is what the question says what the request sends? Keyboard, focus after a dialog, 360 px, right to left. Would the browser file go red without the section? Repair with a test.

## Out of scope

- The customer's page (S09), a price for one company or an offer (TOF3), a choice of the seller.
