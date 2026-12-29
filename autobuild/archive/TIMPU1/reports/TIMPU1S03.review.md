No changes needed.

What was checked:

- `scoreExtraction` read against design section 9 and the brief: pairing of rows and columns, missing, wrong, invented, the error, no expected value. A throwaway script (not kept) ran 50,000 made-up cases: every given value is counted exactly once (`right + wrong + invented`), `right + missing` never passes the expected values, and tables scored against themselves give error 0. No case failed.
- The arithmetic of the 19 cases of `score.test.ts`, and that they cover the list of the brief.
- The new tests of `documents.test.ts`: they look at the bytes of the files; none was weakened. `shapes.test.ts` gained only the new name.
- All 27 new pictures, from the committed files, with every box drawn and not only three: each box holds its value and every value can be read. `scan-05` page 2 was turned upright first; `photo-07` is set upright by its turn mark.
- The matrix, the turn mark, the PDF around the JPEGs and the invisible layer, by reading.
- `THIRD_PARTY.md` has the rows of the font and of its licence file. The font was not compared with npm again.
- Commands, all exit 0: `make-documents.mjs --check` (62 documents as committed, 31 s); `timpu1-checks.mjs` `guard`, `docs`, `tests` (0.6 s of 100 s) and `report`; `tools/verify.mjs --only` `typecheck`, `lint`, `check`. All files with `borders/`: 5,854,899 bytes.
- No full `pnpm verify`: this review changed no file but this one.

Known limits, left as they are:

- Low: "present in the document" is a plain search, as the brief orders, so a short invented value such as `5` can count as wrong. It is in `docs/DECISIONS.md`; the tracks that report KIMP34 must read the invented count with this in mind.
- Low: when the bytes of a picture differ, `--check` allows a mean difference of 2 of 255 over the whole page. By reading, one changed word could stay under that. The expected results are still compared exactly, and one run of the script writes both files.
- Low: the handwriting font's capital R looks like a C or a P (`Ringlista`, `Radio`, `Rabarber`). The words can be read from the rest, and `hand` has no target.
