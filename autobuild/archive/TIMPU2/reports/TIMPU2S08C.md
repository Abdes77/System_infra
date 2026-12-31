STATUS: DONE

# TIMPU2S08C: A line perhaps hidden is not sent to the model

Verify: exit 0

`pnpm verify` ran in full, once, after the last change to the code (`.tmp/timpu2s08c-verify.log`: `verify: ok in 2606.5 s`, `exit 0`).

Hidden: the lines are taken out in one place, `packages/server/src/intake/documents/visible.ts` (`visibleLines`). `planPieces`, `estimateReading` and `readPieces` each call it on the document as read. `buildOpeningRequest` and `buildExtractRequest` throw at a marked line (`line 5 is perhaps hidden: it is never sent`), so no other way through the folder sends one. Requests, piece ids, `rows.id` and the state have the request's numbers; `place.line`, `unused` and the new `ReadResult.unread` have the document's own.

## Done when

`pnpm exec vitest run packages/server/test/intake/documents/visible.test.ts`: 28 tests passed, every title starts with `hidden:`.

| Point of the brief | Proof |
|---|---|
| 1. byte-equal requests, same ids and rows | 10 places and all of them at once; system text, messages and output limit of every request compared, opening included |
| 2. places lead to the document's own lines | checked for every value of those 11 readings, one value over a line end among them |
| 3. cut after every wave | rows, `unused` and the whole state equal one run, once with all pieces read, once with a piece that halves and stays unread |
| 4. `hidden` | pages, lines, characters, `unsure`, `detail`, `bodiesDiffer`; the same with `setting_none`, `feature_off` and no time |
| 5. only marked lines | `hidden_only`, no turn, request or token; with a found table on an asked page `done` |
| 6. no word of a marked line anywhere | searched in the JSON of requests, results, states, plans, estimates, errors and the log, with a right, a failing and an absent provider |
| 7. nothing changes without a mark | hashes made by running the code of `HEAD` (62546f2b76) before the change |
| 8. size | 200,000 lines, half marked: 29 ms; the 100,000 unmarked ones alone: 12 ms; the test's limit is 2 s |
| 9. feature keys | `intake.ai` off, `intake.documents` off, both off: `feature_off`, nothing sent |
| a real file | HTML with a line under `:nth-child`, read by `readMany`: the line is marked, not sent, and counted |

Two more tests: a state that names the numbers of marked lines gets none of them sent, and the harness of the evaluation counts a marked line as not shown.

The step's other checks (suites of `test/intake` and `test/ai-eval`, types, frozen system texts, type-only imports, typecheck, lint, check) exit 0. `pnpm check` failed once, on `logical-css`: it read the word "left-out" in three comments as a class name. The comments were reworded and it passes.

Evaluation: the same figures as TIMPU2S08, on the stand-in (no model key, so this is no quality reading). None of the 61 documents of the 60 cases has a marked line.

| | TIMPU2S08 | now |
|---|---|---|
| rows right | 475 of 475 | 475 of 475 |
| values right | 2,072 of 2,072 | 2,072 of 2,072 |
| half tune / half read | 112 of 112 / 104 of 104 | the same |
| invented values through | 0 of 438 | 0 of 438 |
| guards (KIMP35) | 24 of 24 | 24 of 24 |

Tests corrected: the feature list (`extract-support.ts`, `extract.test.ts`, `attack.test.ts`, both `grant` of `extract-resume.test.ts`, `tenantOf` of `intake-extract-run.ts`), the new input `notices`, and `hiddenLines` where a whole `Estimate` is written out. One more than the brief allows: `endsUnsent` in `extract.test.ts` writes a whole `ReadResult` out and gained `unread: []` and `hidden: { pages: [] }`. No expectation was removed or loosened. In the harness `shownIn`, `visibleAt` and `visibleText` were corrected as the brief says.

Deviations:
- The change to `endsUnsent` above. The brief's list of allowed test changes did not foresee that this test compares the whole result. Leaving the fields out when empty would have avoided it, but the caller would then have to guess.
- `hidden_only` was added to the endings a case may expect (`intake-extract-case.ts`). No case uses it.
- `hidden.pages` lists only asked pages with something to tell, not every asked page with zeros.
- `unread` entries have no id: a piece id is made of request numbers and would contradict the numbers beside it.
- All four are in `docs/DECISIONS.md`, the first two on one line.

Existing code (rule 14): no search. This is glue of our own contracts, nothing generic.

Skipped: nothing of this step. A reading with a real model still waits for a key, as before.

For TIMPU:
- Pass the document as read, all its lines and the same in every call, to `planPieces`, `estimateReading` and `readPieces`; never filter or renumber them. `readPieces` also needs the document's `notices`.
- `hidden.pages` holds, for each asked page with something to tell, `lines` and `characters` left out, `unsure` (the count of `hidden_unsure`; less than `characters` where only a part of a line is marked) and the reader's `detail`. `hidden.bodiesDiffer` is there when the two bodies of an e-mail differ. It is the same in every run: show it once, do not add it up.
- Tell the person: "this file holds text that may be hidden; it was not read", with page and amount. The estimate has `hiddenLines` to say so before the start. The text itself is in the document's lines with `maybeHidden`; show it as plain text only.
- `hidden_only` is a final ending: nothing was sent or paid.
- Use `result.unread`, not `state.unread`: the state has other numbers. An unread part can have marked lines between its first and last line.
- The plain body of an e-mail can be sent without a mark though a mail program shows the HTML one; `bodiesDiffer` is all the person gets.

For TIMPU3: a picture of a page shows what a person sees, so the mark does not bind it. `unread` passes on parts of pictures unchanged.

Frozen: none
