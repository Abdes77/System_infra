# TIMPS2S01 · What exists, a loaded run, and the attack cases first

## Outcome

Before any code of the undo exists, tests say what it must refuse and leave alone, and every later step can make a finished import with one call, although no load exists yet.

## Read

- autobuild/SPEC.md: "Where the track starts", Q40.160 to Q40.167; docs/design/part-40-core.md 4.3 (the two `undo` rows), 5.4, 5.6 and section 6
- packages/server/src/intake/{settle.ts,mark.ts} (whole), `startIntakeRun` and `linkOf` in `store.ts`; packages/db/migrations/tenant/{4000,4003}*.sql
- packages/server/test/intake/{support.ts,mark-support.ts}, packages/server/test/procedures/support.ts
- packages/server/test/isolation/intake.test.ts and `intake-cases/{support,mark,settle,every-procedure}.ts`; `seedIntake` in `isolation/world.ts`
- packages/permissions/test/matrix/part-40.test.ts and part-40-oracle.ts (form), part-10b-run.ts and part-45-payments.test.ts (a matrix through the app)

## Owns

- packages/server/test/intake/loaded-run.ts and loaded-run.test.ts
- packages/server/test/isolation/intake-cases/{undo.ts,undo-mark.ts}, packages/server/test/isolation/intake.test.ts (the mount only)
- packages/permissions/test/matrix/part-40-undo.test.ts and part-40-undo-oracle.ts
- .env.example (one comment line and `INTAKE_CASES=`; the check `env-example` asks it of every variable read)

## Do not change

- `packages/intake/**`, `packages/intake-files/**`, `packages/server/src/intake/{sources,documents}/**`, `packages/jobs/**`: other tracks'. No file
  `load.ts` or `preview.ts` in `packages/server/src/intake/`: track TIMPS, built at the same time.
- `docs/contracts/**`, `**/test/contract/**` (no frozen clause changes; if one seems needed, report BLOCKED), `apps/**`, `docs/design/**`, `autobuild/UI_DEFERRED.md`.
- No product code (`packages/*/src/**`), and no case that exists in `intake-cases/`.

## Interfaces

**`loaded-run.ts`** makes what a load leaves (design 5.4). It writes the records **through the record store** the caller gives, each with a command id of its own, and the run, links and ledger as plain rows;
it imports nothing of `src/intake/`, so that a mistake there cannot hide here. It must work for a workspace of `intakeWorkspace()`, for tenant A of the isolation world and for a tenant of the restore suite
(only `tenantId`, a store, an owner id). In: an existing project or a new one, `ownerId`, `store`, a plan (`IntakePlan` of `@erp/intake`), rows
`{ object, key, typeId, recordId?, values, pass? }` (a `recordId` that exists is an update), `setsOff`, `finishedDaysAgo`, `unsettled` (rows stay `handed`), `kind` (`load`, `people`). Out: project, run, and per row
command id, record id, `seq`, written version, action. What it must get right:

- `written_version` is the version the store answered; the link has `record_version` equal to it, moves only when the next write is exactly one higher, and `run_id` of the last load; `content_hash` not null.
- Pass 2 is a second ledger row for the same record with a later `seq`. A second load on the same project continues the links of the first.
- The run is `done` with `plan`, `plan_version`, `sets_off`, `finished_at`. `loaded-run.test.ts` holds each of these, and that `settleRun` over a run made `unsettled` gives the same rows.

**Expected-red cases.** They must not turn `pnpm verify` red for four steps, nor be skipped. So each file declares its tests in a function, and the two test files **mount** what is not built yet only when `INTAKE_CASES=all`.
A plain test in `intake.test.ts` compares the files in `intake-cases/` with those mounted plus an explicit list `WAITING = ['undo-mark', 'undo']`, so nothing can be forgotten. `part-40-undo.test.ts` always holds a plain test of its
oracle. The proof that the cases run and fail is `node autobuild/steps/timps2-gate.mjs red case matrix mark list TIMPS2S01`: it fails when one of them passes, is skipped, or fails for another reason than the missing code. Hence:

| Group | Title begins | Message of the failing assertion must hold | Green, and mounted for good, by |
| --- | --- | --- | --- |
| `mark` | `TIMPS2 mark: ` | `is still quiet` | S02b |
| `case` | `TIMPS2 case <n>: ` | `the owner's own intake.undo.start` or `… intake.undo.kept` | S05 |
| `matrix` | `TIMPS2 matrix: ` | the same | S05 |

The gate writes the titles it saw into this step's report; from then on a title may go only when a later report names it on a line `- was: <title>`. So titles are final and unique, and name what they try (`TIMPS2 case 12: a pointer with cascade …`).
Every `case` and `matrix` test makes the **owner's own valid call first** and asserts what it did: in `undo.ts` with `okOf(answer, "the owner's own intake.undo.start")` of `intake-cases/support.ts`; in the matrix with an assertion of its own that has these words as its message, because the `okOf` of
`test/intake/support.ts` takes no text and throws `404: …`; set-up that needs what is not built stands in the test, never in a `beforeAll`.
Input and answer: `intake.undo.start { projectId, runId }` → `{ runId }`; `intake.undo.kept { projectId, runId, cursor? }` → `{ kept: { typeId, recordId, reason }[], hidden: number, nextCursor }`;
refusals `CONFLICT` with `reason`. The job runs on `runJobs(s)`.

| File | Cases |
| --- | --- |
| `undo.ts` | **1**: a colleague and an administrator at `start` and `kept` with the owner's ids get exactly what an unknown id gives; the right project with another project's run, both ways; nothing of A changed. (Cases 1 and 16 per procedure come by themselves from `every-procedure.ts` once S05 adds the inputs.) An event `job.intake.undo` naming B's run, C's run, a finished run, a run of kind `load`, no run: nothing removed. **5**: the owner leaves the workspace after `start`: the run fails `no_access`, no record is removed. The owner loses the right to delete between two slices: from then on `forbidden`. **12**: without the right to delete every created record is kept as `forbidden`, also one something points at; a record that a record **outside the run** points at stays, with `block`, `clear` and `cascade` in turn, and the pointing record keeps version and values; a record a person changed stays; a record the ledger does not name is never removed, also when a link names it. **13**: `kept` names no record the person cannot read now (right to read lost after the undo, and own records only): those are in `hidden`; the answer, the audit log and the events hold no value and no source key |
| `undo-mark.ts` | The undo id counts for the undo's own write alone: seed a written ledger row with `undo_command_id`, let the store make the undo's write as the owner, empty the command log of that id (it forgets after 14 days), let the **owner** write the same record with the same id again: the first write is quiet, the second is not. The same with a colleague's write. Today both are quiet: `mark.ts` asks of an undo id only type and record |

**The matrix** (Q40.167; design section 6, K2): for roles with every mix of delete (every record, own, none), update (every, own, none), read (every, own) and a field that is plain, hidden or read-only, the outcome of an undone row equals
what `records.remove` and `records.update` give that role. The oracle is written from the design and permissions.md, not from code. When several reasons hold, **the first of this order** counts: `gone` (not readable), `forbidden` (the person may not delete, or not update, this record), `rights_changed`
(a field of the plan is hidden or read-only; only for updated records), then `changed`, `in_use`, `cannot_restore`. So a role that may not update at all gives `forbidden`, whatever its fields are. The load is made by the person with full rights, then the role changes, then the undo runs. One workspace, one member and one project a case, few rows each; both storage layouts if part-40.test.ts does so.

**What exists** goes into the report: for each piece the undo needs (removing, old values, who wrote what, slices, notices) the function to reuse, with its file. No new npm package. Rule 14: platform-specific, no search needed.

**New test files.** One that mocks a module, stubs or writes the environment, resets jobs, registers something or sets the database role starts and ends with fresh modules: the block "This file shares its worker" of
`packages/server/test/intake/collect-job.test.ts:51` (with `envBefore` for `process.env`, as `packages/server-admin/test/restore/auth.test.ts:40`); `fences` asks vitest.config.ts. A test that builds an index concurrently calls `ownDatabase()` (`packages/db/test/migrate/support.ts`).

Traps: `store.update` raises the version even when nothing changes. The id of a deleted record is taken for ever (`id_taken`). The history is written by the store: never insert rows of `record_versions`.
Case 18 (a restore) is written in S04, in the restore suite.

## Done when

- `node autobuild/steps/timps2-gate.mjs beside packages/server/test/intake/loaded-run.test.ts packages/server/test/isolation/intake.test.ts packages/permissions/test/matrix/part-40-undo.test.ts` exits 0
- `node autobuild/steps/timps2-gate.mjs red case matrix mark list TIMPS2S01` and `fences` exit 0
- The report has a line `Reused:`; the list of titles is written by the gate, so write your report before you try `list` a last time, or leave it to the gate

## Out of scope

- Making any case pass. Any product code.

## Your checks and your full run

- `pg_ctlcluster 16 main start` first. `node autobuild/steps/timps2-gate.mjs beside <test files>` runs `pnpm test` of them **beside** one lane of typecheck, lint and check, as `pnpm verify` does. That is the only thing that runs side by side: never two
  vitest processes, and never anything beside `red`, `green`, `kpi:*` or a whole verify (4 CPUs, 15 GB, one test database). Leave out no test or check to save time.
- When all of "Done when" holds, start the whole verify detached as your **last command**:
  `mkdir -p .tmp/timps2; setsid nohup node autobuild/steps/timps2-gate.mjs run TIMPS2S01 > .tmp/timps2/start-TIMPS2S01.log 2>&1 &`
  Then write autobuild/reports/TIMPS2S01.md (first line `STATUS: DONE`) and end. **Do not wait for the run and do not write a `Verify:` line**: the gate waits for the run, judges it and writes the line. After the start change no file but your report: the run is judged
  by a hash of all files taken before and after it. A tree that already passed is not run again, so start it in every case.
- A red run is a red step. Before a test is called chance, its log and the database's (`/var/log/postgresql/`) are read; then the run may be started again on the same files, and the report says why.

## Note for the reviewer

You did not see the work being built. Run the step's own tests and try to break them: take a condition out, see a test fail, put it back; a condition no test holds gets a test.
Never wait for a whole `pnpm verify` and never read one. The review report lists what you ran, what you tried and what you only read. As your **last command**, before you write it, start the `run` of the section above (detached, the same command):
it does nothing when you changed nothing, and else the gate waits for it.

You may rename or add cases: the gate lists the titles anew after your review. For each case ask: would it still pass if the check it names were left out? If yes, repair the case.
