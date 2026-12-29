# TAS3S05: review

No fault found in the product code, and none of it changed. One test and one decision line added.

## Problems

1. **Missing test (medium).** The first two asks of the four-second limit are covered by the hanging store. The one inside the change to `clean` was not: with `limit?.check()` taken out of `events` in `packages/server/src/voice/recordings.ts`, every older test of the three `recordings*` files still passed, although a recording could then appear after the person was told `kept: false`. Added to `packages/server/test/voice/recordings.test.ts`: "the last change waits past the 4 s: it is undone, and the recording never appears" (another session holds the file row). It passes on the code as built and fails without the check.
2. **"Removed" is not erased in production (medium, for later steps).** `docs/HUMAN_TODO.md` 2.11 plans a bucket with versioning on and old versions deleted after 30 days. A sound removed by its speaker or the sweep can therefore be brought back for up to 30 days more by whoever holds the bucket's administrator key. The app cannot reach it. Recorded in `docs/DECISIONS.md`; nothing in the code changed. TAS3S08, the screen's text and the privacy text must not promise more.
3. **Left as it is (low).** If the commit of step (3) itself, after the last check, passes the four seconds, the answer says `kept: false` and the recording is listed. The builder's report says so. The person sees it and can remove it.
4. **Left as it is (low).** An administrator who reads the audit log can learn that a person was recorded, how long and in which language: the brief prescribes that audit content. The staff archive leaves those rows out.

## What was checked

- **Only the speaker**: list and removal name `user_id`; colleague, administrator, owner, other tenant, member of both, support session and preview are tested. With the user taken out of the removal's read, the isolation tests fail. The other readers of `file_objects` (`files.*`, record attachments, CSV, `readFile`) ask for their own kinds, so a recording's file id opens nothing there.
- **Staff export**: the bytes follow the filtered `file_objects` rows; the filtered columns are `not null`, so `where not (...)` drops no other row.
- **Killed between two writes** (read through, and the tests): rows before the sound, sound before the rows on removal. I found no state with sound and no row, and no row the sweep misses inside the 90 days of the decision line.
- **After a restore**: the swap is one transaction, so the sweep cannot meet a half-restored `file_objects`; both one-sided cases are tested on seeded rows, not with a real restore run.
- **`packages/server/test/isolation/world.ts`**: read for a weakened check; none found. I did not repeat `pnpm kpi:k1:selftest`; the builder's report has its result.
- **Duplicates**: cursor, quota, `removeObjects`, settings and sound extensions are reused. No copied file, no frozen contract file changed.

## Commands

- `pnpm test packages/server/test/voice packages/server/test/billing-stage packages/server-admin/test/export-delete`: 21 files, 397 passed, 1 skipped, with the new test. `packages/server/test/files/object-store.test.ts` passed in an earlier run.
- `pnpm kpi:k1 --gate`: exit 0 in 206 s, 0 leaks, 2528 cases. Run before the new test, which is outside the isolation folder.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each, after the last edit.
- Full `pnpm verify`: not run, as the brief says when no product code changed.

To try the tests I edited `packages/server/src/voice/recordings.ts` for a moment. My backup copy had failed, so I wrote the file back from the step's commit; `git diff` against that commit shows no difference in the product code. Only its modification time is newer.
