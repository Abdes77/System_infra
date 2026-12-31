VERDICT: CHANGES NEEDED

(F1 is repaired in merge 5, e761fbe15: the comment no longer names the path. The order of T15IS16b after the posting step stays: the track reaches main as a whole and invoicing.core is off, so nothing is posted between the two. See docs/DECISIONS.md, "T15I merge 4 review".)

# T15I merge 4: independent review of commit 350d17ba0

Reviewed: the merge commit `350d17ba0`, which joins `c66471da4` (T15I) with `e62ebe79c` (T15D, holding
main `2e056ed73`); merge base `6694df5e0`. Checkout `/tmp/claude-0/s/480082591437/scratchpad/rev4`,
database cluster on port 5436 only. The maker's notes were read as claims and checked.

One finding, proven by a test. One comment line repairs it. Everything else the task asked about holds:
nothing of either side was lost or doubled, the contracts are joined correctly, main's guards hold
against T15I's writers, and the known tax consequence is only what the plan says.

## Finding

**F1 (medium: the test run of the merged tree is red; no fault in behaviour).**
`packages/server/src/invoicing/events.ts`, line 3 (a comment of T15IS08) holds the path
`packages/records/src/store/write.ts` between backticks. Main's guard
`packages/records/test/owner/callers.test.ts`, line 293 ("who may lock a row for a write > only
store/owner.ts takes locked from store/write.ts") counts every quoted path to that module that is not
a list of names without `locked` as taking the row lock, and so reports the file:

    expected [ 'packages/records/src/store/owner.ts', 'packages/server/src/invoicing/events.ts' ]
    to deeply equal [ 'packages/records/src/store/owner.ts' ]

- Proven: the case fails in the run of the folder, in the run of the whole package
  (`packages/records`: 1 failed, 4,166 passed) and alone (not a matter of load).
- A product of the join only: the test case came with main (it is not in the merge base nor in
  `c66471da4`), the file came with T15I (it is not in `e62ebe79c`). Neither side fails alone, git
  joined them without a conflict, and the maker's notes do not mention the test.
- Consequence: `pnpm test`, and with it `pnpm verify`, fails on the merged tree. The file itself takes
  no lock: it imports `isDeepStrictEqual` and two types only.
- Smallest repair: reword the comment so that the path does not stand in quotes, for example
  `(store/write.ts of packages/records)`. Tried: `callers.test.ts` then passes, 50 of 50; the file was
  put back afterwards. Do not repair it in the test: that a quoted path counts is the point of the guard.

## Frozen contract files the merge joined

`node tools/checks/frozen.mjs`: ok, 54 frozen files match `tools/contract-frozen.json`.
`node tools/checks/frozen.mjs --reviewed` fails with one line only, "autobuild/reports/T15Imerge4.review.md
(docs/DECISIONS.md line 11837) does not exist"; with a file of that name that names
`docs/contracts/tenancy.md` put there for the run it answers "54 frozen files match the manifest and are
reviewed" (the file was removed again). This report is that file.

- `docs/contracts/tenancy.md` (changed by both sides; sha256 `d6e83e86ced6...`). Right. Clause 1.4 is
  T15I's whole sentence (the exceptions with `tenant.tax_vat_checks`, `SELECT, INSERT` only, and
  `tenant.invoicing_payments`, `SELECT, INSERT, UPDATE` only) followed by main's sentence on `EXECUTE`
  for `tenant.totals_key`, `totals_add`, `totals_add_1` and `totals_sum`; compared character by
  character, the clause differs from main's by those two insertions only, and every other line of the
  file is main's. The merge line names `6e2ae8d7...` and `f8a7c70f...`: these are the file's hashes in
  the two parents. The database agrees with the text: read from the cluster, `erp_client` holds
  `INSERT, SELECT` on `tax_vat_checks`, `INSERT, SELECT, UPDATE` on `invoicing_payments`, on `rt_invoice`,
  `rt_invoice_line`, `rt_invoice_tax`, `period_locks` and `legal_entities`, and `EXECUTE` on the four
  functions; all 140 tables of schema `tenant` have row security enabled and forced.
  The older record line of 24 December (line 11837, hash `6e2ae8d7...`) was rewritten by the merge from
  a merge line into a change record for clause 1.4 that names this report. Checked for it: the file of
  merge 3 (`86dcb299c`) differs from T15D's file at `6694df5e0` (`8243824e...`) in line 39 only, by
  the same two insertions and nothing else. The record is true.
- `docs/contracts/permissions.md` (changed by both sides; sha256 `9b5d089d7f99...`). Right. Clauses 6.1
  and 6.2 are T15I's (ten files may use the system policy, with `packages/server/src/invoicing/recalc.ts`),
  clause 6.3 is main's (`@erp/records/rollup-maintenance`); two lines differ from main's file. The merge
  line names `5cc52fd3...` and `a9fa08be...`, the hashes in the two parents.
- `packages/permissions/test/contract/system-importers.allow.json` and
  `packages/permissions/test/contract/system-importers.test.ts` (T15I only): taken unchanged; the test
  passes, and taking `recalc.ts` out of the list is caught twice (fault 3 below).
- `docs/contracts/configuration.md`, `docs/contracts/records.md`,
  `packages/db/test/contract/platform-api.test.ts` and
  `packages/records/test/contract/owner-callers.allow.json` (main and T15D only): taken unchanged, equal
  to `e62ebe79c`. T15I's invoice types obey `docs/contracts/records.md` clause 6.17 as joined (probe,
  second case).
- `tools/contract-frozen.json` (the list, not itself frozen): the union, every hash equal to the file.

## Look 1: files changed on both sides, silent joins

T15I changed 337 files since the base, the other side 3,969, and 42 were changed by both. Every file
that only one side changed equals that side in the merge, except six files of `packages/intake`,
`tools/seed/template-intake.ts` (one line each: the field type `legalEntity`, mapped to no column kind,
as `orgUnit`) and `docs/design/part-40.md` (two lines for the same name). A count of the lines of each
side that are missing in the merge: outside `autobuild/` every one is a line both sides had reworded
and the merge wrote as their union; three lines of T15I are left out on purpose (below). Nothing is
doubled.

- `packages/server/src/procedures/audit.ts` (silent): T15I's `tax_registration` and `vat_check` in
  `MONEY_SHOWN` stand beside main's `totals` in `COUNTS_OF_ALL`.
- `packages/server/src/procedures/finance.ts`, `money.ts`, `index.ts`, the contract index and
  `packs/appliers.ts`: changed by T15I only, taken unchanged. `procedures/invoicing.ts` still finds
  `mapped`, which main moved to `packages/server/src/store-errors.ts` and exports again from
  `records.ts`.
- `packages/server/src/jobs/index.ts` (silent): `registerInvoicingJobs()` is imported and called beside
  main's registrations.
- Record store, write and rights (`packages/records/**`): main and T15D only, equal to `e62ebe79c`.
- `packages/server/src/testing.ts` and `test/billing/support.ts`: `finance.tax`, `finance.periods` and
  `invoicing.core` stay excluded.
- `packages/db/src/tenant-tables.ts`: 140 tables, none twice: 59 restore, 66 keep, 8 guard, 2 counters,
  5 transient; `invoicing_payments` is `guard`, `tax_vat_checks` is `keep`. The same 140 are in the
  database. `packages/db/src/schema/tenant.ts`: 120 definitions, each once and each equal to its side.
- Restore manifest, `packages/db/test/client-role.extras.json`, `packages/config/src/features.ts`:
  unions; the three keys of the track come after main's.
- `packages/tax/src/index.ts`: T15K's removal of the starter exports and main's two new types; eighteen
  values, as `docs/ARCHITECTURE.md` now says.
- `docs/DECISIONS.md`: both sides' sections whole; three new lines at the end; line 11837 rewritten
  (above); one empty line taken out before "Final build, track TADH".
- `packages/server/test/isolation/reports.test.ts`: equals main's. T15I's three lines ran the waiting
  jobs of tenant A before the cases. Main's `beforeAll` runs the same backlog and also keeps what ran,
  what ran beyond A, and the fingerprints of B and C, and case 3 asserts on them. The remaining run
  proves as much and more; 9 cases passed.

Two things to know, neither a finding: the merge edited `docs/design/part-40.md`, which the rules list as
never edited by a step, and it rewrote an old line of `docs/DECISIONS.md` in place instead of adding
one. Both are stated in the merge's own record line and the second is what the frozen check requires
(a hash can be a merge parent once).

The maker measured on `9874eea6a`; the head that was merged, `c66471da4`, has later changes in
`calculate.ts`, `load.ts`, `recalc.ts` and a new `unstored.ts`. The runs below are the first on this tree.

## Look 2: main's guards against T15I's writers

- The job `invoicing.recalc` (`packages/server/src/invoicing/recalc.ts`) writes only through the system
  functions under `lockDocument`, leaves anything that is not a draft alone, and emits one `record.*`
  event per row it writes (lines, tax rows, the invoice). Stored totals therefore follow it. The
  repository has no test that joins the two, so a probe did: stored totals of invoices and of lines,
  kept up between a person's writes and the job's, equal freshly built ones and the table's own sums.
  With the line events removed the probe fails, as do 9 cases of `recalc.test.ts`.
- `checkWrite` and the store on the CRM template's invoice types: a tax row cannot be created or changed
  by a person (`ForbiddenError`); `total` and `status` sent on a draft are `read_only_field`; a store
  update with `status: 'posted'` leaves `draft`. On an invoice posted by the test: a note, a line
  change and a new line are `document_posted`; `setRecordOwner` by its maker and by the owner is refused
  with `document_posted` at `id` and the owner stays; `countPostedDocuments` goes from 0 to 1; the job
  leaves it alone; a viewer is refused.
- `sharedTotals` and `fromRequest`: the job's own count (`rows.ts`) uses a store without totals memory
  and with an exact count; `documents.calculate` uses the request's store for reads only.
- `invoicing_payments`: no code in any `src` folder writes it yet. Grants, row security and the guard
  trigger are in place; row security switched off is caught (fault 1).
- Settings: `invoicing.settings.set` needs `customize` and goes through `commitChange`; the three
  procedures name `invoicing.core`, which is off.
- `buttonConditions` and the fingerprint of `whole.ts`: main's only; `world.ts` was joined silently and
  `whole.ts` checks every fingerprint against the catalog; the isolation folder passes.

## Look 3: the tax engine without `servicePlace` and `warnings`

Truly only that. Both versions of `@erp/tax` were run over 2,985,984 inputs as T15I's engine calls
them (no `servicePlace`, `warnings` ignored): 2,981,376 answers are equal. The 4,608 that differ are one
set: regime `eu_vat`, a service, category S, a seller in the EU with a one-stop-shop registration, a
buyer without VAT number in another member state. Half went from `oss` to `domestic`, half from
`no_code_for_country` to `domestic`; none lies outside the set. Main's answers carry `warnings` in
8,064 cases, which the engine drops. An absent `servicePlace` equals the stored default: the column
`service_place` defaults to `supplier` and the CRM template maps no field onto it, so no line can say
`customer` yet.

Nothing can be posted with it: there is no posting procedure, no caller of `takePostingNumber` outside
`packages/records`, `status` is a field only the system writes (refused by the store, by the dry run
and by the database guard), and the feature key is off. The repair T15IS16b must be in before the
posting step. `RETAINED_ON_DELETION` is still empty (planned T15IS17); not a matter of this merge
while nothing is posted.

## Ran

All with `SIDE_PORT=5436`, through `node autobuild/steps/t15i-checks.mjs side pnpm test <paths>`, at most
two runs at a time. The machine was shared and loaded (load average 7 to 17); every time limit was run
again alone.

- `git show --remerge-diff 350d17ba0`; three-way classification of all changed files; count of lost and
  doubled lines per side.
- `node tools/checks/frozen.mjs`: ok. `--reviewed`: see above.
- `pnpm typecheck`: exit 0. `pnpm lint`: exit 0. `pnpm check`: ok (217 fixtures of 41 checks).
- `packages/server/test/invoicing`: 9 files, 279 passed.
- finance, crm-template, crm-invoice-reach, `packages/country-packs`, `packages/tax`: 53 files, 9,705
  passed, 2 time limits (both passed alone).
- `packages/server/test/isolation` (76 files): 3,938 passed, 10 skipped; 2 time limits (passed alone);
  `tenant-restore.test.ts` and one case of `jobs.test.ts` start `pg_restore`, which the port shim does
  not cover: they passed once `.env.test` named port 5436 for the run (put back afterwards).
- restore and totals group (`server-admin/test/restore`, export-delete, crm-upgrade, totals): 23 files,
  285 passed; 1 time limit and 1 assertion in `import-schedules.test.ts` (A10, main's file) under
  load, both passed alone.
- server group 1 (ai actions, totals, background, procedures/audit, csv, jobs, record-jobs,
  assistant-files, permissions, billing): 60 files, 723 passed, 1 time limit (passed alone).
- server group 2 (inbox kpi, packs, money, procedures, webhooks, request-path): 132 files, 2,044 passed.
- server group 3 (adapters, advertising, auth, email, network, contract, security, routes, shell,
  workflows, workspace, settings-module, portal, print, reports and eight more folders): 239 files,
  4,412 passed, 2 failed in `adapters/tax-provider-stripe-decimals.test.ts` under load (a time limit and
  the case after it); alone 85 of 85 passed.
- server group 4 (the remaining folders but `ai-eval`): 368 files, 7,866 passed, 40 skipped, 1 time limit
  in `api-keys/usage.test.ts` (passed alone).
- `packages/permissions` whole: 48 files, 20,170 passed.
- `packages/records` whole: 128 files, 4,166 passed, 4 skipped, **1 failed: F1**.
- `packages/db` whole with the confirmation run (191 files with audit, client-role, isolation tables,
  part 15, recalc, jobs): 5,802 passed, 3 failed: 2 in `packages/db/test/migrate/identity.test.ts` (need
  port 5432) and 1 time limit in `migrate.test.ts` (17 passed alone).
- `packages/intake`, `packages/intake-files`, `tools/seed`, `packages/api-contract`, config: 85 files,
  4,081 passed, 10 time limits in 7 files, each passed alone.
- `tools/checks/test`: 16 files, 526 passed, 1 time limit (`public-api.test.ts`, passed alone).
- `tools/test`, `tools/seed`, `tools/finder/test`, `tools/files`, `tools/db`, `tools/tenant-restore`,
  `tools/kpi/test`: 98 files, 1,931 passed, 4 failed: 2 under load (passed alone); 1 by my changed
  `.env.test` (`tools/db/local-env.test.ts`, passed with the file put back); 1 needs port 5432
  (`tools/finder/test/command.test.ts`, "pnpm finder:import", a child process without the shim).
- Probe of mine (kept outside the checkout,
  `/tmp/claude-0/s/480082591437/scratchpad/merge4-probe.test.ts`): 3 passed.
- Tax comparison of both versions of `@erp/tax`: see look 3.

Tests that need port 5432 and cannot pass here: three were met (two in
`packages/db/test/migrate/identity.test.ts`, one in `tools/finder/test/command.test.ts`); the fourth is
in a folder not run.

Faults planted, each caught and taken out again:

1. Isolation: row security of `tenant.invoicing_payments` switched off in the database: 14 cases fail in
   4 files (`isolation/tables.test.ts`, `part-15-invoicing.test.ts`,
   `packages/db/test/invoicing-payments-table.test.ts`, the tenancy contract test). Enabled and forced
   again, checked.
2. Permissions: `tax_registration` and `vat_check` out of `MONEY_SHOWN` in `audit.ts`: `audit.test.ts`
   fails ("shows a reader without customize nothing of them").
3. Permissions, contract: `recalc.ts` out of `system-importers.allow.json`: 2 cases of
   `system-importers.test.ts` fail and `frozen.mjs` fails.
4. Lost registration: `invoicing_payments` out of `tenant-tables.ts`: 2 cases of `tenant-tables.test.ts`
   fail.
5. Lost grant: `tax_vat_checks` out of `client-role.extras.json`: both client-role tests fail.
6. Money: the line events out of `recalc.ts`: 9 cases of `recalc.test.ts` and the probe fail.
7. Lost registration: `registerInvoicingJobs()` out of `jobs/index.ts`: `isolation/jobs.test.ts` fails
   ("every registered job has a case"); `jobs/registry.test.ts` does not notice.

Not run, as told: a full `pnpm verify`, K1, the browser suites. Also not run: `ai-eval`, `tools/standby`,
`rehearse`, `backup`, `perf` and the other tool folders, and the packages not named above (`ui`,
`blocks`, the apps).

The checkout is clean (`git status --short` empty), nothing of mine is running, nothing was committed.

## Read

`autobuild/side/merge4/handback.md`, `residual.txt`, `resolve.py`, `after.py`;
`autobuild/reports/T15Imerge2b.review.md`; `autobuild/steps/NEEDS.md`.
`docs/contracts/tenancy.md`, `docs/contracts/permissions.md`, `tools/contract-frozen.json`,
`tools/checks/frozen.mjs`, the record lines of `docs/DECISIONS.md`.
`packages/server/src/invoicing/{recalc,rows,calculate,load,unstored,events,tax-engine}.ts`,
`packages/server/src/procedures/{invoicing,audit,records,workflows}.ts`,
`packages/server/src/{store-errors,context,testing}.ts`, `packages/server/src/jobs/index.ts`,
`packages/server/src/money/numbering.ts`, `packages/server/src/finance/renders.ts`,
`packages/api-contract/src/contract/invoicing.ts`.
`packages/records/src/store/{rights,owner,history}.ts`, `packages/records/src/store/rollup/{maintain,sync}.ts`,
`packages/records/src/model/typed-tables/invoicing.ts`, `packages/records/test/owner/callers.test.ts`.
`packages/db/src/tenant-tables.ts`, `packages/db/src/schema/tenant.ts`,
`packages/db/test/client-role.extras.json`, migrations `1135_purge_batch.sql` and
`1520_invoicing_payments.sql`, `packages/server-admin/src/lifecycle/retained.ts`.
`packages/tax/src/index.ts` and `determine.ts` of both sides, `packages/config/src/features.ts`,
`packages/intake/src/{headers,plan,types}.ts`, `tools/seed/index.mjs`, `tools/seed/template-intake.ts`.
`packages/server/test/isolation/{reports.test.ts,whole.ts,world.ts}`,
`packages/server/test/crm-template.test.ts`, `docs/design/part-40.md`, `docs/OPEN_QUESTIONS.md`,
`docs/THREAT_MODEL.md`.
