# TINB2S08b · Media: `inbox.media.fetch`, the attachments field, the poll's references

## Outcome

Pictures and files customers send on any channel arrive as attachments of the message record,
scanned and downloadable through the record like every other attachment. `autobuild/SPEC.md`
QINB.29; design D1, D3.

- Field `attachments` (type `attachment`, id `0190f200-0000-7000-8000-000000036215`) in
  `templates/crm/objects/inbox_message.json`, and key `attachments` in
  `INBOX_FIELD_KEYS.inbox_message` (`packages/server/src/inbox/binding.ts`) as an **optional** key,
  the same rule TINB2S07 introduced for its template fields: an existing binding without it keeps
  working (`readBinding` does not mark it stale), and a message whose binding lacks it gets the
  catalog note instead of attachments. One `docs/DECISIONS.md` line.
- The ingest (`packages/server/src/inbox/ingest.ts`), in the transaction that marks a staged
  message `stored` (before its `payload` is cleared), writes the job event
  `job.inbox.media.fetch { messageId, items }` when the message has attachments (at most 10 items:
  index, kind, type, name, declared size, `source` of `AttachmentSource`). Job `inbox.media.fetch`
  (new `packages/server/src/inbox/media.ts`, queue `bulk`, feature `inbox.core`, registered in
  `inbox/jobs.ts`), per item:
  - `provider_media` (WhatsApp): `media_info` then `media_download`; `url` (Messenger, Instagram):
    `media_download`; both through the connector transport (TINB2S04, source `inbox`, byte answers
    of TINB2S03), never more than `MAX_ATTACHMENT_BYTES` (25 MiB), then
    `storeSystemAttachment` (`packages/server/src/files/system-file.ts`, TINB2S08a);
  - `storage` (`{ type: 'storage', fileId }`): already written by that writer (the poll, the
    widget).
  Then the inbox's system store (`inboxRecords`, `inbox/records.ts`) adds the file ids to the
  message's `attachments` (allowed for system files since TINB2S08a). A refused, oversize or
  undownloadable item adds the catalog note of TINB2S02 to the body instead. A retry stores each
  item once (a test cuts the run between the write and the record update).
- The email poll keeps references instead of a count: `inbox/email/normalize.ts` and `poll.ts`
  write each kept attachment (`selectAttachments`) with `storeSystemAttachment` and stage it as
  `{ type: 'storage', fileId }`; the text no longer says how many were left out. The poll's
  slice still ends within its 15 seconds (a test with ten attachments).
- Tests: `packages/server/test/inbox/media.test.ts` (WhatsApp media id, Meta URL, IMAP attachment,
  each stored, scanned and attached; declared and streamed oversize; a refused type; a download
  failure; the retry; an unbound `attachments` key; `files.download` of the attachment by a member
  who may read the message, `NOT_FOUND` for one who may not), using `metaChannel` of
  `packages/server/test/inbox/support.ts` (TINB2S04); `packages/server/test/inbox/email/poll.test.ts`
  updated for references; `binding.test.ts` proves the optional key; an entry for `inbox.media.fetch`
  in `packages/server/test/isolation-jobs/inbox.ts` (A's run touches no row or file of B or C).

Reuse before port (rules 14 and 15, `autobuild/RULES.md`): reuse TINB2S08a's writer, the connector
transport, `inboxRecords`, `files.download`; port nothing of the source's media download. A second
download or file path is a MUST finding. Write in `docs/DECISIONS.md`: "TINB2S08b: reuse existing
connector transport, storeSystemAttachment and files.download instead of port of
meta/src/media.ts downloadMedia".

Verify limit: this step's `pnpm verify` must finish within 900 s (`verify_timeout_s` of
`autobuild/plan.json`); never raise that or any other limit. The report gives the duration of each
new test file. Use files of a few bytes, except one streamed-oversize case that stops at the limit.

## Read

- `packages/server/src/files/system-file.ts` (TINB2S08a), `inbox/channels/connector-transport.ts` (TINB2S04)
- `packages/server/src/inbox/{ingest,records,jobs,binding}.ts`, `inbox/email/{normalize,poll}.ts`
- `packages/server/src/procedures/files.ts` (`download`); `packages/server/test/isolation-jobs/inbox.ts`

## Owns

- `packages/server/src/inbox/media.ts`, `inbox/{ingest,jobs,binding}.ts`, `inbox/email/{normalize,poll}.ts`, `inbox/locales/en.json` (new keys only), `templates/crm/objects/inbox_message.json`
- `packages/server/test/inbox/{media,binding}.test.ts`, `packages/server/test/inbox/email/poll.test.ts`, `packages/server/test/isolation-jobs/inbox.ts`, `docs/DECISIONS.md`

## Do not change

- Every frozen file (TINB2S08a made the records.md change); `packages/server/src/files/system-file.ts` behaviour; `e2e/**`.

## Done when

- `pnpm verify` exits 0 within 900 s
- `pnpm test packages/server/test/inbox/media.test.ts packages/server/test/inbox/email/poll.test.ts packages/server/test/inbox/binding.test.ts packages/config/test/templates packages/server/test/files` passes
- `pnpm test packages/server/test/isolation/jobs.test.ts` passes
- `pnpm kpi:k1 --gate` passes with `inbox.media.fetch` covered (in the background)

## Out of scope

- Widget uploads (TINB2S18); outbound media; screens (attachments in the conversation view go to the report as a `UI_DEFERRED.md` line).

## For the reviewer

Check: downloads bounded and only from the connector's hosts; every file through the one writer;
the retry stores once; an existing binding keeps working; the poll stays in its slice; no copy of
record data outside the store; a duplicate implementation is a MUST.
