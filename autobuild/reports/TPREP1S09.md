STATUS: DONE

TPREP1S09 "The record goes, and a checklist is erased". The draft `autobuild/failed/TPREP1S09-ahead.patch` was applied, read against the brief and the design, and run for the first time. The three decisions of the track session were built in, and one gap of the draft was closed.

Verify: exit 0 in 4231 s

Test tenants: before 400, after 400

All eleven parts of the full verify were green in run 1, on tree f2c407b082b53adf: no red run in its log. Only the count baseline and this report were written after it.

## Red runs before the full verify

All were caused by this step and repaired before the full verify.

- Red run: the first run of the new tests (six files), 1 of 120: `packages/server/test/checklists/erase.test.ts > a person who erases > chooses from the reasons of the contract, each with a text`. The test imported a name that `@erp/api-contract` does not export.
- Red run: the wide run (`C both`, 915 s), 3 failed, 14,552 passed: `packages/api-contract/test/contract.test.ts` ("has exactly the procedures of ARCHITECTURE section 10" and "gives each group the scope, feature, grant and lock exemption the table names") and `packages/server/test/assistant/texts.test.ts` ("are the same on the server and on the screens"). `.erase` had no row of its own in `docs/ARCHITECTURE.md`, and the four new texts were missing in the server's copy of the catalog.
- Red run: `node tools/verify.mjs --only typecheck` in the same `C both`: TS2344 in `packages/server/src/jobs/checklists-gone.ts` (an `interface` where a `type` is needed).

No red test came from the merge of main (76bcacd23a).

## Done when

- **The step's tests.** The wide `C both` held every path the brief names and was red as above; it was not repeated as one command. After the repair, 145 files with 4,627 tests passed (the checklists, the assistant, the contract, background, webhooks, audit, and every test that names `record.deleted`). The full verify ran every path the brief names, green: `erase.test.ts` 15, `gone.test.ts` 18, `attach.test.ts` 9, `written.test.ts` 39, `record-version.test.ts` 16, `isolation/jobs.test.ts` 89, `isolation/procedures*.test.ts` 1,400, `part-50.test.ts` 747, `queue-tables.test.ts` 16.
- **A locked checklist on two records.** `erase.test.ts`, "takes a locked one off both records with all it has", four ways (a module by a record, a module by the id, the core alone, a person). Nothing is left in the seven tables (`checklist_reopenings` too), and after `sweepFiles` no file is in the store: photo, small picture, stored report, a finished unlocked report, and one `making` with a file. The same for `removeDraft`, and for the 30 days in `gone.test.ts`. No audit row or event holds the text of an answer.
- **The core twice, without checklists, for an unknown type.** `erase.test.ts`, "that finds nothing changes nothing and is no error": no further row, audit row or event.
- **The job.** `gone.test.ts`: killed half-way and run twice; restored in time; one of two records there; day 0 and day 29 (nothing before day 59); deleted, restored, deleted again (nothing before day 40); worked off through the queue with `checklists.core` off. Under real locks: the record is restored, or restored and deleted again, or a module hangs the checklist on a second record, all while the job looks.
- **The check.** `node tools/checks/checklist-erase-mark.mjs`: `ok: 9887 files`. Two planted files (a migration, a server file) are found in `pnpm check:selftest`. Both exit 0 as further checks of `C both`.
- **Rights.** `part-50.test.ts`, 96 cases of `.erase`: refused without `manageMembers` (`FORBIDDEN`) and without read (`NOT_FOUND`), and the checklist is still there. An API key is refused in `erase.test.ts`.
- **Readiness.** `packages/server/test/health/queue-lag.test.ts`: a removal queued for 27 days ahead leaves `/api/health/ready` at 200. `stats()` is unchanged.
- **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.** Exit 0 each, after the repair and again in the full verify.

**The three points of the track session**
1. **The reason is a code.** `.erase` takes four; the core refuses anything but small letters and `_`, at most 40, before it writes (`erase.test.ts`, nine texts refused).
2. **Queued only where a checklist hangs.** Attached while the record is being deleted: the deletion waits and then finds it. Deleted while a checklist comes: none is attached or started. Restored, given one, deleted again: the job is queued. See "Deviations" for the gap this showed.
3. **Very many that stay.** One statement finds which are due. 500 that stay are not opened one by one, and the one that goes is taken; 500 that go are worked off in five slices with `{ again }`.

**The tests fail without the code.** 15 faults were put into the new code one at a time and taken out again. Each turned at least one test red.

## Count baseline

Compared first with `.tmp/TPREP1S09-moves.json`: **exit 1, 14 names lost**, so the comparison did not pass. None was lost by this step; I wrote the baseline after looking at each. Without the moves it was 436 names.

- **3 are a second title of the same test.** The merged baseline held both the track's and main's title: `contract.test.ts` (1), `tenant-tables.test.ts` (2).
- **11 were taken out or replaced in main**, in files that are the same as in main: `packages/market/test/text.test.ts` (7, now in `speed.test.ts`, 67320129d2), `connectors/call.test.ts` (2, the lock probe now in `call-locks.test.ts`, a2c36832d1), `vcard.test.ts` (1, now counted work, 670774f041), `inbox-unread-cursor.test.ts` (1, the list now refuses, a7399df985). I read the commits' messages and file lists, not each new assertion.
- **The moves.** Cases moved between the two `isolation/procedures` files, 48 from `microsoft-harden.test.ts` to `microsoft-harden-changes.test.ts`, 12 titles of `cross-cutting.test.ts` that name the procedures, and titles main changed. The script paired changed titles by likeness of their words.

Written: 3966 files, 177,961 tests, 92 skipped (before: 3904 files, 176,250 tests, 92 skipped). Compared again: exit 0.

## Decisions

Decision: the reason of an erasure is a code, never typed text, because the audit log that keeps it can never be erased (D32, Q50.118): `person_asked`, `by_mistake`, `not_needed`, `other`; a module gives its own.
Decision: the texts of the four stand at `assistant:card.eraseReasons`, in both copies of the catalog, because S12b makes the namespace `checklists`.
Decision: the job queues its 30 days only when a checklist hangs on the deleted record; else every deletion would keep a waiting event for 30 days.
Decision: no checklist is attached to a deleted record (`NotFoundError` from `attachHeld`), for its deletion looked for checklists once.
Decision: one statement finds beforehand which checklists are due; the transaction asks again with the rows held, and only that answer removes.
Decision: the core writes with `writeAuditEntry` and `writeEvent` of `@erp/db`. `by` is an `Actor`, `at` a Date or text; `eraseRows` is its half for ids that are held already.
Decision: `.erase` answers `{ id, records }`, hidden records counted too; a repeated command answers 0, because the count is stored nowhere. Beside the rows of the core it writes its own audit row `checklist.erase` and event `checklist.removed`, which `commitChange` asks for.
Decision: no holder is asked before an erasure, and a support session counts as a person.
Decision: `can.erase` comes from a new optional `manages` of the reader (grant `manageMembers`).
Decision: the thin function and the procedure stand in a new file, `erasure.ts`, so that `erase.ts` stays light for the restore.

Deviations:
- **Outside "Owns": `packages/server/src/checklists/attach.ts`.** `attachHeld` refuses a deleted record, and `holdThoseOf` is exported. Without the first, a checklist attached to a record already deleted could have stayed for good, because that record has no job.
- The job does not always queue itself, as the brief says; the track session decided so.
- Also outside "Owns", to wire the step in: the contract, the catalog, `read.ts`, `checklists/index.ts`, `REACTION_NAMES`, `package.json` (the script of the check), `docs/ARCHITECTURE.md`. `finish.test.ts` takes its row counts from the new `gone-support.ts`; no case was weakened.
- Existing code (rule 14): no search; the step is about our own rows. No dependency and no copied file.
- No screen belongs to this step.

Plan changes needed:
- **S10:** the core needs a code as `reason`. Pass `at` as text: a `Date` cuts off the microseconds and would add a second row to `preparation_erasures`.
- **S13:** the texts of the four reasons are at `assistant:card.eraseReasons`; a repeated command answers `records: 0`.
- **Generated record tables (design part 33):** `recordTables()` does not know them. Nothing in the product uses them yet; before one does, they must be added there, or `recordsGone` takes a living record for one without a row.

## For the reviewer, by name

- The changes outside "Owns" in `packages/server/src/checklists/attach.ts`.
- The line `'packages/server/src/jobs/checklists-gone.ts': ['record.deleted']` in `NEVER_REACTS` of `tools/checks/assistant-actions.mjs`.
- The way past the lock: `erase.ts`, `erasure.ts`, and the check, which reads strings and cannot see a name put together from pieces.
- What is left after an erasure, and the grant and read of `.erase`.

Owed on Fable: the review of the way past the lock and of what is left after an erasure.

Skipped: none.
