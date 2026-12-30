STATUS: DONE

# TIMPSS07: Settling a load

`packages/server/src/intake/known.ts` and `packages/server/test/intake/settle-load.test.ts` are new; `packages/server/src/intake/settle.ts` is extended.

F5: closed for an import that still has its row. `settleRun` waits up to 30 s (`CANCELLED_WRITES_MS`) for a `cancelled` import and for each `failed` one whose code the job does not write itself: `expired`, `restored` and no code. **What stays:** a restore to a moment before the hand-over takes the import and its ledger rows away. A slice at work may then write the rest of its rows: at most one batch, for at most the runner's limit of 20 s. Nothing knows these records: they have no link, set off what an ordinary save does, cannot be settled or undone, and the next import creates them once more. Nobody waits for them. S13a writes this into FINDINGS.

## Done when

**The tests.** `pnpm test packages/server/test/intake packages/server/test/isolation/intake.test.ts packages/server-admin/test/restore/intake.test.ts`: `Test Files 114 passed (114)`, `Tests 6206 passed (6206)`. The first two paths are the brief's; the third I added because it calls `settleRun`. `settle-load.test.ts` has 59 tests, with T06C's real job where the import's own path matters. By item:

| Item | Test in `settle-load.test.ts` |
| --- | --- |
| 250 refused rows in one batch, each with its reason | "250 refused rows of one batch …" |
| Written, refused and open in one import | "written, refused and open in one import …"; also a turn that comes twice |
| `done` with nothing written ends after one round | "a batch that ended `done` and settled nothing …" |
| `rows_missing`; `restored` after 99 errors and as entry 101; `expired` behind 100 | "errorsOfImport"; the wait: "waits for an import that was ended from outside …" |
| `id_taken` known and unknown | "a row named `id_taken`" (real job; and at the end of a run) |
| A stalled run with three named errors | "a stalled run: three rows end with the reason …" |
| The same hash for a created and an updated row | "is that of the row as a create …" |
| Plan, option or collect changed: hash null | "is null once …" (six cases) |
| Pass 2 refused | "pass 2 refused …", "… not reached …", "… dropped …" |
| `changed_during`; a link to another record; an owner of 300 characters | "the link of a written row" |
| Only the import's own write | "only the import's own write counts", for a running load and for `settleRun`, each time beside what `importMarkOf` says |
| F5; an import gone with its ledger rows | "TIMPS1-F5 …": the real job, ended in the middle of a slice by the real sweep, by the hook's update (written in SQL), and by the removal |
| Two settlers at once | "two settlers at once …" (two of `settleImport` beside `settleRun`) |
| `settleEarlier` with an import at work | "waits as long as an import of an ended run is at work …" |

**Checks.** `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. `node autobuild/steps/timps-gate.mjs owns TIMPSS07`: before this report it asked only for the two lines "Outside Owns:" below. The full verify was not run (out of scope).

**Faults.** 25 planted one at a time and removed; each turned at least one test red. The brief's: `rows_missing` taken for a line; the wait for `failed` removed, and only for a null code; the errors before the history; `open` turned to `refused` in a running load; the version moved by more than one; the hash set although pass 2 was refused; the hash over the cells handed over; `knownOf` with the project's plan; a colleague's write taken for the import's. Among mine: C9 for any end, the owner not cut, a later preview ignored, `batch_import_id` not checked.

**Time**, measured once with a throwaway test on 100,000 staged rows: settling a batch of 1,000 rows takes 0.10 to 0.12 s with hash and owner.

Outside Owns: packages/server/test/intake/sweep.test.ts, one fixture: its import had expired "now" while the sweep's clock ran 6 minutes ahead, and by F5 `settleRun` now waits by the database's clock; the import ended 50 seconds ago instead. Nothing asserted changed.
Outside Owns: packages/server-admin/test/restore/intake.test.ts, two corrections: its projects belonged to a random id while the tenant's owner wrote the records, which cannot happen; and right after a restore `settleRun` now first says `done: false` (asserted), and gives the old answer once the import ended a minute ago.

## What the next steps call

- `settleImport(db, actor, runId, importId, { knownOf })` → `{ done, status, code, written, refused, open }`. `done: false`: the import is at work or may still write, nothing was settled; come back with `again`. It throws `IntakeConflictError('run_ended')` when the run is over or `batch_import_id` is another, so whoever calls `handOver` must set that column in the same commit (**S04 and S09 in their tests too**). `status` is null for an import that is gone.
- `knownOf(ctx, run)` is **async** and called outside the transaction, once a turn: `knownOf: await knownOf(ctx, { projectId, runId })`. `ctx` is the job's.
- **S08a**: the cursor holds `{ [LOAD_MARK]: await loadMark(tx, projectId) }`. **S08**: each `saveCursor` replaces the whole cursor, so carry that member along, or every hash is null. `markOf(cursor)` reads it.
- **S08, `settleEarlier`**: it answers for its own call. After a `wait`, take the next answer for `settled` even if it says `none`: the call before, or the sweep, may have settled the rows. Remember the wait in the cursor.
- **S09**: `changed_during` and the reason of a refused pass 2 stand in `issues` with `field: ''`; the row keeps its result. A code of T06C is there with the field T06C named, or `''`.

Deviations:
- The rule of the mark is composed again in `ownWrites` of `settle.ts` from the same two functions of `@erp/records` (`versionOfCommand`, `writtenBy`), because `mark.ts` may not be changed before the next full run, and asking `importMarkOf` for each of 1,000 rows costs thousands of statements. Tests hold the two side by side.
- One difference to the mark, because a protected case says otherwise: `settle.test.ts` ("in slices, twice and at once") settles writes without any user as the import's. So a write that no person and no staff member made counts too. No person can make one.
- `knownOf` gives nothing, too, when the plan or an option differs from the load's (the test list asks for null), and when a later preview or load began: that preview gives a refused parent a new record id, and a hash with it would call the child `unchanged` for good.
- `settleEarlier` passes no `knownOf`: a run may have ended days ago, and members, options or rights of today would make a hash that says more than the record holds. These links have hash null; the next import writes the rows once more.
- Within one batch the same gap exists for some seconds: a value dropped at the hand-over that is valid when the batch is settled (a person who became a member in between) is in the hash and not in the record. Not closed: the hash is that of the row prepared anew, as the brief says.
- An owner of more than 254 characters is left out, not cut: half an address or id would name somebody else.
- With `onChangedHere: 'overwrite'` an edit from before the hand-over counts as `changed_during` as well: the version is all that tells.
- A `failed` import without `finished_at` is not waited for. Every way to `failed` sets it; only the fixture of `settle.test.ts` does not.

For S13a: `docs/DECISIONS.md` may not be changed by this step (`timps-gate.mjs owner`: no). Its lines are the second to the sixth deviation; and TIMPS1-F5 is closed with the limit under `F5:`.

Skipped: none; no live check belongs to this step.

Existing code (rule 14): nothing was searched and no dependency added; the step is specific to this platform. Reused: `writtenBy`, `versionOfCommand`, `versionActorOf`, `hashOfRow`, `prepareRow`, `loadRows`, `applyPlan`, `recipientAccess`, `createRecordStore` with `storeDeps`.
