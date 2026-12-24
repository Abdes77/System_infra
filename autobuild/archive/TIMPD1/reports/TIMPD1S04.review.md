No changes needed.

# TIMPD1S04 · Review

No file was changed. No frozen contract file was changed by the step, and no file was copied from elsewhere.

## What was checked

- **`gate.ts` against C4, D13 and corrections 1 and 4.** Read line by line: numbers, "more than" against "at least", per object and for the run, the order of the reasons, frozen at both levels. The comments the brief asks for are there.
- **`compare.ts` against C4, 5.4 and correction 3.** Order of the groups, signed `unexplained`, exact sums, one pass without keeping a row, both `RangeError` cases. `notHere` does not tell deleted and unreadable apart, and its comment says why.
- **Whether the tests can fail.** 26 wrong rules were tried one at a time on a copy (edges of the numbers and shares, a missing sum or object rule, the wrong count as the whole of a share, group order, cut `unexplained`, sums compared as numbers, unsorted output, rows read into a list). `gate.test.ts` and `compare.test.ts` caught all 26.
- **The speed test.** Input is made before the clock; the target is 2,000 ms as the brief says; the counts of answers are compared with counts written from the table; the 14 lines and 5 fields share no divisor, so every field meets every line.
- **The change that brought the speed test under its limit.** The first version kept 500,000 answers and read 2,024 ms; now each answer is counted and let go. This loosens nothing the brief fixes: the same functions run on the same rows and every answer is still counted. It is stated in the report and in `docs/DECISIONS.md`.
- **`ALONE_FILES`.** One entry at the end of the list, called for by the brief (1,422 ms in the full run, above 1,000 ms).
- **Scope.** Beside the build's own files, only the paths under "Owns" changed.

## Commands run

- Checks 0 to 7 of the step in the plan: exit 0 (521 tests without a database, none skipped; 121 in the three files of the step).
- `pnpm typecheck`, `pnpm lint`, `pnpm check` side by side: exit 0 each. Typecheck was answered from the turbo cache (37 of 37), so it did not compile again here; the separate type check of the test folder did run `tsc`.
- `pnpm test tools/test/vitest-projects.test.ts`: 55 passed.
- Speed test alone, four runs: best of three 1,494, 1,308, 1,412 and 1,248 ms of CPU time.
- The full verify was not run again, as contract C1 says when no file under `intake/decide` changed. The builder's copy has exit 0 and is newer than every file of the track.

## Left for others, not faults of this step

- **Design and contract differ on `many_questions`.** The last paragraph but one of D13 lists it among the reasons "asked by the job, not by `judgeRun`". Contract C4, `types.ts` and the cases of S01b give it to `judgeRun`, and correction 4 of `autobuild/SPEC.md` does not name it. The step rightly follows the contract. The chain session should correct the sentence in D13, so that TIMPD does not ask it a second time.
- **The speed margin is modest.** Single runs read 1.2 to 2.2 s, usually slowest first; only the best of three counts. A clearly slower CI machine could turn the test red without any change to the code.
- The comment in `vitest.config.ts` and the line in `docs/DECISIONS.md` give 1,448 to 1,727 ms alone; the step's report, with later readings, gives 1,133 to 1,727 ms. Both are above the 1,000 ms that decides the entry, so it was left.
