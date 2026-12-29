STATUS: DONE

# TIMPFBS06: Cuts

`packages/server/test/kept-files/cuts.test.ts` (new, 21 tests) cuts every step of the five functions. No cut broke Q40.556, so `keep.ts` and `attach.ts` are unchanged.

Verify: exit 0 in 1634 s

`.tmp/verify-TIMPFBS06.log` starts with `start 1797931014` and ends in `exit 0`: 1439 test files passed, 26 skipped; 52323 tests passed, 48 skipped. None of the skipped ones is in this step's file. Nothing under `packages/` changed after it began.

Cuts: keepBytes 39 (8 + 7 + 7 + 2 + 6 + 9), scanKept 69 (9 + 11 + 14 + 5 + 10 + 12 + 8), dropKept 27 (21 + 6), releaseForAttach 24 (3 + 2 + 13 + 6), takeBack 3

These are the points the counting run found, summed over the scenes of each function (162 in all). The test prints the list of each scene. Every point is cut in two ways, `stopped` (the process ends) and `thrown` (the call throws and the function goes on), and each cut is made twice: once to drop from it, once to repeat the call.

## Done when

1. `cuts.test.ts` cuts every counted point and proves (a) to (e) for each. 20 scenes:
   - `keepBytes`: a new file; again after a first call stopped before its bytes, after its bytes, or finished; held between steps 3 and 4 while the file is scanned, released and claimed; held before its bytes while the file is dropped.
   - `scanKept`: clean; clean in a store that knows no hash; infected; infected again after a stop behind the verdict; stored bytes that differ; given up after 24 hours while the scanner has no answer, and while the file is still `uploading`.
   - `dropKept`: ten files of every status, one of them released; again after a drop that removed nothing.
   - `releaseForAttach`: a change of two files; a change that then fails; a save that fails after it, then `takeBack` and `dropKept`; a save that takes the file.
   - `takeBack`: two released files beside one a record holds.
   - The 21st test is the uncut held call: `ok`, and the record has its bytes. Release and claim are the real functions, the claim through `store.update`.
2. Swapping steps 1 and 3 of `keepBytes`: tried, 8 tests failed (first message: `(a) an object without a row`), put back. Six other single faults were tried the same way; each made tests fail:

   | Fault | Tests failed |
   | --- | --- |
   | steps 3 and 4 of `keepBytes` swapped | 8 |
   | `deleted_at` set before the bytes are removed in `scanKept` | 5 |
   | a repeated `scanKept` does not finish a removal | 5 |
   | `dropKept` ignores files dropped before | 4 |
   | `dropKept` leaves the status `uploading` | 7 |
   | `takeBack` leaves the kind | 5 |

   Both source files were compared with their copies afterwards (`cmp`: equal; `git status` shows no change in `src`).
3. `node autobuild/steps/timpfb-checks.mjs tests …/cuts.test.ts …/keep.test.ts …/attach.test.ts`: `tests (114 tests of 3 files): ok`, exit 0.
4. `… cases green all`: `cases green all (197 tests): ok`, exit 0. `… frozen`: `frozen: ok`, exit 0.
5. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`, exit 0. `… scope`: `scope: ok`, exit 0.
6. The lines `Cuts:`, `Rule 14:` and `Verify: exit 0` are in this report.

Rule 14: no search. The step is platform-specific test code. It uses vitest's mocks, Node's `AsyncLocalStorage` and the existing test helpers. No dependency added, no file copied.

Limits of the proof:
- When the same call is repeated, `taken` is accepted in the two held `keepBytes` scenes only, and only when it changes nothing. In the scene where the file is dropped meanwhile, a cut between the late write and its removal leaves bytes under a deleted row. The repeated `keepBytes` answers `taken` and leaves them; the next `dropKept` removes them.
- A repeated release answers 0 instead of 2 when the first one was committed; the files end the same.
- The store is the local stand-in, and one call of it is one step. A cut within a single write or removal is not tried.
- Database reads are not cut: they change nothing, so the state is that of the step before.

Deviations:
- The scanner is wrapped as well as the store and `commitChange`: check (b) needs to know which bytes were scanned, and its answer is a step.
- Besides "before" and "after" a change is cut "inside": its effect ran, then it rolls back.
- The full verify took 1634 s, above the 1150 to 1370 s the brief expects. The new file takes about 64 s of test time.
- One line added to `docs/DECISIONS.md` on these choices.

Skipped: none.
