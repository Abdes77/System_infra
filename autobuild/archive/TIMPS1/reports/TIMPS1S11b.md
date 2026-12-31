STATUS: DONE

# TIMPS1S11b: what a restore does to the versions an import remembers

What changed:

- The ledger's column is `written_version` (migration 4003 itself, schema, `settle.ts`, `mark.ts`, tests). `LedgerRow.version` stays, by an alias.
- `intake.stop` moves the link of every record nobody wrote after the link's number to the record's new version. "Nobody wrote" means: no row of `record_versions` above that number. One statement per table of records.
- `setLinks` (`packages/server/src/intake/settle.ts`) asks the same after it moved the links, so a write settled only after the restore ends at the present version too.
- New in `packages/records/src/store/written.ts`: `untouchedSince` (that question, for the settling) and `recordTables` (the record table of the tenant's layout and the typed tables).

## Done when

1. **`pnpm test packages/server-admin/test/restore`**: exit 0, 19 files, 185 tests, the five of MERGE_226.md among them. `versions.ts`, `swap.ts`, `replay.ts`, `swap-support.ts`, `swap.test.ts` and `other-tenants.test.ts` are unchanged (`git diff` names only `restore/intake.ts` and `test/restore/intake.test.ts` there). After that run only comments of `restore/intake.ts` and the line break of one SQL condition in `mark.ts` changed; `intake.test.ts`, `swap.test.ts` and `other-tenants.test.ts` ran again and passed.
2. **New tests**, listed under "Red before". Both layouts, both kinds of record table.
3. **`packages/server/test/intake packages/db/test packages/server/test/isolation/intake.test.ts`**, run together with `packages/records/test/written.test.ts` and `restore/intake.test.ts`: exit 0, 236 files, 6,809 tests, 278 s. `isolation/fence.test.ts` does not exist and is left out.
4. **`timps1-gate.mjs cases 1 3 8 9 10 11 15 16`**: exit 0, `cases: ok`. **`fences`**: exit 0, `fences: ok`.
5. **`tools/verify.mjs --only typecheck`, `lint`, `check`**: exit 0 each, on the final tree.

The whole `pnpm verify` was not run, as the brief says.

Red before:

In `packages/server-admin/test/restore/intake.test.ts`, each for the split and the legacy layout:

- "each row of the ledger says the version its write made, or none, as at the point": run with the old column name; every row said 4 instead of 1, 3 or none.
- "a restore: an untouched record is known as untouched, one a person changed is not": without the hook's statement the links of the untouched records stayed at 1 and 3, below the raised record; so did the one of the record changed only after the point.
- "what was written before the point and is settled after it": with the hook but without the repair of the settling, the new record's link was at 1 and the changed one's at 2, both below the record.
- "the first import after it moves the link of a record only the import wrote": without the hook the links stayed at 1 and 3. With the hook this case needs no repair of its own: the link holds the raised number, and the write makes the next one. It stayed red without the settling's repair only through the two late records of the case before.
- "a second restore: the same, also for a link that holds a number the first one gave": red without the hook (links at 1).
- "another tenant's links and ledger are as they were": never red. It guards; it cannot show the fault.

In `packages/server/test/intake/settle.test.ts`: "settled after a restore raised the record: at its version when nobody wrote since": without the repair the links were at 1, 3 and 3 instead of 9. Its three records a person changed (before the write, after it, after the restore) stay behind.

In `packages/records/test/written.test.ts`: `untouchedSince` (8 cases) and `recordTables`. New functions, so no red run before; they fail when a condition is taken out (below).

Conditions taken out one at a time, then put back:

| Condition | Result |
| --- | --- |
| hook: history; its record id; `>` made `>=`; type; typed tables; json table | tests fail, each |
| `recordTables`: the layout | tests fail |
| `untouchedSince`: history; its record id; type | tests fail, each |
| hook: `tenant_id` | **no test fails**: row security keeps the statement to the tenant. The condition stays for the index and the rule. |

Not taken out: the type inside the two history conditions (it is there for the index), and the tenant in `untouchedSince`.

## Cost

Measured once in a rolled-back transaction, as `erp_admin`, with 20,000 links, 100,000 records and 300,000 history rows: 0.63 s in the split layout before the tables were analysed (the state right after a swap), 0.34 s after; 0.24 s in the legacy layout (analysed). The statement for `rt_sample`, empty: 0.03 s. It reads much of the tenant's history when the planner chooses a merge or a hash, so it grows with the tenant, not only with the links.

For the chain session:

- The column is `tenant.intake_writes.written_version`. TIMPS2 and TIMPA must use that name in their SQL; `LedgerRow.version` is as before.
- TIMPS2 may rely on this: when a run is settled, a link's `record_version` equals the record's `version` exactly when nobody but the import wrote the record since, also after restores. Lower means changed here.
- TIMPS2 may not rely on `written_version` as the version of the record now: after a restore it lies below it. It is for finding the row in the history. Part 40 (design, the undo of an `update`) passes `expectedVersion: version` from the ledger; after a restore the store refuses that, because the history has a gap (KR3-17). For a record whose link equals its version, the undo should pass the record's present version.
- Settle older runs of a project before a newer load of it is settled (the preview does so by design). In the other order an untouched record stays marked as changed here: the safe mistake. Read, not tested.
- Any database migrated with the old 4003 refuses to migrate and must be made anew. I dropped and rebuilt `erp_test`, `erp_multi_*`, `erp_moved_*` and `erp_dev` here (`erp_dev` held no tenant).
- `docs/design/part-40-core.md` still says `version`; CORRECTIONS 12 covers it.

Deviations:

- Two files outside "Owns" had to change. `packages/server/src/intake/mark.ts` reads the ledger's column. `packages/records/src/store/written.ts` (with its export and test) holds the question about the records, because rule 14 of the brief wants record data read through the record store.
- The brief names `erp_test` alone to be made anew. The other local databases had the old migration too, and the test setup and `db:migrate` refuse them.
- Deleted records have no condition of their own: a deletion leaves a history row above the link. The test holds a deleted one.
- Generated tables (`rt_m_...`, part 33) are not followed, as no record is read from one yet. DECISIONS says who adds them.

Rule 14: nothing generic in this step, so no search was made.

Skipped: none.

Note of the orchestrating session: attempt 1 was refused only because two labels stood as headings; they were turned into label lines, nothing else was changed.
