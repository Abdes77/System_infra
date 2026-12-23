STATUS: DONE

Migration 3812 re-creates `tenant_fn.rule_of_restore`: the restore functions leave `record_type_placements`,
`record_type_columns` and `record_type_move_dirty` alone, and `records` and `record_index` of a workspace in the layout
`split` (by its own row, else by the default of its database). A diff of the function body against 3811 shows one
declared variable and the two rules before point 3, nothing else.

**Where the work comes from.** The code, tests and documents were in the tree when this attempt began: the parked
attempt's work (`autobuild/failed/TS10BS09a-parked.wip.patch`), line for line. This attempt read it against the brief,
found nothing to change, and ran every proof below itself.

Verify: exit 0

(One run of `pnpm verify`, 1,807 s: 1,555 files and 60,105 tests passed, 26 files and 48 tests skipped as in the suite;
typecheck, lint and check in the same run. No code, test or document was changed after it; only this report was
written.)

## Done when

**1. Failed first.** The parked attempt left no record of its failures, and 3812 was already applied to the local
databases. So the body of `rule_of_restore` of 3811 was put back in `erp_test`, the new test file was run, and the body
of 3812 was put back (same owner, grants and `md5(prosrc)` as in `erp_dev`, where it came from the migration). This shows
the failures on 3811; it is not proof that the parked attempt wrote its tests before 3812.

Failed first: `pnpm test packages/db/test/restore/placements.test.ts`, 4 failed, 2 passed:

- "the restore functions cannot make, change or delete a placement or a column row": a forged `moved` row was inserted,
  replaced (`deleted 2, inserted 1`) and merged (`inserted 1`); a `flagged` row became `moved`; a `moved` placement got the
  table `rt_m_ffff...`; an empty page deleted the `moved` placement; a `live` column row was inserted; a requested column
  got the index state `ready`; an empty page deleted the `live` column; a note was forged and deleted
- "the old record tables of a split workspace cannot be written through the restore functions": the forged rows were
  written (`deleted 2, inserted 3`), and after the revert the old table held `both v99 forged` instead of `both v3 new`
- "the same for a workspace without a state row, whose old records survive the revert": after the revert the old table held
  `both v99 forged`, `forged v1 forged` and `oldOnly v99 forged`
- "a swap that names them restores every other table": the five tables were rewritten (`deleted 2, inserted 1` each)

The two that passed on 3811 are the controls for what must not change: "a workspace in the old layout gets its old record
tables back" and "the purge still deletes them".

**2. Migrations.** `pnpm db:migrate`, `pnpm db:migrate --target test`, `pnpm db:migrate --target moved --no-generated`:
exit 0 each, `0 file(s) applied` (3812 was applied before; its recorded hash is that of the file). `pnpm
check:migrations`: `migrations ok: 151 migration files`, exit 0.

**3. Tests.** `pnpm test packages/db/test/restore packages/db/test/contract packages/db/test/records-revert.test.ts
packages/server-admin/test/restore packages/server/test/isolation/tenant-restore.test.ts
packages/server/test/isolation/record-storage.test.ts`: exit 0

    Test Files  26 passed (26)
         Tests  1705 passed (1705)

All six titles of the brief are in `placements.test.ts`, word for word, and pass. Two more runs, over
`packages/db/test/restore`, `swap.test.ts`, `other-tenants.test.ts` and `tenant-restore.test.ts`: with the default `legacy`
(`RECORDS_TEST_LAYOUT=legacy pnpm test ...`) and with separate databases (`pnpm test:split ...`), 70 of 70 passed each.

**4. Record line.** The CONTRACT line of `docs/contracts/tenancy.md` at the end of `docs/DECISIONS.md` names
`autobuild/reports/TS10BS09a.review.md`. That review does not exist yet: it is the reviewer's. `pnpm check:frozen`:
`frozen ok: 53 frozen files match the manifest`.

**5. Checks.** `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.

Deviations:

- `record_type_move_dirty` is not narrowed by a trigger, though the brief says the triggers of 3301 narrow all three:
  3301 has none on it, and `erp_admin` may insert and delete notes there by itself. So 3812 stops the restore functions
  from writing notes, but not `erp_admin` directly. The table is left alone as asked; the list in `rule.test.ts` names for
  it the trigger of 3302 on `records_v2` that writes the notes (DECISIONS line).
- `functions.test.ts` pins its tenant A by inserting the state row as the migrator, not with `setRecordStorage`: that tenant
  has no platform row to find its database by (DECISIONS line).
- The comment of 3811 still says of `leave` "no table yet". 3811 may not change; the comment of 3812 describes the new
  state.

Skipped: none.

Rule 14: no search, as the brief says. Rule 16: no screen left out.

For the reviewer: the changed frozen file is `docs/contracts/tenancy.md` (§2.5). `autobuild/state.json` also differs in the
tree; that is the orchestrator's change, not this step's.
