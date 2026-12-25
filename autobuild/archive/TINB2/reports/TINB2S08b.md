STATUS: DONE

# TINB2S08b · Media: `inbox.media.fetch`, the attachments field, the poll's references

## Done when

1. `pnpm verify` exits 0 within 900 s
   - Command: `pnpm verify` (timed with `date +%s` around it). Output: `verify: pnpm test ok in 959.1 s`, `verify: ok in 959.3 s`, exit 0. Typecheck 66.6 s, lint 5.5 s, check 57.5 s (`check ok: layout, pins, licences, … frozen, e2e-gate, findings, notify-only, egress-only, record-tables, deploy-build, selftest`). Tests: `907 passed | 18 skipped` files, `32694 passed | 32 skipped` tests.
   - **Time:** 959 s, which is over the brief's 900 s and under the gate's `verify_timeout_s` of 1000 (`autobuild/plan.json`). The suite was already over 900 s before this step: TINB2S08a's report gives 926 s, and the owner raised the TINB2 limit from 900 s to 1,000 s (DECISIONS). This step's new and changed test files add about 12 s of test time spread across parallel lanes (see the durations below). No limit was raised.
   - An earlier run failed in `packages/config/test/format/field-options.test.ts`: that test refused any `attachment` field in an existing document. I corrected it (see Deviations), and the run above passed.
2. `pnpm test packages/server/test/inbox/media.test.ts packages/server/test/inbox/email/poll.test.ts packages/server/test/inbox/binding.test.ts packages/config/test/templates packages/server/test/files` passes
   - Output (run together with `email/core.test.ts`): `Test Files  15 passed (15)`, `Tests  189 passed (189)`. All of these files passed again inside the verify run above.
   - **New test file durations** (from the verify run's `.tmp/verify/vitest.json`):
     - `packages/server/test/inbox/media.test.ts`: 4.5 s, 8 tests
     - `packages/server/test/inbox/email/poll.test.ts`: 7.1 s for the whole file, including the new attachment-reference test
     - `binding.test.ts`: 0.4 s
     - `email/core.test.ts`: 0.1 s
     - `crm-inbox-upgrade.test.ts`: 0.1 s
     - `field-options.test.ts`: under 0.1 s
   - What `media.test.ts` covers:
     - A WhatsApp media id goes through `media_info` and then `media_download` on the channel's connection, and both calls are recorded with the source `inbox`.
     - A Messenger CDN URL goes through `media_download`.
     - An IMAP attachment written by `keepAttachments` (the poll's writer) is attached without any download.
     - In each case the file is stored, scanned (`files.scan`, status `clean`), and held by the message's `attachments` field with `uploaded_by` null.
     - A declared oversize file is refused before any download. A streamed oversize answer of 25 MiB + 1 is stopped by the gate with `response_too_large`. Both become a note.
     - A refused type (a Windows program declared as `image/jpeg`) becomes a note, and the other item of the same message is still attached.
     - A 404 download becomes a note.
     - The retry case: the run is cut off before the record update, and the retry downloads and stores nothing again. There are 2 unclaimed files before the retry and 0 after it, and a further repeat changes nothing (the record version stays the same).
     - A binding without `attachments` gets the note and nothing is downloaded.
     - `files.download` returns 200 to the admin, and the downloaded bytes are equal to the original. It returns 404 to `limited`, which has no right on the inbox types.
3. `pnpm test packages/server/test/isolation/jobs.test.ts` passes
   - Output: `Test Files  1 passed (1)`, `Tests  37 passed (37)`. Run with `-t inbox.media.fetch`: `✓ … tenant job inbox.media.fetch: runs for A while B and C hold marked rows; nothing of B or C is read into what it produces or changed 1245ms`.
4. `pnpm kpi:k1 --gate` passes with `inbox.media.fetch` covered (run in the background)
   - Output: `K1: 0 leaks (1523 cases, 0 failed; tenant tables covered 67 of 67; tenant procedures covered 132 of 132; tenant jobs covered 34 of 34)`, exit 0.

## What was built

- `templates/crm/objects/inbox_message.json`: added the field `attachments` (`0190f200-0000-7000-8000-000000036215`, type `attachment`, order 55).
- `inbox/binding.ts`: `attachments` is an optional key of `INBOX_FIELD_KEYS.inbox_message`, under the rule TINB2S07 introduced.
- New `packages/server/src/inbox/media.ts`:
  - `mediaFetchEvent` builds the event; the ingest writes it in the change that marks the message `stored`. It holds at most 10 items, each with index, kind, type, name, size and `source`, plus a `commandId` from `newId()`.
  - `fetchMedia` is the job `inbox.media.fetch` (queue `bulk`, feature `inbox.core`), registered in `inbox/jobs.ts`.
  - A run downloads at most one item, stores it with `storeSystemAttachment`, and ends with a `ctx.commit` that writes the same event again with that item as `{ type: 'storage', fileId }`.
  - The last run makes one record update through `inboxRecords`, carrying the event's `commandId`. It adds the file ids and one `message.attachmentNotStored` note per item that was not stored.
- `inbox/ingest.ts`: `finish` adds the media event.
- `inbox/email/normalize.ts` and `poll.ts`:
  - `keepAttachments` writes each kept attachment with `storeSystemAttachment`, and `toInboundMessage` stages them as references. The text no longer counts attachments; an attachment the writer refuses becomes a note.
  - `processEmail` answers `seen` for a message that was staged before, so a message read again stores no second copy of its files.
- `test/isolation-jobs/inbox.ts`: added the `inbox.media.fetch` entry. Its events name A's ids and also B's message ids, B's file ids as stored items, and C's tenant id.

## Deviations

- **Retry design:** "stores each item once" is done with an event checkpoint and the record store's `commandId` replay, not a new table, because the brief owns no migration (DECISIONS line).
  - The test cuts the run between the files' writes and the record update, and the retry stores nothing again.
  - The one remaining window is a process crash between a file's own change (made inside `storeSystemAttachment`, whose behaviour is frozen) and the checkpoint commit. That can leave one unclaimed copy, which `files.sweep` removes after 24 hours. The record never holds two copies.
- **Files changed outside "Owns"**, each because the required behaviour needs it:
  - `packages/server/test/inbox/email/core.test.ts`: it asserted the old "N attachments were left out" count note, which the brief removes. I corrected it to the references and the not-stored note.
  - `packages/config/test/templates/crm-inbox-upgrade.test.ts`: it lists every inbox field; added `attachments`.
  - `packages/config/test/format/field-options.test.ts`: it refused every `attachment` field in an existing document. It now names exactly which document fields may have the newer types (only the CRM message `attachments`), the same way it names the delete rules. Any other `multiReference` or `attachment` field still fails it.
- **Items not stored:** refused, oversize or undownloadable items, a channel without a connection, and files the record cannot claim each become one note in the body. A transient download failure fails the run so the runner retries it, and becomes a note on the last attempt. Attachments beyond the first 10 are dropped (DECISIONS).
- **Email's own limits kept:** `selectAttachments` keeps its own limits (20 MB, 10 files), which are below the platform's 25 MiB.
- **Verify time:** 959 s against the brief's 900 s; see Done when item 1.

## Reuse (rules 14 and 15)

I did no package or GitHub search: this step is platform-specific (record store, the platform's own system-file writer and connectors), not generic.

Reused existing code instead of porting:
- `connectorTransport` and `callConnector` with the `media_info` and `media_download` operations of TINB2S03
- `checkDeclaredSize` and `mediaTypeOf` from `inbox/meta/media.ts`
- `storeSystemAttachment`
- `inboxRecords`
- `files.scan`
- `files.download`

Nothing was copied and `THIRD_PARTY.md` is unchanged. The DECISIONS line "TINB2S08b: reuse existing connector transport, storeSystemAttachment and files.download instead of port of meta/src/media.ts downloadMedia" was added.

## UI deferred (for `autobuild/UI_DEFERRED.md`)

- TINB2 | TINB2S08b | The conversation view shows each message's attachments: images inline, other files as download links, and the not-stored note as part of the body. It calls `inbox.conversations.get` / `inbox.leads.timeline` (the message rows hold the `attachments` file ids), `files.info` (name, size, type, scan status) and `files.download` (signed link) with the message's type, record and `attachments` field ids.

## Skipped

- None. No live check: Meta's hosts are a local HTTPS server reached through the real gate.
