# TPREP1S09 · The record goes, and a checklist is erased

## Outcome

Thirty days after the last record a checklist hung on was removed, the checklist goes with everything on it. Whoever manages the members, or a module, can erase a checklist at once, locked or not, with its earlier answers, photos and stored report, and nobody but that one file can get past the lock.

## Read

- `autobuild/steps/TPREP1-common.md`; `docs/design/part-50.md` section 4 ("When a subject is removed", "When a person must be forgotten"), 6.6 (first row), 14 (the table, row "It runs all the same"); `autobuild/SPEC.md` Q50.111, Q50.121
- `packages/server/src/checklists/erase.ts`; `packages/records/src/store/written.ts`; HOWTO "Name a record table in SQL", "Add a job", "React to an event", "Add a check"
- `packages/server/src/jobs/record-jobs.ts:361` (`onEvent('record.deleted', …)`); a job that queues itself for later (`grep -rn "runAt" packages/server/src/jobs | head`); how a file that reads a record event registers (`grep -n NEVER_REACTS -B12 tools/checks/assistant-actions.mjs`)

## Owns

- `packages/server/src/checklists/erase.ts`, `packages/server/src/jobs/checklists-gone.ts` (new), its lines in `jobs/index.ts` and the accounts, procedure `.erase` with `erase` in `can.ts`
- `packages/records/src/store/written.ts`: one small exported function for jobs, `recordsGone(tx, refs)`: per ref `null` (there), the time of its deletion, or `'no_row'`; ids and times only; it holds the rows `for key share`, by type and id (order of locks); in `packages/records/src/index.ts`; its test
- the reaction: `packages/server/src/assistant/index.ts` (import) and the line in `NEVER_REACTS` of `tools/checks/assistant-actions.mjs`, which asks for an independent review: **the reviewer judges that line by name** in the report
- `tools/checks/checklist-erase-mark.mjs` with its line in `tools/checks/index.json` and a planted fixture
- tests: `packages/server/test/checklists/{erase.test.ts,gone.test.ts}`; K1 job and procedure, K2, assistant lines (`.erase` is `never`)

## Do not change

- The triggers of S02; `system-importers.allow.json`; `writtenBy`, `untouchedSince`.

## Interfaces

- **The core** `eraseChecklistsCore(tx, { subject } | { id }, { by, reason, at? }): Promise<{ count }>` takes a transaction and nothing else, sets the mark, uses `removeChecklistRows` of S06 (which takes the rows of `checklist_reports` and every file along), and **itself** writes the row in `preparation_erasures`, the audit row (`checklist.remove`, `why: 'erased'`, counts, `version`) and the event `checklist.erased { id }`. It takes no lock, asks no feature, throws for no missing subject, and changes nothing the second time. It has few imports (no `auth/`, no React, no environment), because the restore of S10 loads it on the staff side; find in `@erp/db` how an audit row and an event are written inside a transaction that `commitChange` did not open for us (`packages/server-admin/src/restore/intake.ts` does its work in such a one) and say which way you took.
- **The thin function** `eraseChecklists(c, …)` of design 5.1 takes the locks in the order of ids, then the core. `checklists.erase` `{ commandId, id, reason }`: grant `manageMembers` and read on a subject, a person, never an API key; its answer names how many records refer to it.
- **`checklists.subject_gone`**: on `record.deleted` it queues itself for 30 days later in the same change (payload: the subject). Then, one transaction per checklist: it holds the records of **every** subject (`recordsGone`), then the checklist. **It removes only when every subject is gone and the latest deletion is at least 30 days old by the database's clock.** One is there again: it ends, and the next `record.deleted` starts anew. All gone, but the latest later: it ends too, because that record's own job comes at its 30 days; a job that finds the time short by less than a day waits the rest with `{ again }`. A subject without a row counts as gone long ago. A removal writes `why: 'subject_gone'`, **no** row in `preparation_erasures`. A record restored in time keeps its checklists. A record with 500 checklists is worked off in slices with `{ again }`. Feature `core`, account `records`, idempotent.
- The check refuses the name of the mark in any file but `erase.ts`, the migration and tests.
- `stats()` of `packages/db/src/queue.ts` is **already repaired in main** (boards 268 and 270): lag counts from the moment a pointer is due. Change nothing there; one test shows that a removal queued for 30 days later leaves `/readyz` alone.

## Done when

- `pnpm test packages/server/test/checklists packages/records/test/written.test.ts packages/server-admin/test/restore/record-version.test.ts packages/server/test/isolation/jobs.test.ts packages/server/test/isolation/procedures.test.ts packages/permissions/test/matrix/part-50.test.ts packages/server/test/jobs packages/server/test/assistant packages/db/test/queue-tables.test.ts` passes
- a locked checklist on two records: erased by one of them it is gone from both, with answers, history, photos, small pictures, its stored report and **every unlocked report somebody made, also while its job is under way** (a row `making` with a file); the files are gone after the next sweep; the same for `removeDraft` and for the 30 days; no audit row holds an answer
- the core twice, for a subject without checklists and for a subject of another module: nothing changes, nothing throws
- the job killed half-way and run twice; restored in time; one of two records gone: it stays; **record A deleted on day 0 and B on day 29: nothing goes before day 59; deleted on day 0, restored on day 5, deleted on day 10: nothing goes before day 40** (`deleted_at` set back in the test); the key `checklists.core` off: it runs all the same
- `node tools/checks/checklist-erase-mark.mjs` finds the planted file, and `pnpm check:selftest` passes (both as further checks of `C both`)
- without `manageMembers` or without read `.erase` is refused
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the report has `Verify: exit 0`

## Out of scope

- The register of erasers and the restore (S10), waiting jobs (S10b), the screen's question before the yes (S13).

**Owed on Fable**: the review of the way past the lock and of what is left after an erasure.

## Corrections after the merge of main

Read in the code on 31 December 2026, at main ac70546eec, which is merged into this branch since. Where a line here differs from the brief above, this section wins; `main:` in a path means the merged code. Nothing here changes what is required.

- **Owns, "the reaction"**: old: import in `assistant/index.ts` and the line in `NEVER_REACTS`. Add: the name goes into **`REACTION_NAMES`** of `packages/server/src/assistant/reactions.ts` (main: `REACTION_NAMES` there; main:docs/HOWTO.md:2248), else `packages/server/test/assistant/reactions.test.ts` is red. Call `registerRecordReaction('<job name>', async () => false)` at module level, with the reason in a comment above it (HOWTO 2230, point 3), and add the case to `reactions.test.ts` (point 5). Pattern: main:packages/server/src/jobs/record-jobs.ts:48. `NEVER_REACTS` line: `'packages/server/src/jobs/checklists-gone.ts': ['record.deleted']` (main:tools/checks/assistant-actions.mjs:70).
- **"find in `@erp/db` how an audit row and an event are written inside a transaction that `commitChange` did not open"**: `writeAuditEntry(tx, { actor, action, object, detail })` and `writeEvent(tx, event)`, both exported by `@erp/db` (main:packages/db/src/index.ts, block of `./write-path.ts`; main:packages/db/src/write-path.ts:99). The example inside the restore's swap is `endLinks` in main:packages/server-admin/src/restore/links.ts (`writeAuditEntry`), **not** `restore/intake.ts`, which writes no audit row. Raw SQL on the two log tables is refused by `log-tables`.
- `packages/server/src/jobs/record-jobs.ts:361`: still right.
- S06 added `checklist_reopenings` (5009): the reasons a checklist was opened again. The erasure removes its rows with the others (`removeChecklistRows`), and the proof that nothing is left looks there too.
