# Review of TIMPU2S06

Everything here is the harness on the stand-in, not a quality reading. No model was asked.

## Found and changed

1. **Minor, honest tests.** `catchConsole` in `packages/server/test/ai-eval/intake-extract-run.ts` took what was logged with Node's default limit of 100 entries a list. A logged list of the document's lines, or the rows of an answer, lost everything after entry 100, so the check "nothing of the document is logged" could pass over a leak. It now keeps lists whole (`maxArrayLength: null`). The test "run: keeps what the console got, also with an object and its cause" in `intake-extract.test.ts` also logs a list of 150 entries and wants the last one.

No other change. No frozen contract file was changed by the step or by this review.

Tests corrected: none (the step corrected none, so there was nothing to confirm or undo).

## Checked

- **The repair in `answer.ts`** (`nameInDocument`: same letter case first, then any other): right and small, with a test that needs it, inside the exception the brief gives. The two system texts, `LIMITS` and `ESTIMATE` are untouched.
- **The run**: order of the calls, 20 s deadline, state through JSON, failure past 400 calls, hooks, listener, fixtures and console put back in `finally`, an error of the stand-in thrown instead of read as `away`, fixture matched on the whole user text.
- **The figures of the report**, measured again with a throwaway test, since removed: 475 of 475 rows and 2,072 of 2,072 values; the same sums by half, group and language; 209 rows in 20 documents through the stand-in; input ratio 1.04 (text-24) to 1.33 (text-07); at 750 characters and 10 lines only text-04 fails (error 0.068), at 3,000 and 40 none.
- **Invented values**: 438 in 31 documents, 0 in a bundle, each noticed as `value_not_in_document`.
- **KX1, KX2, KX7**: `countCases` gives 20, 19 and 12 with and without the new file.

## Notes, nothing changed

- Column names can still take a letter case that is not a label's: where the label never stands in the document in the case the answer gives, the first other place wins (`Pris` becomes `pris` in text-06, `Price` becomes `price` in text-11). It is the rule "a name as the document has it"; the ceiling test compares names without letter case and does not show it.
- "run: goes on over many calls" follows from its clock (11 s a turn, 20 s a call) and does not count the calls: the outcome has no such field.
- The five tries after `away` are said to come from the design, section 9. I found only the 60 s in this branch (`autobuild/steps/TIMPU2S04.md`), so the number five is not confirmed. It matters for live runs only.
- Not repeated: the builder's two trials with broken code (one context line, a lookup that keeps what it did not find), and the live path, for which there is no key.

## Commands

- All 14 checks of the step in `autobuild/plan.json`, after the change: every one exits 0 (429 tests in the first; typecheck, lint and check ok).
- `pnpm exec vitest run packages/server/test/ai-eval`: 333 passed, 0 failed.
- The full `pnpm verify` was not run, as the brief tells the reviewer.
