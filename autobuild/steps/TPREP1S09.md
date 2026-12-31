# TPREP1S09 · The record goes, and a checklist is erased

## Outcome

Thirty days after the last record a checklist hung on was removed, the checklist goes with everything on it. Whoever manages the members, or a module, can erase a checklist at once, locked or not, with its earlier answers, photos and stored report, and nobody but that one file can get past the lock.

## Begin here: a draft exists, nothing of it was ever run

Another agent wrote this step ahead in a second work copy, by reading only, on S06 as built: `git apply --3way autobuild/failed/TPREP1S09-ahead.patch`. It is a draft, not a finished step. Read it against this brief and the design, repair it, run everything the brief names, and judge its decisions: those you keep become `Decision:` lines. S06's review may have changed the code since: the code in the tree wins.

**Decided by the track session (31 December 2026), and different in the draft or in the brief:**

1. **The reason of an erasure is a choice, never typed text.** The audit log can never be erased and holds ids, keys and versions only (D32, Q50.118), while design section 4 wants the reason in the audit row: a code satisfies both. `checklists.erase` takes `reason: 'person_asked' | 'by_mistake' | 'not_needed' | 'other'`; the core takes a code of its caller (lower case, `_`, at most 40 characters; a module gives its own, as `reopenStep` does in design 5.1) and refuses anything else before it writes. The four get their texts in the catalog for the assistant's card and the screen of S13. One `Decision:` line.
2. **The job queues its 30 days only when a checklist hangs on the deleted record**, as the draft does, where the brief says always. Prove that nothing is missed by it: a checklist attached at the same moment as the deletion, and a record restored, given a checklist and deleted again.
3. **A record with very many checklists that stay** must not run into the job's 20 seconds: a case with 500 that all stay (each hangs on a second, living record). If the draft's way does not end there, work in pages that go on by the checklist's id.

Its notes, as written then ("Needs a decision" is point 1 above):

> Nothing was run: no test, typecheck, lint, check or database command. Based on de138d21d5 (S06 as built).
>
> ### Needs a decision
> - The reason of an erasure stands in the audit row `checklist.remove` (design part 50, section 4: "with id, reason and counts"). The brief's list for that row omits it, and `reopen` keeps its reason out of the log. Audit rows cannot be erased, so a name typed there stays. To leave it out: drop `reason` from the detail in `eraseRows` (`erase.ts`), two `reason` in `erase.test.ts`, the contract's comment and ARCHITECTURE. If it stays, S13 must say "write no name here".
>
> ### Decisions taken
> - The core writes with `writeAuditEntry` and `writeEvent` of `@erp/db`; `by` is an `Actor` (its `userId` goes into `preparation_erasures.by`), `at` a Date or text. `eraseRows` is its half for ids that are held already.
> - The thin `eraseChecklists` and the procedure are in a new file, `erasure.ts`, so that `erase.ts` stays light. `holdThoseOf` of `attach.ts` is exported for it.
> - `checklists.erase` answers `{ id, records }`; a repeated command answers `records: 0`, because the count is stored nowhere. It writes its own audit row `checklist.erase` and event `checklist.removed` beside those of the core. A holder is not asked. A support session counts as a person.
> - `can.erase` comes from a new optional `manages` of the reader (grant `manageMembers`).
> - The job queues nothing for a deleted record without a checklist (the brief says it queues always): else every deletion keeps a waiting event for 30 days.
> - `again` comes only after a removal, or to wait less than a day, so checklists that stay cannot loop. Very many that stay on one record would run into the 20 seconds and fail visibly.
> - `finish.test.ts` now takes its row counts from the new `gone-support.ts`; no case was weakened. The readiness case is in `packages/server/test/health/queue-lag.test.ts`.
>
> ### Unsure
> - `erase.ts` loads `files/take.ts`, `files/detect.ts` and `adapters/object-store.ts` (AWS SDK; reads the environment in functions only). S06 made it so; S10 loads it on the staff side.
> - `for key share` waits only for `for update`, which the store takes; a plain update of `deleted_at` would not wait.
> - Import order and line breaks may differ from Biome's; exact slice outcomes (`done, again, again, done`) in `gone.test.ts`.
> - Rows in docs/DECISIONS.md are not written; the brief leaves them to the report.
>
> ### The builder must run
> - `pnpm exec biome check --write` on the changed files; no en.json changed, so `pnpm i18n:test-language` is not needed.
> - The test command of the brief, plus `packages/server/test/health/queue-lag.test.ts packages/server/test/api-keys/access.test.ts`.
> - `node tools/checks/checklist-erase-mark.mjs`, `node tools/checks/assistant-actions.mjs`, `pnpm check:selftest`.
> - `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, then the full verify.
>
> ### Independent review, by name
> - The line `packages/server/src/jobs/checklists-gone.ts` in `NEVER_REACTS`; the way past the lock (`erase.ts`, `erasure.ts`, the check); what is left after an erasure; the grant and read of `.erase`.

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
