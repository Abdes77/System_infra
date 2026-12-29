# Review of TIMPU2S07

Six problems found with attacks that are not in the step's report, all repaired: 0 critical, 0 high, 4 medium, 2 low. The sources are in `packages/server/src/intake/documents/`. Each repair has a test in `packages/server/test/intake/documents/attack.test.ts`, under "attacks of the second pair of eyes". All six tests fail on the sources of the step and pass now.

1. medium: finding 3 was repaired for `\p{Cf}` only. A variation selector, a Hangul filler, the grapheme joiner or a stroke through a digit still made a part whole: `250` of `1<U+FE00>250`, `5.00` of `-<U+3164>5.00`. The same signs at the ends of the model's value hid the digit beside it. `answer.ts`: all default ignorable signs are passed over, the edge of a match is the first character that shows, and beside a digit the marks on the character before it are passed over. Test: `attack 3: selectors, fillers and strokes...`.
2. medium: a value ran over the rows of a found table: `Anna` before it and `Berg` after it gave `Anna Berg`. In the opening a name ran from the end of one page to the start of another (page 1 `Price`, page 5 `List`) and counted as a name of the document. `request.ts`, `markApart`: `apart` whenever the next line shown has not the next number or stands on another page, in both requests. Test: `attack 3: nothing runs over the rows of a found table...`.
3. medium: an entry given again with a value less was a further row, without a notice (`Coffee 3.00`, then `Coffee`, then `3.00`). `answer.ts`, `withoutParts`: a row that holds only a part of another row of its table, at the same places, is dropped and counts as `row_shape`. Test: `attack 2: an entry asked for again...`.
4. medium: finding 9 kept tag characters from the model but not from the row: `Blue<hidden letters>Mug` was stored with the hidden letters, for the next machine that reads the record. `answer.ts`, `stored`: cells and names are kept without them. Test: `attack 1: letters that only a machine sees stand in no cell...`.
5. low: the minus was lost before a currency sign and a space: `5.00` of `-£ 5.00`. `answer.ts`, `judgeOpening`. Test: `attack 3: a minus before a currency sign...`.
6. low: the low quote, the dot leader, the small comma and point, two more apostrophes and an empty braille cell got round the number rules (`250` of `1‚250`). `answer.ts`, `SEPARATOR`, `BLANK`. Test: `attack 3: signs that look like a comma...`.

Four lines were added to `docs/DECISIONS.md`. No frozen contract file changed, in the step or here. No file was copied, so `THIRD_PARTY.md` needs no row.

Tests corrected: none. Nothing was removed from or changed in an existing test.

## Left open

- The same entry given in two tables of one answer stays in both, without a notice; a document can mean that. A part of an entry given by one piece and the whole of it by the next are two rows too, because a piece does not know the rows of another. For TIMPU: the preview can mark rows whose cells stand at the same places.
- When a dropped row was the only one to fill a new column, the column stays in the state, empty.
- `5` of `5 ½`, `250` of `1′250` (prime), and the last digit of a number that is struck through, are still given. So is `5.00` of `- £5.00`, where the hyphen is mostly the sign of a list.
- For TIMPU1: only the plain text reader gives the rows of a found table line numbers. In HTML, Word and PDF files the lines before and after a found table have consecutive numbers, so problem 2 cannot be seen there from the lines and a value can still run over the table.

## Checked

- Read: all of `answer.ts`, `extract.ts`, `request.ts`, `pieces.ts`, `names.ts`, `bundle.ts` and `types.ts`, and the step's diff, tests and report. Not read: `estimate.ts` and `adapters/model.ts`.
- By reading, nothing to repair: the state changed by hand, the count of paid turns, the late rejection, the order of refusals before a send, prototype names in rows and bundle.
- `Fable: not owed` holds: the step changes no tenant isolation, sign-in or permissions.

## Commands run after the last change

- `pnpm test packages/server/test/intake packages/server/test/ai-eval`: exit 0, 700 tests passed in 20 files.
- This step's checks from the plan, all exit 0. Among them: 354 tests of `test/intake`, 47 of them in `attack.test.ts`; `node tools/kpi/intake-extract.mjs --print --gate` with KIMP33I 0 of 438 and KIMP35 24 of 24; typecheck, lint and check.
- To see the new tests fail, the old `answer.ts` and `request.ts` were put in place for one run and then replaced by the reviewed files.
- The full `pnpm verify` was not run, as the brief tells the reviewer. The builder's `Verify: exit 0` is from before these changes; the next builder's run covers them.
