# T15D merge 6 (main 3709b473e): independent review

Reviewed on 25 December 2026 by an agent that did not see the work: commit e6c219349 (parents 6f11fea28 and 3709b473e, base 8bd90d915). The later merge 9d38f8b31 (board tool only) was not looked at.

## Verdict

**Approved, with one correction in a test.** No product code was changed.

- **Order in the swap: right.** Every write of the app (posting, line write, `lockPeriod`, stored files) goes through `commitChange` and holds the records lock shared; the swap takes it exclusively before its first row lock, so none of them can meet it in a deadlock. The prints of the `guard` tables are taken under that lock, before the hooks' `before`; the comparison comes right after the rows are replaced and before the versions, the configuration, the imports, the totals and the hooks' `run`.
- **A `before` that writes a guard table** (its contract says it only reads): an added row refuses the run (`deleted` differs from the print); a changed row is put back with the rest, so the table is as it was before the hook. Reasoned from the code, not run.
- **Retries:** each try locks and prints anew, so nothing stale is compared.
- **The lock order in the head comment is true**, the sixth place too. `storage_state` and `document_renders` get no lock: neither app role may update them (read from the database).
- **"T15D merge 6" in docs/DECISIONS.md is right, also after an undo.** Only tables of kind `restore` are raised. A scratch test (removed) ran two complete restores over posted invoices: rows and versions of `rt_invoice`, `rt_invoice_line`, `rt_invoice_tax` and `period_locks` stayed the same and the second run was not refused. It went to the same point twice, not to `undoAt`; the comparison of the guard tables is the same one.
- **Files both sides changed (20):** line counts of base, both parents and the result compared by script. Nothing lost or doubled in code, tests, locales and documents; the only differences are the new decision and the renumbered lock list. `inbox/ai/kpi.test.ts` equals main's. `autobuild/kpi.json` and `docs/acceptance/suites.json` hold main's readings where both had one.
- **New server code of main:** none of it writes, reads, counts or deletes invoices, lines, tax rows, stored files or period locks. The role review and `point.ts` read keys, portal users, webhook endpoints and the outbox; the removal of a tax registration only gained its version in the audit entry.

## Correction

`packages/server-admin/test/restore/swap.test.ts`, case "V: an invoice paid by a transaction that locks a second one while the swap waits". It proves that guard rows are locked by id. Since the merge the swap is tried again after a deadlock (40P01), so the case passed with the wrong order too. The client now waits past `deadlock_timeout` before it pays, so a deadlock ends the payment and shows. With the wrong order: 32 of 32 passed before, red now.

## Faults planted (one at a time, each undone)

| Fault | Result |
| --- | --- |
| guard rows locked by place (`ctid`), not by id | **green before the correction**; red after (that case; the next one falls with it, `run_open`) |
| the comparison's refusal removed | red, 4 |
| the raise takes `guard` tables too | red, 2, but by a side effect; the scratch test shows it directly (the first real run ends `failed`, `internal`) |
| audit: `versions` of a restore not hidden | red, 1 |
| audit: the row of a stored document file not cut | red, 1 |

## Tests run

Passed: restore `swap` (again whole after the correction, 32) and `record-version`, audit procedure, billing-stage matrix, tenant tables, i18n; type check of `server-admin`, biome on the changed file. Not run: `pnpm verify`, e2e, KPI, the other restore files.

## Not read

The screens (`apps/client`, `packages/blocks`, `packages/runtime`) and their tests, seeds and tools beyond a look at the restore rehearsal; `autobuild/`; the guard triggers of 1510 to 1515 beyond their grants and declarations; the generated readings line by line.

## Points for others

1. No test in the tree restores a tenant with posted invoices to the end and compares their versions, then undoes it. The claim holds today; a case in `swap.test.ts` would keep it.
2. K1 in `autobuild/kpi.json` is main's reading (133 tables, 316 procedures), taken without this track's tables. It needs a run on the merged tree.
3. The swap reads every `guard` row twice, for the two prints, while the tenant's writes wait. With very many invoices this adds to the wait; not measured.
