# TIMPS2S02b · The mark of an undo's own write, and the index on the ledger

## Outcome

A write is quiet as "undo of an import" only when it is the undo's own write: the same id used again, or used by somebody else, sets off what it should. And the ledger can be asked by record.

## Read

- docs/design/part-40-core.md C5 to C7; packages/server/src/intake/mark.ts whole; `versionOfCommand` and `commandIdOf` in packages/records/src/store/history.ts
- packages/server/test/intake/{mark.test.ts,mark-support.ts}; packages/server/test/isolation/intake-cases/undo-mark.ts and the mounts in isolation/intake.test.ts; autobuild/reports/TIMPS2S01.md
- packages/db/migrations/tenant/3733_schedule_holds_caller_idx.sql; `intakeWrites` in packages/db/src/schema/tenant.ts (its last lines); `intake_writes` in packages/db/test/intake-tables.test.ts; docs/HOWTO.md on migrations

## Owns

- packages/server/src/intake/mark.ts; packages/server/test/intake/mark.test.ts (added cases); the mount of `undo-mark` in packages/server/test/isolation/intake.test.ts
- packages/db/migrations/tenant/4007_intake_writes_record.sql; one entry each in packages/db/src/schema/tenant.ts and packages/db/test/intake-tables.test.ts (both list the indexes of the table by name); docs/DECISIONS.md (added lines)

## Do not change

- `packages/intake/**`, `packages/intake-files/**`, `packages/server/src/intake/{sources,documents}/**`, `packages/jobs/**`: other tracks'. No file
  `load.ts` or `preview.ts` in `packages/server/src/intake/`: track TIMPS, built at the same time.
- `docs/contracts/**`, `**/test/contract/**` (no frozen clause changes; if one seems needed, report BLOCKED), `apps/**`, `docs/design/**`, `autobuild/UI_DEFERRED.md`.
- `intake-cases/**` and `part-40-undo*` of S01. Existing cases of `mark.test.ts`: if a fixture there writes as another user than the project's owner, correct the fixture and say so.

## Interfaces

**The mark.** An undo id counts only at the **first** version of the record that holds it, written by the **project's owner** (`versionOfCommand`, any action, a delete too). Why: the undo's writes are the owner's, the command log forgets an id after 14 days, and then the owner, who can learn the id, could write the record with it again.
- `versionOfCommand` is a query of its own **after** the ledger was asked, and only when the undo half matched: `mark.test.ts` counts one query on the ledger and checks its plan (`intake_writes_undo_idx`). The owner comes from `intake_projects` in the ledger's query.
- No condition on the state of the row or of the run: an existing test holds that the mark stands in every state. The other half (`command_id`) stays as it is.

**The index.** `create index concurrently if not exists intake_writes_record_idx on tenant.intake_writes (tenant_id, type_id, record_id)`, with `-- erp:no-transaction` and a comment as 3733. The number is **4007 and no other**: the chain session settled it, and 4008 is kept for TIMPS. If main already has a 4007, report BLOCKED.
An index needs no line in export-columns. S03 and S04 ask the ledger by record; nothing else uses it.

**New test files.** One that mocks a module, stubs or writes the environment, resets jobs, registers something or sets the database role starts and ends with fresh modules: the block "This file shares its worker" of
`packages/server/test/intake/collect-job.test.ts:51` (with `envBefore` for `process.env`, as `packages/server-admin/test/restore/auth.test.ts:40`); `fences` asks vitest.config.ts. A test that builds an index concurrently calls `ownDatabase()` (`packages/db/test/migrate/support.ts`).

**Tests** in `mark.test.ts`: the undo's write, an update and a delete: quiet; the same id by the owner at a second version: not quiet; by a colleague, first and second: not quiet; after the command log was emptied; `sets_off` of the load still decides.

## Done when

- `node autobuild/steps/timps2-gate.mjs beside packages/server/test/intake/mark.test.ts packages/db/test/intake-tables.test.ts packages/db/test/migrate` exits 0
- `node autobuild/steps/timps2-gate.mjs green mark` exits 0 (`undo-mark` is mounted without the switch and is out of `WAITING`), and `red case matrix` still does
- `node autobuild/steps/timps2-gate.mjs fences` exits 0

## Out of scope

- The undo itself (S03).

## Your checks and your full run

- `pg_ctlcluster 16 main start` first. `node autobuild/steps/timps2-gate.mjs beside <test files>` runs `pnpm test` of them **beside** one lane of typecheck, lint and check, as `pnpm verify` does. That is the only thing that runs side by side: never two
  vitest processes, and never anything beside `red`, `green`, `kpi:*` or a whole verify (4 CPUs, 15 GB, one test database). Leave out no test or check to save time.
- When all of "Done when" holds, start the whole verify detached as your **last command**:
  `mkdir -p .tmp/timps2; setsid nohup node autobuild/steps/timps2-gate.mjs run TIMPS2S02b > .tmp/timps2/start-TIMPS2S02b.log 2>&1 &`
  Then write autobuild/reports/TIMPS2S02b.md (first line `STATUS: DONE`) and end. **Do not wait for the run and do not write a `Verify:` line**: the gate waits for the run, judges it and writes the line. After the start change no file but your report: the run is judged
  by a hash of all files taken before and after it. A tree that already passed is not run again, so start it in every case.
- A red run is a red step. Before a test is called chance, its log and the database's (`/var/log/postgresql/`) are read; then the run may be started again on the same files, and the report says why.

## Note for the reviewer

You did not see the work being built. Run the step's own tests and try to break them: take a condition out, see a test fail, put it back; a condition no test holds gets a test.
Never wait for a whole `pnpm verify` and never read one. The review report lists what you ran, what you tried and what you only read. As your **last command**, before you write it, start the `run` of the section above (detached, the same command):
it does nothing when you changed nothing, and else the gate waits for it.
