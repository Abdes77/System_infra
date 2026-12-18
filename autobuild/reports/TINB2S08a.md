STATUS: DONE

# TINB2S08a: system-written attachments (the records.md clause, claimFiles and one system-file writer)

## Changed frozen files (full paths)

- `/home/user/System_infra/docs/contracts/records.md`: two clauses.
  - §1.8: "the file procedures write the rest" now reads "the file procedures and the system-file writer (`storeSystemAttachment`, `packages/server/src/files/system-file.ts`, ...) write the rest".
  - §6.8, Attachments (design part 03, D14): "A write without a user (a system write) adds no file" is replaced. A write with neither a user nor a staff member (a system write) may add only a file whose row has `uploaded_by` null, and every other condition stays the same. A user's write never claims such a file, a system write never claims a user's file, and a staff write without a user adds no file.
- `/home/user/System_infra/tools/contract-frozen.json`: rebuilt by `pnpm contract:record`.
- The record line is at the end of `docs/DECISIONS.md` (`CONTRACT 2026-12-18 | file: docs/contracts/records.md | sha256: 4395031285c5… | clause … | reason: inbox media are attached by the inbox's system job; the owner's standing consent, D11 | review: autobuild/reports/TINB2S08a.review.md`).

## What was built

- `packages/records/src/store/attachments.ts`: `claimFiles` now takes `{ userId, staffId? }`.
  - A user's claim keeps `uploaded_by = userId`.
  - A system write (no user and no staff member) claims only rows with `uploaded_by` null. The query is one statement using `uploaded_by is not distinct from $6`. The other conditions are unchanged: `kind` attachment, `record_id is null`, `deleted_at is null`, status `scanning`/`clean`.
  - A staff write without a user still adds no file.
  - `packages/records/src/store/after-write.ts` passes `version.actorStaffId`; this is the wiring.
- `packages/server/src/files/system-file.ts`: `storeSystemAttachment(db, actor, { bytes, name, declaredType? })` returns `{ fileId } | { refused: 'too_large' | 'type' | 'store_missing' }`.
  - The type is judged by the bytes only, with `detectType`/`attachmentType`/`cleanFileName`/`nameFitsType` of `files/detect.ts`. It tries the declared type, then the type of the name's extension, then each binary attachment type.
  - The size limit is `MAX_ATTACHMENT_BYTES`.
  - The bytes are written with `objectStore().write` under the tenant and a `newId()`.
  - Then one `commitChange` writes the `tenant.file_objects` row (`attachment`, `uploaded_by` null, `scanning`, `sha256`), audit `file.system.store`, the event `files.system.stored` and `jobEvent('files.scan', { fileId })`.
  - If the change fails, the bytes are removed again.
- `packages/server/src/inbox/channels/contract.ts`: `AttachmentSource` `storage` is now `{ type: 'storage', fileId: Uuid }`. A `grep` showed that nothing read the old `{ bucket, path }` shape.

## Done when

1. **`pnpm verify` exits 0 (with the record lines in `docs/DECISIONS.md`).**
   - Command: `time pnpm verify`. Result: `verify: pnpm test ok in 926.3 s`, `verify: ok in 926.4 s`, exit 0 (typecheck 62.5 s, lint 4.1 s, check 52.9 s; 906 files passed, 18 skipped; 32682 tests passed).
   - **Time limit:** the brief says 900 s, and this run took 926 s. `autobuild/plan.json` sets `verify_timeout_s` to 1000, which the owner raised for TINB2 ("TINB2: verify_timeout_s 900 -> 1,000" in DECISIONS), and the earlier TINB2 steps ran 878–951 s.
   - This step's tests take about 3.5 s of the total. Each new or changed test file, as timed in that verify run:
     - `packages/records/test/attachments/attachments.test.ts`: 2942 ms, 28 tests (4 new cases × 2 storages).
     - `packages/server/test/inbox/system-file.test.ts` (new): 564 ms, 6 tests.
     - `packages/server/test/inbox/contract.test.ts`: 29 ms, 30 tests.
   - Fixtures are a few bytes: a 33-byte PNG header, a 16-byte MZ header, and short texts. The one exception is the oversize case, which allocates `MAX_ATTACHMENT_BYTES + 1` zero bytes in memory; it is refused before anything is written.
2. **`pnpm test packages/records/test/attachments packages/server/test/files packages/server/test/inbox/system-file.test.ts packages/server/test/inbox/contract.test.ts` passes.** Ran together with item 3's isolation file: `Test Files 13 passed (13)`, `Tests 166 passed (166)`.
3. **`pnpm test packages/server/test/isolation/part-03.test.ts` passes; `node tools/checks/frozen.mjs` exits 0.**
   - The isolation file passed in the same run as item 2 (13/13 files).
   - `node tools/checks/frozen.mjs` printed `frozen ok: 52 frozen files match the manifest`, exit 0.
4. **The report lists each changed frozen file by its full path:** see "Changed frozen files" above.

### Tests added

- **`packages/records/test/attachments/attachments.test.ts`** (on both storages). The case "a write without a user adds no file" is unchanged and still passes for a user's file. New cases:
  - A system write claims a system file, through the store with `userId: null` as well.
  - A system file must meet every other condition of a claim: a held, deleted, infected, failed, uploading or logo file, and another tenant's system file, are each `unknown_file` and leave the row unchanged.
  - A user's write cannot claim a system file, a system write cannot claim a user's file, and a staff write without a user claims nothing.
  - A second claim of a system file is refused, both through the store and through `claimFiles`.
- **`packages/server/test/inbox/system-file.test.ts`**:
  - A stored file has its row (`uploaded_by` null, `scanning`, the right size and sha256), its bytes, its audit row, its `files.system.stored` event and its `job.files.scan` event.
  - The bytes decide the type, and the name gets a fitting extension.
  - A refused type (a program, text named as a PNG, empty bytes, audio) stores nothing: no row, audit, outbox or object.
  - A file that is too large stores nothing.
  - `store_missing` stores nothing.
  - After `files.scan` makes the file `clean`, an unclaimed system file older than 24 hours is removed by `files.sweep`, while a young one stays.
- **`packages/server/test/inbox/contract.test.ts`**: the `storage` source is accepted with a `fileId` and refused with a bucket and path, a non-UUID or an upper-case id.

## Reuse (rules 14 and 15)

Nothing was searched or ported, because this step is platform-specific glue. It reuses the object store, `files/detect.ts` (which uses `file-type`, MIT, already installed), `files.scan`, `files.sweep` and the record store's claim. The DECISIONS line "TINB2S08a: reuse existing object store, files/detect.ts, files.scan and the record store's attachment claim instead of port of meta/src/media.ts storage and widget/src/uploads.ts sniffing" is written. No file was copied, so there is no `THIRD_PARTY.md` row.

## Deviations

- **Staff writes:** a "system write" is defined as no user **and** no staff member, which matches history's `system` flag in records.md §6.13. A staff write without a user still adds no file. The brief only says "system write"; this reading keeps staff from claiming customers' files. It is recorded in DECISIONS and in the clause.
- **Wiring outside Owns:** `packages/records/src/store/after-write.ts` was changed by one call, to pass `actorStaffId` to `claimFiles`.
- **Type and name rules:** the writer accepts the type the bytes are when the declared type is wrong (declared, then extension, then the binary types). It adds the detected extension to a name that lacks a fitting one (`IMG.jpg` holding a PNG becomes `IMG.jpg.png`), and empty bytes are refused as `type`. Audit action `file.system.store` and topic `files.system.stored` are new names. All of this is recorded in DECISIONS.
- **Unchanged shapes:** `OutboundMessage.media.storage` (`{ bucket, path }`) and the email adapter's `location` were left as they are, because the brief names only `AttachmentSource`. This is noted in DECISIONS.
- **Verify time:** 926 s against the brief's 900 s; see Done when 1. The gate's `verify_timeout_s` is 1000.

## Skipped

None. No account or live check is needed.

## UI deferred

None. The step builds no screen.
