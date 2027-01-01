STATUS: DONE

# TIMPFBS03: Keep, scan, drop

`keepBytes`, `scanKept` and `dropKept` are built in `packages/server/src/kept-files/keep.ts`, with their tests in `packages/server/test/kept-files/keep.test.ts`.

This is the second start. I applied `autobuild/failed/TIMPFBS03.patch`, read code and tests against the brief and design 4.2, and found nothing to repair: the working tree equals the patch (`git apply --check -R` accepts it). The first builder was stopped only by the pattern in `timpfb-checks.mjs scope`, since corrected by the orchestrator. Every command below was run again in this start.

## Done when
- `node autobuild/steps/timpfb-checks.mjs cases green 59 61a 75 76 77b`: `cases green 59 61a 75 76 77b (197 tests): ok`, exit 0. `… frozen`: `frozen: ok`, exit 0. In the whole isolation file 161 tests are still red, only in the cases the brief names: 60, 61b, 77a (TIMPFBS04) and 62, 63, 78, 79, 80 (TIMPFBS05).
- A call held between steps 3 and 4 (describe "keepBytes held around its write while the file goes on"): scanned clean, released, released and claimed give `ok` with the bytes there; judged infected, judged failed, dropped give `taken` without bytes. Each also runs with the call held just before its write, so its bytes arrive last.
- Two calls with one id and different bytes of the same size: the second before the first's insert, before that insert commits (it waits on the lock), after it, before and after the write, after step 4, after a clean verdict. One wins, the other is `taken` with 0 store writes, and the stored hash is the row's. One test reads `src/kept-files` and finds no update that sets `size` or `sha256`.
- `scanKept`: a deleted clean row (`failed`); a verdict that changes no row after a drop and after another scan's verdict; 24 hours with a `pending` and with a throwing scanner; 0 open transactions when the scanner is asked, with a control that the counter works.
- The rest: the same call twice and two at once; the character cut at byte 4,096; every status in step 2; files released before, between and during the statements of `dropKept` (bytes stay); 50 dropped `uploading` files and then `files.uploadStart` (control: `too_many` before the drop).
- `node autobuild/steps/timpfb-checks.mjs tests packages/server/test/kept-files/keep.test.ts`: `tests (74 tests of 1 files): ok`, exit 0.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: `verify: ok`, exit 0 each. Typecheck answered from its cache, for unchanged inputs. `biome check` on the two kept-files folders reports nothing.
- `node autobuild/steps/timpfb-checks.mjs scope`: `scope: ok`, exit 0.
- The lines `Rule 14:` and `Tests:` follow.

Rule 14: no search and no copied file; the step is platform-specific code. Reused: `detectType`, `nameFitsType`, `cleanFileName`, `ATTACHMENT_TYPES`, `objectStore`, `scanFile`, `SCAN_GIVE_UP_SECONDS`, `commitChange`, and the test helpers of `test/files/`. `removeObjects` of `file-jobs.ts` is not exported and that file is closed to this step, so `dropKept` has its own short loop (8 at a time).

Tests: 74 in `keep.test.ts`, none skipped. In this start I planted 12 single faults in `keep.ts`, one at a time (among them: hash not compared, `deleted_at` or status not asked in an update, late bytes left behind, a released file `taken`, stored bytes not compared, a drop that removes ids it only read). The tests caught all 12; the file was restored afterwards.

Event topics: own ones, `files.kept.started`, `.stored`, `.scanned`, `.removed`, `.dropped` (audit actions `file.keep.*`). No handler acts on the topics of `file-jobs.ts` today, but `docs/design/part-07.md` plans a notice on `files.scanned`, which must not fire for a file a job keeps.

Deviations:
- An id that is no lower-case UUID throws in `keepBytes`, is `failed` in `scanKept` and is left out in `dropKept`. A call without a person throws in all three.
- A store that fails while the bytes are compared is treated as a scanner that throws: its error within 24 hours, `failed` after them. Without a configured store, a call that needs one throws (a `scanKept` answered from the row alone does not).
- An `uploading` row marked `failed` after 24 hours also gets `scanned_at`.
- The line in `docs/DECISIONS.md` for the topics, the ids and the store error was already committed; none was added in this start.
- The full verify was not run, as the brief says.

Skipped: none.
