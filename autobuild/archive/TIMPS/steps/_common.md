# What holds for every step of track TIMPS

Read this file and your brief. Of `autobuild/SPEC.md` read only the lines the brief names. "The design" is `docs/design/part-40-core.md`; where it differs from this file or the brief, these hold.
With every step report your brief names, read its review beside it (`autobuild/reports/<id>.review.md`): it repaired the code after the report was written, and it wins.
In paths, `S` is `packages/server/src`, `T` is `packages/server/test`. "The gate" is `node autobuild/steps/timps-gate.mjs`.

## Facts that differ from the design

- The ledger's version column is `written_version`, null until settled. Never pass it as `expectedVersion`.
- Migrations 4000 to 4006 are used up and TIMPS2 has 4007. None is planned here. If one is truly needed it is 4008: `STATUS: BLOCKED` with the reason.
- **C4 is changed: two modes, not always `upsert`.** A new row (pass 1, no link) goes to T06C as `mode: 'create'` with the `id` column; an update (a linked row, and every row of pass 2) as `mode: 'upsert'`. `upsert` calls `store.get`, which answers `forbidden` for every row to a role that may create but not read. So a batch holds one action.
- **C11's hash** is not that of the handed cells: `contentHash` is always taken over the row prepared for a **create**, both passes, whatever the action (S03).
- A plan never names a type the person may neither read nor create, nor a reference to a type they may not read: `targetsFor` leaves both out, and `checkPlan` refuses.
- TIMPS2 (undo) builds beside us. Never make or change `intake/undo.ts`, `jobs/intake-undo.ts`, `contract/intake/undo.ts`, `procedures/intake/undo.ts`, `T/intake/loaded-run.ts`, `T/intake/undo*.test.ts`,
  `packages/records/src/store/links.ts`, `matrix/part-40-undo.test.ts`. In shared lists add lines, reorder nothing.
- No line of T06C changes: `procedures/csv.ts`, `procedures/csv-import.ts`, `jobs/records-import*.ts`, `imports/**`. No frozen clause (`docs/contracts`, `**/test/contract/**`) changes. If one seems needed: `STATUS: BLOCKED`, name the clause.
- No new package, no new feature key (`intake.core` is there).
- `settle.test.ts`, `whole-path.test.ts` and `matrix/part-40.test.ts` are TIMPS1's and stay as they are.

## The procedures, exactly (the one place; the cases, S05, S08a and S09b follow it)

Reasons in brackets are `data.reason` of `CONFLICT`. An unknown project, a run that is not of this project, or somebody else's: `NOT_FOUND`, before anything else is said.

- `intake.preview.start { projectId, planVersion }` → `{ runId }`. [`run_active`, `version`, `no_plan`, `nothing_staged`], then the errors of `checkPlan` as `VALIDATION`.
- `intake.preview.get { projectId, object?, outcome?, reason?, cursor? }` → `{ runId, planVersion, outdated: boolean, counts, totals, quota: { create, used, limit: number | null }, mayStillRefuse: true, estimatedSeconds: number | null, needs, noHome,
  foreignCurrencies: { object, fieldKey, currency }[], unusedColumns: { object, column, filled }[], unusedTables: { object, rows }[], examples: { object, rowNo, outcome, reason: string | null, issues: { field, column?, code }[], values, clears: string[] }[] (at most 20), nextCursor: string | null }`.
  It answers the newest preview that ended `done`; `outdated` is true when that is no longer the project's `preview_run_id` (plan, options or files changed, or a load used it). None yet: [`no_preview`].
- `intake.load.start { projectId, previewRunId, confirm: { updates: string[], leaveOut: boolean, unusedColumns: { object, column }[], unusedTables: string[] } }` → `{ runId }`. Refusals in this order: `FORBIDDEN` in a support session; `NOT_FOUND`; [`run_active`]; [`preview_outdated`]; [`imports_off`]; `VALIDATION` of `checkPlan` run now;
  [`configuration_needed`]; [`confirm_updates`]; [`confirm_columns`] for an unnamed table or column; `QUOTA_EXCEEDED`. The two `confirm_…` answers name what is missing (keys only).
- `intake.report.get { projectId, runId }` → the `RunView` with `totals` and `noHome`. `intake.report.skipped { projectId, runId, cursor? }` → `{ csv, rows, nextCursor }`, at most 5,000 rows; [`rows_gone`].

## Lists that something new enters

- **A procedure**: feature `intake.core`, `effect`, its row in `S/assistant/rules/intake.ts` (class `never`), `T/isolation-inputs/intake.ts`, the read list of `T/billing-stage/matrix.test.ts` when it only reads. Every changing one uses `changing(…)` of `procedures/intake/projects.ts` and asks `ownProject` first.
- **A job**: `registerIntakeJobs()`, `RUN_JOBS`, its account (`account: 'drops'` with `dropped`), `T/isolation-jobs/intake.ts`, `T/jobs/accounts.test.ts` if it lists the job.
- Audit entries, events, errors, counts, `cursor` and `progress` hold ids, codes and numbers. Never a cell, a key of the source or a value.
- docs/ARCHITECTURE.md (but the row of a new procedure in its section 10 belongs to the step that adds the procedure), FINDINGS.md, FABLE_OWED.md and `tools/test/count-baseline.json`: not in a build step. Say in the report what S13a has to write.

## A file that is not yours

Steps with different files share one full `pnpm verify` (board order 159); steps that share a file may not. So your list `Owns:` is exact. Before you change any other code file ask `node autobuild/steps/timps-gate.mjs owner <file>`.

- It says yes: change it, and name it with the reason on a line `Outside Owns: <file>, <reason>`.
- It says no: change nothing there. Finish what does not depend on it, then `STATUS: BLOCKED` with `Needs a run first: <file>` and the exact change needed. The session closes the earlier steps with a full run of their own and gives the step back to you.

## Tests

- Vitest beside the code, small workspaces, no fixed waits, an injected clock. A growth claim is counted with `tools/test/work.ts`, never timed.
- A test file that changes something process-wide (jobs, hooks, env, mocks) undoes it in its own `afterAll`. Never drop, skip or weaken a test.
- The attack cases, the matrix and its oracle are protected. **A builder never edits a case.** If one is wrong: `STATUS: BLOCKED` with its line and the correction. A reviewer may correct one and writes `Cases changed:` with the reason.
- A case counts once `T/isolation/intake-cases/ready/<name>.json` names it. A step makes only the new files of that folder that its brief names.

## Running things

- `pg_ctlcluster 16 main start` first. Stop every server you started, and only those.
- **The full verify, KIMP4, KIMP5 and the browser suite run only through the gate, and only where your brief says so.** The builder writes the whole report first, then starts the run **detached and ends**. This is the one thing allowed after the report:
  `node autobuild/steps/timps-gate.mjs run-verify <id> --detach`. Do not wait for it. Change nothing after it. The command prunes the test tenants, vacuums, runs, and writes `Verify: exit <code> in <s> s` and `Tenants:` into the report itself. Never write those lines by hand.
- A red run comes back as a new attempt with the names of the failing tests: repair the cause, write the report, start the run again.
- K1 and K2 are short: run `pnpm exec tsx tools/db/prune-test-tenants.mjs --all` first and write `Tenants: <before> -> <after>` yourself.

## Reports

Labels the gate looks for stand at the very start of a line: `Red: …`, never `- Red:` or `## Red:`, unless the brief shows the `##`.

## Reviews

- **A reviewer never runs the full verify.** This replaces line 4 of your prompt and rule 4 of "Rules for reviewers". After a change: the touched test files, the step's own tests, typecheck, lint and check (`node tools/verify.mjs --only …`).
- If the step has a full run and you change a code file, the record is no longer of this code. `<id>.review.md` then has two lines: `Changed after the full verify: <each file>` and `Rerun: <the commands and their result>`. The gate compares the files. The next full run covers them.
- The reviewer did not see the work. It reads the change against the brief, plants the faults the brief names one at a time (each must turn a named test red), removes them, and writes what it planted, which test saw it, and what it could not check.
