# TINB2S08a · System-written attachments: the `records.md` clause, `claimFiles` and one system-file writer

## Outcome

The platform can hold a file that no member uploaded (a customer's picture from WhatsApp, an email
attachment, a widget upload) and attach it to a record through the system store, under a frozen
contract that says so. Every later inbox file path uses the one writer built here. `autobuild/SPEC.md`
QINB.29 (its storage part); design D1, D3.

- **Frozen clauses** of `docs/contracts/records.md`:
  - §1.8 says "In `file_objects` the record store alone sets `type_id`, … ; the file procedures
    write the rest": the file procedures **and the system-file writer below** write the rest.
  - The "Attachments (design part 03, D14)" clause says "A write without a user (a system write) adds
    no file": a system write may add only a file whose row has `uploaded_by` null (written by the
    system-file writer), with every other condition unchanged (`kind` `attachment`, no record,
    bytes not deleted, status `scanning` or `clean`); a user write can never claim such a file, and
    a system write never a user's.
  Change `claimFiles` in `packages/records/src/store/attachments.ts` accordingly, with cases in
  `packages/records/test/attachments/attachments.test.ts` (the case "a write without a user adds no
  file" keeps passing for a user's file; new: a system write claims a system file; a user write
  cannot; a second claim is refused). Then `pnpm contract:record`, and append the record lines it
  prints to `docs/DECISIONS.md` with the clause, the reason ("inbox media are attached by the
  inbox's system job; the owner's standing consent, D11") and the review
  `autobuild/reports/TINB2S08a.review.md` (`docs/HOWTO.md` "How to change a frozen contract").
- **One system-file writer**, `packages/server/src/files/system-file.ts`:
  `storeSystemAttachment(db, actor, { bytes, name, declaredType? })` → `{ fileId } | { refused:
  'too_large' | 'type' | 'store_missing' }`: bytes judged by `detectType` / `attachmentType` /
  `cleanFileName` of `packages/server/src/files/detect.ts` (never the declared type alone), at most
  `MAX_ATTACHMENT_BYTES`; `objectStore().write` with the tenant and a `newId()` file id; then one
  `commitChange` writing the `tenant.file_objects` row (`kind` `attachment`, `uploaded_by` null,
  status `scanning`, `sha256`) and the `files.scan` job event, as `files.uploadComplete` of
  `packages/server/src/procedures/files.ts` does. TINB2S08b's job and the email poll use it;
  TINB2S18's signed widget uploads end in the same state (row with `uploaded_by` null, `scanning`,
  scan queued) through the checks of `files.uploadComplete`; nothing else writes system files.
- `AttachmentSource` in `packages/server/src/inbox/channels/contract.ts`: the `storage` variant
  becomes `{ type: 'storage', fileId: Uuid }` (the object store keys by tenant and file id; no
  bucket or path). Nothing reads the old shape today (check with `grep`); the source's contract
  test cases in `packages/server/test/inbox/contract.test.ts` follow.
- Tests: `packages/server/test/inbox/system-file.test.ts` (a stored file has its row, `uploaded_by`
  null, status `scanning`, its scan event; refused type and size store nothing; the unattached file
  is removed by `files.sweep` after 24 hours like any attachment).

Reuse before port (rules 14 and 15, `autobuild/RULES.md`): reuse the object store, `files/detect.ts`,
`files.scan`, `files.sweep` and the record store's claim; port nothing of the source's media
storage. A second writer, type sniffer or scan path is a MUST finding. Write in
`docs/DECISIONS.md`: "TINB2S08a: reuse existing object store, files/detect.ts, files.scan and the
record store's attachment claim instead of port of meta/src/media.ts storage and
widget/src/uploads.ts sniffing".

Verify limit: this step's `pnpm verify` must finish within 900 s (`verify_timeout_s` of
`autobuild/plan.json`); never raise that or any other limit. The report gives the duration of each
new test file. Use fixture files of a few bytes.

## Read

- `docs/contracts/records.md` §1.8 (line ~65) and the attachments clause (line ~166); `docs/HOWTO.md` "Store a file of a new kind", "How to change a frozen contract"
- `packages/records/src/store/attachments.ts` lines 40–118; `packages/server/src/procedures/files.ts` lines 139–260; `packages/server/src/jobs/file-jobs.ts` lines 40–120, 310–340; `packages/server/src/files/detect.ts`
- `packages/server/src/inbox/channels/contract.ts` lines 35–60

## Owns

- `packages/records/src/store/attachments.ts`, `packages/records/test/attachments/attachments.test.ts`, `docs/contracts/records.md` (those two clauses only), `tools/contract-frozen.json` (through `pnpm contract:record`)
- `packages/server/src/files/system-file.ts`, `packages/server/src/inbox/channels/contract.ts` (the storage variant), `packages/server/test/inbox/{system-file,contract}.test.ts`, `docs/DECISIONS.md`

## Do not change

- The other frozen files (`docs/contracts/{configuration,permissions,tenancy}.md`); `e2e/**`.

## Done when

- `pnpm verify` exits 0 within 900 s (with the record lines in `docs/DECISIONS.md`)
- `pnpm test packages/records/test/attachments packages/server/test/files packages/server/test/inbox/system-file.test.ts packages/server/test/inbox/contract.test.ts` passes
- `pnpm test packages/server/test/isolation/part-03.test.ts` passes; `node tools/checks/frozen.mjs` exits 0
- the report lists each changed frozen file by its full path

## Out of scope

- The media job, the attachments field and the poll (TINB2S08b); widget uploads (TINB2S18).

## For the reviewer (independent: you did not see the work)

A frozen contract of the record store (`docs/REQUIREMENTS.md` section 12). Check: a system write
claims only `uploaded_by`-null files, a user write never; the writer judges bytes, bounds size,
queues the scan in the same change; no download can reach a file before it is `clean` (the
existing `fileForDownload` rule); a duplicate writer is a MUST. List each changed frozen file by its
full path in your report. Do not read `autobuild/reports/TINB2S08a.md` first. Runs on Opus at high
instead of Fable; append to `autobuild/FABLE_OWED.md`, with the step's commits:

    | TINB2 | TINB2S08a | independent review of the records.md attachment clauses and the system-file writer done on Opus at high; Fable second look owed | `git log --oneline --grep '^TINB2S08a:'`: <commit hashes> |

