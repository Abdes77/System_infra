STATUS: DONE

The files are `packages/server/test/billing/revenue-stories/{shapes,invoices,windows}.ts` and `packages/server/test/billing/revenue-stories.test.ts`. No product code was changed.

## Done when

1. The test and the types:
   - `node autobuild/steps/tab2-checks.mjs passed 5 packages/server/test/billing/revenue-stories.test.ts` → `tab2-checks: 83 tests passed`
   - `node autobuild/steps/tab2-checks.mjs types <the four files>` → `tab2-checks: the types of … hold`
2. Both lists cover the cases of the brief: see the tables and the map below.
3. The three phases:
   - `node tools/verify.mjs --only typecheck` → exit 0, `verify: ok in 41.9 s`
   - `node tools/verify.mjs --only lint` → exit 0, `verify: ok in 3.6 s` (its 93 warnings and 38 infos are repository-wide; `biome check` on the four files printed none)
   - `node tools/verify.mjs --only check` → exit 0, `verify: ok in 67.2 s`
4. The lines `Rule 14:`, `Settled details:`, `For later steps:` and `Rules unclear:` are below.

No full `pnpm verify` was run, as the brief says.

How the numbers were made: each answer was worked out from the rules first and written as a literal, with its working in the comment. The products and quotients of most of the sharing stories and of the converted or cut windows were then checked one at a time with a calculator (one expression, no rounding, no sharing-out), and the days between two dates with a calendar function. No program that implements the rules was written or run. The test checks that the stories agree with themselves; it does not prove the answers right. That is the reviewer's recalculation.

## The money stories

Amounts are minor units, in the order of the lines; "sum" is that of the invoice's rows.

| Story | About | Answer |
| --- | --- | --- |
| MS01 | one line, no tax | 4537 |
| MS02 | three lines, exclusive tax at two rates | 3499, 1250, 799 (sum 5548) |
| MS03 | two lines, inclusive tax at two rates | 4958, 2220 (sum 7178) |
| MS04 | a discount on a line, one on the whole invoice, a free line | 5998, 2367, no row (sum 8365) |
| MS05 | a price of a year beside one of a month | 35988 (year), 1290 (month) (sum 37278) |
| MS06 | seats added in the middle | −2468, 4113 (sum 1645) |
| MS07 | seats removed, the credit lowers the next invoice | −3973, 1589, 2980 (sum 596) |
| MS08 | the balance pays a part; N ends on a half (2782.5) | 1766, 1017 (sum 2783) |
| MS09 | the balance pays all | no row |
| MS10 | a trial's invoice of 0 | no row |
| MS11 | a total below 0 | no row |
| MS12 | paid outside Stripe | no row |
| MS13 | no subscription | no row |
| MS14 | `total_excluding_tax` null, two taxes, a part paid outside Stripe | 4104 |
| MS15 | twelve lines | the twelve amounts (sum 17319) |
| MS16 | KWD, three lines, 1 unit over, largest remainder below a half | 2209, 1737, 904 (sum 4850) |
| MS17 | three lines, 2 units over, a tie for the second | 1052, 1537, 2099 (sum 4688) |
| MS18 | a negative line in the sharing-out, and a refund of 1006 | −1373, 1603, 2285 (sum 2515); refund +549, −641, −914 |
| MS19 | JPY, no tax fields, `paid_at` null | 3981, 1480 (sum 5461), `paidAt` = `created` |
| MS20 | an open invoice paid in part | no row |
| MS21 | weights that add up to 0, and a refund of 412 | 837 to the first line; refund −412 |
| MS22 | a full refund of an invoice the balance paid in part | 2316, 1005, 499 (sum 3820); refund the same below 0 |
| MS23 | a part refund of 2145 with tax in it | 3959, 1505 (sum 5464); refund −1321, −502 |
| MS24 | two part refunds, both on a half, a unit over in each | 3215, 2140, 1070 (sum 6425); −1197, −797, −399; −2018, −1343, −672 (together one more than was paid, M7) |
| MS25 | a part refund, then a dispute of the rest, lost | 4230, 1165 (sum 5395); −1255, −346; −2975, −819 |
| MS26 | a dispute won back | 21821, 6529 (sum 28350); the same below 0; the same above 0 |
| MS27 | a refund that failed, with a tie | 1490, 2235, 1490 (sum 5215); −382, −572, −381; +382, +572, +381 |
| MS28 | a pending refund, also one that needs an action, one canceled, a dispute without withdrawn funds | 6245, nothing taken back |

Cases of the brief that share a story: both discounts MS04; KWD and "1 unit over" MS16; "2 units over" and the tie MS17; the negative line's sharing-out and its refund MS18; two part refunds and "a refund whose shares leave a unit over" MS24; the lost dispute and "part refund, then a dispute of the rest" MS25.

## The window stories

| Story | About | Answer |
| --- | --- | --- |
| WS01 | a month wholly inside, JPY to EUR, a rate 7 days old | 5993 |
| WS02 | a year, 60 of 365 days | 5916 |
| WS03 | a company unit; a period begun before `seenAt`, the next one, one within a day | 6943 |
| WS04 | a company whose rows add up to −2086; another company of its founder | 0 |
| WS05 | a period of two years with a leap day | 5869 |
| WS06 | 74 days; one period begins the day after the goal's end | 8309 |
| WS07 | two companies of one person, one older; hours that are no whole day; another person | 2046 |
| WS08 | two currencies at the rates of two days; USD to SEK through the euro | 119970 |
| WS09 | no row at all | 0 |
| WS10 | a currency without a rate, beside a row that could be counted | null |
| WS11 | a rate 8 days old, a newer one after the payment | null |
| WS12 | a full refund | 0 |

Deviations:
- `MoneyStory` has `sum` (the brief's test text asks for that literal, its interface does not name it), `returns[].sum`, and the optional `noRow` and `offNet`. `returns` alone cannot express a refund that is still `pending`.
- `LineInput` was not defined in the brief; it is `{ id, what, amount, period, discounts?, taxes? }`.

Skipped: none.

Rule 14: nothing generic; no search was made. The builders use the types of the installed `stripe` package.

Settled details:
- `invoiceOf` sets `created` one hour before `paidAt`, so code that takes the wrong one of the two fails in every story that has rows but MS19.
- `lines.data` holds the first ten lines and `has_more` says whether there are more; `linesOf` gives them all.
- The `taxes` of an invoice are one amount for each tax rate, in the order the lines first name the rates.
- The ids of the lines are often not in the order of the lines, so that sorting by id breaks MS17 and MS27.
- A leap day: payments may only lie between June 2025 and June 2026, and no year that begins then holds a 29 February. WS05 therefore uses a price of two years.
- MS21 needs money that no line holds; it uses postage (`shipping_cost`).

For later steps:
- `shapes.ts` also exports `linesOf`, `rowsOf`, `RevenueSource`, `Period`, `LineInput`, `InvoiceInput` and `OwnedRow`.
- A failed refund and a dispute won back stand in `returns` twice under one id: `refund` and `refund_failed`, `dispute` and `dispute_won`.
- `noRow` gives objects with a status, for the code that decides by status.
- MS19 has `paid_at` null with status `paid`; MS20 is `open` and has no `paid_at`.
- WS07 has a row with `tenantId` null that counts for the person.

Rules unclear:
- M11, a row in the goal's own currency: a stored rate could be asked for all the same. Taken: none is needed (WS02 to WS07, `rates` empty).
- M11, the cross rate: `crossRate` of `@erp/money` rounds to 12 digits, "fractions stay exact" does not. Taken: the exact quotient. WS08 is not close enough to a half to tell the two apart.
- M11, a row with no day in common with the goal and no rate: 0 or null. No story decides it; the code of the later step must choose and say so.
- M7 with M5, a tie in a refund: share out first and then set the sign, or share out the negative amount. Taken: the sign last, as M7's order says (MS27).
- M4 and M5, a `W` below 0 with an `N` above 0: possible only with money that no line holds. No story.
- M2, Stripe's billing credits (`total_pretax_credit_amounts`): the rules' table of fields does not name them. No story.
