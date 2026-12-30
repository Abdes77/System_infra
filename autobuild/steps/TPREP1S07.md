# TPREP1S07 · Files a module holds

## Outcome

A module can take an uploaded file into its own keeping, so that no record can claim it and no sweep removes it, and give it up again. Nothing uses it yet; the photos of a checklist follow in S07b, and parts 52 and 54 use the same two functions.

## Begin here: a draft exists, nothing of it was ever run

Another agent wrote this step ahead in a second work copy, by reading only, on the drafts of the steps before it: `git apply --3way --exclude='autobuild/*' autobuild/failed/TPREP1S07-ahead.patch`. It is a draft, not a finished step. Where an earlier step was changed since, the code in the tree wins. Read the draft against this brief, repair it, run everything the brief and the notes name, and judge its decisions: those you keep become `Decision:` lines.
- **To be settled here, not left open:** the draft says a file that was released and swept within 10 minutes of its upload start can get its bytes back through the still-valid upload link, and nothing removes them then. Acceptance point 7 (nothing is left after an erasure) forbids that. Find how the store and the sweep can close it (for example a last look at the object after the link has ended), test it, and say in the report what is guaranteed.
- The sweep text of `docs/ARCHITECTURE.md` is to be brought up to date.

Its notes, as written then ("System_infra", "scratchpad" and "uncommitted" there mean the second work copy):

> TPREP1S07 is written in /home/user/tprep1-next, uncommitted. **Nothing was tested**: I ran only biome on the changed code files and tsc for `packages/server/src`, `packages/records/src` and the changed tests. Those are clean, apart from tsc errors in test code I did not change (`scan-job.test.ts:391`, `print/support.ts`, `procedures/support.ts`, `inbox/support.ts`).
> **New:** `packages/server/src/files/take.ts`, `packages/server/test/files/take.test.ts`.
> **Changed source:** `packages/server/src/{jobs/file-jobs.ts,jobs/print-outputs-cleanup.ts,inbox/media.ts}`, `files/system-file.ts` (comment only), `packages/records/src/store/attachments.ts`, `docs/contracts/records.md` (1.8, 6.8), `docs/DECISIONS.md` (3 decision lines, 1 CONTRACT line).
> **Changed tests:** `packages/server/test/files/{jobs-support,sweep-job.test,scan-job.test,attachments.test}.ts`, `packages/server/test/{inbox/media,print/cleanup}.test.ts`, `packages/records/test/attachments/attachments.test.ts`. No existing assertion was changed.
> **The builder must:**
> 1. Run `pnpm contract:record`, which writes `tools/contract-frozen.json`. Then put the sha256 and date into the CONTRACT line; the sha is a placeholder, so the frozen check stays red until then.
> 2. Run the brief's `pnpm test` paths plus `packages/server/test/print packages/server/test/usage-sweep packages/server/test/intake packages/server/test/isolation/kept-files.test.ts`, and the frozen `packages/records/test/contract`.
> 3. Run `node tools/checks/frozen.mjs`, `tools/verify.mjs --only typecheck|lint|check`, the full verify, and then the count baseline.
> **Watch when running:** the lock-waiting tests (`meeting` in `take.test.ts`), the 14-case refusal test against the 5 s limit, and the bundle test. None of the SQL has been executed.
> **Decisions:**
> - `by` is a user id or `{ holder, id }`. A holder's `giveUp` updates its own rows before the file rows are locked, so "in the same update" is one transaction with two statements.
> - An id named twice is refused. `releaseFiles` answers a count, and `heldFileStored` throws `unknown_file` if the file was let go.
> - `HELD` in `file-jobs.ts` still counts a file its record let go, because existing tests keep those for 30 days. Only a module's let-go file stops being held.
> - The rule `released` runs first and removes bytes before the row. `EXPIRED` and `SCAN_TIMED_OUT` now also ask for `deleted_at is null`, so swept files are not reported again.
> **Outside "Owns":** `print-outputs-cleanup.ts` (the undo of a stopped attach) would have turned a file a module took back into a print output and removed its bytes on expiry. I added `attached_at is null` there, with a test.
> **Brief against code:** it names four other places that take "held" as `record_id` alone, and the print cleanup is one more. "Form of design 4" for `registerFileHolder` is not in the design, so its form is mine.
> **Left open:** a file released and swept within 10 minutes of its upload start could get its bytes back through the still-valid upload link, and nothing would remove them. The brief wants removal at the next sweep, so I left it. The sweep text in `docs/ARCHITECTURE.md` (about line 5589, and the table row at 5648) is now incomplete; I did not touch it.
> I noticed no fault in the earlier steps' code; I read only the parts this step touches.

## Read

- `autobuild/steps/TPREP1-common.md`; `docs/design/part-50.md` section 4 "Files" and "Guard", 13 attack 7, 21; `autobuild/SPEC.md` Q50.107
- `packages/server/src/jobs/file-jobs.ts` whole; `packages/server/src/files/{complete,held,stored}.ts`; `packages/server/src/procedures/files.ts`; `packages/records/src/store/attachments.ts`; `packages/server/src/kept-files/attach.ts`; `packages/server/src/assistant/files/store.ts` and `jobs/assistant-files-sweep.ts` (they ask for `attached_at is null`); `packages/server/src/inbox/media.ts:310-328`
- `docs/contracts/records.md` **1.8 and 6.8**; HOWTO "How to change a frozen contract"

## Owns

- `packages/server/src/files/take.ts` (new), `packages/server/src/jobs/file-jobs.ts`, the claim in `packages/records/src/store/attachments.ts`, `claimable` in `packages/server/src/inbox/media.ts`
- `docs/contracts/records.md` 1.8 and 6.8, `tools/contract-frozen.json` through `pnpm contract:record`, its record line with **both clauses and the reason** at the end of `docs/DECISIONS.md`
- tests: `packages/server/test/files/{take.test.ts,sweep-job.test.ts,scan-job.test.ts}`, `packages/records/test/attachments/`, the test of `inbox/media.ts` (`grep -rl "inbox/media" packages/server/test`)

## Do not change

- Every existing assertion on files a record holds. `packages/records/test/contract/**` is protected: the two sentences must need no change there; if they do, report `STATUS: BLOCKED` with the test and the clause.

## Interfaces

- `takeFiles(c, { fileIds, by }): Promise<TakenFile[]>`: **one conditional update** sets `uploaded_by` null and `attached_at` now, for files of kind `attachment`, status `scanning` or `clean`, not deleted, `record_id`, `attached_at` and `detached_at` empty, uploaded by `by`; or files a registered holder gives up in the same update (`registerFileHolder(key, …)`, form of design 4; nobody registers one here). Fewer rows than ids: `unknown_file` and the change rolls back. **`releaseFiles(c, { fileIds })`** sets `detached_at` now and keeps `attached_at`, so nobody can claim or take the file again. Both take the files' rows by id, after every other lock (common page). No table of a module is named in this file.
- `heldFile(c, { fileName, contentType, size, sha256 })`: writes the row of a file the server makes itself for a module (small pictures S11a, reports S11): kind `attachment`, no uploader, `attached_at` set, status `uploading`; `heldFileStored(tx, fileId)` makes it `clean`. **The row comes before the bytes**, so a run killed between leaves nothing the sweep cannot find.
- `claimFiles` gets `and attached_at is null`, for a person's save and the system's; `claimable` in `inbox/media.ts` repeats the claim's conditions in its own SQL and gets the same words, else a message would try five times to attach a held file.
- **The specification says the sweep already passes our files by. That is only true for its rule `UNATTACHED`.** `scanUpload` (`held`), `SCAN_TIMED_OUT`, `UNSCANNED` and `BYTES_LEFT` take "held" as `record_id is not null` alone, so a photo still being scanned after 24 hours would lose its bytes. One expression in `file-jobs.ts` says what held means (a record **or** a module, not let go) and all five use it. A new rule `released` (no record, `attached_at` and `detached_at` set, whatever its status) removes the bytes at the next sweep, without the 30 days of `DETACHED`; check in `attachments.ts` that a record letting go keeps `record_id`, so that the new rule never meets its files.
- **Two frozen clauses**: 1.8 says that the record store alone sets `attached_at` and `detached_at` of `file_objects`; it gets "and, for a file a module holds outside any record, `packages/server/src/files/take.ts`, which never sets a record". 6.8 gets that the claim refuses a file a module holds or let go.
- `files.download`, `files.info` and `files.pending` answer for a held file as for an unknown one.

## Done when

- `pnpm test packages/server/test/files packages/server/test/kept-files packages/server/test/inbox packages/server/test/assistant packages/records/test/attachments packages/server/test/isolation/jobs.test.ts` passes
- `takeFiles` refuses: a file of someone else, of another company, one a record holds, one another module took, a kept file of an intake (another kind), a released one, `uploading`, `failed`, `infected`; two at once: one wins. A file the person handed to the assistant may be taken, and `assistant-files-sweep` then leaves it alone
- a save by a person and by the system with the id of a held or released file answers `unknown_file`; a message whose attachment a module took notes it and saves at the first try
- a take and a record's save of one file at the same moment: exactly one has it
- the sweep and the scan leave a held file alone: clean after 25 hours, scanning after 25 hours, uncheckable; a released one is gone at the next sweep, also one whose bytes were never written; a run killed between row and bytes is made good by the next
- the bundle of `take.ts` holds nothing of `auth/`, `billing/`, `procedures/` (as `packages/server/test/portal/shared-path.test.ts`)
- `node tools/checks/frozen.mjs`, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the report has `Verify: exit 0`

## Out of scope

- Photos and their procedures (S07b), the browser's upload (S08), small pictures (S11a), files of a link (TPREP4).

**Owed on Fable**: the review of files outside a record, with the changed clauses 1.8 and 6.8. The review report names `docs/contracts/records.md` by its full path and both clauses.
