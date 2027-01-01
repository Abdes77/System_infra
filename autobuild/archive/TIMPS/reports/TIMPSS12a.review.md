# TIMPSS12a: review

Reviewer: an agent that did not see the work. Read: the brief with the session's notes, the whole diff, and around it `settle.ts`, `rows.ts`, `load-start.ts`, `load-end.ts`, the job `intake.load`, `records.import` and `usage-sweep.ts`. My own findings came before `TIMPSS12a.fable.md`.

## Found and changed

1. **SHOULD, a fault of the repair F1. An edit between the two passes of a table that points at itself was told as a value the import left out.** `known.ts` held the cells of both passes against the record as pass 2 left it. When a colleague changed a field of pass 1 in between (by reading also: when a workflow the load set off did):
   - the report said `field_not_writable`, which was not true;
   - the link got no hash, so the next import of the same file skipped the row as `changed_here` instead of `unchanged`. With `onChangedHere: overwrite` it would write over the edit (by reading).

   Now each pass is held against the record as that pass left it (`heldRows` and `firstWrites` in `packages/server/src/intake/known.ts`). Test: "an edit between the two passes of a table that points at itself is no value left out". It is red with the step's own `known.ts`.
2. **SHOULD, a missing test. Nothing proved that the commit of a batch asks `isAsSeen`.** With that line taken out of `commitTurn`, all tests stayed green. The code was right. Test added: "is counted anew when another import comes between the count and the commit of a batch". It is red without the line.
3. **A trial kept as a test.** F1 compares the value of a cell with the stored one, so a type of field that comes back in another form would lose its hash for ever. Tried with 23 fields, each type a plan can fill, on `json` and on `table` storage: nothing is told and the same file is `unchanged`. Test: "is known by every type of field on ... storage". It also covers a field that names a person, which the step's report calls not tried, but only where that person stays a member.

Changed files: `packages/server/src/intake/known.ts`, `packages/server/test/intake/review-load.test.ts` (4 more tests, 18 in all). No protected file, no frozen contract file, no test made weaker.

Outside Owns: packages/server/src/intake/known.ts, each pass is held against the record as that pass left it

## Faults planted in the code, one at a time, each taken out again

| Fault | Red tests in `review-load.test.ts` |
| --- | --- |
| `commitTurn` does not ask `isAsSeen` | none before, 1 with the new test |
| `rowsToCome` answers 0 | 3 of the quota |
| a batch without room is not refused | 3 of the quota |
| ids and separators are not counted | 1, the size of a batch |
| `lackingOf` finds nothing lacking | 7 of the link |
| `known.ts` as the step had it | 1, the new one |

## Commands, after the changes

- `pnpm test packages/server/test/intake`: exit 0, 140 files, 7,676 tests
- `timps-gate.mjs`: `cases ...`, `matrix preview load`, `switched`, `owed`, `untouched`, `owns TIMPSS12a`: ok
- `tools/verify.mjs --only typecheck`, `lint`, `check`: exit 0 each
- `git apply --check autobuild/handoff/TIMPS/s12a-owed.patch`: still fits. Its tests were not run.

Not run: the full verify (not for a reviewer), K1 and K2 (the gate runs them; the step's figures are from before my change), KIMP4, KIMP5.

## Left open

- F2, F6 and F7 stay open by the session's decision (`TIMPSS12a.notes.md`). I did not touch them.
- Cost, not measured: where a limit is enforced, every batch of new records counts all records of the workspace. Each written record that differs from its row costs one read of its history in the transaction of the settling, up to 1,000 a batch. S13a's KIMP5 should show the second; the first only with a limit set.
- The notice of a failed load does not hold the reason itself. It says that the report of the import tells it, and the report has `quota_exceeded`.
- The change touches the import mark's neighbour `known.ts`, so the reading of the repairs on Fable has to include this version.

Verdict: no MUST open. The repairs hold with the change above.
