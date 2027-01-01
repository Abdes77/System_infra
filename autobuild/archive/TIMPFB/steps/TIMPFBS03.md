# TIMPFBS03: Keep, scan, drop

## Outcome
`keep.ts` stores a person's file under an id the caller gives, has it scanned, and removes it. Bytes that
were not scanned can never come to stand under a file marked `clean`.

## Read
- `docs/design/part-40-settings.md` section 4.2 (the `kept-files` block and "`keepBytes` never replaces bytes
  that were judged"); `autobuild/reports/TIMPFBS01.md`; `packages/server/test/isolation/kept-files.test.ts`.
- `packages/server/src/jobs/file-jobs.ts:40-330` (`scanUpload` is the pattern), `packages/server/src/files/detect.ts`,
  `adapters/object-store.ts:79-135`, `adapters/scan.ts`, `procedures/files.ts:100-290` (the comparison in
  `uploadComplete`), `packages/db/migrations/tenant/0305_file_objects.sql`,
  `packages/server/test/files/scan-job.test.ts` and `jobs-support.ts`.

## Owns
- `packages/server/src/kept-files/keep.ts`, `packages/server/test/kept-files/keep.test.ts` (and a
  `support.ts` beside it if needed).

## Do not change
The isolation test, the K1 inputs and the code named under "Read".

## Behaviour
**keepBytes**
- Before any write: no `actor.userId` is a program error (throw); empty bytes `empty`; over
  `MAX_ATTACHMENT_BYTES` `file_size`; the name through `cleanFileName`; the type from the bytes. `detectType`
  wants a claimed type: take the one `ATTACHMENT_TYPES` gives for the name's extension, pass the first
  `DETECT_BYTES` bytes and `whole: bytes.length <= DETECT_BYTES` (otherwise a text file whose 4,096th byte cuts
  a character is refused); no such type, no match or not `nameFitsType` is `file_type`. `objectStore()`
  null: throw before the row.
- Then the design's order: (1) insert `uploading` with kind, person, size, hash (`on conflict do nothing`), committed;
  (2) id exists: go on only for this person's own `intake_file`, `uploading`, not deleted, same size and
  hash; own `intake_file`, not deleted, `scanning` or `clean` with the same size and hash is `ok` and writes nothing; all else
  `taken`, before any call of the store; (3) write the bytes, with the row's content type; (4) set `scanning`, in a change that
  asks `status = 'uploading' and deleted_at is null`.
- **Step 4 changed no row:** read the row again.
  - This person's, same size and hash, kind `intake_file` or `attachment`, `scanning` or `clean`, not deleted: `ok`,
    nothing removed (another run of the same call finished; the file may already be released or held by a record).
  - `infected`, `failed`, `deleted_at` set, or no row: remove the bytes just written, answer `taken`.
  - Anything else: answer `taken` and touch no bytes.
- **Two calls with different bytes.** Size and hash are written only by the insert, no update sets them, and a row is
  never deleted. Of two inserts of one id the database lets one win; the loser reads the winner's committed row, finds
  another hash and is `taken` in step 2. So whoever reaches step 3 carries the bytes of the row's hash, and a
  late or repeated write puts the same bytes there again. No lock or conditional write is needed; `writeOnce` would be wrong,
  because a repeat after a cut must write again. `scanKept`'s comparison is the second guard.

**scanKept**
- Judges only this workspace's, this person's file. What the design leaves open: an unknown, foreign or
  other-kind id answers `failed` and writes nothing; the person's own live, clean `attachment` (released, the job
  repeated) answers `clean` and writes nothing.
- A row with `deleted_at` never answers `clean`: `infected` stays `infected`, every other is `failed`.
- `clean`: `clean`, scanner not asked. `infected` or `failed`: finish the removal if `deleted_at` is null, answer
  the status. `uploading`: `pending`; once 24 hours old `failed` with removal.
- `scanning`: compare first. Size or hash differs or the object is missing: `failed`. `ObjectStat.sha256`
  is optional; when absent read the bytes and hash them (stricter than `uploadComplete`, as case 76 asks).
- Ask `scanFile` outside any transaction. No verdict by `SCAN_GIVE_UP_SECONDS` after `created_at`: `failed`.
  A scanner that throws passes its error on before that (the job tries again) and gives `failed` after.
- The verdict is written with `where status = 'scanning' and deleted_at is null` and `scanned_at = now()` of the database
  (TIMPFBS04 compares it with `created_at`). It changed no row: read again and answer from the row by the rules above.
  `infected`, `failed`: status, then bytes removed, then `deleted_at`, as `scanUpload` does.

**dropKept**
- One marking update over this person's `intake_file` rows of the given ids that have no `deleted_at`: set it, and status
  `failed` for those still `uploading`, because `files.uploadStart` counts a person's `uploading` rows of every kind,
  deleted ones too, and refuses at 50.
- Then remove the bytes of exactly the ids that update returned, plus this person's `intake_file` rows of the given ids that already
  had `deleted_at` (a cut may have left their bytes). Never of an id merely read before: it may be released by then.
- A store error is thrown after the other files were tried.

`scanKept` keeps the design's signature: tests replace `scanFile` with `vi.mock`, no parameter is added.
Writes go through `commitChange` (at least one event each; an update that changed no row throws a private error
that rolls the change back, as `NotScanning` in `file-jobs.ts` does); audit and events hold ids, size, type and
status, never the name's content or bytes. Reuse the event topics of `file-jobs.ts` only if no handler of theirs acts on them
wrongly for this kind; say in the report which you chose.

## Rules of this step
- No migration, feature key, screen, browser test or frozen clause. Do not edit `files.*`
  (`procedures/files.ts`), anything in `packages/server/src/files`, `files.sweep`, the record store
  or the gate; neither create nor import `packages/intake*`, `packages/server/src/intake` or set-up
  code of part 40. No second store, scanner or fetcher. If one of these seems needed: `STATUS:
  BLOCKED` with the reason.
- No test reaches a real host. Shared documents: added lines only.
- First `pg_ctlcluster 16 main start`. One command may wait about ten minutes at most. Stop only
  processes you started.
- **No full verify in this step, for builder and reviewer alike:** do not run it, do not repair it, write no
  `Verify:` line. Red by design after this step, in `isolation/kept-files.test.ts` only: 60, 61b and 77a (TIMPFBS04), 62, 63, 78, 79 and 80 (TIMPFBS05).

## Done when
- `node autobuild/steps/timpfb-checks.mjs cases green 59 61a 75 76 77b` and `… frozen` exit 0.
- `keep.test.ts` holds a call between steps 3 and 4 and lets the file meanwhile be: scanned clean (`ok`, bytes there); released and
  claimed, set by SQL as `releaseForAttach` and `claimFiles` do (`ok`, bytes there); judged infected and failed (`taken`, no bytes); dropped (`taken`, no bytes).
- It interleaves two calls of one id with different bytes, the second at each point of the first (before the insert commits, before and after the
  write, after a clean verdict): one wins, the other is `taken` with 0 store writes, the stored hash is the row's; and it checks that no update in `kept-files` sets `size` or `sha256`.
- It covers `scanKept` on a deleted clean row (`failed`), a verdict update that changes no row after a drop and after another
  scan's verdict (the row's answer), 24 hours with `pending` and with a throwing scanner, a scan asked in no transaction.
- It covers the rest: the same call twice and two at once (one row, one object), the cut character at 4,096, every status in step 2,
  a file released between two `dropKept` statements (bytes stay), and 50 dropped `uploading` files that do not block `files.uploadStart`.
- `node autobuild/steps/timpfb-checks.mjs tests packages/server/test/kept-files/keep.test.ts` exits 0.
- typecheck, lint, check (`node tools/verify.mjs --only …`) and `node autobuild/steps/timpfb-checks.mjs scope` exit 0.
- The report has the lines `Rule 14:` and `Tests:`.

## Out of scope
`attach.ts`, `storage.ts`, `fetch-link.ts` (they stay stubs); a job or schedule that calls these functions.

## Second start of this step (orchestrator, 22 December 2026)
A first builder finished the whole step and was stopped only by a wrong pattern in `timpfb-checks.mjs scope`, which is
now corrected. Its work is `autobuild/failed/TIMPFBS03.patch` and its report `autobuild/reports/TIMPFBS03.md`. Run
`git apply autobuild/failed/TIMPFBS03.patch`, read the code against this brief as if it were your own, repair what is
wrong, run every "Done when" command again and write the report new, with `STATUS: DONE` when all hold.
