# TIMPS2S03 · The undo job, and records the import created

## Outcome

A run of kind `undo` takes back what a load created: newest first, only records nobody else wrote and nothing points at, with the rights the person has now, in slices, and never twice, whatever stops it.

## Read

- autobuild/SPEC.md Q40.162, Q40.165; docs/design/part-40-core.md C5, C19, 4.5, 5.4 "One end for every run", 5.6; autobuild/reports/TIMPS2S01.md (`Reused:`)
- packages/server/src/intake/{settle.ts,jobs.ts}; of store.ts (2,092 lines) only `RUN_JOBS`, `IntakeRun`, `RunView`, `RunCounts`, `startIntakeRun`, `runAtWork`, `saveCursor`, `moveRun`, `linkOf`, `runChanged`; packages/server/src/jobs/{intake-run.ts,intake-collect.ts}; `commitInSlice` in intake/collect.ts
- `settleEnded` and `STUCK` in packages/server/src/jobs/intake-sweep.ts; `applyCalendlyDelivery` in schedule/calendly-events.ts (a store with `beforeWrite`); `withCommand` in packages/records/src/store/commands.ts
- packages/records/src/store/written.ts and `versionOfCommand` in history.ts; `remove` in store/write.ts
- `standingNow` in packages/server/src/share/send.ts (rights without the 30-second caches); `COUNTS_OF_ALL` in packages/server/src/procedures/audit.ts; docs/HOWTO.md "Add a job"
- packages/server/test/intake/{loaded-run.ts,collect-job.test.ts,settle.test.ts}; packages/server/test/isolation-jobs/intake.ts

## Owns

- packages/server/src/intake/undo.ts, packages/server/src/jobs/intake-undo.ts; packages/server/test/intake/{undo-support.ts,undo-created.test.ts}
- Wiring: intake/{store.ts,jobs.ts,settle.ts}, jobs/intake-run.ts, procedures/audit.ts with its test; docs/DECISIONS.md (added lines)
- packages/server/test/isolation-jobs/intake.ts, test/jobs/accounts.test.ts (one line each)

## Do not change

- `packages/intake/**`, `packages/intake-files/**`, `packages/server/src/intake/{sources,documents}/**`, `packages/jobs/**`: other tracks'. No file
  `load.ts` or `preview.ts` in `packages/server/src/intake/`: track TIMPS, built at the same time.
- `docs/contracts/**`, `**/test/contract/**` (no frozen clause changes; if one seems needed, report BLOCKED), `apps/**`, `docs/design/**`, `autobuild/UI_DEFERRED.md`.
- `intake-cases/**` and `part-40-undo*` of S01.

## Interfaces

**Shared with track TIMPS** (whoever merges second keeps both). **Single added lines**, nothing moved or reformatted: `packages/api-contract/src/contract/intake/index.ts`, `packages/server/src/procedures/intake/index.ts`,
`packages/server/src/intake/jobs.ts`, `RUN_JOBS` of `intake/store.ts`, `isolation-inputs/intake.ts` and `isolation-jobs/intake.ts` of packages/server/test, the lists of `accounts.test.ts` and `billing-stage/matrix.test.ts`,
`COUNTS_OF_ALL` in `procedures/audit.ts`, `assistant/rules/intake.ts`, `notifications/{kinds.ts,locales/en.json}`, `.env.example`, section 10 of docs/ARCHITECTURE.md. **Small and in one place**, because TIMPS works there too:
`jobs/intake-run.ts` (an option and one call), `isolation/intake.test.ts` (this track's imports, mounts and names in `WAITING`), `audit.test.ts` (added cases).

**Wiring.** `UNDO_JOB = 'intake.undo'` and its line in `RUN_JOBS`; `undoesRunId` on `IntakeRun` (not in `RunView`). The job is registered as `intake-collect.ts` does: queue `bulk`, `account: 'drops'`, `dropped: noteDropped('undo')`, feature `intake.core`,
handler `workOnRun(ctx, 'undo', …)` with `clock` and `sliceMs` (default `SLICE_MS`) as options. `workOnRun` gets an option for fresh rights: the undo passes `createRoleCache()` and `createAttributeCache()` of its own in every slice.
An undo run without a load of the same project behind it ends `failed`, `nothing_to_undo`.

**Phases**, kept in `cursor` with whole numbers `done` and `total` (rows): every commit but the end is a `commitInSlice` that also calls `saveCursor` (it throws `run_ended` when the run is over: then nothing is recorded). Between slices `{ again: { afterSeconds: 0 } }`,
so that an export queued meanwhile runs first. `ctx.commit` only for the end.

1. `settle`: `settleRun` for every ended run of the project with rows `open` or `handed`, **older runs first**, the load itself last. (A link is right only when older runs were settled before newer ones.) The phase ends only when **no such row is left**, asked by a count of its own: `settleRun` answers `done: true`
   although it left out the rows of an import still `queued` or `running`, which a cancelled load can have. A run with rows of an import that ended otherwise than `done` less than `IMPORT_SETTLES_SECONDS` ago is not settled yet: an expired one may still write, and would be taken for refused. While something is waited for: `saveCursor` and
   `again` after 30 s, so that the sweep does not take the run for one that stands still.
2. `ids`: if an earlier undo run of this load ended less than `CANCELLED_WRITES_MS` ago, `again` until it is over: its last write may still be under way. Then, 1,000 rows a commit, over the load's rows in state `written`: for those with an old `undo_command_id` ask **`versionOfCommand`** with
   the project's owner as user (`writtenBy`, which the design names, knows no deletes). Carried out: record it (below) without a write. Every other row gets a **new** id. An old id is never sent again by a new run: a restore rewinds the records and not the command log. The ids are committed before any write, because the mark needs them.
3. `undo`: rows `written` by `seq` downwards, at most 200 a page, the page **cut before the first row whose record already stands in it**. Per row look at the clock and `ctx.signal`; at the end of the page or slice one commit records what was done: states, links, counts, cursor. A slice that finds rows
   whose ids were given by this run first asks `versionOfCommand` for its page, and records what a cut-off slice had carried out. The same id is sent again within one run and writes nothing twice.
4. The end: one `ctx.commit` around the change of `moving` (jobs/intake-run.ts), so that whatever `moving` does at an end happens here too: the run moves first (a cancel wins); **only if it is `done`** set `undone_by_run_id` on the load and `preview_run_id = null` on the project. Under the lock ask once more for rows `open`, `handed` or
   `written` of the load: if there is one, nothing ends and the job goes back to phase 1. The final counts come from the ledger, not from the sum of increments.

**A row with `action = 'create'`**, in this order:

1. The record as the person reads it now (`getMany` a page), with its **present version P**. Not there: `gone` (deleted and unreadable look alike). A type that is no longer in the schema: `gone` **without a call to the store**, which throws `NotFoundError` for it (`typeOf`); one archived type must not end every undo as `internal`.
   `store.allows(typeId, 'delete', id)` false: `forbidden`, before anything else is told about the record.
2. **Has anybody else written it?** No, when the row's own link (project, source object, source key; same type and record) has `record_version = P`: it is only at the record's version when the import wrote last. Otherwise ask `writesSince(…, written_version)` (S02), less the writes whose cause is `number`
   (the system numbering old records; a cause `link` counts, a delete rule changed a value) and less those the intake took back or added: `written_version` and undo version of ledger rows of the record in state `undone`, and `written_version` of rows `written` by runs of kind `people` or `files` of this project. Any left: `changed`. (Two source rows can have become one record; then the older link is behind although no person wrote.)
3. `isPointedAt` **inside the delete's own transaction**: a store made of `access.storeDeps` with `beforeWrite`, which asks it through the transaction and throws an error of this file's own, → `in_use`. `beforeWrite` runs before the command id is looked at, so a write already carried out must be known before (phase 3 asks).
   What is left goes to DECISIONS: a pointer not yet committed then, or one saved after the delete, meets the delete rule as after a delete by hand.
4. `store.remove(typeId, id, { expectedVersion: P, commandId: undo id })`, **with the P of step 1, never read again before it**. **Never the ledger's `written_version`**: after a restore the record has a higher version and the store refuses the old one. `ConflictError` → `changed`, `ReferencedError` → `in_use`, `ForbiddenError` → `forbidden`,
   `NotFoundError` → `gone`, `ValidationError` (a posted document) → `cannot_restore`. Any other error fails the attempt.

Recording: undone → state `undone`, all links of the project to that record deleted. Kept → `kept` with `kept_reason`, `undo_command_id` null, link and `content_hash` as they are.
Rows with `action = 'update'` come in S04: until then such a run ends `failed`, `internal`; nothing can start the job before S05. One line of the report says so.

**Counts** `counts.undo` `{ removed, restored, kept }` count **records**, not rows. Audit details of the new actions name them; add their members to `COUNTS_OF_ALL` for `intake_run` (a reader without rights must not learn totals of records), with its case in `procedures/audit.test.ts`.

**New test files.** One that mocks a module, stubs or writes the environment, resets jobs, registers something or sets the database role starts and ends with fresh modules: the block "This file shares its worker" of
`packages/server/test/intake/collect-job.test.ts:51` (with `envBefore` for `process.env`, as `packages/server-admin/test/restore/auth.test.ts:40`); `fences` asks vitest.config.ts. A test that builds an index concurrently calls `ownDatabase()` (`packages/db/test/migrate/support.ts`).

**Tests**, `undo-created.test.ts` (undo runs made with `startIntakeRun`; `undo-support.ts`: start, run slices, stop at the n-th commit with `registerPreCommitCheck`, and a hook between the reading of a page and the turn of a row): newest first with references among the new records; each kept reason; a record a record points at with `block`, `clear`, `cascade` in turn is kept and
the pointing one keeps its version; changed by a person, and changed and changed back; **a person saves after P was read: `changed`; a person's record points at it after the page was read, before its turn: `in_use`**; a numbered field added after the load and filled: still removed; a type archived since: `gone`, and the undo ends `done`;
a cancelled load whose import is still `running`: nothing ends until it is over, and its last rows are taken back too; an import that expired a minute ago; two source rows of one record; a `people` run after the load; a stop at every commit and between a delete and its record; the same with the command log emptied; a cancelled and a failed undo started again; an error after the last page; unsettled older runs; a quiet and a loud run
(`setsOff`) in workflows; an export queued during the undo ends first; numbers in the cursor; no value, name or source key in audit entries and events; the record's link gone and other projects' links there. The job's isolation entry: A's record goes (control), B's and C's stay.

## Done when

- `node autobuild/steps/timps2-gate.mjs beside packages/server/test/intake/undo-created.test.ts packages/server/test/intake/settle.test.ts packages/server/test/jobs/accounts.test.ts packages/server/test/procedures/audit.test.ts packages/server/test/isolation/jobs.test.ts` exits 0
- `node autobuild/steps/timps2-gate.mjs green mark` and `red case matrix` exit 0
- `node autobuild/steps/timps2-gate.mjs fences` exits 0

## Out of scope

- Updated records (S04); procedures, refusals of the start, `kept` (S05); notices (S05b).

## Your checks and your full run

- `pg_ctlcluster 16 main start` first. `node autobuild/steps/timps2-gate.mjs beside <test files>` runs `pnpm test` of them **beside** one lane of typecheck, lint and check, as `pnpm verify` does. That is the only thing that runs side by side: never two
  vitest processes, and never anything beside `red`, `green`, `kpi:*` or a whole verify (4 CPUs, 15 GB, one test database). Leave out no test or check to save time.
- When all of "Done when" holds, start the whole verify detached as your **last command**:
  `mkdir -p .tmp/timps2; setsid nohup node autobuild/steps/timps2-gate.mjs run TIMPS2S03 > .tmp/timps2/start-TIMPS2S03.log 2>&1 &`
  Then write autobuild/reports/TIMPS2S03.md (first line `STATUS: DONE`) and end. **Do not wait for the run and do not write a `Verify:` line**: the gate waits for the run, judges it and writes the line. After the start change no file but your report: the run is judged
  by a hash of all files taken before and after it. A tree that already passed is not run again, so start it in every case.
- A red run is a red step. Before a test is called chance, its log and the database's (`/var/log/postgresql/`) are read; then the run may be started again on the same files, and the report says why.

## Note for the reviewer

You did not see the work being built. Run the step's own tests and try to break them: take a condition out, see a test fail, put it back; a condition no test holds gets a test.
Never wait for a whole `pnpm verify` and never read one. The review report lists what you ran, what you tried and what you only read. As your **last command**, before you write it, start the `run` of the section above (detached, the same command):
it does nothing when you changed nothing, and else the gate waits for it.
