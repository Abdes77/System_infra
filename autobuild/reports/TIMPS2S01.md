STATUS: DONE

Verify: exit 0 in 5064 s (tenants 259 before, 222 after; run of TIMPS2S01, tree 351029603863)

# TIMPS2S01 · What exists, a loaded run, and the attack cases first

Attempt 4. The work of the earlier attempts was read against the brief and kept as it was; this attempt changed only this report. `autobuild/steps/TIMPS2S01.md` was not touched.

Made: `packages/server/test/intake/loaded-run.ts` with `loaded-run.test.ts` (6 tests), `intake-cases/undo.ts` (18 tests), `intake-cases/undo-mark.ts` (4), the mount in `isolation/intake.test.ts`, `part-40-undo-oracle.ts` and `part-40-undo.test.ts` (54 roles of 8 rows each, on both storage layouts), `INTAKE_CASES=` in `.env.example`, three lines in `docs/DECISIONS.md`. No product code.

## Done when

1. `node autobuild/steps/timps2-gate.mjs beside packages/server/test/intake/loaded-run.test.ts packages/server/test/isolation/intake.test.ts packages/permissions/test/matrix/part-40-undo.test.ts` exits 0:

       Test Files  3 passed (3)
            Tests  190 passed (190)
       timps2-gate beside: ok

2. `node autobuild/steps/timps2-gate.mjs red case matrix mark list TIMPS2S01` exits 0:

       expected red, case: 18
       expected red, matrix: 54
       expected red, mark: 4
       timps2-gate red: ok

   `node autobuild/steps/timps2-gate.mjs fences` exits 0: `timps2-gate fences: ok`.

3. The line `Reused:` is below; the gate wrote the titles at the end of this file.

What the red run does not prove: every `case` and `matrix` test stops today at the owner's own `intake.undo.start` (404), so what each asserts after that call has never run. S05 is the first to run it. The parts that do run now are held by green tests: the oracle against `remove` and `update` of the record store (54 roles, both storages), and the loaded run against `settleRun`. The four `mark` cases run to their last assertion.

## The whole run

A whole `pnpm verify` of exactly these files ended with exit 0 at 06:14 UTC on 30 December 2026 (6,475 s; 146,907 tests passed, 89 skipped; tree 88fcd939d6d8). It was started before this attempt's checks. The `run` command was given again at the end, as the brief asks; it does not repeat a tree that passed.

Three whole runs before it were red, none in a test of this step:

| Run | Red | What became of it |
| --- | --- | --- |
| a5c8bedecc5e | `ads-wire-google/test/media.test.ts`, stack overflow in the test's `jsonBody` | repaired in commit d4d0c906cd |
| | `server-admin/test/revenue/deletion.test.ts`, 4 tests, a foreign key of `funnel_events` | not red in the three later runs; the cause was not looked for in this attempt |
| | `ads-text/test/hardening.test.ts`, 201.2 ms where 200 is the limit | not red in the three later runs; a time limit missed by 0.6 % |
| 59ea71ee6669 | `media.test.ts` again | as above |
| | `server/test/isolation/platform-api.test.ts`, `billing_advance` | not red in the two later runs; not repaired here |
| 2dd3fa4863e5 | `tools/test/verify-no-browser.test.ts`, over its 5 s | repaired in commit 3461bcb885 |

## What exists for the undo

Reused: no new code and no new npm package is needed for the pieces below. Rule 14: platform-specific, nothing searched.

| Piece | Function | File |
| --- | --- | --- |
| Removing a record | `store.remove(typeId, id, { expectedVersion, commandId })` | `packages/records/src/store/write.ts` |
| Writing old values, merged with later saves | `store.update` (`changedSince` decides the merge) | the same; `store/history.ts` |
| Old values | `store.history` (`history`), only what its reader may see | `packages/records/src/store/history.ts` |
| Which creates and updates were made | `writtenBy`, by command id | `packages/records/src/store/written.ts` |
| Which writes were made, deletions too, and by whom | `versionOfCommand` (the first version with the id, of that person); `versionActorOf` (who wrote a version) | `packages/records/src/store/history.ts` |
| Whether a record is as a write left it, after a restore too | `untouchedSince` | `packages/records/src/store/written.ts` |
| Whether something points at it | none for every delete rule; `blockedBy` is the one to follow (S02) | `packages/records/src/store/links.ts` |
| Ledger rows still open | `settleRun`; `ledgerOf` reads them | `packages/server/src/intake/settle.ts` |
| Own project and run, start of a run | `ownProjectForUpdate`, `ownRun`, `startIntakeRun` (takes `undoesRunId`, refuses `run_active`), `change`, `runChanged` | `packages/server/src/intake/store.ts` |
| Cancel and sweep of an undo | a line in `RUN_JOBS` | the same |
| Slices, account, rights of the moment, `no_access` | `takeUp`, `endRun`, `moving`, `noteDropped` (they use `recipientAccess`: the owner's store and rights, new in each slice) | `packages/server/src/jobs/intake-run.ts` |
| A commit that does not end the run | `commitInSlice`; `saveProgress`, `saveCursor` | `packages/server/src/intake/collect.ts`, `store.ts` |
| Length of a slice | `SLICE_MS` (4 s) | `packages/server/src/limits/bulk.ts` |
| Quiet writes | `importMarkOf`, `isQuiet` (S02b adds the rule for `undo_command_id`) | `packages/server/src/intake/mark.ts` |
| Notices | `defineNotificationKind`, `notify` with a `dedupeKey` | `packages/server/src/notifications/{kinds,notify}.ts` |
| Reading what a person may read now | `store.getMany` | `packages/records/src/store/get.ts` |

For S03: design 5.6 lets the phase `ids` ask `writtenBy` which writes of an earlier undo were carried out, but `writtenBy` leaves removals out by design. For the removals `versionOfCommand` answers.

Deviations:

- The cases of the mark ask `isQuiet` itself and not a published workflow; a second load follows the project's link and leaves its plan; a created record "of another person" gets its owner by SQL, since a hand-over through the store is a write. The reasons are the three TIMPS2S01 lines of `docs/DECISIONS.md`.
- Beyond the cases of the brief: a list of references that points at a record, a record that was there before the import (case 12), a colleague's write before the undo's own and a deletion with the undo's id (mark).
- Two tests of main outside this track's ground were repaired on this branch in commits of their own, before this attempt: d4d0c906cd (`packages/ads-wire-google/test/fields.ts`, `json-body.test.ts`) and 3461bcb885 (`tools/test/verify-no-browser.test.ts`). Their messages say that chain D agreed.

Skipped: none.

<!-- expected red, written by timps2-gate.mjs -->
- TIMPS2 case 1: intake.undo.start by a colleague and an administrator with the owner's ids answers as for unknown ones
- TIMPS2 case 1: intake.undo.kept by a colleague and an administrator with the owner's ids answers as for unknown ones
- TIMPS2 case 1: the right project with another project's run, and that run's project with the first one's, are unknown
- TIMPS2 case 1: an event of A that names a waiting undo of B or C removes nothing
- TIMPS2 case 1: an event that names an undo that is over, a load or no run removes nothing
- TIMPS2 case 5: the owner leaves the workspace after the start, and no record is removed
- TIMPS2 case 5: the owner loses the right to delete between two slices, and what is left is kept as forbidden
- TIMPS2 case 12: without the right to delete every created record is kept as forbidden, one something points at too
- TIMPS2 case 12: a pointer with block from a record outside the run keeps the record and stays as it is
- TIMPS2 case 12: a pointer with clear from a record outside the run keeps the record and stays as it is
- TIMPS2 case 12: a pointer with cascade from a record outside the run keeps the record and stays as it is
- TIMPS2 case 12: a pointer with clear in a list of references from a record outside the run keeps the record and stays as it is
- TIMPS2 case 12: a record a person changed since the import stays as they left it
- TIMPS2 case 12: a record the ledger of the run does not name as written is never removed, also when a link names it
- TIMPS2 case 12: a record that was there before the import is not removed, it gets its old value back
- TIMPS2 case 13: intake.undo.kept names no record once the person may not read them any more, only their number
- TIMPS2 case 13: intake.undo.kept names a person who may read their own records only no record of somebody else
- TIMPS2 case 13: the answers, the audit log and the events of an undo hold no value and no key of the source
- TIMPS2 matrix: deletes every record, updates every record, reads every record, a field that is plain
- TIMPS2 matrix: deletes every record, updates every record, reads every record, a field that is hidden
- TIMPS2 matrix: deletes every record, updates every record, reads every record, a field that is read-only
- TIMPS2 matrix: deletes every record, updates every record, reads own records, a field that is plain
- TIMPS2 matrix: deletes every record, updates every record, reads own records, a field that is hidden
- TIMPS2 matrix: deletes every record, updates every record, reads own records, a field that is read-only
- TIMPS2 matrix: deletes every record, updates own records, reads every record, a field that is plain
- TIMPS2 matrix: deletes every record, updates own records, reads every record, a field that is hidden
- TIMPS2 matrix: deletes every record, updates own records, reads every record, a field that is read-only
- TIMPS2 matrix: deletes every record, updates own records, reads own records, a field that is plain
- TIMPS2 matrix: deletes every record, updates own records, reads own records, a field that is hidden
- TIMPS2 matrix: deletes every record, updates own records, reads own records, a field that is read-only
- TIMPS2 matrix: deletes every record, updates none, reads every record, a field that is plain
- TIMPS2 matrix: deletes every record, updates none, reads every record, a field that is hidden
- TIMPS2 matrix: deletes every record, updates none, reads every record, a field that is read-only
- TIMPS2 matrix: deletes every record, updates none, reads own records, a field that is plain
- TIMPS2 matrix: deletes every record, updates none, reads own records, a field that is hidden
- TIMPS2 matrix: deletes every record, updates none, reads own records, a field that is read-only
- TIMPS2 matrix: deletes own records, updates every record, reads every record, a field that is plain
- TIMPS2 matrix: deletes own records, updates every record, reads every record, a field that is hidden
- TIMPS2 matrix: deletes own records, updates every record, reads every record, a field that is read-only
- TIMPS2 matrix: deletes own records, updates every record, reads own records, a field that is plain
- TIMPS2 matrix: deletes own records, updates every record, reads own records, a field that is hidden
- TIMPS2 matrix: deletes own records, updates every record, reads own records, a field that is read-only
- TIMPS2 matrix: deletes own records, updates own records, reads every record, a field that is plain
- TIMPS2 matrix: deletes own records, updates own records, reads every record, a field that is hidden
- TIMPS2 matrix: deletes own records, updates own records, reads every record, a field that is read-only
- TIMPS2 matrix: deletes own records, updates own records, reads own records, a field that is plain
- TIMPS2 matrix: deletes own records, updates own records, reads own records, a field that is hidden
- TIMPS2 matrix: deletes own records, updates own records, reads own records, a field that is read-only
- TIMPS2 matrix: deletes own records, updates none, reads every record, a field that is plain
- TIMPS2 matrix: deletes own records, updates none, reads every record, a field that is hidden
- TIMPS2 matrix: deletes own records, updates none, reads every record, a field that is read-only
- TIMPS2 matrix: deletes own records, updates none, reads own records, a field that is plain
- TIMPS2 matrix: deletes own records, updates none, reads own records, a field that is hidden
- TIMPS2 matrix: deletes own records, updates none, reads own records, a field that is read-only
- TIMPS2 matrix: deletes none, updates every record, reads every record, a field that is plain
- TIMPS2 matrix: deletes none, updates every record, reads every record, a field that is hidden
- TIMPS2 matrix: deletes none, updates every record, reads every record, a field that is read-only
- TIMPS2 matrix: deletes none, updates every record, reads own records, a field that is plain
- TIMPS2 matrix: deletes none, updates every record, reads own records, a field that is hidden
- TIMPS2 matrix: deletes none, updates every record, reads own records, a field that is read-only
- TIMPS2 matrix: deletes none, updates own records, reads every record, a field that is plain
- TIMPS2 matrix: deletes none, updates own records, reads every record, a field that is hidden
- TIMPS2 matrix: deletes none, updates own records, reads every record, a field that is read-only
- TIMPS2 matrix: deletes none, updates own records, reads own records, a field that is plain
- TIMPS2 matrix: deletes none, updates own records, reads own records, a field that is hidden
- TIMPS2 matrix: deletes none, updates own records, reads own records, a field that is read-only
- TIMPS2 matrix: deletes none, updates none, reads every record, a field that is plain
- TIMPS2 matrix: deletes none, updates none, reads every record, a field that is hidden
- TIMPS2 matrix: deletes none, updates none, reads every record, a field that is read-only
- TIMPS2 matrix: deletes none, updates none, reads own records, a field that is plain
- TIMPS2 matrix: deletes none, updates none, reads own records, a field that is hidden
- TIMPS2 matrix: deletes none, updates none, reads own records, a field that is read-only
- TIMPS2 mark: the owner writes the record again with the undo's id, once the command log forgot it
- TIMPS2 mark: a colleague writes the record with the undo's id after the undo
- TIMPS2 mark: a colleague writes the record with the undo's id before the undo does
- TIMPS2 mark: the owner deletes the record with the undo's id, once the command log forgot it
<!-- end -->
