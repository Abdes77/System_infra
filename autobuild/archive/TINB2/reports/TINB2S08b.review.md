# TINB2S08b review

## Problems found

1. **One infected file cost the message all its other files (correctness, medium). Fixed.**
   `storeSystemAttachment` queues `files.scan` in the same change that writes the file. So the scan can mark a file `infected` (or `failed`) before `inbox.media.fetch` makes the record's one update. This happens for the poll's email attachments, which the poll stores before the ingest, and for a Meta item stored several runs before the last one.
   The record store refuses the whole save with one `unknown_file` issue per field. `attach` (`packages/server/src/inbox/media.ts`) then dropped every new file id and wrote a note for each. A customer's clean picture was lost because another file of the same message was infected.
   - **Change:** `attach` now checks the new ids first (`claimable`). This is one read of `tenant.file_objects` through the job's `TenantDb`, using the claim's own conditions (records.md §6.8: system file, attachment, no record, not deleted, `scanning` or `clean`). A file it cannot claim becomes a note, and the message's other files are attached.
   - A `unknown_file` refusal that still happens (a file that changed between the check and the save) is checked again, up to 5 tries. After that it falls back to the old behaviour: every new file becomes a note.
   - A retry after the update still writes nothing, because of the same `commandId` replay.
   - **Test:** new test in `packages/server/test/inbox/media.test.ts`, "attaches a message's clean files when the scan found another of its files infected first". An email with a PNG and a PDF; the PDF is marked `infected` before the ingest. Only the PNG is attached, the body gets one note, and the PDF stays unclaimed. The test then deletes that row itself, so the retry test's count of unclaimed files still holds. I confirmed the test fails on the step's code (`expected [] to deeply equal [ Array(1) ]`) and passes with the fix. A small `asMigrator` helper was added to the test file.

2. **The retry can still store a second copy of an item (minor, documented, not changed).** If the process dies between `storeSystemAttachment`'s own change and the run's checkpoint `ctx.commit`, the retry downloads and stores the item again. The first copy is unclaimed and `files.sweep` removes it after 24 hours; the record never holds two copies.
   This is recorded in `docs/DECISIONS.md` and in the step report's Deviations. Closing the window would need either a key on the frozen writer or a new table, and the step owns neither. The brief's own case (a cut between the writes and the record update) is tested and stores once.

3. **Verify duration (note, not a code problem).** My `pnpm verify` run exited 0 but took 1029.5 s, almost all of it in `pnpm test`. The builder's run took 959 s; the plan's `verify_timeout_s` is 1000 and the brief's target is 900. This review adds one test of about 0.3 s, so the difference is machine variance on a suite that has been near the limit since TINB2S08a (926 s). No limit was touched. The orchestrator's run may land on either side of 1000 s.

## Checked, no change needed

- **Downloads bounded and only to the connector's hosts.** Every download goes through `connectorTransport` → `callConnector` (source `inbox`).
  - `media_download` of `whatsapp_cloud` reaches only `WHATSAPP_MEDIA_HOST`; that of `meta_messaging` reaches only `*.fbcdn.net` and the other Meta CDN domains (`mediaUrlOf` plus the gate's fixed hosts).
  - `META_MEDIA_POLICY.maxResponseBytes` is 25 MiB, which gives `response_too_large`. A declared size over the limit is refused before the download (`checkDeclaredSize`), and a body over the limit is checked again after it.
- **One writer, no duplicate implementation.** Every file is written by `storeSystemAttachment`, both in the job and in the poll's `keepAttachments`. No second download path exists: `inbox/meta/media.ts` has only helpers, which are reused. Nothing was ported or copied, and `THIRD_PARTY.md` needs no row.
- **Only our own code makes a `storage` source.** The Meta webhook parsers produce only `provider_media` and `url`, and the test channel's procedure stages no attachments. A file id in the event is claimed only under the record store's system-write conditions, in the run's tenant.
- **Retry and idempotence.** Each stored item is checkpointed in the run's single `ctx.commit` by writing the event again. The final update carries the event's `commandId`; for the system actor, `claimCommand` matches `null` user and staff ids with `is not distinct from`, so a repeat is a replay and the notes are not appended twice.
- **Transient failures.** They throw `MediaDownloadError`, so the run is retried; on the last attempt the failure becomes a note.
- **Existing bindings keep working.** `attachments` is an optional key, `readBinding` never marks it stale, and `binding.test.ts` covers both a stored binding without the key and a field that has gone from the schema. A binding without the key gives one note per item and downloads nothing (tested).
- **Poll.**
  - Files are stored before staging. `processEmail` answers `seen` for a message staged before, which matches the old `duplicate` path: the cursor is not moved there either. The renumbered-folder test proves no file is stored twice.
  - The slice check is unchanged, and the ten-attachment test asserts the poll ran under `POLL_BUDGET_MS`.
  - The count notes are gone and a refused attachment becomes a note.
- **Ingest.** The event is written in `finish`'s `ctx.commit`, the same change that sets `stored` and clears `payload`.
- **No copy of record data outside the store.** The event carries only provider references and file ids; the record is read and updated only through `inboxRecords`.
- **Tests outside the brief's paths.**
  - The `core.test.ts` change follows the behaviour the brief now requires.
  - `field-options.test.ts` now lists the one allowed `attachment` field exactly, so any other new `multiReference` or `attachment` field still fails it. It is not weakened.
  - `crm-inbox-upgrade.test.ts` gained only the new field.
- **Isolation.** The `inbox.media.fetch` entry in `test/isolation-jobs/inbox.ts` is present, and the builder reports K1 covering 34 of 34 tenant jobs.
- **Frozen files.** No frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`) was changed by the step. `system-file.ts` is unchanged. New `docs/DECISIONS.md` lines are only at the end.
- **UI.** No UI was built; the deferred screen line is in the step report.

## Commands run

- `pnpm test packages/server/test/inbox/media.test.ts packages/server/test/inbox/email/poll.test.ts packages/server/test/inbox/binding.test.ts packages/server/test/inbox/email/core.test.ts`: 4 files and 83 tests passed before the fix. After the fix, `media.test.ts` passed with 9 tests.
- `pnpm verify`: exit 0. Typecheck 40.6 s, lint 6.1 s, check 60.2 s; test 1029.3 s with 907 files passed and 18 skipped, 32695 tests passed. Total 1029.5 s. This run includes `packages/server/test/isolation/jobs.test.ts`, `packages/config/test/templates` and `packages/server/test/files`.
- I did not run `pnpm kpi:k1 --gate` again. The fix changes no job, table or procedure and no isolation entry.

## Files changed by this review

- `packages/server/src/inbox/media.ts`: `claimable`, and `attach` now takes the `TenantDb` and handles unclaimable files one by one.
- `packages/server/test/inbox/media.test.ts`: the new infected-file test and the `asMigrator` helper.
