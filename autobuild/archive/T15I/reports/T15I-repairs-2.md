STATUS: DONE

# T15I repairs 2 (findings of T15I-owed-09-10-12.review.md)

## 1. Base amounts of a part credit (money, low): true, repaired
- Red before (`test/invoicing/credit.test.ts`, through `creditInvoice` and `post`, the functions behind the two procedures; 0.08772 SEK to EUR): one row, "2 notes net_total_base: expected 878 to be <= 877"; a discount row of -100.01, "taxable_base: expected -878 to be >= -877"; 10.01 SEK in 15 shuffled parts, "12 notes net_total_base: expected 89 to be <= 88". The pure case (`amounts.test.ts`, 300 invoices, random rates) was red on `taxBase`: -76 beyond -74.
- Cause: a part converted its amounts without asking what was left of the row; the last credit took the rest, whatever its sign.
- Repair: `creditAmounts` gives a part what is left (`taxableBaseLeft`, `taxBaseLeft`), and `baseAmounts` goes no further from 0. `compute.ts` carries the two; `calculate.ts` leaves them out of the answer. The credit that uses the row up is unchanged.
- Green now: after each posting every tax row, the totals and the sign of each line are within the invoice's; at the end exactly the invoice's. KI2 is checked after each posting by `post`.
- Five cases of `amounts.test.ts` compare whole rows and now name the two new members too; nothing was loosened.

## 2. The reading of the statements (test, medium): repaired
- `openTables` takes `tenant_id = $1::uuid` only as a top-level condition of the table's own `where` (or `on` of its join, or equal to a held table). It refuses `or`, an expression in the condition, and a second table without its own. Sub-queries and unions are judged one by one.
- The parameters must begin with `tx.tenantId` or `db.tenantId`; a named list only if made so and only added to.
- Read too: what invoicing imports from `finance/periods.ts` and `money/entities.ts`, with what those functions call there.
- Self-proof in a case of its own: 18 statements that must be found (the four of the finding among them), 3 sound ones, 9 wrong parameter lists.

## 3. Missing cases (all green on the code as it was: no product fault found)
- Isolation case 9: a line in A with B's product, B having computed with it first; a payment in A on B's invoice, its void and its command sent again. The shared world, no new set-up; together about 2.5 s.
- Matrix case 6: a credit note, a reversed invoice, a closed day and a day to come among the answers that must be alike; each is first shown to have its own cause for an admin.
- Matrix case 4: a role whose rule no longer admits the row: a new command is FORBIDDEN, a repeat gets the caller's first answer; the title says so.

## Planted faults, each red, each taken out again
- Only the VAT not bounded: the pure case and two of the three posted ones (one row, a discount); the small parts stay within by chance.
- Products kept in memory without the tenant: the product case.
- A repeat answered before the invoice is read; a void that says the invoice is missing: the payment case, both times.
- `period_locked`, `in_future`, `not_payable`, `overpayment` let through the mask, one at a time: the "no refusal" case, four times.
- A repeat that asks the row rule: matrix case 4.
- `or` in `payments.ts`; no condition in the sub-query of `periods.ts`; parameters swapped in `entityIn`: the statements case, three times.

## Checks
- `pnpm typecheck`, `pnpm lint`, `pnpm check`, `t15i-checks.mjs balance`: exit 0.
- `pnpm test` on `test/invoicing` and the two files `part-15-invoicing`: 21 files, 586 passed, 1 skipped, exit 0. No full verify, as asked.
- Documents: C15I-2 in `docs/OPEN_QUESTIONS.md`; four lines "T15I repairs 2" in `docs/DECISIONS.md` (the bound, the repeat, the 14 days, the archived company). No search for existing code: nothing generic here.

Deviations: none.
Skipped: none.
Open: the bound holds for each tax row. On an invoice with a discount, a credit that leaves the discount out can still pass the invoice's total in the base currency by a few minor units. Worked out with a script, not posted: 111.90 SEK are 21.67 EUR, its goods credited alone 21.69. In DECISIONS; a refusal under C15I-2 would end it.
Open: a credit note of several lines puts the rounding difference on its largest line (D14, unchanged), so with amounts of a few cents that line's base net could have the other sign. By reading; the new cases have one line in each row.
Open: C15I-2 waits for the owner; the default is as built.
