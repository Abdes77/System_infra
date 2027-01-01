# TIMPSS08b · How a load ends

## Outcome

However a load ends, there is one way out: the import is over, every row is settled, and only then the run ends. Built and tested before the job that uses it.

## Read

- autobuild/steps/_common.md; autobuild/SPEC.md, the lines Q40.136, Q40.138, Q40.139; the design 4.5, 5.4 step 2, "One end for every run" and the paragraph on the sweep, 5.7; reports/TIMPSS01.md, TIMPSS07.md
- autobuild/FINDINGS.md, the line TIMPS1-F7; packages/server/src/jobs/intake-run.ts, intake-sweep.ts; intake/store.ts, settle.ts; imports/start.ts (`cancelImport`); packages/server-admin/src/restore/intake.ts

## Owns

- packages/server/src/intake/load-end.ts (new), jobs/intake-run.ts, jobs/intake-sweep.ts, intake/store.ts (`LOAD_JOB`, its line in `RUN_JOBS`, finding a run by its import)
- packages/server/test/intake/load-end.test.ts (new); added cases in sweep.test.ts and closed-account.test.ts

## Do not change

- The restore hook, unless a test proves it wrong (then `Outside Owns:`); T06C's files; what collect, propose and preview get from `workOnRun`.

## Interfaces

- **`workOnRun` today** ends a run for a cancel, for `no_access` and for `internal` on the last attempt before a load could settle, and `runIdIn` reads only `payload.runId`. Two additions, both optional, so that the other jobs stay as they are:
  the run is found by `payload.runId`, or for a load by `batch_import_id = payload.importId` (no such run: nothing happens); and `beforeEnd(at, move)`, called for **all three** ends, answers `'end'` or a wait. A wait is `again` with seconds, and on the last attempt too the event must not be lost: say in the report how.
- **`noteDropped('load')`** finds the run the same way, so that the dropped end of an import is noted (`asked_at`).
- **`load-end.ts`**, `finishLoad(ctx, at, move)`: cancels the import at work with T06C's own function, which sends no event: it comes back with `again`; waits while it may still write; `settleRun` with `knownOf` until `done: true`; then `'end'`. The job's own ends (S08) use it too.
- The run's code when its import failed is that of `errorsOfImport` (S07): `no_access`, `forbidden`, `not_found`, `expired`, `restored`, `rows_missing`; any other, and `null`, `import_failed`. An import cancelled in the ordinary list ends the run `cancelled`.
- **Sweep**: asks a load again only when its import is over or gone; settles before `stalled`. `expired` and `restored` tell nobody, so the sweep is what finds such a load. **TIMPS1-F7**: `endUnused` must not end a paused load, nor remove its staging, while its import is at work: ask `IMPORT_OVER` there too, and settle before the staging goes.

## Done when

- `pnpm test packages/server/test/intake/load-end.test.ts packages/server/test/intake/sweep.test.ts packages/server/test/intake/closed-account.test.ts` passes, with runs and ledgers made by `handOver` and T06C's real job: cancel, access lost, last attempt, import cancelled, failed with each code and with none, `restored`, `stalled`; each with exact rows written, refused and linked, and no import left at work;
  the account closes between the end of the import and the turn: noted, and asked again after the opening
- `pnpm test packages/server/test/intake packages/server-admin/test/restore/intake.test.ts` passes: the other jobs behave as before
- typecheck, lint and check pass; `node autobuild/steps/timps-gate.mjs owns TIMPSS08b` passes; the report has `F7:`
- Reviewer's faults, each red: the end not settled; the import left at work after a cancel; `beforeEnd` not called for `internal`; the run ended while `settleRun` says `done: false`; F7's question left out; a load asked again while its import runs. A reviewer never runs the full verify

## Out of scope

- The full verify: S09b's run covers this step. The turn (S08).
