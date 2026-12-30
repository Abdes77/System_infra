APPROVED

# Review of T15U's merge 5: T15I `faa02365d` (M1) and main `13d894911` (M2)

Independent review by an agent that did not see the work, 30 December 2026. M1 `755752d7f` (parents `a2212271a`, `faa02365d`),
M2 `daa95fc0f` (parents `755752d7f`, `13d894911`), report commit `3ddb65bab`. Read and compared only: no install, typecheck,
test or database. A green `pnpm verify` of this head stays the condition for merging. Nothing but this file was written.

## MUST

None.

## SHOULD

### 1. T15IS17b as planned does not fit main's rule for kept tables any more

`packages/server-admin/src/lifecycle/retained.ts:42`, `kept-tables.ts:21`, `delete.ts:1423`, `delete.ts:1461`; `docs/HOWTO.md:3396`.

- **What the code shows.** Main (TWS9-F1) made `changed` a required member of `RetainedTable`: a `timestamptz` column that every write
  of a row sets. The entry in T15I's brief of T15IS17b is `{ kind, table, at, id }`, and `invoicing_payments` (migration 1520) has only `created_at` and
  `voided_at`. A void leaves `created_at` as it was.
- **Consequence.** With `changed: 'created_at'`, the easy way to satisfy the type, a payment voided after its row was written and before the closing goes unseen
  by `standingOf`: the file kept for years says that the payment counts. Nothing is wrong today, as the list is empty.
  The merge's report names the missing step, but not this. Main also builds the new passes and file names (`-rows-2`) that points 2 (a), (b) and (d) of that brief ask for.
- **Repair (T15I, in the brief of T15IS17b).** Name the column on purpose: `voided_at` works (the count sees a new row, the sum over ids and times sees the
  one void a row can have), with a test for a void between the two readings. Take the points main has built out of the brief.

### 2. The brief of T15US10 should choose its account anew: `records` does not run in a closed workspace

`packages/jobs/src/run.ts` (`decide`), `packages/jobs/src/account.ts` (`settles`); `autobuild/steps/T15US10.md:29`.

- **What the code shows.** For a closed tenant `decide` passes by every job that does not `settles`, and nothing is recorded. The brief says `account: 'records'`, so that a posted
  invoice is always recorded with the provider. The merge's report says that no job of T15U needs `settles`; that is true of the jobs that exist, not of this one.
- **Consequence.** A US invoice is posted and the workspace is closed before the job ran: the provider never gets the transaction. This was so before the merge too; main now has the means.
- **Repair (T15U, in that brief).** Weigh `settles` ("stores what already happened outside"). Its list is closed, so it needs its line and reason in
  `packages/server/test/jobs/accounts.test.ts`. If it stays `records`, a `- T15US10:` line says what happens to such an invoice.

## Frozen files

Approved, each compared word by word with every parent:

- `docs/contracts/permissions.md`
  - `ec89630e…` (now) against main `41d8bd72…`: the only changes are three importers in 6.1, "nine" to "twelve", and their sentences in 6.2. Against T15I `54828cf9…`: only main's sentence on the
    reporting copy and clause 5.8 are added. Against T15U `a96925a0…`: additions, and "eleven" to "twelve". No sentence of any side is gone or weaker.
  - `a96925a0…`, whose record line became a change record that names this review: it is `2dfec6a9…` with main's clause 5.7, and `5d1f92e1…` with `post.ts` and `recalc.ts` and their sentences. Nothing else.
    The reason given is true: main's merge line `9e639797…` names `5d1f92e1…` as a parent, and a hash can be a parent once.
- `docs/contracts/tenancy.md` (`4eb2fc22…`): main's file with the two exceptions of 1.4 (`invoicing_payments`, `invoicing_tax_waits`, both without `DELETE`). All of main's region clauses are there.
- `packages/permissions/test/contract/system-importers.allow.json` and `packages/permissions/test/contract/system-importers.test.ts`: T15I's, with the twelve entries that 6.1 names.
- `tools/contract-frozen.json`: `frozen.mjs` answers ok for 54 files. `--reviewed` was red only because this file did not exist; both new merge lines were found in git.
- Record lines: the four of T15U that are gone are second lines for hashes that keep a line (`9b5d089d…`, `307ad8d2…`, `2dfec6a9…`, `a96925a0…`). No line of main is gone.

## Judged in order

- **Tenant isolation.** The cases of T15IS12 (`part-15-invoicing.test.ts`), its inputs, its job entry and the K2 matrix are T15I's files, byte for byte. The world has both sides' rows.
  "Every statement names the tenant itself", run by itself on the merged sources: 20 tables, none open. `us-tax/`, which it does not read, has no SQL.
  Main's changes to `not-compared.test.ts` and `logs.test.ts` are in whole.
- **Roles and feature keys.** `roles.json` equals T15I's. 111 keys, none twice, the same order in the three lists. `invoicing.core` and `finance.tax_provider` are left out of both test plans.
- **Assistant.** Each of the eight `invoicing.*` and two `finance.taxProvider.*` procedures has its row; the other rule files equal main's. `documents.post` went from `never` (merge 4)
  to `always` with a card. That is no loosening unseen: without `expectedTotal` there is no card, and the handler refuses such a call of the assistant (`procedures/invoicing.ts:86`), with a test in `run.test.ts`.
- **Reaction.** By the tables `rt_invoice` and `rt_invoice_line`, whatever the features; registered in the three files that `assistant/index.ts` imports. Both sides' cases stand.
- **Restore.** 68 restore, 74 keep, 8 guard, 9 transient, 2 counter, counted from the manifest. `EMPTY_FORMS` and `VERSIONED` have both settings tables. The lines on the knowledge profile
  that look removed in the diff of `record-version.test.ts` stand once, a few lines higher.
- **Export and deletion.** Columns compared by script with the migrations: the four tables of 1520, 1521, 1541 to 1544, the three of 1540 and main's two of 4640: no difference. The purge takes its tables from the catalog.
- **Guard triggers.** The lists of 1540 still let through the columns T15I's credits and payments write on a posted invoice.
- **Regions.** `region-sweeps` (1180 files) and `job-account` (70 jobs) are green. The one job of invoicing starts from events, walks no tenants and names its account. `finance` and `invoicing` open tenant data through the given `db` only.
- **Migrations.** 276 files, green; no number twice in a target. The branch adds 1520, 1521, 1540 to 1544 and changes none of main's.
- **More of the kind the merger found.** Looked for keys twice in every JSON file, in `tenant-tables`, `tenant-rows`, `export-columns`, `names.ts` and the exports of the schema; for lines that stand more often than on either side;
  and for lines a side removed that came back. Nothing further. Catalogs: no key of main or T15I is missing or has another text; T15U's eight other texts are T15I's now.
- **The repaired catalog test.** Not weakened: it skips one file, and a new case fails when anything else uses `us-tax/`. Run by itself: 78 codes, none without a text, no text without a code.
- **`invoicing-upgrade.test.ts`.** Its list has all twelve fields the branch adds to `company`.
- **autobuild/.** T15I's plan, state, briefs, `side/` and hand-over did not slip in: `plan.json`, `state.json` and `steps/` equal T15U's. Its 14 reports did, as said.
- **Documents.** `kpi.json`, `suites.json` and the count baseline are main's; the lock file is main's with `@erp/ledger` for `packages/server`. The lines missing from the shared documents are older wordings or rows closed since.

## Compared

- `git show --remerge-diff` of both merges for packages, tools and docs/OPEN_QUESTIONS.md.
- By script, for every file both sides changed (52 and 53): the lines a side added that the result lacks. All are superseded texts, titles, counts or hashes. `suites.json` was only counted.
- Files one side changed that differ from it: outside `autobuild/` two, `invoicing-upgrade.test.ts` and `invoicing.test.tsx`, both repairs the report names.
- The diff of the result against main for the shared code under `packages/*/src`.

Not run: `assistant-actions` and `feature-keys` (they need the packages; the rows and keys were compared by reading and script), typecheck, tests, K1, K2, K4, the browser suites.
