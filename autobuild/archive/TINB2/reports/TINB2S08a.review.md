# TINB2S08a review (independent, Opus at high)

Reviewed: `git diff 0d349494 4c12a68e`. I did not read the builder's report.

## Changed frozen files

- `docs/contracts/records.md` (§1.8 and §6.8 "Attachments (design part 03, D14)" only; no clause number moved). Its new sha256 `4395031285c5cbc2e3a4cae2654c4ae053f439a55f70e2ec382f7aa87382ecfc` matches `tools/contract-frozen.json` and the `CONTRACT 2026-12-18` record line in `docs/DECISIONS.md`. That line has the clause, the reason the brief asked for ("inbox media are attached by the inbox's system job; the owner's standing consent, D11") and this review.
- No other frozen file changed (`configuration.md`, `permissions.md`, `tenancy.md` and `packages/*/test/contract/**` are untouched). `node tools/checks/frozen.mjs` reports "frozen ok: 52 frozen files match the manifest".

## Problems found

1. **Minor (stale documentation), fixed.** The doc comment of `afterSave` in `packages/records/src/store/after-write.ts` still said that an added file id "cannot be claimed by `version.actorUserId`, the saving user; a system write has none". That is no longer true: a system write may now claim files whose `uploaded_by` is null. I rewrote the comment to give the three cases (a user, a system write, a staff write without a user). Only a comment changed, so no test was needed.

2. **Note for TINB2S08b, no change.** "System write" means a write with neither a user nor a staff member. A workflow that runs as a role (`workflows/principal.ts`, actor `{ userId: null, staffId: null }`) also counts as one. So such a workflow can now attach an *unclaimed* system file of its own tenant if a value it writes names that file's id. Before this step it could attach no file at all. This matches the brief's wording and stays inside the tenant, and the ids come from `newId()` and cannot be guessed. Still, TINB2S08b's media job should claim each file right after `storeSystemAttachment` returns, so that unclaimed system files stay rare and short-lived.

## Checked, no problem

- **`claimFiles`.**
  - A system write (no user and no staff member) claims only rows with `uploaded_by` null, because it passes `null` to `uploaded_by is not distinct from $6`.
  - A user's write claims only that user's own rows, because a non-null `$6` excludes null rows.
  - A staff write without a user is still refused before any query runs.
  - Every other condition is unchanged: `kind` is `attachment`, `record_id` is null, bytes are not deleted, status is `scanning` or `clean`, and the tenant must match.
  - The claim is still an `update … where record_id is null`, so a second claim of the same file is refused.
  - `afterSave` passes `actorStaffId` through, and `claimFiles` has no other caller.
- **Other writers of `uploaded_by` null.** `adapters/files.ts` writes such rows only for kind `logo`, which a claim cannot take. Print outputs write the user's id. So `storeSystemAttachment` is the only writer of claimable system files. No second writer, type sniffer or scan path exists.
- **`storeSystemAttachment`.**
  - The size is bounded by `MAX_ATTACHMENT_BYTES` before anything else is done.
  - The bytes decide the type: every candidate type goes through `detectType`, and a declared type alone never makes a type. Text and ZIP-based types are only tried when the declared type or the file extension names them.
  - The name is cleaned with `cleanFileName`.
  - It calls `objectStore().write` with the tenant and a `newId()` file id.
  - One `commitChange` writes the row (`attachment`, `uploaded_by` null, `scanning`, sha256) together with the audit row, `files.system.stored` and the `files.scan` job event.
  - If that change fails, the bytes are removed. A refused file writes nothing.
- **Downloads.** `fileForDownload` serves a file only when a record holds it and the record is visible, and only when the file is `clean`. A system file therefore cannot be downloaded while it is `scanning` or before it is claimed. `files.pending` and `files.discard` filter on `uploaded_by = user`, so they never show or remove a system file.
- **`AttachmentSource` `storage` variant.** It is now `{ type: 'storage', fileId: Uuid }`. `grep` found no reader of the old shape. The contract tests cover the new shape, the old bucket-and-path shape, an id that is not a UUID and an upper-case id.
- **Tests.**
  - `packages/server/test/inbox/system-file.test.ts` proves: the row, the audit row and the outbox rows; type detection by bytes; that a refused type, an oversized file and a missing store store nothing (rows, audit, outbox and objects compared); and the scan followed by the sweep after 24 hours.
  - `attachments.test.ts` keeps the case "a write without a user adds no file" for a user's file. It adds cases for: a system write claiming a system file through the store, every other claim condition applied to system files, the user/system/staff crossings, and a second claim being refused.
  - No test was weakened.
- **Rules.**
  - The reuse line ("reuse existing object store, files/detect.ts, files.scan and the record store's attachment claim instead of port of …") is in `docs/DECISIONS.md`.
  - Nothing was copied, so `THIRD_PARTY.md` needs no row.
  - No UI was built.

## Commands run (after the fix)

- `pnpm test packages/records/test/attachments packages/server/test/files packages/server/test/inbox/system-file.test.ts packages/server/test/inbox/contract.test.ts`: 12 files and 154 tests passed, in 12.5 s.
- `pnpm test packages/server/test/isolation/part-03.test.ts`: 12 tests passed.
- `node tools/checks/frozen.mjs`: exit 0.
- `pnpm verify`: exit 0, "verify: ok in 868.6 s". That is within the 900 s limit, but with little room to spare: the whole suite has 924 files and this step adds only a few seconds of it.

I also appended the step's row to `autobuild/FABLE_OWED.md`, as the brief asks (commit 4c12a68e).
