# TIMPSS08 · The load

## Outcome

The records are written, table by table in the order references need, one batch at a time, also when a turn is cut off in the middle, and only with the rights of the moment.

## Read

- autobuild/steps/_common.md; autobuild/SPEC.md, the lines Q40.135 to Q40.139; the design C1, C2, C9, 4.5, 5.4 "One turn"; reports/TIMPSS09.md and TIMPSS09.review.md (what S08 must know), TIMPSS08b.review.md ("For S08"), TIMPSS08a.review.md ("What S08 must know"), reports/TIMPSS03.md ("What the next steps call": a level is handed over only once every row of the levels before it has its `result`), TIMPSS06.md, TIMPSS07.md, TIMPSS08a.md, TIMPSS08b.md, TIMPSS09.md
- packages/server/src/intake/load-start.ts, load-end.ts, hand-over.ts, settle.ts, known.ts, report.ts; jobs/intake-run.ts, jobs/intake-preview.ts, jobs/records-import.ts

## Owns

- packages/server/src/jobs/intake-load.ts, packages/server/src/intake/load.ts, packages/server/test/intake/load.test.ts (new)
- lines in packages/server/src/intake/jobs.ts, test/isolation-jobs/intake.ts, test/jobs/accounts.test.ts

## Do not change

- The files of S08a, S08b and S09; T06C's files.

## Interfaces

- **Job `intake.load`**, `bulk`, `account: 'drops'` with `noteDropped('load')`, on `workOnRun` with `beforeEnd: finishLoad`, started by its own topic or by `records.import.done|fail|cancel`. How the import ended is read from its row, never from the topic. Every ordinary import wakes the job too: no run by `batch_import_id`, no write. Nothing wakes it after `cancelImport`, `expired` or `restored`: `again` or the sweep does.
- **From S08b's review.** The end that was decided stands in the cursor under `ENDING`: every `saveCursor` carries it along (it replaces the whole cursor), and the commit that hands over a batch refuses once `endingOf(cursor)` is set; read it again after `finishLoad`, which only answers `'end'`. End only through `finishLoad`: `settleRun` says `done: true` while an import is still at work. A cancel tells nobody; an end by `no_access` or `internal` sends `loadNotice` in its last commit. The sweep's ends (`stalled`) are S10b's.
- **From S08a's review.** `saveCursor` carries `LOAD_MARK` along too; writing `counts` keeps `noHome`; the rights are read past the shared caches at every hand-over, the first one too (the start may have used rights of 30 seconds ago).
- **From S09.** The place of `verify` stands in the cursor under `VERIFY`, the whole `VerifyCursor` with `readBy`, beside `LOAD_MARK` and `ENDING`; `access` is read anew for every slice. `reportOf` makes the counts of the last commit and they are written unchanged, before `moveRun`; `loadNotice` gets the run that `moveRun` answers. A row that `prepareBatch` skips gets `result = 'skipped'` and its reason.
- **Older runs first**: the first turn calls `settleEarlier`. `wait`: `again`. `settled`: the run ends `outdated`, for the preview decided without those rows.
- **Two commits a turn**, each locks the run and checks `batch_import_id`: settle (`settleImport`, leaves it), then stop, prepare, hand over (`ctx.commit`, replaces or clears it). A move of the run that goes neither through `moveRun` nor `saveCursor` **clears `asked_at`**.
- **Batches** are split by action and by columns left out (S06): the new rows of a table as `create`, its updates and all of pass 2 as `upsert`. A turn hands over one batch.
- **Exactly once.** A row is handed over again only with the command id and record id its ledger row has, and only after its import is over and settled. Stopped between T06C's write and the settling, the next turn finds the write in the history: `written`, never a second hand-over. Stopped inside T06C's job, its next slice skips the claimed ids.
  `id_taken` is an end for the row (S07): the load never tries it as `upsert` or under another id.
- `checkPlan` and the right to the batch's action run again at every hand-over: a field or type not writable any more, or the right to create lost while the role may still update, is `plan_refused`; membership lost is `no_access`. An import at work then ends by itself, with the code of S08b. `records.csv` switched off: `failed` with `imports_off`, nothing handed over (T06C's job would drop the event and strand the import). No later row is written; the rows before stay. The plan and the options are the run's copy.
- Levels by `loadOrder`. A row whose pass 2 says `skip_row` is skipped before pass 1. Pass 2 writes an object's references to itself. A turn that commits without a batch queues its own topic in the same commit. No write while the account is not open.
- Then phase `verify` (`verifySlice`), and the last commit ends the run with `loadNotice`.

## Done when

- `pnpm test packages/server/test/intake/load.test.ts` passes, runs started with `startLoad`: three tables with references and one to itself; **two levels where the last batch of the first holds a target of the second, stopped between the two commits**; a stop at every commit **and between T06C's write of a row and its progress, for a `create` and an `upsert` batch: one history row of the import for each command id**; new rows and updates in one table; a role that may create but not read; the right to create lost while update stays (`plan_refused`) and `records.csv` switched off (`imports_off`), each between two batches, with no later row; the same file loaded twice, with an empty cell of a field with a default: all `unchanged`, no import made, the default stays; an older import still running, then `outdated`; an ordinary import moves no run; an export queued during a load ends before it;
  an option changed during the load changes no cell; the role loses a field, then the right to create, between two batches; the person leaves; two members, one type; a forged event of each topic; every end of S08b followed by a new preview and load that bring the rest: **0 twice, 0 lost**
- `pnpm test packages/server/test/intake packages/server/test/isolation/jobs.test.ts packages/server/test/jobs/accounts.test.ts` passes
- typecheck, lint and check pass; `node autobuild/steps/timps-gate.mjs owns TIMPSS08` passes
- Reviewer's faults, each red: `ENDING` lost in a `saveCursor`; a batch handed over after the end was decided; one commit for the whole turn; an open row given a new command id; new rows handed over as `upsert`; the import's end read from the topic; `asked_at` kept; `settleEarlier` not asked; the plan of the project instead of the run's copy; access read once at the start of the run. A reviewer never runs the full verify

## Out of scope

- The full verify: S09b's run covers this step. The procedures and the attack cases (S09b); 100 random stops at volume (S10).
