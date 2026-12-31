VERDICT: APPROVED

Merge commit e761fbe15 (T15I 1cad41f53 with T15D's head 3e9fce74e, which holds main dc560ea14) is joined completely. Nothing of either side is lost or doubled, every repair of the maker holds, and no change to the commit is needed. This judges the joining only. One thing is proven about T15D's own branch (note 1), and five things are not proven here (last section).

## Findings

None against this commit.

Notes, each proven by a run, none asking for a change here:

1. **T15D's head is red in one file on its own.** `packages/server/test/isolation/not-compared.test.ts`, the list at line 113. With the file as 3e9fce74e has it, on this tree: 1 failed, `expected [ 'document_guard', 'document_line_guard', 'expire', 'records_legacy_guard' ] to deeply equal [ 'expire', 'records_legacy_guard' ]`. Migrations 1510 and 1515 are the same files in 3e9fce74e, so the test is red there too. Consequence: none for the product; T15D's branch (and main, if it lands before T15I) fails this one case. Weight: low. Smallest repair: the same two names and the reason in T15D's branch; this merge already has them.
2. **A procedure group lost from the server is seen by tests only.** `packages/server/src/app.ts` line 205 casts `procedures` to the router type. With `finance` taken out of `packages/server/src/procedures/index.ts`: `tsc` exit 0, lint a warning with exit 0, 21 cases of `packages/server/test/finance/procedures.test.ts` fail (404). Taken out of the contract instead: `tsc` exit 1. Main's design, not this merge's; said because the maker names typecheck as what found the loss.
3. **`packages/server/test/invoicing/recalc.test.ts` lines 196 and 197 register the job themselves**, so that case does not show that `registerServerJobs()` lists it. `packages/server/test/isolation/jobs.test.ts` ("every registered job has a case") does: 1 failed with the line removed.
4. **At this commit `node autobuild/steps/t15i-checks.mjs retention` exits 1**: main brought `packages/server-admin/src/lifecycle/retained.ts`, whose `RETAINED_ON_DELETION` (line 41) is empty, so a deleted workspace keeps no invoice and no payment. Posting is switched on nowhere and the key `invoicing.core` is in no plan. The track's next commit (6f6f52cf4, plan and documents only, no code) gives this to T15D's step S5a with a hard rule; nothing to do in the merge.

## The two parents and the two bases

- e62ebe79c is an ancestor of both parents, so every difference between the parents is a change of one side since then. All three groups were read whole:
  - 16 files where main's form was taken although ours differed from e62ebe79c. Four documents (older wording of main's own sections) and twelve of T15K: ours differed in comments only, or lacked what main added later (`versions` in `audit.ts`, the version in the audit row of a removed registration, an `invalid` VAT check that counts whoever asked, 138 lines of tests).
  - 5 files kept in our form although main had changed them: `packages/db/src/tenant-tables.ts`, `packages/db/test/tenant-rows.ts`, `packages/db/test/tenant-tables.test.ts`, `packages/server/package.json`, `packages/server/test/finance/procedures.test.ts`. Each holds all of main's lines but counts and one helper moved.
  - 34 files that equal neither parent. Every line was counted against both parents: none occurs less often than in a parent except three helper lines that main's form has once, none occurs more often than in both, and no line that both parents have is missing.
- Sets, read from the three trees. Each is the union of both sides, nothing twice:
  - contract and server procedures: 56 members each, the same names (main's 55 and `invoicing`);
  - feature keys: main's and `invoicing.core`; tenant tables 140 (59 restore, 66 keep, 2 counters, 5 transient, 8 guard) with 138 row factories and 121 schema exports;
  - grants of the client role 225; exclusions of the two test plans 55 and 65; job registrations 38;
  - isolation inputs 62, isolation job entries 29, system importers 10, schema index 10, CRM objects 19.
- Migrations: 220 files, no number twice, none of either side changed or missing. Main adds nine platform files and no tenant file.
- `packages/tax`, `packages/ledger`, `packages/einvoice`, `packages/country-packs` and all of `packages/records` are byte-equal to main's. The invoicing code asks VAT checks through `packages/server/src/finance/vat.ts` only, so it follows main's rule.
- Our `part-15-tax.test.ts` in `packages/server/test/isolation` and `packages/permissions/test/matrix` had the same blob as main's `part-15.test.ts` (3af7c42c, 4f534c4f); our old `part-15.test.ts` has the same blob as main's `part-15-documents.test.ts` (b485ade8, e3c89550). No case is gone. Nothing outside `autobuild/` names the removed files.
- `autobuild/`: the track's own run files are ours, the rest is main's, the archive equals main's.
- Documents: no line doubled (the three KPI lines of merge 2b did not come back). The lines of ours that are missing are older wordings of main's sections, and T15D's two own lines as T15D rewrote them. `docs/design/part-40.md` is main's text with our two words `legalEntity`.

## Frozen contract files

- `docs/contracts/tenancy.md`: joined by hand, right. Section 1.4 (line 39) is main's sentence with our exception for `tenant.invoicing_payments`; against our side it gains only main's clauses of TS6C (1.7 and three rows of section 3). The grants in the test database agree. Hash 307ad8d2..., the manifest has it, and line 13519 of `docs/DECISIONS.md` is the merge line of d6e83e86... (ours) and 936b80cc... (main's), each a merge parent once. That T15D's line f8a7c70f... is now a change record is main's text.
- `docs/contracts/permissions.md`: ours (9b5d089d...), main's a9fa08be... plus the tenth importer; main did not change it since merge 4, whose merge line names both. No new line needed.
- `packages/permissions/test/contract/system-importers.allow.json` and `packages/permissions/test/contract/system-importers.test.ts`: ours (T15IS08: `packages/server/src/invoicing/recalc.ts`); main never changed them; 10 entries; the test passes.
- `docs/contracts/configuration.md` and `docs/contracts/records.md`: main's, whole; our side never changed them.
- `tools/contract-frozen.json`: main's hashes and our four. `frozen.mjs`: 54 files match. `frozen.mjs --reviewed`: one complaint, `autobuild/reports/T15Imerge4.review.md` is not in this commit.

## The maker's repairs

1. `finance` back in the contract and the procedures: right, after `money` as in main. Both objects compared (above).
2. `packages/server-admin/src/restore/versions.ts` line 59, `invoicing_settings` in `EMPTY_FORMS`: right, complete and tenant-safe.
   - The key is the table's primary key beside the tenant. `empty: {}` gives the defaults of migration 1521, which are what `defaults()` of `packages/server/src/invoicing/settings.ts` answers for an entity without a row. `swap-support.ts` checks every column but `version` and `updated_at`.
   - The row is written with the tenant id as a parameter, never from the row read, in the swap's own transaction.
   - It is the only table of ours the rule concerns: `swap.ts` lines 511 to 513 give the version step the tables of kind `restore` only. `invoicing_payments`, `rt_invoice`, `rt_invoice_line`, `rt_invoice_tax` and `document_renders` are `guard`: the run is refused unless they hold the same rows before and after, so no version there can come back with other content. `invoicing_payments` has no version column.
   - A settings row left for an entity the restore took away is read by nobody (`invoicingSettingsOf` starts from the entity), as with `tax_entity_settings`.
   - The new case uses the real `setInvoicingSettings`. With the entry removed, 3 cases of `record-version.test.ts` fail, among them main's own "every restored table with a version and a fixed key has an empty form or a reason why not".
3. `packages/server/test/isolation/not-compared.test.ts`: the exception is justified and weakens nothing. Both functions read in migration 1515, which defines them last.
   - They are `security invoker`, so their statements run with the caller's rights, and the same file proves that `erp_client` has no privilege on any of the eight tables.
   - `document_guard` executes the default expressions of the system columns of the trigger's own table, read from the catalog. `document_line_guard` also reads `tenant.%I` with the table name the trigger was created with. The eight tables are all in schema `platform`.
   - A new function with a dynamic statement still turns the case red.
4. `packages/server/test/finance/procedures.test.ts` in our form: right. Main's form skips `finance.periods.*`; ours holds their feature, grant and effect. With the grant taken off the two changes this file fails, beside T15D's `periods.test.ts` and `part-15-documents.test.ts`.
5. `packages/server/test/invoicing/calculate.test.ts` line 741: two lines changed, only the text by which the statement is found. `expect(page).toBeDefined()`, one row, and at most three times the lines read are as before. Main's list is one statement (`packages/records/src/store/list.ts` lines 356 to 361), so the plan that is measured still holds the choice of the page.
6. `tools/seed/inbox-demo.test.ts`: right; it fills what `pnpm seed` fills and expects 0 rows of the three invoice types.
7. `packages/server/src/invoicing/events.ts` lines 1 to 5: a false match, no check dodged. The file imports two types and nothing of the record store; `takesLocked` of `packages/records/test/owner/callers.test.ts` read the path in the comment.
8. C15I-1: the heading counts 96 and names both questions; nothing in code or briefs names the old number for ours.

## Main's new rules against our tables, procedures, job and types

- Paging of lists: `rowsOf` (`packages/server/src/invoicing/rows.ts`) still pages by id from the last; 201, 400, 401 and 1,000 lines are read once each. The way round `FROM_LAST` is no longer needed and does no harm.
- No second index over all rows: holds for record tables; ours are none, and we add no index to `rt_invoice*`.
- Posted-document refusals (`checkWrite`, `setRecordOwner`, imports) are in `packages/records` and in main's procedures, all main's; they go by the table registry, so they hold for the template's invoice types.
- Fingerprint: `whole()` takes the tenant tables from the catalog and throws for one without an entry; case 8 of `part-15-invoicing.test.ts` passes. We add no platform table.
- Shared totals: `countLines` makes its own store without the memory, so its count is never a kept one.
- Deletion and export of a workspace go through the manifest and the owner's functions; their tests pass with our two tables. What is kept: note 4.
- Feature keys: `invoicing.core` is in no plan, no seed, no migration; both test plans leave it out. The job is on events only, with no schedule.

## Not proven here

- Full `pnpm verify`, K1, K2, K3, browser suites: not run, as ordered. The track session's full verify ran on the same code while this was written.
- `pnpm check`: every check ok but `deploy-build`, which cannot pass on a side port (its built servers ask port 5432 for a scratch database made on 5437). The maker reports exit 0.
- Main's changed tests that use the CRM template outside the groups already run (`packages/server-admin/test/overrides`, `templates`, `tenants`; `packages/server/test/limits`, `assistant/screens`, `device/open`, `workflows/ai-step`, `ai/builder-help`, `sso/session`; three of `packages/runtime`, one each of `packages/blocks` and `packages/builder`): started, held 37 minutes behind the full verify, stopped unrun.
- The maker's claims on migrations of an old database and on `pnpm seed`: read, not repeated.
- The seven prepared patches: not looked at.

## Ran

Checkout `/tmp/claude-0/s/480082591437/scratchpad/rev5` at e761fbe15, cluster of port 5437, tests through `t15i-checks.mjs side` with two workers. No case passed its 5 s limit in any run.

- Restore folder (`packages/server-admin/test/restore`): 170 of 170 in 18 files. The first try failed in 15 files for the machine's reason: `pg_dump` and `pg_restore` take port 5432 from `.env.test`. That try opened `erp_test` on port 5432 for one dump that was ended at once, and wrote nothing there. Afterwards both programs were redirected by two wrappers in my scratch folder (`r5logs/bin`); the checkout was not changed for it.
- Invoicing, finance, the three `part-15` files of isolation and of the matrix, `not-compared`, `packages/permissions/test/contract`, contract test, billing-stage matrix, `packages/records/test/owner`, the two invoicing table tests, `tenant-tables`, audit, the two CRM tests: 1,902 passed in 48 files.
- `packages/server-admin/test/export-delete` and `lifecycle`, `crm-upgrade`, `coverage`, isolation `jobs`, `lifecycle` and `tenant-restore`, `packages/jobs/test/registry.test.ts`, `list-one-read`, `packages/server/test/record-jobs`: 489 passed in 32 files.
- `packages/db/test/contract/client-role.test.ts`, `packages/server/test/isolation/client-role.test.ts`, `rls-catalog`: 28 passed. (Two earlier runs named a path of the first that does not exist; it ran here.)
- `tools/seed`: `crm-seed`, `inbox-demo`, `value-for`: 27 passed.
- `isolation/procedures.test.ts` for `finance.` and `invoicing.`: 21 passed.
- `tsc --noEmit` of `packages/api-contract`, `packages/server`, `packages/server-admin`: 0. Lint of the repaired files: clean.
- `frozen.mjs`: ok. `frozen.mjs --reviewed`: the one complaint above. `t15i-checks.mjs retention` and `balance`: exit 1, gates of later steps.

Faults planted, one at a time, each taken out and the tree found clean after it:

| Fault | Caught by |
|---|---|
| `registerInvoicingJobs()` out of `packages/server/src/jobs/index.ts` | `isolation/jobs.test.ts`, 1 case; not by `recalc.test.ts` (note 3) |
| grant `customize` off `finance.periods.lock` and `.reopen` | 4 cases in `finance/procedures.test.ts`, `finance/periods.test.ts`, matrix `part-15-documents.test.ts` |
| `rowsOf` reads the first page only (money) | 7 cases of `invoicing/calculate.test.ts`, the net total among them |
| `finance` out of the server's procedures | 21 cases of `finance/procedures.test.ts`; not by `tsc` or lint (note 2) |
| `finance` out of the contract | `tsc` of `packages/server`, exit 1 |
| row-level security off on `tenant.invoicing_payments` (test database) | `rls-catalog.test.ts` 1 case, `invoicing-payments-table.test.ts` 5 cases |
| `DELETE` on `tenant.invoicing_payments` granted to `erp_client` (test database) | both `client-role` tests, and 3 cases of the table's test |
| `invoicing_settings` out of `EMPTY_FORMS` | 3 cases of `restore/record-version.test.ts` |
| main's form of `not-compared.test.ts` | red, 1 case (note 1) |

The two changes to the test database were undone and read back (security on and forced; grants `INSERT, SELECT, UPDATE`). Folders my runs made in the checkout (`apps/client/dist`, five under `.tmp`) are removed; `git status` is empty; no process of mine runs.

## Read

- `/tmp/claude-0/s/480082591437/scratchpad/merge5.handback.md`, `autobuild/reports/T15Imerge2b.review.md`.
- The differences of the merge to both parents for all 34 jointly made files, the 16 taken from main and the 5 kept from ours; `git show --cc`.
- `packages/server-admin/src/restore/versions.ts`, `swap.ts` (head and lines 495 to 553), `replay.ts` (guard prints); `packages/server-admin/test/restore/swap-support.ts`, `record-version.test.ts` where changed.
- `packages/db/src/tenant-tables.ts`; migrations 1510 and 1515 (both guards), 1520, 1521.
- `packages/server/src/invoicing/settings.ts`, `rows.ts`, `jobs.ts`, `events.ts`, `tax-context.ts` (its imports); `packages/server/src/jobs/index.ts`, `procedures/index.ts`, `procedures/finance.ts`, `procedures/audit.ts`, `finance/vat.ts`, `finance/registrations.ts`, `testing.ts`, `app.ts` line 205.
- `packages/api-contract/src/contract/index.ts`, `contract/finance.ts`, `schemas/index.ts`; `packages/config/src/features.ts`.
- `packages/records/src/store/list.ts` (the page statement), `totals.ts`, `totals-memory.ts`, `document-state.ts`; `packages/records/test/list-one-read.test.ts`, `test/owner/callers.test.ts`.
- `packages/server/test/isolation/not-compared.test.ts`, `whole.ts`, `world.ts` (both differences), `part-15-invoicing.test.ts`, `isolation-jobs/invoicing.ts`, `isolation-inputs/finance.ts`, `finance/procedures.test.ts`, `invoicing/calculate.test.ts`, `invoicing/recalc.test.ts`, `billing-stage/matrix.test.ts`, `billing/support.ts`.
- `packages/server-admin/src/lifecycle/retained.ts`; `packages/db/src/paused-deletion.ts`; `tools/seed/index.mjs` and its three tests; `tools/tenant-restore/capture.ts`.
- `docs/contracts/tenancy.md` section 1.4, `docs/contracts/permissions.md` (difference), `tools/contract-frozen.json`, `docs/DECISIONS.md` (CONTRACT lines of `tenancy.md`, lines 13505 to 13520), `docs/OPEN_QUESTIONS.md` (heading, C15-1, C15I-1), `docs/design/part-40.md` (difference), the missing lines of `docs/THREAT_MODEL.md`, `docs/ARCHITECTURE.md`, `docs/HUMAN_TODO.md`, `docs/RUNBOOK.md`, `autobuild/FINDINGS.md`.
- `autobuild/steps/t15i-checks.mjs` (`side`, `retention`), `autobuild/side/port.cjs`, the track's commits 6f6f52cf4 and 11d34094e (names and decision lines only).
