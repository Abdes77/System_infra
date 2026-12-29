STATUS: DONE

Verify: exit 0

Verdict: the block of the document holds, nothing leaks, and no attack passes a limit by more than the known overshoot. The lookup of values and the borders of the pieces had silent faults: two high, five medium, eight low. All fifteen are repaired. I ran the new tests against the old sources: 15 tests of `attack.test.ts` and both new cases failed there. They cover every finding but 14, a matter of time only, whose test passes on the old code too; the test of 13 failed there only just (2.1 s against a limit of 2 s). What stays open is what only a person can see: swapped columns, a price of another row, a total as a row.

Fable: not owed. The track changes no tenant isolation, sign-in or permissions; the reading only asks the tenant's own state by its id and refuses.

## Findings

Findings: 15 (0 critical, 2 high, 5 medium, 8 low), all repaired. The files are in `packages/server/src/intake/documents/`, the tests in `packages/server/test/intake/documents/attack.test.ts`.

1. high: a row at a border comes twice, without a notice, when the model cites an own line beside the lines of the piece before (60 dishes gave 74 rows). `answer.ts`, `checkPiece`. Repair: the row belongs to the piece with the last line a value stands in. Tests: `attack 2: a row of the piece before...`, `attack 2: a model that gives all it sees...`, case `inj-row-before`.
2. high: `1 Burger 1 234 kr` with the cells `1`, `Burger`, `234 kr` gave the price 234 without a notice; an invented cell `1 invented` also opened the way. `answer.ts`, `wholeAt` (now `groupsOutside`) and `valuesOf`. Repair: a kept value must stand on the rest of the number. Test: `attack 3: the rest of a number...`.
3. medium: unseen signs (zero-width space, word joiner, soft hyphen, direction marks) made a part whole: `234` of `1<zero width>234`, `5` of `-<mark>5`, `pet` of `car<soft hyphen>pet`. `answer.ts`, `judgeOpening`, `judgeClosing`. Repair: the nearest character that shows counts. Test: `attack 3: a sign that nobody sees...`.
4. medium: other spaces (figure, em, ideographic), separators (raised dot, full-width, other apostrophes) and hyphens or minus signs got round the number rules. Same place. Test: `attack 3: every space, separator and sign...`.
5. medium: the minus was lost: `£5.00` of `-£5.00`, `5,00` of `− 5,00`, `1.234,56` of `1.234,56-`; also `1` of `1½`. Same place. Test: `attack 3: a minus is not lost...`.
6. medium: an amount built from two lines: `Burger 1` and `250 g` gave `1 250`. `answer.ts`, `goesOn`. Test: `attack 3: an amount or number is not made of two lines`, case `inj-joined-lines`.
7. medium: a value or a name ran over from a heading far above, or over a line too long to show, into the next line shown. `request.ts`, `buildExtractRequest`; `answer.ts`, `follows`. Repair: `ShownLine.apart`. Tests: `attack 3: a heading from far above...`, `attack 3: lines beside one too long...`.
8. low: `anna@firma.se` was taken from `x.anna@firma.se` and from `anna@firma.se.example`. `answer.ts`, `cutsAddress`. Test: `attack 3: an address is taken whole`.
9. low: tag characters (letters only a machine sees) went to the model from text, HTML and Word files. `request.ts`, `sendable`. Test: `attack 1: letters that only a machine sees...`.
10. low: a row was lost in both pieces when an entry cited one line too many after it. Same repair and tests as 1.
11. low: a state with a negative or null `tokens`, `turnsUsed` or `rows` was read past its limit (NaN becomes null in JSON). `extract.ts`, `next`, `affordable`. Test: `attack 4: a state changed by hand...`.
12. low: a turn without its fields rejected with nobody waiting, and the run waited until its timer. `extract.ts`, `askOnce`. Test: `attack 5: no turn rejects with nobody waiting...`.
13. low: one row of 2,500 cells took 2 to 9 s of the process. `answer.ts`, `valuesOf`. Repair: at most 50 filled cells are looked up. Test: `attack 7: a row of 2,500 cells...`.
14. low: a number of 20,000 digits in brackets took square time (435 ms, now 6 ms). `answer.ts`, `WITH_DECIMALS`. Test: `attack 7: long rows of spaces...` (its limit is loose: it passes on the old code too, the times are from my own probe).
15. low: the second value of two columns with one name was dropped without a word. `answer.ts`, `checkPiece`. Test: `attack 8: a value lost because two columns have one name is noticed`.

Probed:
- 1: eleven spellings of the marks, ten line breaks, a name that closes `<tables>` or its JSON, a name taken in one piece and sent in the next: none leaves the block. `&lt;`, `\u003c` and the full-width brackets are sent as they are; they are text and no mark.
- 2: no byte of the system texts, tools or settings depends on the document. A heading of 300 characters and up to five header lines of 300 do go with every piece: an instruction with a megaphone, bounded, still inside the block. Names go with every piece too, at most 8,000 characters.
- 3: full-width and Arabic digits, circled numbers, ligatures, composed letters, Cyrillic look-alikes: refused as other characters. `12` of `12e5`, `12%`, `10` of `10²`, `50` of `1:50`, `1/50` and `1|250`, `250` of `1_250`, `kr 5` of `-kr 5`, `£5.00` of `(£5.00)` are still given. The name of a column that is not in the document is noticed wherever it enters (opening, piece, a name of unseen signs).
- 4: an answer that fails for ever, one that adds a table and 60 columns each turn, 200,001 lines of one character (400 turns, `limit`), one line of 200,000 (2 turns), odd numbers for `raiseBudget`, prototype names and huge ranges in `done` and `open`: turns, names and bytes of the state stay within the limits. An older state reads the same rows with the same ids, and the bundle has each once. A turn cut in mid-turn is counted at its worst.
- 5: six errors with a marker in every field, five odd turns, a late rejection: nothing logged, nothing kept. The usage rows and notices hold our own names and numbers. Notices here have no `detail`.
- 6: another tenant's features, limits and counters are not used; setting, feature, stage or route changed between runs sends nothing; a page not chosen is in no request, not even when the state names it; without a model the stand-in is not asked in production, development or test; all hooks are null by default.
- 7: 20,000 spaces, hyphens, digits, unseen signs; values of 5,000 characters over 20 lines of 5,000 (under 0.1 s each); 2,500 names; 20,000 rows in 50 tables (0.7 s).
- 8: a row left out stands in `unused`. Swapped columns, a price of the row below and a total as a row give no notice; only the places tell.

Tests corrected: none

Left for TIMPU2S08:
- concurrency: with `AI_FALLBACK_MODEL` a declined turn is asked twice, so a wave of four can pass the budget (known, in the head of `extract.ts`).
- concurrency: the worst cost of a turn uses our own estimate of its input. A text that splits into more tokens than estimated passes the budget by at most the difference of one wave of four turns.
- `kr 5` of `-kr 5` and `£5.00` of `(£5.00)` lose a possible minus: a hyphen before a word is mostly the sign of a list, and a surcharge in brackets is common.
- A line such as `1 Burger 1 234`, whose first `1` is a row number nobody asked for, loses its price with a notice.

For TIMPU:
- Nothing tells the person of swapped columns, a price of another row (both lines cited), a heading of another section as category, or a total as a row. The preview should show the place of each cell, and mark a row whose cells stand in lines of other rows.
- `unused` is made of cited lines, not of lines with a value: a model that cites 8 lines for each row hides what it left out, and lines of a dropped row count as used. The existing tests want it so.
- Rows of the model that join a found table stand after the exact ones and `placesOf` does not say which they are; `ExtractedRow.places` has `from`.
- concurrency: two runs with the same state both ask and pay. The caller must commit the state only when it is still the one it read, or the tokens and turns of one run are not in it. Rows of an older state have the same ids only while the pieces are halved the same way, so rows and `state.done` go in one commit.
- Feature, setting, stage and route are looked at once a run: keep a run short.
- Values and names are the document's characters, direction signs included: show each isolated (`<bdi>` or `dir="auto"`).

For TIMPU1: text, HTML and Word files keep unseen signs (`\p{Cf}`, tag characters too) in lines and in the cells of found tables, where the PDF reader takes them out (`pdf/letters.ts`, `SHAPELESS`). Cells of found tables do not pass our lookup.

For TIMPK: none

## Done when

- `pnpm verify`: `.tmp/timpu2s07-verify.log` ends `verify: ok in 1540.1 s` and `exit 0`; no file under packages, tools or apps is newer.
- `attack.test.ts`: 41 tests, all passed; attack 1 to 8 have 5, 4, 10, 7, 3, 4, 4 and 4.
- `pnpm test packages/server/test/intake packages/server/test/ai-eval`: run as this step's own checks and in the full verify: 348 tests of `test/intake` passed, the ai-eval files exit 0.
- `node tools/kpi/intake-extract.mjs --print --gate`: exit 0; KIMP33I 0 of 438, KIMP35 100 % (24 of 24 cases).
- typecheck, lint, check (`node tools/verify.mjs --only ...`): exit 0 each. The checks for changed test lines and for type-only imports of `@erp/intake-docs`: exit 0.

Deviations: none from the brief. `ShownLine` (types.ts) has a new optional field `apart`.
Skipped: none new; the live run of the evaluation stays item 12.TIMP-4 of docs/HUMAN_TODO.md.
Existing code: nothing searched; the step is about our own lookup and pieces.
