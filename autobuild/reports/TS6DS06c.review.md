# TS6DS06c · Review

Verify: exit 0
Verify time: 1745 s

(One full run after the last change: `Test Files 1820 passed | 27 skipped (1847)`, `Tests 72796 passed | 50 skipped
(72846)`. Before it, the command of "Done when" ran whole: 33 files, 350 of 350.)

## Problems found and fixed

1. **MUST: an export could read a branch made after the switch, and end `done` with rows missing.** The branches
   are made one per Neon project (the platform's first), across as many slices as they take to get ready, while the
   cursor already holds the database id. When the tenant moved between two of those slices, the source's branch was
   made after the switch and read to the end: whatever was written to the target since is not in it, although
   `exportedAt` is later. Fixed in `lifecycle/branch.ts`: once the branch is ready, the tenant's database is read
   again; if it is another one, the branch is deleted and the source phase begins again. Nothing was read yet, so
   only waiting time is lost. `progress.restarted` is not set in this case.
2. **MUST: a branch left by a holder that died was found again by its name.** With an empty cursor the next holder
   takes the tenant's present database id, but finds the old branch by name. When both databases are in one Neon
   project and the tenant moved in between, the target is then read as it was before the switch: a part of the
   rows, or none. Fixed in `branch.ts`: a second attempt with an empty source state first deletes the branches of
   its operation.
3. **SHOULD: audit rows written while a deletion waited after its tail were deleted without being retained.** This
   step lets a deletion wait for hours or days in `purge` or `platform`; staff who open the tenant meanwhile write
   to its audit log (`staffTenantDb`), and the tail was already written. Fixed in `lifecycle/delete.ts`: such a wait
   is followed by a further tail (`-tail-2` and so on) of the rows from the start of the wait, and a deletion in
   `platform` goes back to the audit tables for it.

Four cases were added to `packages/server-admin/test/lifecycle/beside-move.test.ts`: one for each of 1 and 2, two for
3. All four were red on the step's own source files and are green now; the slowest took 1.3 s in the verify run. For
1 and 2 the stand-in's branch is the same local database, so the cases prove which database and which branch is
read, not a real loss of rows.

Also changed: the headers of both source files, one paragraph of `docs/ARCHITECTURE.md`, two lines at the end of
`docs/DECISIONS.md`. No existing test was changed. No frozen contract file was changed by the step or by this review.

## Left as it is

- The short window at the switch that the step's report names (at most 60 s, between the platform update and the
  source's `moved`): the rows read then equal the target's at the switch. A row written to the target inside it can
  be missed by an export from the live database. Not closed, and no test covers it.
- An audit row written between the end of the tail and the start of the wait is still not retained. That gap (the
  time between two slices) existed before this step.
- `lifecycle/auto.ts` could cancel a begun automatic deletion of a reopened tenant. No procedure reopens a tenant
  today: `tenants.close` is the only one that writes the status, and it keeps `closed_at` of a closed tenant.
- For TS6DS11b: the restore engine takes the tenant's present database id at every call. With a snapshot of
  another database it finds no override and fails `source_failed`; it does not read the wrong one.

## Checked

- The step's diff against each "Done when" item, and the tests that prove them. The red run of the branch case in the
  step's report was not repeated.
- Every use of `databaseId` in `lifecycle` and `restore`, and every caller of `snapshotTenantDb`.
- `beginAgain`: stopped at any point it can be repeated, and a holder that lost its lease stops before it removes a file.
- The deletion's wait in all five phases, the takeover by `tenants.delete`, the cancel, `setRetention`, the notices
  and the alert rule for a deletion that has begun and is `queued`.
- The changed expressions of `logged.test.ts` and the fake of `object-order.test.ts`: no assertion was weakened.
- Licences: nothing was copied, no dependency was added.
- No `vitest` process is left.
