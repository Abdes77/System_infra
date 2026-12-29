# TIMPSS08 · The load

## Outcome

The records are written, table by table in the order references need, one batch at a time, also when a turn is cut off in the middle, and only with the rights of the moment.

## Read

- autobuild/steps/_common.md; autobuild/SPEC.md, the lines Q40.135 to Q40.139; the design C1, C2, C9, 4.5, 5.4 "One turn"; reports/TIMPSS06.md, TIMPSS07.md, TIMPSS08a.md, TIMPSS08b.md, TIMPSS09.md
- packages/server/src/intake/load-start.ts, load-end.ts, hand-over.ts, settle.ts, known.ts, report.ts; jobs/intake-run.ts, jobs/intake-preview.ts, jobs/records-import.ts

## Owns

- packages/server/src/jobs/intake-load.ts, packages/server/src/intake/load.ts, packages/server/test/intake/load.test.ts (new)
- lines in packages/server/src/intake/jobs.ts, test/isolation-jobs/intake.ts, test/jobs/accounts.test.ts

## Do not change

- The files of S08a, S08b and S09; T06C's files.

## Interfaces

- **Job `intake.load`**, `bulk`, `account: 'drops'` with `noteDropped('load')`, on `workOnRun` with `beforeEnd: finishLoad`, started by its own topic or by `records.import.done|fail|cancel`. How the import ended is read from its row, never from the topic.
- **Older runs first**: the first turn calls `settleEarlier`. `wait`: `again`. `settled`: the run ends `outdated`, for the preview decided without those rows.
- **Two commits a turn**, each locks the run and checks `batch_import_id`: settle (`settleImport`, leaves it), then stop, prepare, hand over (`ctx.commit`, replaces or clears it). A move of the run that goes neither through `moveRun` nor `saveCursor` **clears `asked_at`**.
- `checkPlan` and `mayImport` run again at every hand-over: a field or type not writable any more is `plan_refused`; membership lost is `no_access`. No later row is written; the rows before stay. The plan and the options are the run's copy.
- Levels by `loadOrder`. A row whose pass 2 says `skip_row` is skipped before pass 1. Pass 2 writes an object's references to itself. A turn that commits without a batch queues its own topic in the same commit. No write while the account is not open.
- Then phase `verify` (`verifySlice`), and the last commit ends the run with `loadNotice`.

## Done when

- `pnpm test packages/server/test/intake/load.test.ts` passes, runs started with `startLoad`: three tables with references and one to itself; **two levels where the last batch of the first holds a target of the second, stopped between the two commits**; a stop at every commit; an older import still running, then `outdated`; an ordinary import moves no run; an export queued during a load ends before it;
  an option changed during the load changes no cell; the role loses a field, then the right to create, between two batches; the person leaves; two members, one type; a forged event of each topic; every end of S08b followed by a new preview and load that bring the rest: **0 twice, 0 lost**
- `pnpm test packages/server/test/intake packages/server/test/isolation/jobs.test.ts packages/server/test/jobs/accounts.test.ts` passes
- typecheck, lint and check pass; `node autobuild/steps/timps-gate.mjs owns TIMPSS08` passes
- Reviewer's faults, each red: one commit for the whole turn; the import's end read from the topic; `asked_at` kept; `settleEarlier` not asked; the plan of the project instead of the run's copy; access read once at the start of the run. A reviewer never runs the full verify

## Out of scope

- The full verify: S09b's run covers this step. The procedures and the attack cases (S09b); 100 random stops at volume (S10).
