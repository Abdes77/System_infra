# TIMPS2S05b · The notices, and the proof over 2,000 records

## Outcome

The person who started an import or its undo is told when it ended, also when it only stood still; and one test proves that an undo stopped thirty times leaves a workspace exactly as it was before the load.

## Read

- autobuild/SPEC.md, the KPIs; docs/design/part-40-core.md 4.4 "Notices"; autobuild/reports/TIMPS2S05.md
- `moving`, `endRun` in packages/server/src/jobs/intake-run.ts; `endRun`, `askOrEndStuck`, `endUnused` in packages/server/src/jobs/intake-sweep.ts
- packages/server/src/notifications/kinds.ts (`REPORT_READY`), notifications/locales/en.json, packages/server/test/reports/notify.test.ts; docs/HOWTO.md "How to add a notification kind"
- packages/server/test/intake/{loaded-run.ts,undo-support.ts}; packages/server/test/intake/collect.slow.test.ts (a job called slice by slice); `cancelledAgo` in settle.test.ts

## Owns

- packages/server/src/intake/notice.ts; one call each in jobs/intake-run.ts and in the two ends of jobs/intake-sweep.ts; notifications/kinds.ts and its locale files; tests that count the kinds
- packages/server/test/intake/{undo.test.ts,undo-notice.test.ts}; docs/DECISIONS.md (added lines)

## Do not change

- `packages/intake/**`, `packages/intake-files/**`, `packages/server/src/intake/{sources,documents}/**`, `packages/jobs/**`: other tracks'. No file
  `load.ts` or `preview.ts` in `packages/server/src/intake/`: track TIMPS, built at the same time.
- `docs/contracts/**`, `**/test/contract/**` (no frozen clause changes; if one seems needed, report BLOCKED), `apps/**`, `docs/design/**`, `autobuild/UI_DEFERRED.md`.
- `intake-cases/**`, `part-40-undo*`. If KIMP6 finds a fault in the undo, repair it in packages/server/src/intake/ with a case of its own in `undo-created.test.ts` or `undo-updated.test.ts`, and say so in the report.

## Interfaces

**Shared with track TIMPS** (whoever merges second keeps both). **Single added lines**, nothing moved or reformatted: `packages/api-contract/src/contract/intake/index.ts`, `packages/server/src/procedures/intake/index.ts`,
`packages/server/src/intake/jobs.ts`, `RUN_JOBS` of `intake/store.ts`, `isolation-inputs/intake.ts` and `isolation-jobs/intake.ts` of packages/server/test, the lists of `accounts.test.ts` and `billing-stage/matrix.test.ts`,
`COUNTS_OF_ALL` in `procedures/audit.ts`, `assistant/rules/intake.ts`, `notifications/{kinds.ts,locales/en.json}`, `.env.example`, section 10 of docs/ARCHITECTURE.md. **Small and in one place**, because TIMPS works there too:
`jobs/intake-run.ts` (an option and one call), `isolation/intake.test.ts` (this track's imports, mounts and names in `WAITING`), `audit.test.ts` (added cases).

**Notices.** Neither kind is in main, so this track adds both (track TIMPS does too: whoever merges second keeps one): `intake.finished` and `intake.failed`, feature `intake.core`, inbox on, e-mail off, push off, no `link` (no screen yet), texts for every language file in `notifications/locales/`.
- `noticeEnd(tx, run)` for runs of kind `load` and `undo`, to the project's owner: `done` → finished, `failed` → failed; none for `cancelled` and `no_access` (the person did it; the person left). `subject { projectId, runId }`, `dedupeKey intake:<runId>`, no name of the project.
- Called **in the commit that ends the run**, at every place that ends one: in `moving` after `moveRun` answered an end (the undo's last commit goes through it too), and in the sweep where `askOrEndStuck` and `endUnused` end a run as `failed` (`stalled`): its `endRun` does not go through `moving`, and else a stalled undo tells nobody.
- A run ended by a restore (`restored`) sends none: that hook is the staff side's (DECISIONS).

**`undo-notice.test.ts`**: each notice once, for a load and an undo; none on cancel and `no_access`; a stalled undo and a stalled load ended by the sweep; none for `collect` and `propose`; the text without a project's name; a second delivery of the event sends no second one.

**KIMP6**, `undo.test.ts`: a workspace with records of three types with references; every value of them noted (no version, no update time or person) with counts per type and `record_links`; a load through `loaded-run.ts` over **2,000 records** of the three types, created and updated, pass 1 and 2; `intake.undo.start`; then the job until it ends, stopped **30 times**.
At the end counts and values equal those before, every id is written at most once, the undo is `done`, the ledger holds no `written` row.
- Call the job's function slice by slice with a context of the test's own; the queue does not wait for `again`, and neither does the test. **No real sleep**: where the job waits (`CANCELLED_WRITES_MS` after a failed run), set `finished_at` of that run back by SQL, as `cancelledAgo` does.
- 2,000 rows at 200 a page make only some 15 to 20 commits, so places drawn beforehand can fall past the end. Draw each next stop, from a fixed seed, out of the **work still left**, of three kinds: before a commit; between a write and the commit that records it; by the runner's signal. Slices can be made short with `sliceMs` to have room.
- Assert that **exactly 30 stops fired** and at least three of each kind; one of them with the command log emptied, one with a failed run started again. One seeding and one undo with the 30 stops, not 30 runs.
- Expect about a minute; set the test's own time limit openly. Print `KIMP6 undo: … stops=30 … seconds=<n>`. Never fewer records or stops.

**New test files.** One that mocks a module, stubs or writes the environment, resets jobs, registers something or sets the database role starts and ends with fresh modules: the block "This file shares its worker" of
`packages/server/test/intake/collect-job.test.ts:51` (with `envBefore` for `process.env`, as `packages/server-admin/test/restore/auth.test.ts:40`); `fences` asks vitest.config.ts. A test that builds an index concurrently calls `ownDatabase()` (`packages/db/test/migrate/support.ts`).

## Done when

- `node autobuild/steps/timps2-gate.mjs beside packages/server/test/intake/undo packages/server/test/intake/sweep.test.ts packages/server/test/intake/collect-job.test.ts packages/server/test/notifications packages/server/test/reports/notify.test.ts` exits 0, with the line `KIMP6 undo:`
- `node autobuild/steps/timps2-gate.mjs green case matrix mark` and `fences` exit 0
- The report has `KIMP6:` (the printed line)

## Out of scope

- The screens the notices will open. The load's own report (TIMPS).

## Your checks and your full run

- Order 1263: the command `run` below decides by itself what runs. For S04, S05b and S06 that is typecheck, lint, check and all tests of the packages changed since the last whole green run and of those that use them; for S05 and S07 the whole verify. Start it the same way in every step.
- Order 1256: when a permission check refuses a command, do not make the same change with another tool. Stop, and report what was refused. Edit source files with the edit tool from the start.
- `pg_ctlcluster 16 main start` first. `node autobuild/steps/timps2-gate.mjs beside <test files>` runs `pnpm test` of them **beside** one lane of typecheck, lint and check, as `pnpm verify` does. That is the only thing that runs side by side: never two
  vitest processes, and never anything beside `red`, `green`, `kpi:*` or a whole verify (4 CPUs, 15 GB, one test database). Leave out no test or check to save time.
- When all of "Done when" holds, start the whole verify detached as your **last command**:
  `mkdir -p .tmp/timps2; setsid nohup node autobuild/steps/timps2-gate.mjs run TIMPS2S05b > .tmp/timps2/start-TIMPS2S05b.log 2>&1 &`
  Then write autobuild/reports/TIMPS2S05b.md (first line `STATUS: DONE`) and end. **Do not wait for the run and do not write a `Verify:` line**: the gate waits for the run, judges it and writes the line. After the start change no file but your report: the run is judged
  by a hash of all files taken before and after it. A tree that already passed is not run again, so start it in every case.
- A red run is a red step. Before a test is called chance, its log and the database's (`/var/log/postgresql/`) are read; then the run may be started again on the same files, and the report says why.

## Note for the reviewer

You did not see the work being built. Run the step's own tests and try to break them: take a condition out, see a test fail, put it back; a condition no test holds gets a test.
Never wait for a whole `pnpm verify` and never read one. The review report lists what you ran, what you tried and what you only read. As your **last command**, before you write it, start the `run` of the section above (detached, the same command):
it does nothing when you changed nothing, and else the gate waits for it.
