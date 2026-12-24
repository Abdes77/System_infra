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

## Noted by the orchestrator, 23 December 18:20 UTC (chain session's information, board orders 75, 78, 79, 83)
- Main 4f3f199ba repairs by cause: request-path 402, permissions matrix, ai-eval/builder, calendly-sync, signin-pending, signup-code, kpi.test.ts. Still unsteady, not ours: inbox/send/window.test.ts KINB5, ads-wire-tiktok createAdGroup, runtime feed.test.ts, KINB9, K1 run time.
- Order 79: when the chain session writes "159 is in main", steps not yet built build their screens with the feature (catalog texts, tokens, @erp/blocks hooks, test:a11y) and add no rows to UI_DEFERRED.md; shell, navigation and tokens belong to TUI01. The ready report lists our deferred rows. Before acting on it: read the order itself on the board and docs/REQUIREMENTS.md section 23 in main.
- Order 78 wishes answered: fromQuote in-change and the billing claim belong to T15Q; a private person is invoiced with buyer_name and no customer. T15IS06 should test posting without a customer (buyer_name only, no VAT number: consumer VAT).
- K1 on the side copy (merges 1 and 2a, 05b, 02b; port 5434), 18:25 to 18:30 UTC: 0 leaks, 2621 cases, tables 107 of 107, procedures 240 of 240, exit 0 in 318 s. Not a quiet reading: another agent worked, the global setup alone took 28.5 s (17 old tenants removed). Over the 240 s that the acceptance allows: measure again with nothing else running after merge 1 (T15IS05b) and compare with main 4f3f199ba; chain A works on K1's time (board order 83).
- `t15i-checks.mjs alone|side` runs the command in the checkout the SCRIPT lies in: always call the worktree's own copy.
- T15IS01b, decided 24 December: apply `t15i-side-T15IS01b-admin-read.patch` with the step (a type without any rule takes an admin's "reads all" away and breaks two tests of audit.test.ts); T15IS14's patch comes after `git apply -R` of it. T15IS01b's builder writes the deviation from its brief ("no rule") in the report and a DECISIONS line. `-number.patch` only once T15DS09 is in.
- T15IS14's reviewer judges: `records.*` reaches the invoice types with `core` alone, so drafts can be made with `invoicing.core` off (side agent of T15IS04 tries it through the API). The FABLE_OWED.md row of the brief is still to be written.
- Board orders 165 and 166 (24 December): erp_test is rebuilt before every build and review (`reset-db.sh`, called by `gate.sh`); compare the verify times (05a 1,763 s, 06a 1,644 s, 11a 2,267 s, 11b 2,166 s before it) and tell the chain in the next report. At the merge of main: `pnpm lint` refuses unawaited promises in tests; K1 has a configuration of its own (191 s on main); a new isolation file goes into a list of tools/kpi/k1-selftest.mjs or LEFT_OUT with a reason; .dependency-cruiser.cjs has one rule per folder (keep main's structure); run ALL of packages/server's tests after it.
- K1 on merge 1 (0c71904f8), 24 December 01:41 to 01:46 UTC, alone in the lock, erp_test rebuilt before the merge checks: 0 leaks, 2597 cases, tables 101 of 101, procedures 240 of 240, 312 s (16a without T15K: 224 s). Over the 240 s of the acceptance. Main's own K1 configuration (board order 166; 191 s on main) comes with merge 3; measure again right after it. T15IS12's 225 s mark is judged with that in mind: no repair of others' files before.
