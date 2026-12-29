# TPREP1S07 · Files a module holds

## Outcome

A module can take an uploaded file into its own keeping, so that no record can claim it and no sweep removes it, and give it up again. Nothing uses it yet; the photos of a checklist follow in S07b, and parts 52 and 54 use the same two functions.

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
