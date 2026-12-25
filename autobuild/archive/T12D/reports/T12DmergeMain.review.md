# T12D, merge of main (c4b798c4c): independent review

The reviewer did not see the work. Reviewed: the merge's own decisions (`git show --cc c4b798c4c`), the track's changes, and main's new code that the track's rules must reach.

## Problems found

1. **SHOULD, fixed. `print.outputAttach` went round the `export` check.** `print.outputDownload` refuses a file whose record the person may no longer export, but the same file could be attached to a record and downloaded there, by every reader of that record. Attaching now goes through the same helper (`needExport` in `packages/server/src/procedures/print.ts`): `FORBIDDEN`, after the copy rule and the report refusal, before the field checks. The gap was the track's own, not made by the merge. Test: "refuses outputAttach with FORBIDDEN while the record is not exportable" in `packages/server/test/print/export-action.test.ts`, with a control that attaches once the record is exportable again. Without the fix it answers 200.
2. **SHOULD, fixed. The merged contract did not cover main's report files.** permissions.md §3.11 said every server PDF needs `allows(typeId, 'export', recordId)`; a report file is about no record. The clause now says how report files are built, and that giving a file again (download or attach) needs `export`. Contract line added to `docs/DECISIONS.md`.
3. **NOTE, fixed. Untested meeting point in `csv.ts`.** Nothing proved that main's `records.exported` audit row counts the exported rows and that a refused export writes none. Both are now asserted in `packages/server/test/csv/csv-export-action.test.ts`. The code was already right.
4. **NOTE, fixed. Documents out of date after the merge.** `docs/HOWTO.md` said no field has tags yet and that a printed file reads as the person; `docs/ARCHITECTURE.md` did not name the export narrowing; the comment of `outputAttach` in `packages/api-contract/src/contract/print.ts` lacked the new refusal.

## Reported, not changed

5. **SHOULD, on main alone.** Made files store and compare `permissionsVersion` without the attributes hash (`procedures/print.ts`, `procedures/reports.ts`, `print/outputs.ts`, `print/render.ts`, `reports/export.ts`). A change of someone's units or groups alone therefore does not make their report file `print_stale`, against permissions.md §5.2 and §7.5. A file about one record is still re-checked on that record. Found by reading; not reproduced with a test.
6. **NOTE, known gap of the track** (already in `docs/DECISIONS.md`, T12DS06). `members.setRoles` and `members.remove` read the manager roles before they take the role lock, so a publish at the same moment can make `last_admin` judge by the older configuration. I read the code and the line is accurate.
7. **NOTE, for T20B.** Portal users have a `role_ids` column, but nothing on main writes it or builds a policy from it yet. The step that does must call `covers` (design part 20, 2.17).
8. **NOTE, for T21C.** The offline queue engine holds the values a person typed, with no look at tagged fields. Only an in-memory storage exists today; a storage on the device must decide this (permissions.md §5.3).
9. **NOTE.** `mayWrite` (main, `packages/records/src/store/rights.ts`) and `store.allows(type, 'update' | 'delete', id)` answer nearly the same question; they differ on an unknown type (`false` against `NotFoundError`). A later step can merge them.

## What was checked

- **Hand-merged files.** `records/src/store/index.ts` keeps the totals memory with `forgetting` and `allows`. `csv.ts` keeps `action: 'export'` on both list calls and the audit row. `docs/DECISIONS.md` and `autobuild/FINDINGS.md` lose no line of either side. The added sentences of main in permissions.md §5.2 and records.md §6.7 do not contradict the track's clauses.
- **`reports/export.ts`.** The policy and the store given to `buildPrint` are both narrowed; rows, totals, formulas and labels are read through them. With the narrowing taken out, three of the four cases of `reports/export-action.test.ts` fail, as they should.
- **Main's new code**, searched for policies built from roles, role writes, publishes, files, caches and field answers:
  - The totals memory key holds the compiled read rule, its parameters, the hidden fields and the configuration version.
  - The change feed answers through the caller's own store.
  - Offline settings use `publishedHolder` (tags expanded) and `effectivePolicy`.
  - The inbox AI procedures decide with the caller's policy or `recipientAccess`.
  - Provisioning and the acceptance of an invitation are the only other role writers; the invitation is checked when it is made.
  - `builder.publish` and `builder.rollback` are the only tenant publishes, and both run the delegation check on both storages.
- **Commit d4e1274be.** The new test is right: it proves the patch reaches the live body, then that widening by a patch and unsetting a tag rule are refused, and that a rename is not. Its DECISIONS line is item 6.

## Commands

- `pnpm typecheck`, `pnpm lint`, `pnpm check`: pass.
- `pnpm vitest run` over permissions, config, builder and the server's workflows, procedures, csv, print, reports, isolation, feed and offline tests: 13,409 passed, 4 skipped, 1 failed. The failure was `packages/server/test/isolation/changes.test.ts` (`feed.expire()`), "canceling statement due to lock timeout". That file is main's and touches nothing changed here; run again with a few other files it passed. I take it for lock contention under load, but did not trace the lock.
- The named-actions, totals-access, api-contract and csv export files passed after the last edit. `pnpm verify` was not run, as instructed.

## Frozen contract files

Changed in this review:
- `docs/contracts/permissions.md` (§3.11)

Merged from both sides:
- `docs/contracts/permissions.md`
- `docs/contracts/records.md`

Taken from one side only:
- `docs/contracts/configuration.md` (the track's)
- `docs/contracts/tenancy.md` (main's)
- `packages/db/test/contract/client-role.allow.json` (main's)
- `packages/db/test/contract/platform-api.test.ts` (main's)
- `packages/db/test/contract/write-path.test.ts` (main's)
- `packages/server/test/contract/auth-routes.test.ts` (main's)
