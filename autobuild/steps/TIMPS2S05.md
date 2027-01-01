# TIMPS2S05 · Starting an undo, and the list of what was kept

## Outcome

The person who made an import can take its last load back for 30 days, and sees which records had to stay and why, as far as they may see them. All attack cases of the undo are green.

## Read

- autobuild/SPEC.md Q40.161, Q40.164; docs/design/part-40-core.md 4.3 (`undo` rows), 5.6; packages/server/src/intake/undo.ts and jobs/intake-undo.ts; the reports of S01 and S04
- packages/api-contract/src/contract/intake/{index,projects,collect}.ts; packages/server/src/procedures/intake/{index,projects,collect}.ts; `startCollect`, `startIntakeRun`, `listProjects` (its cursor) in intake/store.ts
- `sweepLedger` in packages/server/src/jobs/intake-sweep.ts; packages/server/src/assistant/rules/intake.ts; packages/server-admin/test/restore/intake-undo.test.ts
- packages/server/test/isolation-inputs/intake.ts; docs/HOWTO.md "Set `effect` on a new procedure", "Tell the assistant about a new procedure"

## Owns

- packages/api-contract/src/contract/intake/undo.ts, packages/server/src/procedures/intake/undo.ts, packages/server/src/intake/{undo.ts,store.ts}, the shared condition in jobs/intake-sweep.ts
- packages/server/test/intake/undo-start.test.ts; one case of packages/server-admin/test/restore/intake-undo.test.ts; docs/DECISIONS.md (added lines); the lines in isolation-inputs/intake.ts, billing-stage/matrix.test.ts, assistant/rules/intake.ts, docs/ARCHITECTURE.md section 10
- The mounts of S01's files, and `.env.example`: the switch `INTAKE_CASES` and the list `WAITING` go, with their comments

## Do not change

- `packages/intake/**`, `packages/intake-files/**`, `packages/server/src/intake/{sources,documents}/**`, `packages/jobs/**`: other tracks'. No file
  `load.ts` or `preview.ts` in `packages/server/src/intake/`: track TIMPS, built at the same time.
- `docs/contracts/**`, `**/test/contract/**` (no frozen clause changes; if one seems needed, report BLOCKED), `apps/**`, `docs/design/**`, `autobuild/UI_DEFERRED.md`.
- `intake-cases/{undo,undo-mark}.ts` and `part-40-undo*` are the specification. Written before the code, they may name a detail wrongly: correct only that, never what they ask, and list each change under `Cases changed:` (or `none`), a changed or removed title on a line `- was: <old title>`.

## Interfaces

**Shared with track TIMPS** (whoever merges second keeps both). **Single added lines**, nothing moved or reformatted: `packages/api-contract/src/contract/intake/index.ts`, `packages/server/src/procedures/intake/index.ts`,
`packages/server/src/intake/jobs.ts`, `RUN_JOBS` of `intake/store.ts`, `isolation-inputs/intake.ts` and `isolation-jobs/intake.ts` of packages/server/test, the lists of `accounts.test.ts` and `billing-stage/matrix.test.ts`,
`COUNTS_OF_ALL` in `procedures/audit.ts`, `assistant/rules/intake.ts`, `notifications/{kinds.ts,locales/en.json}`, `.env.example`, section 10 of docs/ARCHITECTURE.md. **Small and in one place**, because TIMPS works there too:
`jobs/intake-run.ts` (an option and one call), `isolation/intake.test.ts` (this track's imports, mounts and names in `WAITING`), `audit.test.ts` (added cases).

**`intake.undo.start`** (`member`, `effect: 'change'`) `{ projectId, runId }` → `{ runId }`. One `commitChange` as `startCollect`: `ownProjectForUpdate`, the checks **under that lock** and in this order, `startIntakeRun({ kind: 'undo', undoesRunId, setsOff: the load's })`, `preview_run_id = null` on the project, `runChanged` and `jobEvent(UNDO_JOB, { runId })`.
The preview goes **at the start**, in the commit that makes the run: an undo that stops half-way has already removed records, and an old preview must not start a load on them. S03's clearing at the end stays. (`run_active` holds a load back while the undo runs; `preview_outdated` after it stopped, until a new preview.)

| Condition | Answer |
| --- | --- |
| a preview of a draft or as other roles | `FORBIDDEN` (`changing`) |
| the project or the run is not of this person's project | `NOT_FOUND` |
| the project is `removing` (a `closed` one may be undone) | `CONFLICT` `project_removing` |
| any run of the project is active | `run_active` |
| not of kind `load`, or not ended | `nothing_to_undo` |
| `undone_by_run_id` is set | `already_undone` |
| the ledger may be swept: the load ended more than 30 days ago and no undo of it is active or ended within 30 days | `too_old` |
| no ledger row but `refused` ones | `nothing_to_undo` |
| a newer load of the project, not undone, with a row `written`, `open` or `handed` | `newer_run` |

- `too_old` is asked by **age**, with the very condition of `sweepLedger` (`over`, `KEPT`): move both into store.ts and use them in both places. A sweep deletes 20,000 rows a commit, so a ledger that is only half there still has rows, and "are there rows" would undo half a load.
- `newer_run` only for a newer load that wrote: one with nothing to undo can never be undone and would lock every older one for ever. Newer is `created_at`, then `id`.
- Rows only `undone` and `kept` with `undone_by_run_id` null: an undo that broke off before its end. It may be started again and ends the load.

**`intake.undo.kept`** (`effect: 'read'`) `{ projectId, runId, cursor? }` → `{ kept: { typeId, recordId, reason }[], hidden, nextCursor }`. `runId` is the load or its undo. One entry a record (its kept row with the lowest `seq`), in order of `seq`, 100 a page. Only what `getMany` of the caller's own store
returns, one call a type, is named; `hidden` is the number of the others of the page. A type the caller's schema no longer has throws `NotFoundError` in `getMany`: count it as hidden. Hidden records keep their place in the paging, so a page may be empty with a `nextCursor`. A malformed cursor is `VALIDATION`, as in `projects.list`.

**Assistant**: `'undo.start': { class: 'never', why: DELETES }`, `'undo.kept': { class: 'never', why: PRIVATE }`. **Billing**: `intake.undo.kept` joins the reads of the matrix. **ARCHITECTURE** section 10: one row `intake.undo`. **Isolation inputs**: both with `RUN`; their `prepare` seeds as `asSeeded`, then turns the seeded run into a finished load with a written ledger row,
and must be able to run twice; `every-procedure.ts` then makes cases 1 and 16.

**After a restore**: the undo of the project captured in the middle of its undo is started with `intake.undo.start` instead of `startIntakeRun` (S04 could not yet), and ends as before.

**New test files.** One that mocks a module, stubs or writes the environment, resets jobs, registers something or sets the database role starts and ends with fresh modules: the block "This file shares its worker" of
`packages/server/test/intake/collect-job.test.ts:51` (with `envBefore` for `process.env`, as `packages/server-admin/test/restore/auth.test.ts:40`); `fences` asks vitest.config.ts. A test that builds an index concurrently calls `ownDatabase()` (`packages/db/test/migrate/support.ts`).

**`undo-start.test.ts`**: every row of the table above, each leaving a set `preview_run_id` as it was; a start clears it, and it is still null after the undo stopped after its first commit (failed, and cancelled); when `intake.load.start` is in the tree, that old preview is refused there as `run_active` while the undo runs and as `preview_outdated` after it stopped, else the report names this case as owed to the merge with TIMPS; two starts at once: one wins; a sweep between start and job; the start after a failed and a cancelled undo; a project closed; `kept` over several pages with hidden ones, a type gone, two rows of one record; `runs.cancel` of an undo queues `intake.undo`.

## From the steps before

- No procedure may answer `undo_command_id` (`undoCommandId`), in `intake.undo.*` or any other: an owner who knows it can send a save of their own with it. A test here holds it for every answer of the intake procedures that shows a run or its ledger.
- `newer_run` is the only thing that keeps the undo of an older load from deleting a record a later load changed under the same source key (review of S03). Nothing may start the job past that refusal.
- Main was merged before this step: `versionOfCommand` takes `userId: null` for a write without a user.

## Done when

- `node autobuild/steps/timps2-gate.mjs beside packages/server/test/intake/undo-start.test.ts packages/server/test/intake/sweep.test.ts packages/server/test/assistant packages/server/test/billing-stage packages/server-admin/test/restore/intake-undo.test.ts packages/api-contract/test` exits 0
- `node autobuild/steps/timps2-gate.mjs green case matrix mark` and `mounted` exit 0: no case waits any more, and every title S01 listed is there or named under `Cases changed:`
- `node autobuild/steps/timps2-gate.mjs prepare`, then `pnpm kpi:k2 --gate` exit 0
- `node autobuild/steps/timps2-gate.mjs fences` exits 0; the report has `Cases changed:`

## Out of scope

- The notices and KIMP6 (S05b). The screen of the undo: it is owed and named in S07. The load, its report and its preview (TIMPS).

## Your checks and your full run

- Order 1263: the command `run` below decides by itself what runs. For S04, S05b and S06 that is typecheck, lint, check and all tests of the packages changed since the last whole green run and of those that use them; for S05 and S07 the whole verify. Start it the same way in every step.
- Order 1256: when a permission check refuses a command, do not make the same change with another tool. Stop, and report what was refused. Edit source files with the edit tool from the start.
- `pg_ctlcluster 16 main start` first. `node autobuild/steps/timps2-gate.mjs beside <test files>` runs `pnpm test` of them **beside** one lane of typecheck, lint and check, as `pnpm verify` does. That is the only thing that runs side by side: never two
  vitest processes, and never anything beside `red`, `green`, `kpi:*` or a whole verify (4 CPUs, 15 GB, one test database). Leave out no test or check to save time. Before K2: `node autobuild/steps/timps2-gate.mjs prepare`.
- When all of "Done when" holds, start the whole verify detached as your **last command**:
  `mkdir -p .tmp/timps2; setsid nohup node autobuild/steps/timps2-gate.mjs run TIMPS2S05 > .tmp/timps2/start-TIMPS2S05.log 2>&1 &`
  Then write autobuild/reports/TIMPS2S05.md (first line `STATUS: DONE`) and end. **Do not wait for the run and do not write a `Verify:` line**: the gate waits for the run, judges it and writes the line. After the start change no file but your report: the run is judged
  by a hash of all files taken before and after it. A tree that already passed is not run again, so start it in every case.
- A red run is a red step. Before a test is called chance, its log and the database's (`/var/log/postgresql/`) are read; then the run may be started again on the same files, and the report says why.

## Note for the reviewer

You did not see the work being built. Run the step's own tests and try to break them: take a condition out, see a test fail, put it back; a condition no test holds gets a test.
Never wait for a whole `pnpm verify` and never read one. The review report lists what you ran, what you tried and what you only read. As your **last command**, before you write it, start the `run` of the section above (detached, the same command):
it does nothing when you changed nothing, and else the gate waits for it.
