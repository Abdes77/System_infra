# TOF3S08 · The price of one company: staff's page and a line on /billing

Depends on: TOF3S07. Requirement Q42.304; design section 5.

**Touches:** shows money, moves none by itself. Permissions: the button follows `billing.override` and `plans.write`, both of which exist (`give` needs both since S06). Sign-in, tenant isolation: no.

## Outcome

On a customer's billing tab staff read which price the company holds and why, and give another one with a reason, knowing from when it counts. The company's billing user reads on `/billing` what they will pay and from when.

## How this step is worked

- What the permission check refuses stays refused: stop that action, name it in the report, do not reach the same change another way. Source files by Edit and Write, never by a script that writes their text.
- The repository is public: no secret, no person's address, no account of how a limit could be passed, in code, tests, reports or commit messages. People are "they".
- Stripe is the stand-in only (`tools/stripe-mock`). Nothing is bought, no key is asked for, no lookup key is moved, nothing goes online.
- **Tests first:** write them, see them fail for the right reason, then build. The report has a line `Red first: <file>: <what failed>`.
- Long runs detached, output in `.tmp/`. Your runs: the new tests, `pnpm test apps/admin/ apps/client/`, `pnpm test packages/server/test/billing/`, typecheck, lint, check. The gate runs the tests of the touched packages.
- The whole `pnpm verify` is not run in this step, neither by you nor by the reviewer; it is due at the next third step.
- `autobuild/SPEC.md`, this brief and the code disagree about a name: the code of `main` is right. They disagree about a rule: `STATUS: BLOCKED` with the case.

## Read

- `autobuild/SPEC.md`: Q42.304; the closing blocks of `autobuild/reports/TOF3S06.md` and `TOF3S07.md`
- `apps/admin/src/views/tenants/{billing,billing-facts,extend-trial}.tsx` (the drawer with a reason is the model)
- `apps/client/src/views/billing/{billing-page,plan-cards}.tsx` as TOF2S09, TUI26 and TOF1S09b left them; `packages/server/src/procedures/billing.ts` (`plans`, `status`, `held`)
- `apps/admin/test/tenant-billing.test.tsx`; `apps/client/test/billing-price.test.tsx`

## Owns

- `apps/admin/src/views/tenants/price.tsx` (new), its place in `billing.tsx` and `billing-facts.tsx`; `apps/admin/test/tenant-price.test.tsx` (new)
- `packages/server/src/procedures/billing.ts` and `packages/api-contract/src/contract/billing.ts`: one optional field; `packages/server/test/billing/given-price.test.ts`, cases
- `apps/client/src/views/billing/{billing-page,plan-cards}.tsx`, one line of text; `apps/client/test/billing-price.test.tsx`, cases; `packages/i18n/locales/*`
- one line at the end of `docs/DECISIONS.md`

## Do not change

- `tenants.price.*`, every other procedure, the shell and what it loads, the order of the billing page.

## Interfaces

- **Made of** `FormDrawer`, `Field`, `ChoiceRow`, `ConfirmDialog`, `Badge`, `formatMoney`. `NOT FROM BLOCKS: a customer's page, /billing: they exist as hand-coded pages, for staff over all companies and for a closed workspace; this step adds a section and a line.`
- **Staff:** "Price": amount, interval, tax, and where it comes from in words (its subscription, given by staff, its offer, its signup, the plan's price in use). An open price: the new amount, from when, told or not yet, by whom and why. Earlier ones behind "Earlier prices".
- **"Give another price"**: the finished lines of the plan the server offers (`choices`), the reason (required), then a question that says the old amount, the new one, the number of users, and "from the next bill" or "from the first period that begins after <day>", and that the company is told by mail. Giving the price it holds is offered as "Take back" while one is open. `stale`: the drawer keeps the reason and reads anew.
- A company on a price at Stripe that is not on our list: said so; "Give another price" works, and "Take back" sends `priceId` null (`held.id`).
- **`/billing`:** `billing.status` gets the optional `nextPrice?: { unitAmount, currency, interval, tax, from }`, for the billing user only, from the mail on. One line under the price: "From <day> you pay <amount> per user." Another member sees no amount, as TOF2 decided. An older client ignores the field.
- The client's line stands in the page's own part; the report says `First load: <kB before> to <kB after>`, and the two are equal to within 0.05 kB.

## Done when

- `tenant-price.test.tsx`: each origin, an open price told and not told, taken back, earlier ones, no choice, each refusal, `stale` with the reason kept, a reader without the right, a closed company, loading and error
- the question names both amounts and the day, and nothing is sent before it is confirmed
- `billing-price.test.tsx`: the line before the mail (none), after it, once applied (none); a member who is not the billing user; a server without the field
- `given-price.test.ts`: `nextPrice` equals what the next bill at the stand-in has
- 360 px, right to left, keyboard, focus back on the button after the drawer closes
- `docs/DECISIONS.md` has `- TOF3S08: ...`; the report `autobuild/reports/TOF3S08.md` holds `Red first:`, `NOT FROM BLOCKS:`, `First load:`, `Deploy:`, `Not verified:` and `## Closing block`
- every short command of this step in the plan exits 0

## For the reviewer

You did not see the work. Would staff know, before they press, what the company pays, from when, and that it is told? Does any page show an amount to somebody who may not see it? Is the day the one of the mail, in the reader's time zone? Does the line appear in a shut workspace, and is it still true there?

## Out of scope

- A price for several companies, a history of what a company paid, changing plan or users for a customer.
