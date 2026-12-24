# TIMPFBS04: Attach and room

## Outcome
A clean kept file becomes an attachment an ordinary record save claims, and goes back if none did; and a job can ask
whether the workspace has room. The last part: the whole suite is green from here.

## Read
- `docs/design/part-40-settings.md` section 4.2 (the `kept-files` block), rows P19, P20 and P23, and section 5.3;
  cases 59, 60, 61b and 77a in `packages/server/test/isolation/kept-files.test.ts`; `autobuild/reports/TIMPFBS01.md`.
- `packages/server/src/print/outputs.ts:470-680` (the pattern), `packages/records/src/store/attachments.ts`,
  `packages/server/src/limits/quota.ts:55-275`, `limits/mode.ts`, `packages/server/src/usage-sweep.ts:66-80`,
  `packages/server/src/jobs/file-jobs.ts` (the rule `unattached`), `packages/server/src/kept-files/keep.ts`,
  `packages/server/test/files/attachments.test.ts:1-160` (a workspace with attachment fields),
  `packages/server/test/schedule/support.ts` and `records.test.ts` (a record store in a server test).

## Owns
- `packages/server/src/kept-files/{attach,storage}.ts`, `packages/server/test/kept-files/{attach,storage}.test.ts`.

## Do not change
`keep.ts`, `fetch-link.ts` and their tests, the isolation test, the K1 inputs, the record store, the quota code.

## Behaviour
**releaseForAttach(tx, fileIds, userId)** runs in the caller's change (the caller writes audit and event). One
`update`: of these ids, kind `intake_file`, `uploaded_by` = `userId`, `clean`, `scanned_at < now()`, not deleted, no
record, never detached → kind `attachment`, `created_at = now()` (so `files.sweep` leaves it 24 hours). Returns the rows changed.
`now()` is the start of the transaction: one that began before the scan's would write a `created_at` before
`scanned_at`. With `scanned_at < now()` it changes nothing (the job asks again), and the sign below always holds.

**takeBack(db, actor, fileIds)** undoes it for files still unclaimed. After the release a kept file and the same
person's own hand upload have the same kind and status, and there is no migration to mark them. The
closest correct sign: the release sets `created_at` **after** the scan, a hand upload is created **before** its
scan, a print output has no `scanned_at`. So: own, `attachment`, `clean`, not deleted, no record, never detached,
and `created_at > scanned_at` → `intake_file`. The condition stands in the update itself, so a claim that
commits first wins. One `commitChange`; no row changed is no error. A person null is a program error.

**storageLeft(ctx, db, add)** calls `quotaRefusal(ctx, 'storage.bytes', add)` (use the exported key) with a
`cache` of its own whose `usageNow` gives the real sum now and whose `note` does nothing. The sum: `size` of rows
of this workspace with `deleted_at` null and status not `failed`, `uploading` rows only of kind `intake_file`. The daily
figure (`usage-sweep.ts`) leaves `uploading` out; the design asks for own unscanned files too. `ctx.tenantId` other than
`db.tenantId`: throw. `add` 0 or less: decide by `quotaRefusal`'s own rule and test it.

## Rules of this step
- No migration, feature key, screen, browser test or frozen clause. Do not edit `files.*`
  (`procedures/files.ts`), anything in `packages/server/src/files`, `files.sweep`, the record store
  or the gate; neither create nor import `packages/intake*`, `packages/server/src/intake` or set-up
  code of part 40. No second store, scanner or fetcher. If one of these seems needed: `STATUS:
  BLOCKED` with the reason.
- No test reaches a real host. Shared documents: added lines only.
- First `pg_ctlcluster 16 main start`. One command may wait about ten minutes at most. Stop only
  processes you started.
- **Full verify.** Run last, in the background, when nothing under `packages/` changes any more (it takes 1,150
  to 1,370 s here), exactly so: `mkdir -p .tmp && { echo "start $(date +%s)"; pnpm verify; echo "exit $?"; } >
  .tmp/verify-TIMPFBS04.log 2>&1`. Wait for it in turns; run no other vitest and change no file meanwhile. Report
  `Verify: exit 0 in <seconds> s` only when the log ends in `exit 0`. The gate reads that line and the
  log, and refuses a log older than a changed file under `packages/`.
- A test that fails: caused by this track, repair it. Otherwise run its file alone, then the whole verify
  again, at most twice; still failing: `STATUS: BLOCKED` with the logs. Nothing is excused, skipped or loosened.
- **Reviewer:** if you change anything under `packages/`, run the full verify again into the same log and bring
  the line up to date. If not, do not run it.

## Done when
- `node autobuild/steps/timpfb-checks.mjs cases green all`, `… built` (no stub left) and `… frozen` exit 0.
- `attach.test.ts`: keep, scan, release, then the record store's `update` with an attachment field holds the file and
  `files.download` gives its link; a save that fails, then `takeBack`, then `dropKept` leaves no bytes; a hand upload, a print
  output and a detached file given to `takeBack` stay as they are; released files are not swept within 24 hours.
- It interleaves real transactions, both orders each: claim and `takeBack`; release and `dropKept` (released first: row and bytes stay; dropped
  first: 0 released, bytes gone); a release that began before the scan's verdict (0, and 1 in a new transaction, which `takeBack` can undo).
- `storage.test.ts`: no limit, below, exactly at and over it, with `observe` and `enforce`; own unscanned files count,
  failed and deleted do not; two calls in one minute see a file kept between them.
- `node autobuild/steps/timpfb-checks.mjs tests` on both files exits 0.
- `pnpm kpi:k1 --gate` exits 0; the reading stands in the report's line `K1:`.
- typecheck, lint, check (`node tools/verify.mjs --only …`) and `node autobuild/steps/timpfb-checks.mjs scope` exit 0.
- The report has the lines `Rule 14:`, `Tests:`, `K1:` and `Verify: exit 0`.

## Out of scope
A job that uses these functions; changing how the daily figure is counted.
