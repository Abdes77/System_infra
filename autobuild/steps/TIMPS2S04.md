# TIMPS2S04 · Records that were there before, and what a restore does to an undo

## Outcome

A record the import only changed gets its old values back; what people changed since stays; when both touched the same field the record is left as it is. After a restore of the workspace an undo can be made again and does its whole work.

## Read

- autobuild/SPEC.md Q40.163, Q40.166; docs/design/part-40-core.md 5.6 and case 18 of section 6; packages/server/src/intake/undo.ts and autobuild/reports/TIMPS2S03.md
- packages/records/src/store/{merge.ts,history.ts}; `update` in store/write.ts (from "The version rule"); `setLinks` in packages/server/src/intake/settle.ts
- packages/server/src/intake/targets.ts and the helpers it takes from procedures/csv-import.ts (`lockedFields`, `visibleFields`, `isComputed`); `IntakePlan` in packages/intake/src/types.ts
- `liveAmong`, `writesSince` of autobuild/reports/TIMPS2S02.md; packages/server-admin/src/restore/intake.ts; packages/server-admin/test/restore/intake.test.ts (header, `remember`, `restoreTo`, `beforeAll`, `afterAll`) and support.ts
- packages/server/test/intake/{loaded-run.ts,undo-support.ts,undo-created.test.ts}

## Owns

- packages/server/src/intake/undo.ts (and `undo-update.ts` beside it if it grows past 400 lines), one exported helper in settle.ts; docs/DECISIONS.md (added lines)
- packages/server/test/intake/undo-updated.test.ts; packages/server-admin/test/restore/intake-undo.test.ts (both new)

## Do not change

- `packages/intake/**`, `packages/intake-files/**`, `packages/server/src/intake/{sources,documents}/**`, `packages/jobs/**`: other tracks'. No file
  `load.ts` or `preview.ts` in `packages/server/src/intake/`: track TIMPS, built at the same time.
- `docs/contracts/**`, `**/test/contract/**` (no frozen clause changes; if one seems needed, report BLOCKED), `apps/**`, `docs/design/**`, `autobuild/UI_DEFERRED.md`.
- `packages/records/src/**`: the store already merges; `packages/server-admin/src/**`: the hook `intake.stop` already does what is needed. If a test shows otherwise, say so in the report. `intake-cases/**` and `part-40-undo*` of S01.

## Interfaces

**A row with `action = 'update'` of a record that was there before**, in this order:

1. `gone` (a type that left the schema too, without a call) and the present version **P**, read as the person, as in S03. **P first, then the history**: the other way round a save between the two is unseen and gets overwritten. `store.allows(typeId, 'update', id)` false: `forbidden`. The order of the reasons is the one of S01's oracle:
   `gone`, `forbidden`, `rights_changed`, `changed`, `cannot_restore`.
2. `rights_changed`: a field of the **load run's own plan** (`intake_runs.plan`, the object with `source` = the row's `source_object`, `to.fieldKey`) that the person may not write now (hidden, read-only). No plan, or no such object: `rights_changed` too, since nothing says what was written.
   A field that has left the type, and `to.system`, are left out of this question.
3. The old values: the entry of `written_version` in `store.history(typeId, id, { limit: 100, cursor })`, `changes[fieldId] = [old, new]`. The store leaves out an entry in which the person may see nothing. Leave out of the patch: computed, numbered and system fields, fields no longer in the type.
   No entry or an empty patch: the row is `undone` **without a write**, `undo_command_id` null.
4. **Later saves**: `writesSince(…, written_version)` (S02), which also names fields the person does not see, less those of cause `number` and less those already taken back (ledger rows of the record in state `undone`: their `written_version` and the version of their undo id). This is what lets an earlier load be undone after a later one (Q40.166): the later load's write and its undo are both
   in the history, and the design's `expectedVersion: version` would clash with them. More than 50 left: `changed`. A field of the patch in one of them: if the record already holds the old value, drop the field; else `changed`.
   Then the old `reference` and `multiReference` values of the patch: `liveAmong` (S02) of their target type. One target gone: `cannot_restore`. The store does not check a reference it writes, and the delete rules of that record have already run: a dead reference would stay for ever. The person is not told which record is missing.
5. `store.update(typeId, id, { values: patch, expectedVersion: P, commandId: undo id })`. **Never `written_version`** (a restore leaves a gap in the versions, and the store refuses every older number then). A save that comes in between is merged by the store, or answers `ConflictError` → `changed`.
   `ValidationError` → `cannot_restore` (a choice that no longer exists), `ForbiddenError` → `forbidden`, `NotFoundError` → `gone`.

When the row's own link is at P and no ledger row of a later run stands `kept` or `written` for the record, nobody but the import wrote it and step 4 finds nothing; do not skip the question, it also sees two source rows of one record and a later load that kept the record.

**A row with `action = 'update'` of a record this same run created** (a ledger row `create` of the run for that record; index 4007): by the rule of S03 for created records, not by field: any later save by somebody else → `changed`, the reference stays. Else the old value is written back as above. If the record itself is then kept,
it stays without this reference, and `kept.reference_cleared` counts it beside the reason. If it is removed, a kept row of it becomes `undone`: a record is counted once, `removed`, `restored` or under the reason of its kept row with the lowest `seq`.

**After a write** the link moves only when the version written is exactly its `record_version` + 1, then `untouchedSince` in the same transaction lifts it, as `setLinks` does: export that part, do not copy it. Over a person's save the link stays behind, so that a further undo still sees the change.
For every undone row with a link left: `content_hash` null **and** `source_changed_at` null, else a later import that compares times would not write again. A kept row keeps link, hash and time.

**New test files.** One that mocks a module, stubs or writes the environment, resets jobs, registers something or sets the database role starts and ends with fresh modules: the block "This file shares its worker" of
`packages/server/test/intake/collect-job.test.ts:51` (with `envBefore` for `process.env`, as `packages/server-admin/test/restore/auth.test.ts:40`); `fences` asks vitest.config.ts. A test that builds an index concurrently calls `ownDatabase()` (`packages/db/test/migrate/support.ts`).

**DECISIONS** (`- TIMPS2S04: …`): present version instead of the ledger's; what counts as taken back; missing plan is `rights_changed`; fields that left the type are not restored.

**Tests** `undo-updated.test.ts`: every field type gets its old value back, empty ones too, and money with its currency; another field changed later stays; the same field changed later: kept, nothing written; the same field already back at the old value; 50 later saves and 51; a save between reading P and the write
(same field, other field); an update that changed nothing; a hidden and a read-only field; no plan; a removed option; a removed field; an archived type; an old reference whose target a person deleted, one entry of a list too; a hidden field changed later; computed and numbered fields; pass 2 of a created record, undone, kept, and kept record without its reference; two loads: undo the second, then the first, values as before both, also with a person's save in between;
a second load that kept a record; a stop at every commit; the command log emptied; a new load after the undo writes again (links and hashes as Q40.166 needs).

**Case 18** (`intake-undo.test.ts`, title `TIMPS2 case 18: …`; its own tag for `restoreKit`, **one** capture): in one tenant of each record layout three projects, captured at one moment: before its undo began; in the middle of an undo (some records gone, one cut off between its delete and the commit that records it); **inside a load**, still active, with `handed` rows of which some are written. Afterwards the undos and the load end. Then a real restore through the staff job.
Prove: the active undo is `failed`/`restored`; every record is back with a raised version, the ledger with its undo ids of the point, while the command log still knows the first undo's writes; a new undo gives **new** ids, removes again what the first one had removed, restores the updated ones, and keeps what a person changed before the point; the load the restore ended as `restored` can be undone: its `handed` rows are settled first, what it wrote before the point goes; another tenant is untouched.
A run made by `startIntakeRun` starts it (the procedure comes in S05). Follow the neighbour's roles: `setDbRole('admin')` and `resetJobs()` around the restore, back to `client` for the undo.

## From the steps before

- Ids go to `isPointedAt` and `liveAmong` as the database writes them, in lower case: an id written otherwise answers "nothing points at it", and a record in use would be undone.
- From S03: until this step the undo of a load with a row that changed a record ends `failed`, `internal`. `undo.ts` has over 600 lines: this step's part goes into `undo-update.ts`. `carriedOut`, asked at the start of a page, is held by no test yet; an update sent again after the command log was emptied would write twice, so a test here holds it. `counts.undo` of a cancelled undo is the sum of its pages: with `update` rows one record can stand in two pages, so look at that number.

## Done when

- `node autobuild/steps/timps2-gate.mjs beside packages/server/test/intake/undo-updated.test.ts packages/server/test/intake/undo-created.test.ts packages/server/test/intake/settle.test.ts packages/server-admin/test/restore/intake-undo.test.ts packages/server-admin/test/restore/intake.test.ts` exits 0
- `node autobuild/steps/timps2-gate.mjs green mark`, `red case matrix` (the cases still wait for the procedures) and `fences` exit 0

## Out of scope

- Procedures, the kept list (S05), notices, KIMP6 (S05b). The preview after a restore (TIMPS).

## Your checks and your full run

- Order 1263: the command `run` below decides by itself what runs. For S04, S05b and S06 that is typecheck, lint, check and all tests of the packages changed since the last whole green run and of those that use them; for S05 and S07 the whole verify. Start it the same way in every step.
- Order 1256: when a permission check refuses a command, do not make the same change with another tool. Stop, and report what was refused. Edit source files with the edit tool from the start.
- `pg_ctlcluster 16 main start` first. `node autobuild/steps/timps2-gate.mjs beside <test files>` runs `pnpm test` of them **beside** one lane of typecheck, lint and check, as `pnpm verify` does. That is the only thing that runs side by side: never two
  vitest processes, and never anything beside `red`, `green`, `kpi:*` or a whole verify (4 CPUs, 15 GB, one test database). Leave out no test or check to save time.
- When all of "Done when" holds, start the whole verify detached as your **last command**:
  `mkdir -p .tmp/timps2; setsid nohup node autobuild/steps/timps2-gate.mjs run TIMPS2S04 > .tmp/timps2/start-TIMPS2S04.log 2>&1 &`
  Then write autobuild/reports/TIMPS2S04.md (first line `STATUS: DONE`) and end. **Do not wait for the run and do not write a `Verify:` line**: the gate waits for the run, judges it and writes the line. After the start change no file but your report: the run is judged
  by a hash of all files taken before and after it. A tree that already passed is not run again, so start it in every case.
- A red run is a red step. Before a test is called chance, its log and the database's (`/var/log/postgresql/`) are read; then the run may be started again on the same files, and the report says why.

## Note for the reviewer

You did not see the work being built. Run the step's own tests and try to break them: take a condition out, see a test fail, put it back; a condition no test holds gets a test.
Never wait for a whole `pnpm verify` and never read one. The review report lists what you ran, what you tried and what you only read. As your **last command**, before you write it, start the `run` of the section above (detached, the same command):
it does nothing when you changed nothing, and else the gate waits for it.
