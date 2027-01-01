# TIMPU1S10 review

No reader gives a wrong place in the 60 documents. Two problems in the step's own work were found and repaired. The limit of 100 s for the package's tests is still nearly reached, and one of the last seven runs passed it (see 2).

## Found and repaired

1. **Medium: the expected places in `text` PDFs were hardly checked.** `places.test.ts` only asked that the sentence a box touches holds the value. A box over the whole sentence, or over another word of it, passed for 203 of the 462 expected places. Later steps compare a model with these places.
   - Now `off` in `second-reading.ts` estimates where the value stands in the sentence, from its share of the width of the text. All four sides of the box must be within 1.5 text heights of that. The farthest is 1.09, wrapped values included, so no expected result was wrong.
   - New test: `finds a box beside its value inside of a sentence`.
2. **High: the `tests` command failed on time.** On this machine the builder's version took 106.0, 108.9 and 112.9 s of the 100 s in three runs, taken in turn with mine. Two causes were repaired; no case was dropped:
   - Every reading process loaded the readers of all formats. `src/core.ts` now loads a reader with the first document of its kind, as it already did for pictures. This is a change of `src` that repairs no wrong place; what is read stays the same.
   - `exact.test.ts` read its first document alone before the others began. Now a run of the whole file begins all readings at once, four at a time. A test run by itself still reads only its own document.
   - After both: 96.3, 90.3, 87.1, 98.9, 94.3, 99.6 and **101.0 s (exit 1)**. **The gate can still fail on time when the machine is slow.**
3. **Low:** `exact.test.ts` now also checks that the `page` of a found table is the page of its first value.

`docs/DECISIONS.md` has two lines more.

## Left as it is

- **Test time for TIMPU1S11, S11B and S12.** They share the same 100 s, and their briefs allow up to 25, 35 and 3 s more. That does not fit: the plan needs a higher limit or fewer process starts. About 0.2 to 0.4 s of each of the 60 readings is the start of a process, which the brief asks for.
- Three letters set wide apart (`Oil`, 1.3 points between letters of 12) are read as `O i l`. That is the rule of TIMPU1S07 (four letters or more), and none of the 60 documents shows it.
- The second reading does not know turned text, `UserUnit`, hidden or reordered table rows, `gridBefore` in Word, lines that end in CR only, or an e-mail without a subject. In small documents made for this review it reported faults there; from the output, the reader's cells and lines looked right in each. None of the 60 documents has these. A later step that uses it on such documents must add them.

## Checked

- About 50 small documents (PDF, HTML, Word, e-mail, text) read with the package and looked up with the second reading. Every fault it gave is named above, or came from letters set apart or drawn twice, which pdf.js gives differently.
- A box made one text height too wide in `src/pdf/runs.ts` for a trial left 522 of 1912 places right and 19 tests failing; the trial is undone.
- KIMP31: 0 wrong cells in 12 found tables; 11 of 11 clean tables whole (100 %); 1912 of 1912 places lead to the value
- `guard`, `report`, and `node tools/verify.mjs --only typecheck`, `lint`, `check`: exit 0. `tests`: exit 0 in six of the last seven runs.
- `exact.test.ts` and `places.test.ts` run as a pair: 11.3 to 13.0 s of their 18 s.
- under-load: packages/intake-docs/test/exact.test.ts "clean-01 is read exactly": 20/20 passed, max 3537 ms, median 2989 ms
- No full `pnpm verify`: nothing outside `packages/intake-docs` and `docs/` changed. No frozen contract file changed, nothing was copied, no expected result changed.
