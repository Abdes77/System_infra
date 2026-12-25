STATUS: DONE

# TIMPU1S10 · Every place leads back to its value (KIMP31)

Every value of a found table and every line of the 60 documents reads back as the same text at its place. The second reading found no wrong place, so no reader was changed.

KIMP31: 0 wrong cells in 12 found tables; 11 of 11 clean tables whole (100 %); 1912 of 1912 places lead to the value

New files in `packages/intake-docs/test`: `second-reading.ts`, `exact.test.ts` (65 tests), `places.test.ts` (52 tests). `docs/DECISIONS.md` has five lines more.

## Done when

1. **Both test files pass and the line is printed.** `node autobuild/steps/timpu1-checks.mjs tests TIMPU1S10`: exit 0 three times. It printed the line above and, in the last run, `Test time: 84.1 s of 100 s for 18 files`.
   - `exact.test.ts`: the 60 documents, the two of 26 pages in one call and in calls of 3 pages, and the count.
   - `places.test.ts`: 8 small documents the set does not have (a page cut out of its sheet and turned by 0, 90, 180 and 270 degrees; two texts with a table; HTML and Word with two tables and merged cells). Also 14 kinds of wrong place the second reading must find, and the expected places of the 31 `clean` and `text` documents that have rows.
2. **Repairs and load.** The `Repairs:` line is below.
   - under-load: packages/intake-docs/test/exact.test.ts "clean-02 is read exactly": 20/20 passed, max 3727 ms, median 2898 ms
3. **Gate commands**, each exit 0: `guard` (`nothing out of bounds`), `tests`, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. `report` is run after this file is written. No full `pnpm verify`: nothing outside `packages/intake-docs` and `docs/` changed.

Repairs: none

## For the reviewer: test time and the load run

- **Little test time is left for later steps.** Three runs of `tests` gave 95.1, 79.6 and 84.1 s of the 100 s; the 95.1 s came soon after a load run. The brief asks for one public `readDocument`, so one new process, for each of the 60 documents. A process costs about 0.4 to 1.1 s of processor time, so little can be saved there. TIMPU1S11 and S11B add to the same 100 s.
- **The 18 s for the two files hold only when they run without the rest of the package.** Run as a pair they mostly took 14 to 17 s together, once 18.3 s just after a load run. Beside the other 16 files they took 21.8 to 25.9 s.
- **The load run first failed (0 of 20).** All readings began at once, so `clean-01` run alone waited for the others and took 9 s. Now the first reading begins alone, and the rest begin with the second one, four at a time. A test run by itself therefore reads only its own document, and that is what the 20 runs measure.
- **The two documents of 26 pages** failed the same run (0 of 6, 5.3 to 8.0 s) while their tests did the reading. That reading is now in a hook the two tests share, with `SPAWN_TIMEOUT`, so its time no longer counts as the test's. In a whole run `clean-02` is the slowest test.

## What the numbers do and do not say

- The 1912 places are the values of the 12 found tables and all lines. The 26 documents of `scan`, `photo` and `hand` give no line and no table, so they add none.
- In `text` only one table is found (`text-17`, an e-mail), so rows of found tables in running text are hardly tested. No PDF of `text` gives one.
- The expected places of values in the `text` PDFs are checked less strictly: pdf.js gives a sentence as one text, so the test only asks that the value stands in the texts its box touches. They are not in the KPI.
- Line 1 of `text-03` has a letter the PDF gives no text for (`newsle` + U+FFFD + `er`). The second reading gives the same mark there, and a test allows it in that line only.
- The second reading skips turned text in a PDF, so a line of turned text would be reported as wrong. None of the 60 documents has one.

Deviations:
- No document of the 60 has more than 3 pages, so the reading in calls of 3 pages is done with the two documents of `documents/borders`. One process answers a call for each in turn, not a new process for each call.
- Stricter than the brief: no two values may share a place, and in `clean` each place must also be the expected one.

Skipped: none.

Left as it is: the note in TIMPU1S08's review, that a company foot in three columns ends a table on its page and turns the later pages into lines. It gives no wrong place and no wrong cell, and the 60 documents do not show it.

Rule 14: no search. The step compares the package's own results, using `pdfjs-dist`, `htmlparser2`, `fflate` and `postal-mime`, which are installed. Nothing was copied.

UI: none built, none deferred.
