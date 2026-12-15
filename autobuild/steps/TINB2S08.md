# TINB2S08 · Media and attachments: `inbox.media.fetch`, the attachments field, system-written files

## Outcome

Pictures and files customers send on any channel arrive as attachments of the message record,
scanned and downloadable through the record like every other attachment. `autobuild/SPEC.md`
QINB.29; design D1, D3.

- Field `attachments` (type `attachment`, id `0190f200-0000-7000-8000-000000036215`) in
  `templates/crm/objects/inbox_message.json`, and key `attachments` in
  `INBOX_FIELD_KEYS.inbox_message` (`packages/server/src/inbox/binding.ts`).
- The ingest (`packages/server/src/inbox/ingest.ts`), in the transaction that marks a staged
  message `stored` (before its `payload` is cleared), writes the job event
  `job.inbox.media.fetch { messageId, items }` when the message has attachments (at most 10 items:
  index, kind, type, name, declared size, `source` of `AttachmentSource` in
  `inbox/channels/contract.ts`). Job `inbox.media.fetch` (queue `bulk`, feature `inbox.core`,
  registered in `inbox/jobs.ts`), per item:
  - `provider_media` (WhatsApp): `media_info` then `media_download`; `url` (Messenger, Instagram):
    `media_download`; both through the connector transport (TINB2S04, source `inbox`; byte answers
    of TINB2S03), never more than `MAX_ATTACHMENT_BYTES` (25 MiB, `adapters/object-store.ts`);
  - `storage`: already in the object store (the poll's and the widget's files, below).
  - Bytes are judged by `detectType` / `attachmentType` of `packages/server/src/files/detect.ts`;
    written with `objectStore().write` and a `tenant.file_objects` row (`kind` `attachment`,
    `uploaded_by` null, status `scanning`) plus the `files.scan` job event in one `commitChange`
    (as `files.uploadComplete` of `procedures/files.ts` does); then the inbox's system store
    (`inboxRecords`, `inbox/records.ts`) adds the file id to the message's `attachments`. A refused,
    oversize or undownloadable item adds the catalog note of TINB2S02 to the body instead. A retry
    stores each item once (a test proves it after a cut between the write and the update).
- **Frozen clause.** `docs/contracts/records.md` (the "Attachments (design part 03, D14)" clause)
  says "A write without a user (a system write) adds no file". It becomes: a system write may add
  only a file whose row has `uploaded_by` null (written by a system job), with every other
  condition unchanged; a user write can never claim such a file, and a system write never a user's.
  Change `claimFiles` in `packages/records/src/store/attachments.ts` accordingly, with cases in
  `packages/records/test/attachments/attachments.test.ts` (the existing case "a write without a
  user adds no file" keeps passing for a user's file). Then `pnpm contract:record`, and append the
  record line it prints to `docs/DECISIONS.md` with the clause, the reason ("inbox media are
  attached by the inbox's system job; the owner's standing consent, D11") and the review
  `autobuild/reports/TINB2S08.review.md` (`docs/HOWTO.md` "How to change a frozen contract").
- The email poll keeps references instead of a count: `inbox/email/normalize.ts` and `poll.ts`
  write each kept attachment (`selectAttachments`) to the object store as a system file (row as
  above, `files.scan` queued) and stage it as `source: { type: 'storage', … }` naming that file;
  the text no longer says how many were left out. Unclaimed files are removed by the existing
  `files.sweep` after 24 hours (its rule for unattached attachments); a test shows it.
- Tests: `packages/server/test/inbox/media.test.ts` (WhatsApp media id, Meta URL, IMAP
  attachment, each stored, scanned and attached; declared and streamed oversize; a refused type;
  a download failure; the retry; `files.download` of the attachment by a member who may read the
  message, `NOT_FOUND` for one who may not); `packages/server/test/inbox/email/poll.test.ts`
  updated for references; an entry for `inbox.media.fetch` in
  `packages/server/test/isolation-jobs/inbox.ts`.

Reuse before port (rules 14 and 15, `autobuild/RULES.md`): reuse the object store, `files/detect.ts`,
the `files.scan` and `files.sweep` jobs, the record store's attachment claim and `files.download`;
port nothing of the source's media storage. A second file store, type sniffer or download path is a
MUST finding. Write in `docs/DECISIONS.md`: "TINB2S08: reuse existing object store, files/detect.ts,
files.scan and the record store's attachment claim instead of port of meta/src/media.ts downloads
and widget/src/uploads.ts sniffing".

Verify time: `pnpm verify` runs near its 1,000 s gate; use small fixture files (bytes, not MiB)
except one streamed-oversize case that stops early.

## Read

- `docs/contracts/records.md` (the attachments clause, line ~166); `docs/HOWTO.md` "Store a file of a new kind", "How to change a frozen contract"
- `packages/records/src/store/attachments.ts` lines 40–118; `packages/server/src/procedures/files.ts` lines 1–140; `packages/server/src/jobs/file-jobs.ts` lines 40–120, 310–340; `packages/server/src/files/detect.ts`
- `packages/server/src/inbox/{ingest,records,jobs,binding}.ts`, `inbox/email/{normalize,poll}.ts`

## Owns

- `packages/server/src/inbox/media.ts` (the job), `inbox/{ingest,jobs,binding}.ts`, `inbox/email/{normalize,poll}.ts`, `templates/crm/objects/inbox_message.json`
- `packages/records/src/store/attachments.ts`, `packages/records/test/attachments/attachments.test.ts`, `docs/contracts/records.md` (that clause only), `tools/contract-frozen.json` (through `pnpm contract:record`)
- `packages/server/test/inbox/media.test.ts`, `packages/server/test/inbox/email/poll.test.ts`, `packages/server/test/isolation-jobs/inbox.ts`, `docs/DECISIONS.md`

## Do not change

- The other frozen files (`docs/contracts/{configuration,permissions,tenancy}.md`, every `packages/*/test/contract/**` but records'); `e2e/**`.

## Done when

- `pnpm verify` exits 0 (with the record line in `docs/DECISIONS.md`)
- `pnpm test packages/server/test/inbox/media.test.ts packages/records/test/attachments packages/server/test/files packages/server/test/inbox/email/poll.test.ts packages/config/test/templates` passes
- `pnpm test packages/server/test/isolation/jobs.test.ts packages/server/test/isolation/part-03.test.ts` passes; `node tools/checks/frozen.mjs` exits 0
- `pnpm kpi:k1 --gate` passes with `inbox.media.fetch` covered (in the background)

## Out of scope

- Widget uploads (TINB2S18 uses this path); outbound media; screens (attachments in the conversation view go to the report as a `UI_DEFERRED.md` line).

## For the reviewer (independent: you did not see the work)

A frozen contract and the file path change (`docs/REQUIREMENTS.md` section 12). Check: a system
write claims only `uploaded_by`-null files, a user write never; downloads bounded and only from
the connector's hosts; every file scanned before it can be downloaded; no copy of record data
outside the store; the retry stores once. List each changed frozen file by its full path in your
report. Do not read `autobuild/reports/TINB2S08.md` first. Runs on Opus at high instead of Fable;
append to `autobuild/FABLE_OWED.md`:
`| TINB2 | TINB2S08 | independent review of inbox media and the records.md attachments clause (system-written files) done on Opus at high; Fable second look owed | autobuild/archive/TINB2/FABLE_OWED.md |`.
