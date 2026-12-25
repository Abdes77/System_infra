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

## 24 December 09:16 UTC: tax repair built (claude/repair-tax-oss-services-c, 26a3e26ae; NOT in main: do not merge the branch)
Interface: `determineTax` input `servicePlace?: 'supplier' | 'customer'` (absent = supplier, other = RangeError, for goods too); `determineSaleTax` at `item.servicePlace`, never set by the tax class: the CALLER sets it. `ok` answers may carry `warnings?: TaxWarning[]` (`rate_class_from_other_country`, `local_registration_not_used`, `no_oss_registration`). A general service answers 'domestic'. Types ServicePlace, TaxWarning. Findings TOSS-F1, F2, F4 (nobody adds up the EUR 10,000 threshold), F6 (services to consumers outside the EU get the seller's VAT) in autobuild/FINDINGS.md once in main; accountant's question C15T-1.
PLAN CHANGE at merge 3 (it brings the repair): new step T15IS16b directly after T15IS16 and merge 3, before 17, opus/high, money: a field `service_place` (supplier | customer, default supplier) on product and invoice_line (additive migration on T15D's table: agree the column with T15D through the chain session; template fields; copied from the product to the line; the credit note takes the credited line's); passed as `item.servicePlace` in the ONE place a line reaches the engine (compute.ts); warnings of a line returned by calculate and stored for a draft and a posted line; catalog texts; tests: online service to a German consumer with OSS = 19 %, consulting = 25 % Swedish, goods unchanged, warnings on both. It closes the open condition of T15IS06. Screen part: not a new row in UI_DEFERRED (order 79) but in the ready report for TUI12. If main has the repair AND a natural pause comes earlier, do it earlier.
Ready report: name F4 and F6.
- 09:22 UTC: T15IS16b agreed. Default: T15D adds the line's column for the place of a service (default 'supplier', on every document line type, probably with its batch step T15DS08b); we read and pass it, the product's field is ours; the chain session sends the name. The tax repair is pull request 201. T15DS08b = the batch form of writeSystemColumns we asked for: when it is reviewed, take it (merge 3 or earlier) and change the loops in post.ts and recalc.ts.

## 24 December 11:07 UTC
- T15D adds `service_place` to tenant.rt_invoice_line itself (its T15DS08b, migration 1516): text, supplier | customer, not null, default supplier, a choice a person may set on a draft, fixed after posting, optional in the registry. We map it in the template as choice field `servicePlace`, column `service_place`; the product's field is ours. No migration for the line from us. Quote and order lines: their owner adds the field and copies it on conversion: row in autobuild/FINDINGS.md and the ready report.
- Main ad16bedf9 (merge 3): K1 130 tables, 306 procedures, 69 jobs; `sharedTotals` of accessFor called `fromRequest`; `tenants.export` answers an operationId; a new refusal in the store's create/update also in `checkWrite` (packages/records/src/store/rights.ts); a new condition of a button start in `buttonConditions` (procedures/workflows.ts). Red by chance, not ours: isolation/reports cases 3, 4; isolation/knowledge-playbooks attacks 9, 10; tools/backup/test/run (one snapshot); packages/db/test/storage-default afterAll; server/test/intake/decide/speed.

## 24 December, after T15IS09 was side-built
- Stack on cef9c4545 with plain `git apply`: 01b, 01b-number, 14, 05c, 04, 08, 06, 09 (the admin-read patch, applied with 01b, must be taken back with `git apply -R` before 14).
- 09's reviewer: `docs/contracts/permissions.md` 6.2 does not name what post.ts does as the system for credits (the brief forbids frozen changes): decide; an unreadable credited invoice is answered like a missing one; a credit dated before its invoice is not refused; seven tests with 60 s limits.
- 16b: `servicePlace` also in `COPIED.line` of post.ts, `READ.line`, `NEEDED.line`.
- For T15U (ready report): provider reversal needs a link credit line to invoice line and the amount reversed before per line; neither exists (side-T15IS09.handback.md).

## 24 December 13:19 UTC: T15DS08b built (not reviewed: do not merge yet; the head comes through the chain session)
- The field key is `service_place` (camel case is refused by the rule for keys), on the line and on the product. `fillEmpty` never writes it (it always has a value).
- `writeSystemRows`: up to 1,000 rows of one document in one call; `insertSystemRows` grouped: draft a credit note with ONE call for all lines. T15D measured about 0.5 s for posting 1,000 lines, 0.4 to 0.6 s for drafting.
- When its review is in: merge it (merge 2c, small: T15D's branch only) before T15IS04/08/06 are issued if it fits, then change the loops of recalc.ts, post.ts and the credit draft in their patches BEFORE those steps are issued; measure 1,000 lines again; drop the open condition "size" from the brief of T15IS06.

## 24 December 13:45 UTC
- T15IS10 side-built (stack …, 09, 10). For its reviewer: `hidden_field` only when the refusal rests on the invoice; who may pay but cannot see the paid amount may record, not list or void; a payment a refund rests on cannot be voided before the refund; template viewer cannot list payments. Changes three frozen permissions files.
- Between steps, take over from main unchanged: packages/server/test/csv/legal-entity.test.ts (c5d4355c9).
- 01b's reviewer judges the corrected TIMED_OUT in autobuild/steps/t15i-checks.mjs.

## 24 December, after the gate refused 01b attempt 1 (tools/seed and t15i-checks.mjs are protected in EVERY step)
Between 01b (reviewed) and 05c, with NO step in progress (before `ab.mjs next` issues 05c; gate.sh issues and applies by itself, so do not use gate.sh for 01b's review gate without looking at this first):
1. plan.json: take `tools/seed` out of `protect` of T15IS05c ONLY, add the seed repair and its test to its brief, `ab.mjs validate`, `ab.mjs replan`. The reviewer of 05c is told why the list was opened.
2. `bash checks-timeout.sh` (TIMED_OUT wording + DECISIONS line) as a commit of its own; 05c's reviewer judges it.
3. Take packages/server/test/csv/legal-entity.test.ts from main (c5d4355c9) unchanged.
4. Then issue 05c; its patch, then t15i-side-T15IS05c-seed.patch.
The side agent is told to run nothing until 01b's verify is over: write to it then.

## 24 December 14:55 UTC: T15D's reviewed head is 6694df5e0 (merge 2c)
- Take it between 01b (reviewed) and 05c, no step in progress, as a real merge commit; only T15D's branch.
- `service_place` is the field key on the line. In 16b (after merge 3).
- A refused row of `writeSystemRows` is named by `rowId`, EXCEPT a number too large for its column: raw database error 22003 without a row id. Posting, recalculation and the credit draft turn it into a refusal a person can read, never a 500: a test with one such line among 1,000 (goes into the patches of T15IS08, 06 and 09).
- Order of the pause between the steps: merge 2c; findings-kinb9.line into autobuild/FINDINGS.md; legal-entity.test.ts from main; quote/order row for service place; remove autobuild/failed/T15IS01b.patch.

## 24 December 16:35 UTC, from 01b's review (first try: 30 faults planted, 9 unnoticed, tests added)
- T15IS14's patch must replace the test of the exact role rights in crm-template.test.ts by its own rights.
- Check script gap (between the steps, own commit): Vitest's JSON report leaves out unhandled errors, so `verified` must refuse a log with a line `Errors  <n> error` even when every failed test is on time. Test it with real logs.
- `pnpm seed` broken until 05c also stops dev:stack with seeding and the rehearsals upgrade, restore, tenant-restore, recovery, standby. 05c directly after the merge.
- `invalid_column` has no text in the catalogs and names the type, not the field: UI note.
- switch.test.ts ECONNRESET: repaired in main 6e40145c0, comes with merge 3.

## 24 December 16:45 UTC: side builds
- Stack: 01b, (admin-read out), 14, 05c, 04, 08, 06, 09, 10, 13, 15; T15IS12 as .wip.patch (planted faults, whole isolation folder, FABLE_OWED row, .lines, hand-back missing); batch form as t15i-side-batch-T15DS08b.patch, never run, to be split into 08, 06, 09.
- After the merge the side agent: moves the stack onto the new base, runs the batch form, 1,000-line times again, test that a credit note copies `service_place`, new test of exact rights in 14, then 12.
- 15: storage 1 (an object the tenant changed as a whole does not get the template's new rules) is not covered: for the reviewer and the ready report (`Upgrade order:`).

## 24 December 17:30 UTC: merge 3 = 86dcb299c, head 2dbfa7498 (run is PAUSED: `ab.mjs resume` before 05c)
- Tax repair PR 201 is NOT in it (nor in main then): T15IS16b still needs a later merge of main (merge 4, order: after 16, or when PR 201 is in main).
- FINDINGS rows written: KINB9, switch.test.ts, service_place for quotes and orders, invalid_column. Check gap (errors outside a test) closed.
- K1 on the merge: still to measure, alone in the lock.

## 24 December 18:45 UTC: next gap (pause BEFORE the review gate of 05c)
1. `git apply $S/merge3/review.patch`; review.md to autobuild/reports/merge3.review.md. 2. `python3 $S/plan16b/apply.py`, `ab.mjs validate`, `replan` (28 steps). 3. At merge 4 check: `checkWrite`, sharedTotals `fromRequest`, `buttonConditions` for our types. 4. T15IS12 or 17: a test that notices `invoicing.core` missing from the test plan (`server/src/testing.ts`). 5. K1 alone in the lock.

## 24 December 18:40 UTC: PR 201 waits for the OWNER'S yes to go into main (the chain session's merge was refused by its permission check)
- After T15IS16, before 16b: if 201 is not in main, `git fetch origin claude/repair-tax-oss-services-c && git merge FETCH_HEAD` (26a3e26ae) into OUR branch only; own independent review (packages/tax tests and our callers; no line of ours lost); DECISIONS line "T15I holds pull request 201 by its branch at 26a3e26ae".
- The ready report AND the text for the pull request say in the first lines that our branch holds 201, not yet approved by the owner by itself. Never put 201 into main ourselves.

## 24 December 21:15 UTC
- FABLE_OWED rows: never with a model's name ("done on Opus at high" is left out); the check needs only `| T15I | <ID> |`. Tell the builders of 06, 07, 09, 10, 12.
- T15IS14 built 2362d157f, review running. For TUI12: `finance` has no CRM page or navigation entry yet.
- Time-only in 14's verify: packages/records/test/documents/system-batch.test.ts (T15D, "batch refusals", 5,124 ms of 5,000): tell T15D in the ready message; not ours.

## 24 December 22:00 UTC: next gap (after 14's review gate; pause first)
- finding-list-analyze.md into autobuild/FINDINGS.md (two rows, the text itself as autobuild/reports/finding-list-analyze.md). Both reported to the chain session and T15D.
- T15IS04 only after the side agent's "green" (patch of 21:54 or later; the one of 21:51 is WRONG). 08, 06 closed until the forced-order tests for the wrong total have run.

## 24 December 22:05 UTC: the keeper repairs both store faults ("repairs 5"); for our next commit
- autobuild/reports/finding-list-analyze.md (whole text) with the scripts' SQL from s09/listplan2.py, listplan4.py, plus: records_v2 of the seeded tenant has microseconds in 289 of 290 rows, 290 different times: "oldest first" repeats the last row at nearly every page end; FINDINGS.md rows point there; say which reads of ours avoid them (lines of an invoice: 04 load.ts, 08 recalc.ts, 09 credit draft: sort id desc, answer turned round) and that they can be simplified once main is repaired.

## 24 December 22:58 UTC: PR 201 IS IN MAIN (b069e2035, bundle 213). Replaces the notes of 18:40.
- Do NOT merge claude/repair-tax-oss-services-c. Merge 4 = origin/main, BEFORE T15IS06 is issued (its open condition "tax" is then met; after 04, and after 08 if that is ready first), independent review as always. T15IS16b then needs no merge of its own. Ready report: "rule 4 held through main".
- Comes with it: `json-types` check (one JSON encoding on every connection; every `postgres(` call of ours must pass), stricter K1 of 184 (a table that names a tenant needs its entry in the fingerprint of packages/server/test/isolation/whole.ts: invoicing_payments, invoicing_settings), `checkWrite`, `fromRequest`, buttonConditions.
- To change in the same gap: Needs of autobuild/steps/T15IS16b.md (through main only), the DECISIONS line on 16b.
- The record store repair (repairs 5) is being built; once in main our `id desc` reads can be simplified.

## 24 December 22:58 UTC: merge 4 through T15D
T15D merges main (b069e2035 or newer) after T15DS12, about 02:00 to 03:00 UTC on 25 December; full verify and review about 05:00 to 06:00; it writes twice (merge commit; verified). REHEARSE in t15i-side-01a on the first line, merge for real after the second line, between 08 and 06. Until then: 04, then 08.

## 24 December 23:10 UTC
- T15IS08 patch final (22:41), after 04. The wrong total 450,000: the test read before a job of an earlier, timed-out test had written; forced order proven, the meeting of both in the red run concluded from the log. 08's reviewer judges that and must try himself to lose a saved line (save before, during, after the job; two jobs; job killed).
- 1,000 lines: recalc 0.66 to 0.72 s, credit note 0.80 to 1.02 s, posting 0.81 to 0.88 s. Tell parent with 06.
- T15IS07 is being side-built now.

## 25 December 01:10 UTC: merge 4
- T15D's head a36d9255c holds main 2e056ed73 (with 201); its verify and review still run, it writes a second line. Rehearsal of merge 4 started in t15i-side-01a, results in $S/merge4. The real merge: after T15D's second line, between 08 and 06, then an independent review.
- T15D: checkWrite and setRecordOwner refuse posted documents and lines; stored totals follow the record.* events, a change with system writes must return them for every row: check in 08, 06, 09, 10.
- T15IS08 patch adapted to f0f58effb, ready to issue after 04's review.

## 25 December 02:00 UTC
- T15IS06 whole on f0f58effb (side runs 423/423, 586/586, contract 831/831). Hidden lines always counted (tests in 06 and 09). A read-time formula COULD count as empty: posting refuses `value_not_stored` / `value_not_ready` (texts needed in 13). Its reviewer tries both.
- Same question for 04's calculate and 08's job: does a read-time formula count as empty there too? A draft total only, but then calculate and post disagree: ask 08's reviewer.
- No test of 06 or 09 changes with tax rule 4 (tried by the side agent with the new tax code; the rehearsal checks the rest).
- 07: KINV1 p95 315 ms of 800 (side reading).

## 25 December 02:30 UTC: T15D's second line
- (order 655: T15IS17 fills RETAINED_ON_DELETION; auto.ts is chain F.) Merge 4 takes **e62ebe79c** (main 2e056ed73; full verify 106,750 passed on a36d9255c, review approved; countPostedDocuments(tx)). After 08's review gate: pause first.
- **RETAINED_ON_DELETION is empty: a deleted workspace would lose its posted invoices.** We told T15D and @parent that T15IS17 takes ALL of it. In the next gap change point 4 of autobuild/steps/T15IS17.md: tables rt_invoice, rt_invoice_line, rt_invoice_tax, invoicing_payments, document_renders, period_locks (each `{kind, table, at, id}`; period_locks: look whether it has such columns), kinds lower-case letters, migration 1522 widens the `kind` check, one test that deletes a workspace with a posted invoice, a credit note and a payment and finds every row once in retained/<tenant>/<kind>/ and in the certificate; drafts: say whether they are kept too. Depends on nothing else, so it can be prepared by the side agent after the merge. Its expiry follows `audit_keep_years` (default 7, by T11FS05's report): the legal period for invoices may be longer (Germany 8 years for vouchers, 10 for books): check the packs, a note in OPEN_QUESTIONS with a default if they differ. READY ONLY WITH THIS.
- The automatic deletion must call countPostedDocuments (order 573/591): asked @parent who does it.

## 25 December 04:10 UTC: from the chain session, for the merge of main AFTER merge 4 (merge 5, main d4c2ca2bc or later)
- Main now holds T15K (PR 208) and the repaired paging of the record store (PR 225). Keep MAIN'S side for everything of T15K: features.ts (finance.tax stands last), contract.test.ts, tools/contract-frozen.json (main's hashes for tenancy.md and records.md), packages/tax/src/starter.ts is gone, tenant migrations 1500 to 1502 are main's.
- 225: "a record table may have no second index over all its rows": run packages/records/test/index-plan-statements.test.ts after the merge. Our `id desc` reads can then be simplified.
- Order 637/659: whoever hands an amount to packages/tax (CalcLine, NexusTotal) hands over what is LEFT of a line after its posted credit lines.
- Merge 4 stays T15D's e62ebe79c, as rehearsed.

## 25 December 06:30 UTC: posting something unseen
- Gap found by the side agent (by reading): somebody else changes a line, the job has not run yet, `expectedVersion` still matches: the invoice is posted with a total the person never saw. DECIDED: optional `expectedTotal` in `invoicing.documents.post`, also for credit notes; different from the computed total = `stale_version`, nothing written; `expectedVersion` stays as strict as it is. Being built into the patches of 06 and 09: DO NOT issue 06 before the side agent says that it is in and tested.
- Tell with the ready message, and to T15N and T15U when 06 is reviewed: callers that show a total send it. T15IS16 and the screens (rows 115 to 118): always send it, load the draft again on `stale_version`, never repeat the posting by themselves.
- 07: two planted faults turned its test red (reported by the side agent).
- 06:45 UTC: `expectedTotal` is in the patch of 06 and tested by its author (438/438, 586/586, contract 831/831 on 9874eea6a). 09 compares again under its locks. 06 may be issued after merge 4.

## 25 December 08:20 UTC: merge 4 made (350d17ba0), review running; for merge 5
- The rehearsal agent's own repeat gives the same tree but for our one DECISIONS line. Its worktree t15i-side-01a and cluster 5436 (stopped) are free for the rehearsal of merge 5 (main 8bd90d915 or later).
- repeat.sh for merge 5: MERGE_HEAD is main then: look at the rule for T15D's step files and the list of files that stay ours; it stops when there is more than one merge base.
- resolve.py: keep the general part; renew the rules made for merge 4 (contract hash 6e2ae8d7, tenancy.md 1.4, permissions.md 6, inbox kpi, feature keys). after.py: empty it, then look for silent double repairs, as in isolation/reports.test.ts.
- autobuild/kpi.json holds T15D's values: measure again at the end.

## 25 December 08:50 UTC: T15IS06 green on 350d17ba0 (side: 447/447, 594/594, contract 831/831)
- Two faults of the draft repaired: a discount formula reading `net_amount` moved by the posting itself (posted 100.00 with 50 % discount), and a field a formula leaves empty gave a 500. Both now refused `formula_conflict` (NEW code: text in 13; contract/error list?).
- For 06's reviewer: the exception (an empty tax code on a line posts with `posted_tax_code`): right, or a hidden wrong tax? `expectedTotal`; formulas that read what the posting writes, on header, line and tax row, chained over two fields; a posted document whose stored rows no longer add up is the worst case: compare rows with totals after every posting of every test.

## 25 December 19:00 UTC (chain F): T15IS16 and 16b drafted on the stack over merge 5
- 16b, for its builder: a posting that must itself write 1,000 places of a service took 10.2 s against the 5 s transaction (0.9 s after the job ran). Repair it in the step: the place goes into the one batch write of the lines, or the posting computes with it without a write of its own. A test with 1,000 lines right after the change, with the limit on.
- 16b, for its reviewer: `supplier` sent by hand cannot be told from "nothing said" (column not null, default supplier), so such a line follows its product; the product's place is read as the system even when hidden from the caller (permissions.md 6.2, required review).

## 25 December 20:00 UTC (chain F): four faults found by attack, patches `drafts5/fault-*.patch`
- DECIDED: `fault-T15IS04a-1`, `-04a-2` and `fault-T15IS06-1.on-757f402829` go into the build of T15IS09 (money, required review); its brief names them. `EL` for Greece and `UK` are refused as `invalid_country`; the text in T15IS13 should say which code is meant (GR, GB).
- DECIDED: `fault-T15IS16b-1` goes into T15IS16b. It changes `packages/records/src/store/documents.ts` (system writes, T15D's): the step's protect list opens that one file, its required review judges the widened system write, T15D is told through the chain session.

## 25 December 19:50 UTC (chain F): merges 6 and 7
- Merge 6 (main 67c333883) is finished and joined. T15D with S5a and TAS8 (pull requests 267, 260) lands in main within about an hour: merge 7 takes that main, and ONE independent review covers merges 6 and 7. T15IS07 (tests only) may be built between them.
- With S5a in main T15IS17 builds the retention of `invoicing_payments` (migration 1522); look for T15D's own rows for the assistant (lock and reopen of a period always ask) beside our finance and invoicing procedures. Take T15D's `not-compared.test.ts`.
- Send the chain session the reviewed heads of T15IS06 (done: 757f40282) and T15IS09: T15N and T15U wait.

## 25 December 21:00 UTC (chain F)
- `drafts6/` replaces every older draft; the attack repairs are inside 09 and 16b.
- 09's builder: a mapped line or tax column that cannot hold the value ends in an internal error too (read, not tried): test it, for an invoice and for a credit note, and repair it.
- 10's builder: "follow a line to another draft, in both" (`recalc.test.ts`, T15IS08) ran past its 5 s on a loaded machine (under 2 s alone): make it cheaper by its cause, no longer limit, before the full verify. An own test is never "time only".
- 16b's builder: `docs/contracts` says how far `overDefault` goes; a sentence is in its hand-back.
- After merge 7 every procedure names its rule row for the assistant: 09 and 10 add theirs (`merge7.handback.md`).
