STATUS: DONE

# TS6DS06c · An export and a deletion whose tenant moves

Verify: exit 0
Verify time: 1789 s

(One full run after the last change: `Test Files 1820 passed | 27 skipped (1847)`, `Tests 72792 passed | 50
skipped (72842)`; typecheck, lint, check and test ok. This step adds no skip.)

## Done when

- **The named tests pass.** The command of the brief was run once whole, before the last corrections: 343 of 346
  passed. The three failures came from this change and were corrected: a comment that named `getTenantDb` (the
  source guard of `logged.test.ts`), and the fake database of `object-order.test.ts`, which knew the tenant's row
  only by the old text of the query (two cases). Afterwards `packages/server-admin/test/lifecycle`,
  `export-delete` and `tenant-access` were run again (188 of 188). In the verify run all 33 files of the command
  passed: 346 of 346, none skipped.
- **The new cases, on target `multi`, the route changed by the test between two slices**
  (`packages/server-admin/test/lifecycle/beside-move.test.ts`, 7 cases, slowest 2.4 s in the verify run). The test
  plays the switch as design 2.21 step 4 orders it: `platform.tenants.database_id` first, then the source's
  hosting row `moved`.
  - *A `branch` export*: all 7 rows of the source and their bytes, none of the 4 that only the target has.
    **Red before the repair**, on the source as it was:

    ```
    × from a branch: has every row of the source and none of the target 2424ms
    AssertionError: expected [ …(7) ] to deeply equal [ …(7) ]
        "…-76f6-…", "…-76f7-…", "…-76f8-…",
    -   "…-76f9-…", "…-76fa-…", "…-76fb-…", "…-7006-…",      (rows of the source: missing)
    +   "…-7007-…", "…-7008-…", "…-7009-…", "…-700a-…",      (rows of the target: in the file)
    ```

    The export ended `done` with those rows. (Ids shortened here.)
  - *A `live` export*, two cases: the switch inside a table, and after the last table before the manifest. It begins
    again once; the partial file existed at the switch and is gone after it; the file has exactly the target's
    rows, each once; every count of the manifest equals the target's table and the lines in the file.
  - *A deletion in `retain` and in `purge`* that meets an open move: `queued` for an hour with `waiting:
    'move_open'`; the files (size and time), the registered archives, the audit rows and the file rows are the same
    before and after, also at a second look; it ends `done` once the move is closed, each audit row kept once.
  - *A move switched a minute ago*: it waits until 2 minutes after the switch, then deletes.
  - Added: a deletion whose tenant moved while it waited in `purge` empties the new database.
- **No assertion of an existing test was removed or weakened.** Callers of `snapshotTenantDb` pass the database id;
  `branch.test.ts` now also expects that id in every snapshot read and in the `live` state; two expressions of
  `logged.test.ts` name the changed lines; the fake of `object-order.test.ts` answers the new query. Two cases were
  added to `snapshot.test.ts` and one to `procedures.test.ts`.
- **Typecheck, lint and check pass** (in the verify run: 25 s, 10 s, 119 s).

## Deviations:

- Two files outside "Owns" were changed, because a deletion that waits in `queued` halfway could otherwise be
  undone or passed by: `lifecycle/operations.ts` (`cancelOperation` refuses it) and `procedures/lifecycle.ts`
  (`setRetention` leaves it). `deletionRunning` in `export.ts` counts it too, so no export starts on a tenant whose
  rows are partly gone. One shared condition, `DELETION_BEGUN_SQL`; a line in `docs/DECISIONS.md`.
- After a wait the deletion compares the tenant's database with the one in its cursor and reads the purge list
  again when it changed: the list was made in the old database.
- `liveSource` keeps the database id as well, so a runner given that source also notices a move.
- `packages/db/src/tenant-db.ts`: one comment (who uses `databaseIdOf`). `docs/ARCHITECTURE.md`: the signature and
  one paragraph.
- `docs/design/part-11.md` and `part-38.md` still show `snapshotTenantDb` without the database id; a step may not
  edit them.

## Findings:

- **A short window at the switch.** Between the platform update and the source's `moved` a process may still read
  the source by its kept route (at most 60 s, normally the milliseconds between the two statements). An export that
  begins again just then may read its first pages, and its table list, from the source. Those rows are read-only
  and equal the target's at the switch, as design 2.21 says, but a row written to the target in that window could
  be missed. If the list names a table the target lacks, the export fails; it does not end `done`. Not closed here:
  it needs the kept route dropped, or the database checked in each read. No test covers it.
- `lifecycle/auto.ts` still cancels a queued automatic deletion of a tenant that is no longer closed, also one that
  has begun. Today no procedure reopens a tenant; the step that adds one should use `DELETION_BEGUN_SQL` there.
- In the verify run, beside all other files, four existing cases of the named folders took over 5 s:
  `source.test.ts` 10.8 s, `swap.test.ts` 6.6 s and 5.4 s, `tenant-restore.test.ts` 5.1 s. They are restore cases,
  none of them new; whether they were as slow before was not measured.
- Each finished deletion of the new tests leaves its `platform.staff_audit` row in `erp_multi_platform`, as
  `delete.test.ts` does on `test`: that table has no tenant column to clean by.

## Skipped:

None by this step. No account or key was needed; the Neon branch is the stand-in `tools/neon-mock`, whose branch is
the same local database, so a real copy of a moment was not tried.

Reuse (rule 14): platform-specific code, so no search was made; Neon client, snapshot reads, `multi` helpers and
test helpers are the existing ones. No screen was left out.
