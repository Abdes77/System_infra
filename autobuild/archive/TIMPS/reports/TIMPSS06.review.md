# TIMPSS06 review: The hand-over

Two problems found and fixed. No frozen contract file and no attack case was changed. Outside "Owns": two lines at the end of `docs/DECISIONS.md`.

## Found and changed

1. **High, correctness: a person's work was overwritten.** `prepareBatch` handed over an update although its record had been changed here since the preview. C11 says "the version is compared when a batch is prepared", and Q40.137 leaves only the time between hand-over and write to `changed_during`. A preview may be days old, and a change to a record does not make it outdated. The builder's report names this under "Deviations" as wanted; that line no longer holds. Now such a row is in `skipped` as `changed_here`, unless the project's `onChangedHere` is `overwrite`, which `prepareBatch` reads from the project itself: no caller has to pass it. New test: "leaves a record alone that was changed here since the preview, unless the project overwrites it".
   Pass 2 does not ask: it writes only the references to the own table, to a record the same load has just written. An edit in between shows as `changed_during`.
2. **Medium, a silent loss.** In pass 2 a row whose only reference was lost at the load (its parent was refused, `onError: 'skip_value'`) was passed over without a word, though the preview had promised the reference. It now stands in `skipped` with its issue. In pass 2 nothing marks a row as skipped, so rows after `after` would have been told by two batches; each is now told once. New test: "tells each reference to the own table that was lost at the load once, in the second pass".

**One existing test changed.** "a batch written whole and handed over again …": its `upsert` half prepared the batch a second time after it was written and before it was settled. That state does not occur (S07 settles a row the history knows as `written`, never `open`), and by C11 the row is now `changed_here`. The test hands the same batch over again instead, with the same command ids, and still asks for no error and one history row. The `create` half is as it was.

## For S07 and S08

- Two new cases in `skipped`: `changed_here` (pass 1), and in pass 2 a lost reference with the code of its issue. The preview may have told the latter already (`reference_not_found`), so add up issues by row, not by message.
- A batch of pass 2 may now have `lines: []` with `skipped` filled. As before: do not call `handOver`, save `after`, go on.
- An `open` update that comes back is compared too. So S07 must ask the history before it sets a row to `open`, as its brief says; else a written row would be refused as `changed_here`.

## Faults planted

One at a time, each removed again; run against `hand-over.test.ts` (24 tests).

| Fault | Tests that saw it |
| --- | --- |
| brief: the empty column kept in the header of a create | 2, "gives a new record the default …" |
| brief: two `leftOut` sets in one batch | 4, "empties the field of an update …" |
| brief: new rows handed over as `upsert` | 8, "writes the new rows of a person who may create but not read …" |
| brief: the bytes not counted | "holds no more bytes than an import …" |
| brief: a new command id for an open row | 3, "a row that comes back goes first …" |
| brief: the ledger in a transaction of its own | 2, "are one: a throw after any of them leaves none" |
| brief: the policy of the preview's time (the shared caches) | 4 of "the rights of now" |
| the version not compared; `overwrite` not asked | the new test of problem 1, each time |
| a lost reference not told; told twice | the new test of problem 2, each time |

## Checked by reading

- Every query names the workspace and passes values as parameters; staging is read by project, the ledger by run. Errors and skips hold codes, never a cell.
- Rights: roles and attributes are read past the caches, and the published configuration is compared by its version on each read. `prepareImport` runs with the batch's mode; the right to update is asked beside it.
- The cursor `after` always moves on or the batch has lines or open rows to end, so the load cannot stand still. A row in the ledger, in any state, is never taken as new.
- The quota `records.count` is not asked at the hand-over, though `importStart` asks it. The builder's report does not say so. It is right: `load.start` asks it once for the whole load (S08a).

## Commands

- `pnpm test` on `hand-over.test.ts`, `rows.test.ts`, `settle.test.ts` (all in `packages/server/test/intake`) and `packages/server/test/isolation/intake.test.ts`: 4 files, 163 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `node autobuild/steps/timps-gate.mjs owns TIMPSS06`: ok.

## Not checked

- The full verify: not for a reviewer (`_common.md`); S05's run covers this step.
- The speed of the staging and ledger queries at 100,000 rows; S10 measures it. Each batch reads the run's ledger by `run_id` and filters the rest.
