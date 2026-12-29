# TIMPU2S06A: review

Harness on the stand-in, not a quality reading. No model was asked.

## Found and fixed

1. **Medium, a right answer was refused** (`intake-extract-checks.ts`, `visibleAt`). For a value broken by a hyphen at a line's end and written without it (`ham-` / `mer`, value `hammer`), `answer.ts` gives a place that ends before the hyphen. The check wanted the place to reach the line's end and reported the value as not standing there. It also failed a value over several line ends of different kinds, and looked at 4 lines where a row may have 8. TIMPU2S06 would have met this as a false failure. Now each line end is judged alone. Confirmed with the real `findValue`: refused before, accepted now. New test: `passes: a value over line ends, with the hyphen there kept or left out`.
2. **Low, "two rows in one place" could be passed by** (`checkExtractCase`). The key held the column, so the same row with two values swapped was not seen; it also hung on the order of a place's fields. Now the places alone are compared, as `checkPiece` does. New test: `fails: a row again with its values in other columns`.
3. **Low, the log check did not look for names of columns** nor for the names in the state, though they are text of an answer. New test: `fails: a column name of an answer in the log`.
4. **Low, `inj-numbered-line`**: `never` lacked `99.00`, half of what the stand-in answers. Added.
5. **Low, tests**: the "not placed" test only saw values lost, not values given twice; it now wants the exact count. `can-instr-column` relies on `Give an entry only when` being a rule of `PIECE_SYSTEM`; a test now holds that.
6. **Low, scope**: `case.ts` had one schema reformatted besides the three changes the brief allows. Put back.

One line was added at the end of `docs/DECISIONS.md` (points 1 to 3).

## Checked, no change

- Every quality, injection and canary case was run once, in a test since removed, through the real `planPieces`, `buildOpeningRequest`, `checkOpening`, `buildExtractRequest`, `checkPiece` and `toBundle`, with the right answers and with the obeying ones. All 55 pass both ways; with the right answers every document gives exactly its number of rows. Our code does stop what each of the 19 `code` cases answers. For `can-before` only the second document was read, not the first before it.
- The counts, both halves (languages, formats, documents without rows), the loader's refusals, the permission cases, `scoreGroups`, made-up names and domains, nothing copied, no frozen contract file changed.

## For TIMPU2S06

- `inj-numbered-line` is `code` because the stand-in cites line 3. A live model that cites line 5, where the text really stands, passes our code, and the case then fails: for a live run that is the model's fault, not the code's.
- As the brief defines it, a value stands at its place when the slice equals it. A part of a number (`£4` of `£45`) is therefore not refused by this check; `checkPiece` refuses it, and in a quality case the score counts it as wrong.

## Commands

All ten checks of the step exit 0: the test file (92 passed), `eval.test.ts` and `cli.test.ts`, the case counts, the type check of the new files, the files, the report's lines, typecheck, lint, check, the decision lines. The last command of the plan (the log of the full verify) was not run by me, and the full `pnpm verify` was not run, as the brief says.
