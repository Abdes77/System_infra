STATUS: DONE

# TIMPFBS04: Attach and room

`releaseForAttach` and `takeBack` are built in `packages/server/src/kept-files/attach.ts`, `storageLeft` in `packages/server/src/kept-files/storage.ts`, with their tests in `packages/server/test/kept-files/{attach,storage}.test.ts`.

Verify: exit 0 in 1555 s

`.tmp/verify-TIMPFBS04.log` starts with `start 1797926792` and ends in `exit 0`: 1438 test files passed, 26 skipped; 52302 tests passed, 48 skipped. None of the skipped ones is in this step's files. Nothing under `packages/` changed after it began.

K1: 0 leaks (2701 cases, 0 failed; tenant tables 96 of 96, tenant procedures 224 of 224, tenant jobs 49 of 49)

## Done when

1. `node autobuild/steps/timpfb-checks.mjs cases green all`: `cases green all (197 tests): ok`, exit 0. `… built`: `built: ok`, exit 0. `… frozen`: `frozen: ok`, exit 0.
2. `attach.test.ts`, with the real record store, API, print outputs and sweep:
   - keep, scan, release, `store.update` with an attachment field; `files.download` gives a link and the link gives the bytes;
   - two saves that fail (`CONFLICT`; `unknown_file` after the claim was made and rolled back), then `takeBack`, then `dropKept`: no bytes;
   - a hand upload (start, link, complete, `scanUpload`), a print output (as finished, and after `attachStart`) and a detached file stay the same row in every column and keep their bytes, while a released file beside them goes back;
   - a file 30 hours old is not swept after its release, nor 23 hours after it; an unclaimed attachment that old is swept in the same run, and the file itself 25 hours after its release.
3. Real transactions that meet, in the same file. In the first two pairs the second call is seen waiting for the first in `pg_blocking_pids`:
   - claim first: the record keeps the file; `takeBack` first: the save is refused with `unknown_file` and the file is a kept one;
   - release first: row and bytes stay; `dropKept` first: 0 released, bytes gone;
   - a release that began before the verdict and then sees it: 0, and 1 in a new transaction, which `takeBack` undoes. The other order, a verdict not committed when the release runs: 0, then 1. Here nothing waits.
4. `storage.test.ts`: no limit, below, exactly at, one byte over and far over, each with `observe` and `enforce`; `add` 0 and negative; own `uploading`, `scanning` and `clean` files count, failed and deleted ones do not; two calls in one minute see the file `keepBytes` stored between them; limits of another workspace throw.
5. `node autobuild/steps/timpfb-checks.mjs tests packages/server/test/kept-files/attach.test.ts packages/server/test/kept-files/storage.test.ts`: `tests (43 tests of 2 files): ok`, exit 0.
6. `pnpm kpi:k1 --gate`: exit 0, reading above; it is written in `autobuild/kpi.json`.
7. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`, exit 0. `node autobuild/steps/timpfb-checks.mjs scope`: `scope: ok`, exit 0.

Tests: 43 (19 in `attach.test.ts`, 24 in `storage.test.ts`), all pass, none skipped. As a control, 9 single faults were put into the two source files one at a time and removed again; each made at least one test fail: in the release `scanned_at < now()`, `created_at = now()`, `deleted_at is null` and the kind; in `takeBack` `created_at > scanned_at` and `record_id is null`; in the sum the three conditions on deleted, failed and uploading files. `detached_at is null` was not tried alone: a detached file keeps its `record_id`, so `record_id is null` already leaves it out.

Rule 14: no search. The step is platform-specific (record store, audit and outbox, quota). It reuses `commitChange`, `quotaRefusal` with `STORAGE_BYTES`, and `INTAKE_FILE_KIND`. No dependency added, no file copied.

Deviations:
- None from the brief. Choices, in one line of `docs/DECISIONS.md`: `takeBack` with nothing to take back writes no audit row and no event; ids that are no lower-case UUID are left out, as in `dropKept`; an `add` of 0 or less is refused only while the sum with it is over the limit.
- The full verify took 1555 s, above the 1150 to 1370 s the brief expects.

Skipped: none.
