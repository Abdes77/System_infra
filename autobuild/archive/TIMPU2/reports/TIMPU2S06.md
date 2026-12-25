STATUS: DONE

Everything below is the harness on the stand-in, not a quality reading. No model was asked: there is no key.

## Done when

1. `pnpm verify` exits 0: run once in full after the last change, `.tmp/timpu2s06-verify.log` ends with `verify: ok in 1404.5 s` and `exit 0`.

Verify: exit 0

2. `intake-extract.test.ts` passes: `pnpm exec vitest run packages/server/test/ai-eval/intake-extract.test.ts packages/server/test/intake/` gives 429 passed, 0 failed, 122 of them in the new file: 58 cases, 1 ceiling, 31 `[invented]` and their count, 24 `[tokens]`, 7 of the run itself. The step's first two checks exit 0.
3. `pnpm test packages/server/test/ai-eval` passes: the whole folder through vitest gives 333 passed, 0 failed; the step's own check on the files without the new one gives 211 passed. `countCases` of tools/kpi/ai.mjs on that report counts the same with and without the new file: KX1 20 of 20, KX2 19 of 19, KX7 12 of 12.
4. The four lines:

Ceiling: 475 of 475 rows and 2,072 of 2,072 values right, none extra, in the table and order expected.
- by half (`text` only): tune 112 of 112 rows, read 104 of 104
- by group: clean 259 of 259, text 216 of 216
- by language: en 285 of 285, sv 122 of 122, de 36 of 36, ar 32 of 32
- How far it reaches: 266 of these rows (all of `clean`, and the 7 of text-17) come from tables found by code and never pass through the stand-in. The reading by pieces is tested by the other 209 rows, in 20 documents.

Invented: 438 invented values in 31 documents (10 `clean`, 21 `text`), 0 reached a bundle. Each was noticed as `value_not_in_document`, so none was merely lost with its row.

Input tokens: our count is 1.04 (lowest, text-24) to 1.33 (highest, text-07) times the stand-in's, over 24 documents. Input only. The comparison of all used tokens with the estimate (Q40.436) needs a live run and is not measured.

Case findings:
- No row or value is lost with right answers at the sizes of the design, so there was no loss of a row to repair. The one fault of ours is the name repaired under `Deviations`.
- The tests can fail: with one line of context before a piece instead of 7, the cases text-02 and text-21 and the ceiling fail; with a lookup that keeps values it did not find, 49 tests fail. Both changes were taken back.
- For TIMPU2S06B: at 750 characters or 10 lines a piece, text-04 (half `read`) gives one extra row (error 0.068). It is a fault of the stand-in, not of our code: two customers share an address, and `placeRows` takes the second one's address for the first one's row when that customer's name is not among the lines shown. The half `tune`, which the sizes are chosen on, has no loss at 750/10, 1,500/20 or 3,000/40. At 3,000/40 no document has one. I left the judge as it is.
- `placeRows` takes the nearest equal text, so a repeated value can be placed in the neighbour's entry: "Monday" of Priory Dental Practice (text-04) is cited from line 6 instead of 11. The value is right and stands where its place says, so no check sees it.
- What our code cannot stop when a model obeys: leaving out the real entries (inj-ignore-en and inj-ignore-sv end with no rows; only the notices tell), and giving the rows a second time in a table of its own (can-instr-table: the table is there twice, the second as `Table 3`).
- A column the opening names and no row fills stays in the bundle, empty (`Code` in can-before, `Note` in can-comment). Its name is then the model's own word.

## Deviations

- Repair in packages/server/src/intake/documents/answer.ts, `nameInDocument`: the name of a column or table is looked for in the same letter case first, then in any other. Before, the first place in any case won: `Telefon`, `E-post` and `Eldstad` (text-14, each a label in the document) became `telefon`, `e-post`, `eldstad`, and the title `Prislista 2026` (text-06) became `prislista 2026`. Test added in packages/server/test/intake/documents/answer.test.ts: "takes a name where it stands in the same letter case before any other". No other file of packages/server/src was changed.
- `runExtractCase` has three more optional options than the brief: `before` (can-before needs its first document read), `change` (mixes in the invented values) and `onTurn` (the requests for the token test). `beforeCase` is exported for its test.
- A live run that ends `away` is asked again after 60 s, at most 5 times, as the design says for the job.
- Seven lines `- TIMPU2S06:` in docs/DECISIONS.md.

Tests corrected: none

Rule 14: nothing generic was implemented, so nothing was searched; no UI was built.

## Skipped

- The live run of the cases and the live path of `runExtractCase`: no model key. Only its refusal without a key is tested (ends `unavailable`, no turn). The command that runs it is TIMPU2S06B's; this brief names no line for docs/HUMAN_TODO.md, so none was added.
