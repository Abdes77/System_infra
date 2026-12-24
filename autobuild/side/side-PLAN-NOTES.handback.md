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
- T15IS04's builder and reviewer must judge: the change of `packages/server/test/isolation-jobs/records.ts` (the check of `records.index.fill` now also accepts a row of the same tenant, type and id in a typed table): is it no weaker for the JSON table, and does an entry of tenant B or without a row still fail? Two one-line additions (docs/ARCHITECTURE.md, billing-stage/matrix.test.ts) are placed by hand when the patch goes in.
- T15IS14's reviewer, fact from a scratch test of T15IS04's side agent: with `invoicing.core` off, admin and sales create draft invoices and lines through `records.create` (200), viewer and limited 403, `documents.calculate` 404. No line of design or contract closes it. Default stays: accepted.
- Chain session, 24 December 02:27 UTC (board orders 186, 198), for merge 3 (main 3dc414200 or later): (1) `calendarBusy` is a new required input where a test calls the audit or schedule procedures; (2) our tables and counters go into main's lists: limits (webhooks.deliveries_month), restore kinds (main: 56 restore, 59 keep, 2 counters, 3 transient, 3 guard, before T15K, T15D and us), connectors/uses.ts (every table with a connection_id); (3) a fake a test closes gives the shared one back; (4) tenancy.md has 6.8 and 6.9; (5) `afterAnswer()` for every sign-in mail; (6) a stored import line carries only commandId, cells and version. Then ALL of packages/server's tests from the root on a rebuilt erp_test.
- When T15IS01b is reviewed and pushed: tell the chain session the head (T15U waits for it).

## 24 December 04:30 UTC: rule for reviews (chain session, board order 231)
Every reviewer's prompt from 02b on, beside the generated text: RUN the step's own tests; plant at least one fault (better several) a test must catch and take it out again; follow each new or changed procedure, function or table to ALL its callers and readers; end the report with two lists, "Ran" (commands and results) and "Read" (files). "No rerun of the full verify" may stay. Look-back over the 9 closed steps: 05a is reviewed again (about 3 minutes, no fault planted, money); the other eight ran tests and took 8 to 156 minutes. Tell the chain session the count in one line when the second review of 05a is in.

## 24 December 04:32 UTC, from the chain session
- T15DS08 reviewed: add2dcb3b. Merge 2b waits for "T15DS09: review" (`forCaller` is exported there); the chain session sends that head.
- `writeSystemColumns` about 4 ms a line (0.84 s for 200): 06 and 08 measure an invoice of 1,000 lines against the 5 s transaction and name the number; if it does not fit, ask T15D through the chain session for a batch function.
- Tell the chain session in one line each head: T15IS01b reviewed (for T15U), T15IS06 and T15IS09 reviewed (for T15N).

## 24 December 06:45 UTC
- Second review of 05a: CHANGES NEEDED (scratchpad T15IS05a.review2.md; copy it to autobuild/reports/ between steps). New step T15IS05c after 02b's review: findings 1, 2, 4, 5, 6, 7 (tests), 3 (`day` in TaxContext, `judge` throws on another tax point) and 8 (`providerRated` refused). Findings A to C (packages/tax) reported to the chain session; add them to autobuild/FINDINGS.md with D in the same commit. 3 touches TaxContext: 04, 08 and 06 patches must fill `day`.
- Merge 3 (orders 250, 255, 261): `fingerprint` in packages/server/test/isolation/world.ts must be main's whole; read lines removed from main's side for every conflicted file; `kpi:k1 --gate`; sso/entry.test.ts "the code is mailed only once…" is main's own flake. Our tree before merge 3 is not blind (read 24 Dec). PR 174 is in main.

## 24 December 06:50 UTC, from the chain session (tax rule 4, packages/tax)
- Chain C repairs `determineTax` rule 4 in a session of its own from main; we change nothing in packages/tax. Coming interface (name not fixed): an optional input for the place of a service (`servicePlace?: 'supplier' | 'customer'`, default supplier) and an optional list of warnings in the answer. The chain session sends name and head.
- Our code: ONE place where a line's input for determineTax is made (tax-engine.ts), so it can be passed from tax category or item later; ONE place where warnings of a line can be stored and shown. Do not invent the field.
- T15IS06: OPEN CONDITION in its report, not done: a service to a consumer in another member state (seller with OSS) is accepted only on the repair's head. Put it into the brief of 06 with the plan change of 05c.
- Ready report: name the five planted faults that 05a's tests missed (foreign OSS rate on a fixed day; purchase default for sales; foreign `vat` registration counted as `oss`; row tax without its sign; rate cut to a whole number) and T15IS05c as their repair.

## 24 December 07:06 UTC: T15DS09 reviewed, 20fa276b6 is the head for merge 2b
Rules for the caller of takePostingNumber (for 06, 09, 10, 12): assertPeriodOpen first; one number per document, number and status 'posted' in ONE writeSystemColumns call; a patch without autoNumber answers readably; counters in document order. PERIOD_AREAS is periodAreas(). Tell the chain session the merged head in one line.

## 24 December 07:15 UTC: main cc4631227 (board order 270), for merge 3
Real merge commit between steps. ab.mjs: protect path by path. `fingerprint` wrapped by whole.ts and throws when rows are missing: main's version whole. `pnpm check`: tests named in docs/security/findings.json must exist. Repaired in main: sso/entry, e2e-shards, the reply test's race (order 216), alert-rules race, snapshot race: red after merge 3 = a finding, tell the chain session. CI actions pinned. Lint rule on promises nobody waits for holds for ALL code. The local test database rebuilds itself at the start of a run (reset-db.sh then not needed). First load about 311 kB with new chunk groups.
- Right after merge 2b, in a commit of its own: `git checkout origin/main -- packages/server-admin/test/fleet/alert-rules.test.ts` (commit 64d4455fb, self-contained), run that file with test/credits, one `- T15I:` line in docs/DECISIONS.md.

## 24 December 08:03 UTC: Stripe Tax findings (branch claude/repair-stripe-tax-decimals-c, cc2f8d439, autobuild/FINDINGS.md STRIPE-DEC-8 and -9)
- Partial credit notes with the provider's reversal: per invoice line keep A (amount reversed before); send R(A + a) - R(A), R(x) = round(tax * x / line amount), R(0) = 0. Look which of our steps builds credit notes against the provider; if none, it goes to T15U in the ready report.
- 'rejected' (amount_not_exact, 13 currencies; or an answer in another currency): the invoice is NOT posted, the user reads why (catalog text); never a guessed tax. The request object must not change while the driver waits: pass a copy.

## 24 December 08:20 UTC: open points of 02b's review for the brief of T15IS10
`legal_entity_id` from the locked invoice, never from the caller; refuse `infinity` as payment day; trim the void reason (the table accepts spaces only); an app role can insert a payment already voided; a later numeric column on the table needs a test 1.0 against 1.00.

## 24 December 09:00 UTC: order of the prepared patches
Merge 2b = 48cc74012 (head cef9c4545). Patches stack in this order: 01b, 01b-admin-read, 01b-number (T15DS09 is in: with 01b now), then `apply -R` admin-read and 14, 05c, 04, 08, 06. PLAN CHANGE NEEDED: 08 before 06 (06 depends on 08's files; contract hashes too); 05c after 01b; briefs of 06 (open condition tax repair; 1,000 lines open until T15D's batch function, asked through the chain session) and 10 (02b's review points). After 08/06: patch 05c touches tax-context.test.ts, which 06 changes too.
