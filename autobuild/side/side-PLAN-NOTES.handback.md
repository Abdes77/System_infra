# Corrections for the waiting briefs, to apply at merge 1 (then `ab.mjs replan`)

Main list: the section "Text for `## Plan changes needed`" of side-T15IS16a.handback.md (16 items). On top of it:

1. REPLACES item 1 there. T15D answered (23 December, 13:27 UTC): `tenant.rt_invoice_line.posted_tax_code text`, nullable, a system column,
   migration `1514_invoice_line_posted_tax_code.sql` in its step T15DS04; `rt_invoice_tax.tax_code` is already the applied code.
   - T15IS01b: the `invoice_line` type maps `posted_tax_code` to a text field with that key (the table is `mapAll`).
   - T15IS06: writes it on EVERY line in the same system write as tax_category, tax_rate, net_amount, net_base, under the lock while still a
     draft; `tax_code` is filled only when empty (`fillEmpty`). Posting writes the tax rows itself and never trusts those of the draft.
   - T15IS04, 09: `credited.lines[].taxCode` and a credit draft's lines take `posted_tax_code`. Test: two lines both chosen S25, one goods (K), one service (AE).
   - Merge 2b check: the column exists. The decision line of T15IS16a about deriving the code from the tax row is to be corrected.
2. From the review of T15IS06a: `creditAmounts` caps the credit's total too; `credit_exceeds` can come with category null and rate null. T15IS09 and 10 pass
   total minus credited to `paymentStateOf`. Read its "Open" notes in autobuild/reports/T15IS06a.review.md.
3. NEEDS.md "Side by side": a side agent must source autobuild/side/env.sh with SIDE_PORT set (packages/db/src/env.ts hard-codes 5432), and
   `pg_createcluster` needs `--locale C.UTF-8 --encoding UTF8`.
4. T18A was told (interface): a payment on a credit note is `not_payable`; a posted credit note has open_amount 0 and state paid.
