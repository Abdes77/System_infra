# Review of the merge of main 4b92b1610 into TADM (0149639d1)

The merge is sound: one wrong count in a test, one missing test, no fault in product code. No migration was changed.
`git diff --stat HEAD 0149639d1` names 25 files, all under `autobuild/` and `docs/`: lane 2 has the code of the commit.

## Problems

1. **Low, mended in the main checkout, not here.** `packages/server-admin/test/lifecycle/alert-rules.test.ts` expected 10 rules of the
   fleet tick; TADM adds three to `FLEET_RULES`, main five of its own, so it is 13. Git joined it without a conflict. The orchestrator
   mended it at the same time; my edit of that file is taken back, so the lane still has the 10 and fails that one case until the mend
   is joined.
2. **Medium (missing test), mended.** Nothing in `pnpm test` took a tenant with managed accounts through the deletion runner of main.
   `delete-all.slow.test.ts` does it for the tenant's tables only, outside `pnpm verify`; the race tests and `free-half.test.ts`
   call `deleteTenant` alone. New: `packages/server-admin/test/export-delete/ads-lifecycle.test.ts`, an automatic deletion (notice sent)
   with rows in the four tables of 4120, places in all four states, tasks open and done and an invoice line. It is stopped after
   `check`, `retain` and `objects`, after `purge` fails at the end of the last transaction, and runs again to the end. It holds: nothing
   goes before `purge`; the certificate counts the rows of each table; the platform's rows go all together or not at all; the account ids
   stay blocked, closed and watched; nothing of a second tenant changes.
3. **Low, mended.** `docs/ARCHITECTURE.md`, "Advertising: managed accounts", did not say that the tenant's own rows go before the
   platform's, in another phase. Three sentences added.
4. **Low, not mended (a decision of a later step).** The tenant export of main writes every column of every tenant table, so also
   `tenant.ads_deposits.note`, of which 4120 says that it never leaves the staff side. Nothing writes the column yet. See below.

## What was asked, and the answer

- **Order of locks in `deleteTenant`.** Unchanged by the move: tenant's row `for update`, places by id, tasks. Compared with every
  function of 4121 to 4126 and with what main locks on the tenant's row: `experiment_index_put` and the switch of a test (key share, then
  their row; the deletion removes those after the tenant's row), `correctExpiry` and `autoDeletions` (share), `setRetention` (update, then
  the operation, as the deletion does), 3300. None takes the opposite order against a lock of our block. The restore runs now come after
  the tenant's row and not before; no code locks a run and then the tenant.
- **Do the race tests reach the moved function?** Yes. They import `procedures/delete.ts`, which re-exports it: each fault planted in
  `lifecycle/delete.ts` made them fail.
- **Batch purge.** `purge_tenant_batch` runs as the owner of the tables, so the revoked `delete` on `ads_deposits` does not stop it; the
  four tables have no foreign key and no trigger against it, and a primary key of one column (`ads_advertisers`) works.
- **Export.** The table list comes from the catalog: our four are in it, proved with rows by `export-full.slow.test.ts`. Its platform
  list is a chosen one (no routes or OAuth states either); ours are not in it. **Restore:** `keep` in `tenant-tables.ts` and
  `outside.ts`, four entries each. **Retained files:** `RETAINED_ON_DELETION` is empty until part 15; deposits are not in it.
- **Lost lines of main.** `git diff 0149639d1^2 0149639d1` removes lines in three test files, one comment and one import: the totals of
  `tenant-tables.test.ts` (64 to 68, 62 to 66), 5 to 8 rules in `fleet/alert-rules.test.ts`, the list in `client-functions.test.ts` (one
  name more), the comment over `FLEET_RULES`, the import of `export-delete.test.ts`. Nothing is removed under `docs/` or `autobuild/`.
- **`world.ts`.** Main's file whole, plus our three seeds and three entries of the fingerprint.
- **New rules of main.** Typecheck, lint (with floating promises) and all checks pass; the rules for definer functions ran in the
  orchestrator's run of `packages/db`.

Changed:
- `packages/server-admin/test/export-delete/ads-lifecycle.test.ts` (new)
- `docs/ARCHITECTURE.md` (section "Advertising: managed accounts")
- `autobuild/kpi.json` also differs in the lane: written by the orchestrator's K1 measurement, not by me.

Changed in the lane before the full run: packages/server-admin/test/export-delete/ads-lifecycle.test.ts

Lines for docs/DECISIONS.md:
- none

Lines for autobuild/FINDINGS.md:
- TADM-F32, merge of main 4b92b1610 (review): the tenant export (`packages/server-admin/src/lifecycle/export.ts`, `tableShape`) writes every column of every tenant table, so also `tenant.ads_deposits.note`, which by 4120 never leaves the staff side. Nothing writes the column yet. Repair before TADMS26 writes it: leave the column out of the export, as `files.bytes` is, with a test, or decide that the note may be exported and correct the comment.
- TADM-F33, merge of main 4b92b1610 (review; code of main, read, not reproduced): `trials.extend` (`packages/server-admin/src/procedures/trials.ts`) locks the tenant's row and then its `tenant_billing` row; `deleteTenant` deletes `tenant_billing` first and locks the tenant's row later. The two at once for one tenant can deadlock; PostgreSQL ends one, and the deletion tries again. Older than this merge. Repair: lock the tenant's row at the start of the transaction of `deleteTenant`.

For later steps:
- TADMS23b: the deposits and balances are gone when `deleteTenant` runs, and `purge` may lie hours before it. `leftMinor` must be read before the phase `purge` and kept outside the tenant's tables (the cursor of the operation or the slot). The phase `check` is the place to refuse; an automatic deletion has nobody to answer to, so say what it does then (wait, or fail with an alert).
- TADMS23b: main's `tenants.close` now sets a new `closed_at` when a reopened tenant is closed again. The note of TADMS05c (review) that it keeps the old one is out of date; the `closed_at` of the slots must still be cleared by whoever reopens a tenant.
- TADMS23b: by the automatic deletion a tenant goes 30 days or more after its closing as a rule, so `closed_at = now()` on a slot that no look has dated skips that whole time. The repair noted by TADMS05c is needed before the job of TADMS24b runs.
- TADMS23b: an operation that throws five times in a row ends as `failed`: a refusal is an answer of the runner, never a throw.
- TADMS26: see TADM-F32 before `deposits.settle` writes a note.

Ran:
- `vitest run .../ads-lifecycle.test.ts .../lifecycle/alert-rules.test.ts`: alert rules passed (with my edit to 13, since taken back); the new test failed, because it threw five times in a row (see above). The test was corrected, not the code.
- `vitest run .../ads-lifecycle.test.ts`: passed.
- With `ERP_SLOW_TESTS=1`: `delete-all.slow`, `export-full.slow` (server-admin) and `purge-all.slow` (db): 3 of 3 passed.
- `vitest run packages/server-admin/test/export-delete`, `lifecycle/{delete,auto,export}.test.ts`, `server/test/advertising/managed/free-half.test.ts`: 12 files, 132 passed.
- `autobuild/steps/phases.sh`: first typecheck failed on a type in my new test (mended); then typecheck, lint and check exit 0.
- Faults planted in `lifecycle/delete.ts`, each taken out again (the file is byte for byte as committed). Against the four race files: no lock on the tenant's row (24 cases failed), places locked without order (3), tasks before the tenant's row (7). Against the new test: purge passes over `ads_deposits`, invoice lines removed outside the transaction, tasks stay, slot not closed: caught each time. A first form of the invoice fault hung by itself and was stopped after 240 s; no row of it is left in `erp_test`.
- Not run by me, reported by the orchestrator on this tree: `packages/db` (4101 passed); `packages/server-admin`, `server/test/advertising` and `server/test/isolation` (6313 passed, 8 skipped, the one failure of problem 1); K1 (0 leaks in 3695 cases, 134 of 134 tables). Not run: a full `pnpm verify`, `pnpm test:split`, browser suites.

Read:
- whole: `packages/db/migrations/tenant/{1135,4120}`, `platform/{4121,4122,4123,4126}`; `packages/server-admin/src/lifecycle/{delete,alert-rules}.ts`, `src/procedures/delete.ts`, `src/restore/outside.ts`, `src/fleet/ads-task-rules.ts`; `packages/db/src/purge.ts`; `test/export-delete/ads-{slots,look,watch}-races.test.ts`, `test/lifecycle/{delete-support.ts,delete-all.slow.test.ts,export-full.slow.test.ts}`; `packages/db/test/lifecycle/support.ts`; `packages/server/test/isolation/whole{,.test}.ts`; `tools/standby/tables.mjs`; `autobuild/steps/TADMS23b.md`
- in part: `src/lifecycle/{retained,auto,export,tick,operations}.ts`, `src/procedures/{lifecycle,trials,tenants}.ts`, `platform/{1130,4303}`, `test/lifecycle/{delete,auto,alert-rules}.test.ts`, `test/export-delete/{export-delete,ads-tasks-races}.test.ts`, `test/experiments/procedures.test.ts`, `free-half.test.ts`, `world.ts`, `docs/HOWTO.md` (definer functions, alert rules), `docs/ARCHITECTURE.md` (managed accounts, alerts)
- as differences against both parents: the 22 files of the combined diff; against main every removed line of the tree. By search only: the other locks on the tenant's row in `packages/db/migrations`, `server-admin/src` and `server/src`.
