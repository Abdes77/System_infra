STATUS: DONE

# TIMPS1S04 · Projects and runs

Verify: exit 0 in 1641 s
Added to verify: 9.0 s

The second of two whole runs. The first (1,691 s) failed one test, `packages/server/test/workflows/harden.test.ts`: it reads
the server's source and allows `startRun(` only in the workflow engine's four callers, and this step had made a function of
that name. The function was renamed (see Deviations), the test left as it is, and everything was run again to its end:
`Test Files 1438 passed | 26 skipped`, `Tests 52076 passed | 48 skipped`. No code changed after that run.
The run takes longer than the 1,150 to 1,370 s the brief names; I did not look into why. 9.0 s of it are this step's new file
(the isolation cases that now run come on top).

## Done when

1. `pnpm test packages/server/test/intake/projects.test.ts`: `Test Files 1 passed (1)`, `Tests 25 passed (25)`. It covers
   - each procedure's answers and refusals;
   - the limit, with three creates at once by two people for one free place: one answered, two `too_many_projects`;
   - one active run, with two starts at once;
   - cancel in all six states, and for a kind without a job;
   - a read-only preview and a preview as another role: `FORBIDDEN`, also for an unknown id and an invalid name;
   - the feature off: `NOT_FOUND` from all seven;
   - the project's name searched for in both audit tables, both outbox tables and the change feed: absent;
   - `progress` and `cursor` at 1,048,576 bytes: saved; one over: `VALIDATION` `too_large`, although `JSON.stringify` gives fewer
     bytes than the limit for that value.

   With the workspace's lock in `createProject` and the project's lock in the start of a run taken out, the two "at once" tests
   failed; the locks were put back.
2. `node autobuild/steps/timps1-gate.mjs cases 1 16`: `timps1-gate cases: ok`, exit 0. 25 of 25 tests of
   `isolation/intake.test.ts` passed, with `every-procedure` and `projects` mounted.
3. `pnpm test packages/api-contract packages/server/test/billing-stage packages/server/test/isolation/procedures.test.ts`:
   `Test Files 15 passed (15)`, `Tests 1086 passed (1086)`.
4. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each, after the last change of code.
   `timps1-gate fences`: ok.

## Built

- `packages/server/src/intake/store.ts`: `ownProject`, `ownProjectForUpdate`, `ownRun`, `activeRunOf`, `startIntakeRun`, `touch`,
  `saveProgress`, `saveCursor`, `RUN_JOBS`, `runView`, the types, the two events, and the reads and writes of the procedures.
  The owner is part of the query, so another person's row is never read, locked or waited for.
- The contract and handlers of `intake.projects.create|list|get|update|remove` and `intake.runs.get|cancel`.
  `procedures/intake/projects.ts` exports `answered` (errors) and `changing` (the same, refused from a preview) for later files.
- `test/intake/support.ts`, `isolation-inputs/intake.ts`, the two mounted files of cases, the read list of the stage matrix, two
  rows in docs/ARCHITECTURE.md section 10, ten `- TIMPS1S04:` lines in docs/DECISIONS.md.

For the reviewer and the later steps:

- `too_many_projects` counts the whole workspace, as design 4.3 says. So a member at the limit learns that open projects exist
  there, without a number or a name. This is the one answer that depends on colleagues' projects.
- Lock order: the project's row first, then the run's (comment at the top of `store.ts`).
- `RunView.done` and `total` come from whole numbers `done` and `total` in the run's cursor when a job keeps them there; else from the
  `rows` of `counts`.
- A `remove` queues `job.intake.sweep`, which has no job before TIMPS1S10a. Until then the dispatcher gives up on it after ten tries.

## Rule 14

Nothing searched: the step is platform-specific code. Used of the pieces in autobuild/reports/TIMPS1S01.md: `jobEvent`,
`readOnlyPreview`, `mapped`, `intakeLimitsOf`; besides them `isCurrency` and `isTimeZone` of `@erp/money`. In the tests
`crmWorkspace`, `callAs`, `asMigrator`, `seedIntake`, `grantTenantFeature`.

## For autobuild/UI_DEFERRED.md

| Track | Step | What the screen must do | API procedures |
| --- | --- | --- | --- |
| TIMPS1 | TIMPS1S04 | List of the person's own import projects with the active and the last run; make one with a name and options | `intake.projects.list`, `intake.projects.create` |
| TIMPS1 | TIMPS1S04 | One project: rename, options, close, remove; its files, tables and runs; follow a run and stop it | `intake.projects.get`, `intake.projects.update`, `intake.projects.remove`, `intake.runs.get`, `intake.runs.cancel` |

## Deviations

- The brief's `startRun` is `startIntakeRun`, because of the guard named above (docs/DECISIONS.md). No later brief of this track names it.
- `run_active` in `update` also covers closing, not only options: design 4.3 names it for the procedure, and a closed project
  whose run goes on would escape the limit. A new name alone is allowed.

## Skipped

- None.
