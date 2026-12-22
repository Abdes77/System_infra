STATUS: BLOCKED

# TIMPFBS03: Keep, scan, drop

`keepBytes`, `scanKept` and `dropKept` are built and their tests pass. One "Done when" item cannot hold: `timpfb-checks.mjs scope` exits 1, because the check itself is wrong and I may not edit it.

## What blocks
`node autobuild/steps/timpfb-checks.mjs scope` prints one problem and exits 1:
`packages/server/test/kept-files/keep.test.ts: not a file of this track`

- Cause: line 126 of `autobuild/steps/timpfb-checks.mjs` is `/^packages\/server\/test\/kept-files\/[a-z-]+\.ts$/`. `[a-z-]+` has no dot, so it matches `support.ts` but no `*.test.ts`.
- The brief names `keep.test.ts` under "Owns" and in the `tests` command, so the file cannot be renamed. No `*.test.ts` in that folder can pass, so TIMPFBS04, 05 and 06 meet the same problem.
- Correction, for the planning agent or the orchestrator: `/^packages\/server\/test\/kept-files\/[a-z-]+(?:\.test)?\.ts$/`.
- Trial: a copy of the script outside the repository, with only this pattern (and its root path) changed, prints `scope: ok`, exit 0. That is not the gate's own result. The script in the repository is unchanged.

With that line corrected, nothing else in this step is open.

## Done when
- `cases green 59 61a 75 76 77b`: `(197 tests): ok`, exit 0. `frozen`: `frozen: ok`, exit 0. The 161 tests still red in that file are 60, 61b, 77a (TIMPFBS04) and 62, 63, 78, 79, 80 (TIMPFBS05), as the brief says.
- Held between steps 3 and 4: `keep.test.ts`, "keepBytes held around its write while the file goes on". Stored, scanned clean, released, released and claimed: `ok`, bytes there. Infected, failed, dropped: `taken`, no bytes. Each also runs with the call held just before its write, so its bytes arrive last.
- Two calls with different bytes (same size, so only the hash differs): the second before the first's insert, before that insert commits (it waits on the lock), after it, before and after the write, after step 4, after a clean verdict. One wins, the other is `taken` with 0 writes, and the stored hash is the row's. A test reads `src/kept-files` and finds no update that sets `size` or `sha256`.
- `scanKept`: a deleted clean row, a verdict that changes no row after a drop and after another scan's verdict, 24 hours with a `pending` and with a throwing scanner, 0 open transactions when the scanner is asked (with a control).
- The rest: the same call twice and two at once, the character cut at 4,096, every status in step 2, files released before, between and during the statements of `dropKept`, 50 dropped `uploading` files and `files.uploadStart` (control: `too_many` before the drop).
- `tests packages/server/test/kept-files/keep.test.ts`: `(74 tests of 1 files): ok`, exit 0.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: `verify: ok`, exit 0 each.
- `scope`: exit 1, see above. **Not met.**
- The lines `Rule 14:` and `Tests:` follow.

Rule 14: no search and no copied file; the step is platform-specific code. Reused: `detectType`, `nameFitsType`, `cleanFileName`, `ATTACHMENT_TYPES`, `objectStore`, `scanFile`, `SCAN_GIVE_UP_SECONDS`, `commitChange`, and the test helpers of `test/files/`. `removeObjects` of `file-jobs.ts` is not exported and that file is closed to this step, so `dropKept` has its own short loop (8 at a time).

Tests: 74 in `packages/server/test/kept-files/keep.test.ts`, about 15 s, none skipped, three further runs in a row green. 20 single faults were planted in `keep.ts`, one at a time. 17 were caught at once; the tests were extended for the other 3, which were then caught. The faults are removed again.

Event topics: own ones, `files.kept.started`, `.stored`, `.scanned`, `.removed`, `.dropped` (audit actions `file.keep.*`). No handler acts on the topics of `file-jobs.ts` today, but `docs/design/part-07.md` plans a notice on `files.scanned`, which must not fire for a file a job keeps.

Deviations:
- An id that is no lower-case UUID throws in `keepBytes`, is `failed` in `scanKept` and is left out in `dropKept`. A call without a person throws in all three.
- A store that fails while the bytes are compared is treated as a scanner that throws: its error within 24 hours, `failed` after them.
- An `uploading` row marked `failed` after 24 hours also gets `scanned_at`, as the sweep does for timed-out scans.
- One line added to `docs/DECISIONS.md` for the topics, the ids and the store error.
- The full verify was not run, as the brief says.

Skipped: none.
