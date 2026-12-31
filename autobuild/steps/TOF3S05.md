# TOF3S05 · An offer's price on staff's page, and the whole way in a browser

Depends on: TOF3S02, TOF3S04. Requirement Q42.303.

**Touches:** shows money, moves none. Sign-in, permissions, tenant isolation: no.

## Outcome

Staff choose for an offer "The plan's price" or one of the plan's prices, read what a visitor will be shown before they save, and see on the plan's page which prices an offer uses. A browser proves that a visitor by the offer's link pays that price and a visitor without it the plan's.

## How this step is worked

- What the permission check refuses stays refused: stop that action, name it in the report, do not reach the same change another way. Source files by Edit and Write, never by a script that writes their text.
- The repository is public: no secret, no person's address, no account of how a limit could be passed, in code, tests, reports or commit messages. People are "they".
- Stripe is the stand-in only (`tools/stripe-mock`). Nothing is bought, no key is asked for, no lookup key is moved, nothing goes online.
- **Tests first:** write them, see them fail for the right reason, then build. The report has a line `Red first: <file>: <what failed>`.
- Long runs detached, output in `.tmp/`. Your runs: the new tests, `pnpm test apps/admin/`, the two browser files, typecheck, lint, check. The gate runs the tests of the touched packages.
- The whole `pnpm verify` is not run in this step, neither by you nor by the reviewer; it is due at the next third step.
- `autobuild/SPEC.md`, this brief and the code disagree about a name: the code of `main` is right. They disagree about a rule: `STATUS: BLOCKED` with the case.

## Read

- `autobuild/SPEC.md`: Q42.303; the closing block of `autobuild/reports/TOF3S04.md`
- `apps/admin/src/routes/trials/{offer-form,page,queries}.tsx`; `apps/admin/src/routes/plans/{prices,queries}.tsx` (TOF2S05)
- `apps/client/src/views/signup/offer-terms.tsx` (it shows the server's answer and needs no change); `signup.tsx`, `done.tsx`
- `apps/admin/test/{trials,plan-prices}.test.tsx`; `e2e/plan-prices.spec.ts` (TOF2S09) and `e2e/signup-trial.spec.ts` (TOF1S04) as models

## Owns

- `apps/admin/src/routes/trials/{offer-form,page,queries}.tsx`; `apps/admin/src/routes/plans/prices.tsx`, one line
- `packages/server-admin/src/procedures/plan-prices.ts` and its contract, only the count of offers per line; its test
- `apps/client/src/views/signup/{signup,done,asked}.*`, only the way on after a refused trial; `apps/client/test/signup-without-offer.test.tsx` (new)
- `packages/i18n/locales/*`; `apps/admin/test/offer-price.test.tsx` (new); `e2e/offer-price.spec.ts` (new)

## Do not change

- Everything else of the signup pages, every other procedure, the order of the form's other fields.

## Interfaces

- **Made of** `Field`, `ChoiceRow`, `Badge`, `FormDrawer`, `formatMoney`. `NOT FROM BLOCKS: /trials, /plans: staff pages that exist as hand-coded pages; this step adds a field and a line.`
- **The field "Price"**, after the plan: "The plan's price in use", then the finished lines of the plan in the present mode, each with amount, currency, interval, tax and "in use", "not in use" or "stopped". Read by `plans.prices` when the drawer opens. The plan changes: the choice goes back to the first and says so. No line, or no key at Stripe: the field says why there is no choice. A price is made on the plan's page; a link leads there.
- Under the field one sentence with the amount: what whoever comes by this offer pays, and that who is on an earlier version keeps theirs.
- A refusal of the server stands at the field in words, `take_over_first` with a link to the plan's prices.
- **`plans.prices`** gets `offers: number` per line: families whose offered version names it. The plan's page shows it beside the companies, and the question before "Stop" says that so many offers go on selling it.
- **After a refused trial of an offer with a price** (S04) the signup says that the offer cannot be had and shows the terms without it: it asks `signup.terms` and `signup.start` with `withoutOffer`. The choice stands in the address, so a reload keeps it.
- **The browser test**, on a plan of its own, never `standard`: staff make two prices, use the first, make an offer with the second as a draft, publish it; a visitor by the link is shown and pays the second, a visitor without it the first; the amounts are compared on the page and at the stand-in. The plan is retired and not public at the end.

## Done when

- `offer-price.test.tsx`: each state of the field, the change of plan, saving with, without and back to none, each refusal, a reader without `plans.write`, an ended offer (reads only)
- `signup-without-offer.test.tsx`: refused, the plan's terms are shown, the start sends `withoutOffer` and what was seen; a reload; a plan that is not public: said, and no way on
- the plan's page: the number of offers, none, and in the question
- 360 px, right to left, keyboard: the choice is reachable and named
- the browser test passes; the report has `Browser time: <seconds> s`, at most 20 s, and `Floor: <number of tests added>`
- no amount, currency, seller or offer's name is a constant in the code (a search, its command in the report)
- the report `autobuild/reports/TOF3S05.md` holds `Red first:`, `NOT FROM BLOCKS:`, `Browser time:`, `Floor:`, `Deploy:`, `Not verified:` and `## Closing block`
- every short command of this step in the plan exits 0

## For the reviewer

You did not see the work. Can staff save an offer believing it has one price while it has another: after a change of plan, a late answer, a stale version? Does the browser test go red when the server charges the plan's price? Is the amount shown with the currency's own decimals?

## Out of scope

- Making prices, a choice of the interval for the visitor, a price for one company.
